import { mkdir, readdir, rename, rm, rmdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * The original pack zips, kept so they can be downloaded again. Unlike blobs they are ordinary files
 * with their real names, `zips/<pack>/<file name>`, so whoever runs the server can find them too.
 * A release remembers its path relative to that folder.
 */
export const zipPath = (dataDir: string, relative: string) => join(dataDir, 'zips', relative);

/** Keeps the uploaded name readable while making it safe on any file system. */
export function safeFileName(name: string): string {
  const clean = name
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '');
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(clean)?.[0] ?? '';
  const stem = clean.slice(0, clean.length - ext.length);
  // File systems count bytes, and allow 255 of them.
  let short = stem;
  while (Buffer.byteLength(short) > 180) short = Array.from(short).slice(0, -1).join('');
  return `${short || 'modpack'}${ext || '.zip'}`;
}

/** Moves a zip into its pack's folder and returns its relative path. Never overwrites another version's zip. */
export async function keepZip(dataDir: string, source: string, packSlug: string, fileName: string): Promise<string> {
  const folder = zipPath(dataDir, packSlug);
  await mkdir(folder, { recursive: true });
  // Compared without case, so the folder can be moved to a drive that ignores it.
  const taken = new Set((await readdir(folder)).map((n) => n.toLowerCase()));
  const safe = safeFileName(fileName);
  const dot = safe.lastIndexOf('.');
  let name = safe;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${safe.slice(0, dot)} (${n})${safe.slice(dot)}`;
  await rename(source, join(folder, name));
  return `${packSlug}/${name}`;
}

/** Deletes a kept zip, and its pack's folder once nothing is left in it. */
export async function removeZip(dataDir: string, relative: string | null): Promise<void> {
  if (!relative) return;
  const path = zipPath(dataDir, relative);
  await rm(path, { force: true });
  await rmdir(dirname(path)).catch(() => {});
}

/** The zip's size, or null when it's no longer on disk. */
export async function zipSize(dataDir: string, relative: string): Promise<number | null> {
  const info = await stat(zipPath(dataDir, relative)).catch(() => null);
  return info?.isFile() ? info.size : null;
}
