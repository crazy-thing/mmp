import { createWriteStream } from 'node:fs';
import { mkdir, open, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebStream } from 'node:stream/web';
import { CHANNELS, DEFAULT_MINOR_TITLE, type LegacyImportStatus, type MediaKind } from '@mmp/schema';
import { and, eq, isNull, max, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { AppContext } from '../context';
import { channels, groupMembers, media, packs, releaseSources, releases } from '../db/schema';
import { conflict } from '../lib/errors';
import { newId, nowIso } from '../lib/ids';
import { MAX_IMAGE_BYTES, sniffImageType } from '../lib/images';
import { sanitizeChangelog } from '../lib/sanitize';
import { recordBlob } from './blobs';
import { ensureDevelopersGroup } from './groups';
import type { LegacyPack, LegacyVersion } from './legacy-db';
import { uniqueSlug } from './packs';
import { rememberSource } from './source-zip';
import { uploadPath } from './uploads';

/** A download that sends nothing for this long counts as a dropped connection. */
const STALL_MS = 60_000;
const ATTEMPTS = 3;
const MAX_WARNINGS = 200;

/** The old server answered, but doesn't have a usable copy of the file. */
class MissingFileError extends Error {}
/** The old server can't be reached, so carrying on would only fail everything else too. */
class UnreachableError extends Error {}
class StoppedError extends Error {}

export interface LegacyImportOptions {
  sourceUrl: string;
  packs: LegacyPack[];
  currentOnly: boolean;
  usernames: string[];
  adminId: string;
}

const idle = (): LegacyImportStatus => ({
  state: 'idle',
  message: '',
  done: 0,
  total: 0,
  ready: 0,
  needsFiles: 0,
  failed: 0,
  skipped: 0,
  zips: 0,
  warnings: [],
});

/** The v4 server's address without a trailing slash or `/uploads`, either of which people paste. */
export const normalizeSourceUrl = (url: string) => url.trim().replace(/\/+$/, '').replace(/\/uploads$/i, '');

/**
 * Copies packs from a v4 panel. The database only has file names, so images and zips are downloaded
 * from the old server's public `/uploads` folder, one at a time, and each zip goes through the same
 * import as an uploaded one. Running it again carries on: versions already here are skipped, and
 * failed ones are tried again.
 */
export class LegacyImporter {
  private current = idle();
  private abort: AbortController | null = null;
  private running: Promise<void> | null = null;

  constructor(
    private readonly ctx: AppContext,
    private readonly log: FastifyBaseLogger,
    private readonly retryDelayMs = 3000,
  ) {}

  get status(): LegacyImportStatus {
    return { ...this.current, warnings: [...this.current.warnings] };
  }

  start(options: LegacyImportOptions): void {
    if (this.running) throw conflict('An import from the old panel is already running');
    this.abort = new AbortController();
    this.current = {
      ...idle(),
      state: 'running',
      message: 'Starting',
      total: options.packs.reduce((sum, pack) => sum + this.versionsOf(pack, options).length, 0),
    };
    this.running = this.run(options).finally(() => {
      this.running = null;
    });
  }

  /** Stops after the step it's on. What was already imported stays. */
  stop(): void {
    this.abort?.abort();
  }

  /** Resolves once nothing is running. */
  async finished(): Promise<void> {
    await this.running;
  }

  /** Throws with a readable reason when the old server can't be reached. */
  async checkSource(sourceUrl: string): Promise<void> {
    const res = await this.ctx.fetch(`${sourceUrl}/uploads/`, { signal: AbortSignal.timeout(15_000) });
    await res.body?.cancel();
  }

  private versionsOf(pack: LegacyPack, options: LegacyImportOptions): LegacyVersion[] {
    return options.currentOnly ? pack.versions.filter((v) => v.id === pack.currentVersionId) : pack.versions;
  }

  private warn(message: string): void {
    if (this.current.warnings.length < MAX_WARNINGS) this.current.warnings.push(message);
  }

  private async run(options: LegacyImportOptions): Promise<void> {
    try {
      for (const pack of options.packs) await this.importPack(pack, options);
      await this.importUsernames(options.usernames);
      this.current.state = 'finished';
      this.current.message = '';
    } catch (err) {
      if (err instanceof StoppedError || this.abort?.signal.aborted) {
        this.current.state = 'stopped';
        this.current.message = 'Stopped. Import again to carry on from here.';
      } else {
        this.current.state = 'failed';
        this.current.message =
          err instanceof UnreachableError ? err.message : 'The import stopped unexpectedly. Check the server log.';
        if (!(err instanceof UnreachableError)) this.log.error({ err }, 'legacy import crashed');
      }
    }
  }

  private async importPack(legacy: LegacyPack, options: LegacyImportOptions): Promise<void> {
    const { db, tmpDir, imports } = this.ctx;
    const existing = findPackByName(this.ctx, legacy.name);
    const packId = existing?.id ?? (await this.createPack(legacy, options.sourceUrl));

    for (const version of this.versionsOf(legacy, options)) {
      this.throwIfStopped();
      const row = findRelease(this.ctx, packId, version.name);
      if (row && row.status !== 'failed') {
        if (lacksZip(row, version)) await this.addZip(row.id, version, options.sourceUrl, `${legacy.name} ${version.name}`);
        this.current.skipped++;
        this.current.done++;
        continue;
      }

      const label = `${legacy.name} ${version.name}`;
      const uploadId = newId();
      const path = uploadPath(tmpDir, uploadId);
      let problem: string | null = null;
      try {
        await this.downloadZip(options.sourceUrl, version, path, label);
      } catch (err) {
        await rm(path, { force: true });
        if (!(err instanceof MissingFileError)) throw err;
        problem = err.message;
      }

      const releaseId = row?.id ?? newId();
      const state = { status: problem ? ('failed' as const) : ('importing' as const), error: problem };
      if (row) {
        db.update(releases).set({ ...state, importProgress: 0, importMessage: '' }).where(eq(releases.id, releaseId)).run();
      } else {
        // Kept even without its zip, so the changelog survives and the file can be added by hand.
        db.insert(releases)
          .values({
            id: releaseId,
            packId,
            name: version.name,
            displayDate: version.date,
            changelogHtml: sanitizeChangelog(version.changelog),
            changelogVisible: version.visible,
            cleanInstall: version.clean,
            title: DEFAULT_MINOR_TITLE,
            sourceFilename: version.zip,
            createdBy: options.adminId,
            createdAt: createdAt(version),
            ...state,
          })
          .run();
      }

      if (!problem) {
        this.current.message = `Importing ${label}`;
        imports.enqueue({ releaseId, uploadId });
        await imports.idle();
      }
      this.finishVersion(packId, releaseId, label, version.id === legacy.currentVersionId);
    }
  }

  /** Reads the original zip of a version that was imported before MMP remembered them. */
  private async addZip(releaseId: string, version: LegacyVersion, sourceUrl: string, label: string): Promise<void> {
    const path = uploadPath(this.ctx.tmpDir, newId());
    try {
      await this.downloadZip(sourceUrl, version, path, label);
      this.current.message = `Saving the original files of ${label}`;
      if (await rememberSource({ ...this.ctx, log: this.log }, releaseId, path)) this.current.zips++;
      else this.warn(`${label}: its original zip couldn't be saved. Check the server log.`);
    } catch (err) {
      if (!(err instanceof MissingFileError)) throw err;
      this.warn(`${label}: ${err.message}`);
    } finally {
      await rm(path, { force: true });
    }
  }

  /** Counts the result, and makes v4's current version Current here unless the pack already has one. */
  private finishVersion(packId: string, releaseId: string, label: string, isCurrent: boolean): void {
    const { db } = this.ctx;
    const result = db.select().from(releases).where(eq(releases.id, releaseId)).get();
    this.current.done++;
    if (result?.status === 'ready') {
      this.current.ready++;
      if (isCurrent) {
        db.update(channels)
          .set({ releaseId, updatedAt: nowIso() })
          .where(and(eq(channels.packId, packId), eq(channels.name, 'stable'), isNull(channels.releaseId)))
          .run();
      }
    } else if (result?.status === 'needs_files') {
      this.current.needsFiles++;
      this.warn(`${label}: ${result.missing.length} mod file(s) must be uploaded by hand${isCurrent ? ' before it can be made Current' : ''}.`);
    } else {
      this.current.failed++;
      this.warn(`${label}: ${result?.error ?? 'it was deleted during the import'}`);
    }
  }

  private async createPack(legacy: LegacyPack, sourceUrl: string): Promise<string> {
    const { db } = this.ctx;
    const image = async (kind: MediaKind, folder: string, name: string | null) => {
      if (!name) return null;
      this.throwIfStopped();
      this.current.message = `Downloading images for ${legacy.name}`;
      try {
        return await this.downloadImage(sourceUrl, folder, name);
      } catch (err) {
        if (!(err instanceof MissingFileError)) throw err;
        this.warn(`${legacy.name} ${kind}: ${err.message}`);
        return null;
      }
    };

    const thumbnail = await image('thumbnail', 'thumbnails', legacy.thumbnail);
    const banner = await image('banner', 'banners', legacy.banner);
    const background = await image('background', 'backgrounds', legacy.background);
    const shots: Awaited<ReturnType<typeof image>>[] = [];
    for (const name of legacy.screenshots) shots.push(await image('screenshot', 'screenshots', name));

    const id = newId();
    const now = nowIso();
    db.transaction((tx) => {
      const last = tx.select({ value: max(packs.sortOrder) }).from(packs).get()?.value ?? -1;
      tx.insert(packs)
        .values({
          id,
          slug: uniqueSlug(tx, legacy.name),
          name: legacy.name,
          status: legacy.status,
          thumbnail: thumbnail?.sha256 ?? null,
          banner: banner?.sha256 ?? null,
          background: background?.sha256 ?? null,
          sortOrder: last + 1,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      for (const name of CHANNELS) tx.insert(channels).values({ packId: id, name, releaseId: null, updatedAt: now }).run();
      for (const [kind, stored] of [['thumbnail', thumbnail], ['banner', banner], ['background', background]] as const) {
        if (stored) tx.insert(media).values({ id: newId(), ...stored, kind, packId: null, createdAt: now }).run();
      }
      for (const stored of shots) {
        if (stored) tx.insert(media).values({ id: newId(), ...stored, kind: 'screenshot', packId: id, createdAt: now }).run();
      }
    });
    return id;
  }

  /** v4's allowed usernames become members with access to packs in development. */
  private async importUsernames(usernames: string[]): Promise<void> {
    const { db, mojang } = this.ctx;
    for (const username of usernames) {
      this.throwIfStopped();
      this.current.message = `Looking up ${username}`;
      const profile = await mojang.lookupUsername(username).catch(() => undefined);
      if (!profile) {
        this.warn(
          profile === null
            ? `No Minecraft account is named "${username}".`
            : `Could not reach Mojang to look up "${username}". Add them in Manage Access.`,
        );
        continue;
      }
      db.insert(groupMembers)
        .values({ groupId: ensureDevelopersGroup(db), uuid: profile.id, username: profile.name, addedAt: nowIso() })
        .onConflictDoNothing()
        .run();
    }
  }

  // ---------- downloads ----------

  private throwIfStopped(): void {
    if (this.abort?.signal.aborted) throw new StoppedError();
  }

  private async downloadZip(sourceUrl: string, version: LegacyVersion, path: string, label: string): Promise<void> {
    if (!version.zip) throw new MissingFileError('The old panel has no zip for this version.');
    await mkdir(dirname(path), { recursive: true });
    await this.download(sourceUrl, 'modpacks', version.zip, async (body) => {
      let received = 0;
      let shown = -1;
      const counted = async function* (this: LegacyImporter) {
        for await (const chunk of body) {
          received += chunk.length;
          const percent = version.size > 0 ? Math.min(100, Math.floor((received / version.size) * 100)) : 0;
          if (percent !== shown) {
            shown = percent;
            this.current.message = `Downloading ${label}${version.size > 0 ? ` (${percent}%)` : ''}`;
          }
          yield chunk;
        }
      };
      await pipeline(counted.call(this), createWriteStream(path));
    });

    const file = await open(path, 'r');
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(2), 0, 2, 0);
      if (bytesRead < 2 || buffer.toString('latin1') !== 'PK') throw new MissingFileError(`"${version.zip}" on the old server is not a zip file.`);
    } finally {
      await file.close();
    }
  }

  private async downloadImage(sourceUrl: string, folder: string, name: string) {
    const buffer = await this.download(sourceUrl, folder, name, async (body) => {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of body) {
        size += chunk.length;
        if (size > MAX_IMAGE_BYTES) throw new MissingFileError(`"${name}" is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`);
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    });
    const contentType = sniffImageType(buffer);
    if (!contentType) throw new MissingFileError(`"${name}" is not a PNG, JPEG, GIF or WebP image.`);
    const stored = await this.ctx.blobs.put(Readable.from(buffer));
    recordBlob(this.ctx.db, stored);
    return { sha256: stored.sha256, contentType };
  }

  /** Fetches one file from the old server, retrying dropped connections. */
  private async download<T>(sourceUrl: string, folder: string, name: string, read: (body: AsyncIterable<Buffer>) => Promise<T>): Promise<T> {
    const url = `${sourceUrl}/uploads/${folder}/${encodeURIComponent(name)}`;
    for (let attempt = 1; ; attempt++) {
      this.throwIfStopped();
      const stall = new AbortController();
      let timer = setTimeout(() => stall.abort(), STALL_MS);
      try {
        const res = await this.ctx.fetch(url, { signal: AbortSignal.any([this.abort!.signal, stall.signal]) });
        // v4 answers a missing file with its index page and status 200, not a 404.
        const isPage = res.headers.get('content-type')?.startsWith('text/html');
        if (isPage || (res.status >= 400 && res.status < 500) || !res.body) {
          await res.body?.cancel();
          throw new MissingFileError(`"${name}" is not on the old server.`);
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const chunks = Readable.fromWeb(res.body as WebStream);
        const restartTimer = () => {
          clearTimeout(timer);
          timer = setTimeout(() => stall.abort(), STALL_MS);
        };
        return await read(
          (async function* () {
            for await (const chunk of chunks) {
              restartTimer();
              yield Buffer.from(chunk as Uint8Array);
            }
          })(),
        );
      } catch (err) {
        this.throwIfStopped();
        if (err instanceof MissingFileError) throw err;
        this.log.warn({ err, file: name, attempt }, 'legacy download failed');
        if (attempt >= ATTEMPTS) {
          throw new UnreachableError(`Lost the connection to the old server while downloading "${name}". Import again to carry on from here.`);
        }
        await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs * attempt));
      } finally {
        clearTimeout(timer);
      }
    }
  }
}

export function findPackByName(ctx: Pick<AppContext, 'db'>, name: string) {
  return ctx.db
    .select({ id: packs.id })
    .from(packs)
    .where(eq(sql`lower(${packs.name})`, name.toLowerCase()))
    .get();
}

export function findRelease(ctx: Pick<AppContext, 'db'>, packId: string, name: string) {
  return ctx.db
    .select({
      id: releases.id,
      status: releases.status,
      sourceFilename: releases.sourceFilename,
      sourceZip: releases.sourceZip,
      sourceId: releaseSources.releaseId,
    })
    .from(releases)
    .leftJoin(releaseSources, eq(releaseSources.releaseId, releases.id))
    .where(and(eq(releases.packId, packId), eq(releases.name, name)))
    .get();
}

/** Imported from this same zip, but without remembering its contents. A version whose file was replaced since is left alone. */
export const lacksZip = (release: NonNullable<ReturnType<typeof findRelease>>, version: LegacyVersion) =>
  release.sourceId === null &&
  release.sourceZip === null &&
  (release.status === 'ready' || release.status === 'needs_files') &&
  version.zip !== '' &&
  release.sourceFilename === version.zip;

/** v4 version ids are the time they were made, in milliseconds. */
function createdAt(version: LegacyVersion): string {
  const time = Number(version.id);
  return time > Date.UTC(2015, 0) && time < Date.now() ? new Date(time).toISOString() : nowIso();
}
