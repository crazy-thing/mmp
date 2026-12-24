import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ZipReader } from '@mmp/importers';
import { and, eq, isNotNull } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import yazl from 'yazl';
import type { Config } from '../config';
import type { Db } from '../db';
import { packs, releaseSources, releases, type SourceFile } from '../db/schema';
import { newId } from '../lib/ids';
import type { BlobStore } from '../storage/blob-store';
import { recordBlob } from './blobs';
import { keepZip, removeZip, zipPath, zipSize } from './zips';

/**
 * Original pack zips aren't stored. Every file in one goes into the blob store, where versions share
 * identical files, and the release remembers the zip's listing. That is enough to build a zip with the
 * same contents whenever someone downloads it.
 */
export interface SourceDeps {
  db: Db;
  blobs: BlobStore;
  config: Config;
  tmpDir: string;
  log: FastifyBaseLogger;
}

/** Already compressed, so squeezing them again only costs time. */
const COMPRESSED = /\.(jar|zip|mrpack|gz|xz|zst|7z|rar|png|jpe?g|gif|webp|ogg|mp3|mp4|webm|flac)$/i;

const isFolder = (path: string) => path.endsWith('/');

async function hash(stream: Readable): Promise<string> {
  const sha256 = createHash('sha256');
  for await (const chunk of stream) sha256.update(chunk as Buffer);
  return sha256.digest('hex');
}

/** Stores everything in a zip and returns its listing, in the zip's own order. */
async function readSource({ db, blobs }: SourceDeps, path: string): Promise<SourceFile[]> {
  const zip = await ZipReader.open(path);
  try {
    const files: SourceFile[] = [];
    for (const entry of zip.entries) {
      if (isFolder(entry.fileName)) {
        files.push([entry.fileName, '', 0]);
        continue;
      }
      const stored = await blobs.put(await zip.openStream(entry));
      recordBlob(db, stored);
      files.push([entry.fileName, stored.sha256, stored.size]);
    }
    return files;
  } finally {
    zip.close();
  }
}

/** yazl has this, but its type definitions don't. */
type LazyZip = yazl.ZipFile & {
  addReadStreamLazy(
    path: string,
    options: Partial<yazl.ReadStreamOptions>,
    open: (done: (err: Error | null, stream?: Readable) => void) => void,
  ): void;
};

/** Builds the zip as it's read, opening one stored file at a time. */
export function buildZip(blobs: BlobStore, files: SourceFile[], mtime: Date): Readable {
  const zip = new yazl.ZipFile() as LazyZip;
  const output = zip.outputStream as Readable;
  let open: Readable | null = null;
  for (const [path, sha256, size] of files) {
    if (isFolder(path)) {
      zip.addEmptyDirectory(path, { mtime });
      continue;
    }
    zip.addReadStreamLazy(path, { mtime, size, compress: !COMPRESSED.test(path) }, (done) => {
      open = blobs.open(sha256);
      open.on('error', (err) => output.destroy(err));
      done(null, open);
    });
  }
  zip.on('error', (err: Error) => output.destroy(err));
  // A cancelled download would otherwise leave the current file open.
  output.on('close', () => open?.destroy());
  zip.end();
  return output;
}

/** Builds the zip once and compares every file in it with the listing. */
async function verifySource({ blobs, tmpDir }: SourceDeps, files: SourceFile[]): Promise<void> {
  await mkdir(tmpDir, { recursive: true });
  const path = join(tmpDir, `zip-${newId()}`);
  try {
    await pipeline(buildZip(blobs, files, new Date()), createWriteStream(path));
    const zip = await ZipReader.open(path);
    try {
      if (zip.entries.length !== files.length) throw new Error('The rebuilt zip has a different number of files');
      for (const [i, entry] of zip.entries.entries()) {
        const [name, sha256] = files[i]!;
        const same = entry.fileName === name && (isFolder(name) || (await hash(await zip.openStream(entry))) === sha256);
        if (!same) throw new Error(`"${name}" is different in the rebuilt zip`);
      }
    } finally {
      zip.close();
    }
  } finally {
    await rm(path, { force: true });
  }
}

const setSource = (db: Db, releaseId: string, files: SourceFile[]) =>
  db.transaction((tx) => {
    tx.insert(releaseSources)
      .values({ releaseId, files })
      .onConflictDoUpdate({ target: releaseSources.releaseId, set: { files } })
      .run();
    tx.update(releases).set({ sourceZip: null }).where(eq(releases.id, releaseId)).run();
  });

/**
 * Remembers the zip a release was imported from, replacing any earlier one. If it can't be rebuilt
 * exactly, the zip itself is kept instead. Never throws: the import counts either way.
 */
export async function rememberSource(deps: SourceDeps, releaseId: string, path: string): Promise<boolean> {
  const { db, config, log } = deps;
  const release = db
    .select({ slug: packs.slug, filename: releases.sourceFilename, previous: releases.sourceZip })
    .from(releases)
    .innerJoin(packs, eq(packs.id, releases.packId))
    .where(eq(releases.id, releaseId))
    .get();
  if (!release) return false;
  try {
    const files = await readSource(deps, path);
    await verifySource(deps, files);
    setSource(db, releaseId, files);
    await removeZip(config.dataDir, release.previous);
    return true;
  } catch (err) {
    log.warn({ err, releaseId }, 'the original zip could not be rebuilt, keeping it as it is');
  }
  try {
    db.delete(releaseSources).where(eq(releaseSources.releaseId, releaseId)).run();
    db.update(releases).set({ sourceZip: null }).where(eq(releases.id, releaseId)).run();
    await removeZip(config.dataDir, release.previous);
    const sourceZip = await keepZip(config.dataDir, path, release.slug, release.filename);
    db.update(releases).set({ sourceZip }).where(eq(releases.id, releaseId)).run();
    return true;
  } catch (err) {
    log.error({ err, releaseId }, 'could not keep the original zip');
    return false;
  }
}

/** Turns zips kept as files by 5.0.0-alpha.4 into listings, and deletes each one once its rebuilt copy matches. */
export async function convertKeptZips(deps: SourceDeps): Promise<number> {
  const { db, config, log } = deps;
  let converted = 0;
  for (const { id, path } of db.select({ id: releases.id, path: releases.sourceZip }).from(releases).where(isNotNull(releases.sourceZip)).all()) {
    if (!path || (await zipSize(config.dataDir, path)) === null) continue;
    try {
      const files = await readSource(deps, zipPath(config.dataDir, path));
      await verifySource(deps, files);
      // The version may have been deleted or given another file in the meantime.
      const unchanged = db.select({ id: releases.id }).from(releases).where(and(eq(releases.id, id), eq(releases.sourceZip, path))).get();
      if (!unchanged) continue;
      setSource(db, id, files);
      await removeZip(config.dataDir, path);
      converted++;
    } catch (err) {
      log.warn({ err, releaseId: id }, 'kept an original zip that could not be rebuilt');
    }
  }
  return converted;
}
