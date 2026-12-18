/**
 * Release order for changelog lists: by the version number in the release name, newest first.
 * Reads the first dotted number anywhere in the name ("v1.2.8", "1.3", "Update 2.0.1"), so it
 * works on free-form names; numbers are compared part by part, so 1.10 sorts above 1.9.
 */
function versionParts(name: string): number[] | null {
  const match = /\d+(?:\.\d+)*/.exec(name);
  return match ? match[0].split('.').map(Number) : null;
}

/** Negative when `a` is the newer version, for use with `Array.prototype.sort`. Names without a number go last. */
export function compareReleaseNamesDesc(a: string, b: string): number {
  const va = versionParts(a);
  const vb = versionParts(b);
  if (!va || !vb) return va ? -1 : vb ? 1 : 0;
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const diff = (vb[i] ?? 0) - (va[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Newest version first; equal versions keep the newer upload first. */
export function sortByVersionDesc<T extends { name: string; createdAt: string }>(releases: readonly T[]): T[] {
  return [...releases].sort((a, b) => compareReleaseNamesDesc(a.name, b.name) || b.createdAt.localeCompare(a.createdAt));
}
