import { createReadStream } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import {
  CHANNELS,
  channelBodySchema,
  packOrderBodySchema,
  packBodySchema,
  releaseCreateBodySchema,
  releaseReimportBodySchema,
  releaseUpdateBodySchema,
  resolveMissingBodySchema,
  type AdminPack,
  type AdminRelease,
  type ChannelName,
  type PackBody,
  sortByVersionDesc,
} from '@mmp/schema';
import { and, asc, eq, inArray, max } from 'drizzle-orm';
import { z } from 'zod';
import type { AppContext } from '../context';
import { channels, media, packs, releaseSources, releases, uploads } from '../db/schema';
import { badRequest, conflict, notFound } from '../lib/errors';
import { newId, nowIso } from '../lib/ids';
import { sanitizeChangelog } from '../lib/sanitize';
import { parse } from '../lib/validate';
import { requireAdmin } from '../services/auth';
import { recordBlob } from '../services/blobs';
import { toAdminPack, toAdminRelease } from '../services/dto';
import { collectGarbage } from '../services/gc';
import { uniqueSlug } from '../services/packs';
import { buildZip } from '../services/source-zip';
import { discardUpload, getCompletedUpload, uploadPath } from '../services/uploads';
import { removeZip, zipPath, zipSize } from '../services/zips';

export async function adminPackRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db, blobs, settings } = ctx;
  app.addHook('preHandler', requireAdmin(ctx));

  // ---------- helpers ----------

  const getPack = (id: string) => {
    const pack = db.select().from(packs).where(eq(packs.id, id)).get();
    if (!pack) throw notFound('Pack');
    return pack;
  };

  const getRelease = (id: string) => {
    const release = db.select().from(releases).where(eq(releases.id, id)).get();
    if (!release) throw notFound('Release');
    return release;
  };

  const withSource = () => new Set(db.select({ id: releaseSources.releaseId }).from(releaseSources).all().map((r) => r.id));

  const packDto = (id: string): AdminPack =>
    toAdminPack(getPack(id), db.select().from(channels).where(eq(channels.packId, id)).all());

  const releaseDto = (id: string): AdminRelease => {
    const release = getRelease(id);
    return toAdminRelease(
      release,
      db.select().from(channels).where(eq(channels.packId, release.packId)).all(),
      withSource().has(release.id),
    );
  };

  const assertImagesExist = (body: PackBody) => {
    const shas = [body.thumbnail, body.banner, body.background].filter((s): s is string => Boolean(s));
    if (shas.length === 0) return;
    const found = new Set(
      db.select({ sha256: media.sha256 }).from(media).where(inArray(media.sha256, shas)).all().map((m) => m.sha256),
    );
    if (shas.some((s) => !found.has(s))) throw badRequest('Upload the image before saving the pack');
  };

  // ---------- packs ----------

  const listPacks = (): AdminPack[] => {
    const channelRows = db.select().from(channels).all();
    return db
      .select()
      .from(packs)
      .orderBy(asc(packs.sortOrder), asc(packs.createdAt))
      .all()
      .map((p) => toAdminPack(p, channelRows));
  };

  app.get('/admin/packs', async () => listPacks());

  /** Sets the order packs show in, here and in the launcher. Packs left out keep their order after the rest. */
  app.put('/admin/packs/order', async (request) => {
    const { packIds } = parse(packOrderBodySchema, request.body);
    const current = listPacks().map((p) => p.id);
    const known = new Set(current);
    const order = new Set([...packIds.filter((id) => known.has(id)), ...current]);
    db.transaction((tx) => {
      [...order].forEach((id, sortOrder) => tx.update(packs).set({ sortOrder }).where(eq(packs.id, id)).run());
    });
    return listPacks();
  });

  app.post('/admin/packs', async (request) => {
    const body = parse(packBodySchema, request.body);
    assertImagesExist(body);
    const now = nowIso();
    const id = newId();
    db.transaction((tx) => {
      const last = tx.select({ value: max(packs.sortOrder) }).from(packs).get()?.value ?? -1;
      tx.insert(packs)
        .values({
          id,
          slug: uniqueSlug(tx, body.name),
          name: body.name,
          status: body.status,
          thumbnail: body.thumbnail,
          banner: body.banner,
          background: body.background,
          sortOrder: body.sortOrder ?? last + 1,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      for (const name of CHANNELS) tx.insert(channels).values({ packId: id, name, releaseId: null, updatedAt: now }).run();
    });
    return packDto(id);
  });

  app.get<{ Params: { id: string } }>('/admin/packs/:id', async (request) => packDto(request.params.id));

  app.put<{ Params: { id: string } }>('/admin/packs/:id', async (request) => {
    const pack = getPack(request.params.id);
    const body = parse(packBodySchema, request.body);
    assertImagesExist(body);
    db.update(packs)
      .set({
        name: body.name,
        status: body.status,
        thumbnail: body.thumbnail,
        banner: body.banner,
        background: body.background,
        sortOrder: body.sortOrder ?? pack.sortOrder,
        updatedAt: nowIso(),
      })
      .where(eq(packs.id, pack.id))
      .run();
    return packDto(pack.id);
  });

  app.delete<{ Params: { id: string } }>('/admin/packs/:id', async (request) => {
    const pack = getPack(request.params.id);
    if (db.select({ id: releases.id }).from(releases).where(and(eq(releases.packId, pack.id), eq(releases.status, 'importing'))).get()) {
      throw conflict('Wait for the running import to finish before deleting this pack');
    }
    const zips = db.select({ path: releases.sourceZip }).from(releases).where(eq(releases.packId, pack.id)).all();
    db.delete(packs).where(eq(packs.id, pack.id)).run();
    for (const zip of zips) await removeZip(ctx.config.dataDir, zip.path);
    await collectGarbage(db, blobs, settings);
    return { ok: true };
  });

  // ---------- channels ----------

  app.put<{ Params: { id: string; channel: string } }>('/admin/packs/:id/channels/:channel', async (request) => {
    const pack = getPack(request.params.id);
    const channel = parse(z.enum(CHANNELS), request.params.channel) as ChannelName;
    const { releaseId } = parse(channelBodySchema, request.body);
    if (releaseId) {
      const release = getRelease(releaseId);
      if (release.packId !== pack.id) throw badRequest('That release belongs to another pack');
      if (release.status !== 'ready') throw conflict('Only fully imported releases can be published');
    }
    db.update(channels)
      .set({ releaseId, updatedAt: nowIso() })
      .where(and(eq(channels.packId, pack.id), eq(channels.name, channel)))
      .run();
    return packDto(pack.id);
  });

  // ---------- releases ----------

  app.get<{ Params: { id: string } }>('/admin/packs/:id/releases', async (request): Promise<AdminRelease[]> => {
    const pack = getPack(request.params.id);
    const channelRows = db.select().from(channels).where(eq(channels.packId, pack.id)).all();
    const rows = db.select().from(releases).where(eq(releases.packId, pack.id)).all();
    const sources = withSource();
    return sortByVersionDesc(rows).map((r) => toAdminRelease(r, channelRows, sources.has(r.id)));
  });

  app.post<{ Params: { id: string } }>('/admin/packs/:id/releases', async (request) => {
    const pack = getPack(request.params.id);
    const body = parse(releaseCreateBodySchema, request.body);
    const upload = getCompletedUpload(db, body.uploadId, request.admin!.id);
    const id = newId();
    db.insert(releases)
      .values({
        id,
        packId: pack.id,
        name: body.name,
        displayDate: body.displayDate,
        changelogHtml: sanitizeChangelog(body.changelogHtml),
        changelogVisible: body.changelogVisible,
        cleanInstall: body.cleanInstall,
        releaseType: body.releaseType,
        title: body.title,
        description: body.description,
        primaryColor: body.primaryColor,
        secondaryColor: body.secondaryColor,
        image: body.image,
        status: 'importing',
        sourceFilename: upload.filename,
        createdBy: request.admin!.id,
        createdAt: nowIso(),
      })
      .run();
    // Detach the upload from its owner so it can't be reused while the import runs.
    db.update(uploads).set({ received: -1 }).where(eq(uploads.id, upload.id)).run();
    ctx.imports.enqueue({ releaseId: id, uploadId: upload.id });
    return releaseDto(id);
  });

  app.get<{ Params: { id: string } }>('/admin/releases/:id', async (request) => releaseDto(request.params.id));

  app.patch<{ Params: { id: string } }>('/admin/releases/:id', async (request) => {
    const release = getRelease(request.params.id);
    const body = parse(releaseUpdateBodySchema, request.body);
    db.update(releases)
      .set({
        ...body,
        changelogHtml: body.changelogHtml === undefined ? undefined : sanitizeChangelog(body.changelogHtml),
      })
      .where(eq(releases.id, release.id))
      .run();
    return releaseDto(release.id);
  });

  app.delete<{ Params: { id: string } }>('/admin/releases/:id', async (request) => {
    const release = getRelease(request.params.id);
    if (release.status === 'importing') throw conflict('Wait for the import to finish before deleting');
    db.delete(releases).where(eq(releases.id, release.id)).run();
    await removeZip(ctx.config.dataDir, release.sourceZip);
    await collectGarbage(db, blobs, settings);
    return { ok: true };
  });

  /** A zip with the same contents as the one that was uploaded or imported. */
  app.get<{ Params: { id: string } }>('/admin/releases/:id/zip', async (request, reply) => {
    const release = getRelease(request.params.id);
    const source = db.select().from(releaseSources).where(eq(releaseSources.releaseId, release.id)).get();
    const size = !source && release.sourceZip ? await zipSize(ctx.config.dataDir, release.sourceZip) : null;
    if (!source && size === null) throw notFound('Zip file');
    // Checked first, because a download that has started can only be cut off, not explained.
    for (const sha256 of new Set(source?.files.map(([, sha]) => sha).filter(Boolean))) {
      if (!(await blobs.exists(sha256))) throw conflict("This zip can't be rebuilt because some of its files are missing from the server");
    }
    const name = release.sourceFilename;
    const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
    // Going through a Buffer replaces broken characters, which encodeURIComponent would throw on.
    const encoded = encodeURIComponent(Buffer.from(name).toString()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    if (size !== null) reply.header('content-length', size);
    return reply
      .header('content-type', 'application/zip')
      .header('content-disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`)
      .header('cache-control', 'private, no-store')
      .send(source ? buildZip(blobs, source.files, new Date(release.createdAt)) : createReadStream(zipPath(ctx.config.dataDir, release.sourceZip!)));
  });

  /** Replaces a release's files. Only allowed while it isn't the pack's Current version. */
  app.post<{ Params: { id: string } }>('/admin/releases/:id/reimport', async (request) => {
    const release = getRelease(request.params.id);
    const { uploadId } = parse(releaseReimportBodySchema, request.body);
    if (release.status === 'importing') throw conflict('An import is already running');
    if (db.select().from(channels).where(and(eq(channels.releaseId, release.id), eq(channels.name, 'stable'))).get()) {
      throw conflict('This release is the Current version. Publish a new version instead of replacing its files.');
    }
    const upload = getCompletedUpload(db, uploadId, request.admin!.id);
    db.update(releases)
      .set({
        status: 'importing',
        sourceFilename: upload.filename,
        sourceFormat: null,
        manifest: null,
        missing: [],
        sizeBytes: 0,
        fileCount: 0,
        importProgress: 0,
        importMessage: '',
        error: null,
      })
      .where(eq(releases.id, release.id))
      .run();
    db.update(uploads).set({ received: -1 }).where(eq(uploads.id, upload.id)).run();
    ctx.imports.enqueue({ releaseId: release.id, uploadId: upload.id });
    return releaseDto(release.id);
  });

  /** Supplies a file CurseForge won't let us download, e.g. a mod whose author opted out. */
  app.post<{ Params: { id: string } }>('/admin/releases/:id/missing', async (request) => {
    const release = getRelease(request.params.id);
    const body = parse(resolveMissingBodySchema, request.body);
    const missing = release.missing.find((m) => m.path === body.path);
    if (!missing || !release.manifest) throw notFound('Missing file');
    const upload = getCompletedUpload(db, body.uploadId, request.admin!.id);

    const stored = await blobs.putFile(uploadPath(ctx.tmpDir, upload.id));
    await discardUpload(db, ctx.tmpDir, upload.id);
    if (missing.sha1 && stored.sha1 !== missing.sha1) {
      recordBlob(db, stored);
      throw badRequest(`That isn't ${missing.fileName}. The file's hash doesn't match what the pack expects.`);
    }
    recordBlob(db, stored);

    const remaining = release.missing.filter((m) => m.path !== body.path);
    const files = [
      ...release.manifest.files.filter((f) => f.path !== missing.path),
      {
        path: missing.path,
        size: stored.size,
        hashes: { sha1: stored.sha1, sha256: stored.sha256 },
        source: { type: 'blob' as const },
        policy: 'overwrite' as const,
      },
    ];
    db.update(releases)
      .set({
        manifest: { ...release.manifest, files },
        missing: remaining,
        status: remaining.length === 0 ? 'ready' : 'needs_files',
        sizeBytes: files.reduce((sum, f) => sum + f.size, 0),
        fileCount: files.length,
      })
      .where(eq(releases.id, release.id))
      .run();
    return releaseDto(release.id);
  });
}
