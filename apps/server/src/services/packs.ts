import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { packs } from '../db/schema';
import { slugify } from '../lib/ids';

/** The pack's name as a URL slug, numbered when another pack already uses it. */
export function uniqueSlug(db: Pick<Db, 'select'>, name: string): string {
  const base = slugify(name);
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!db.select({ id: packs.id }).from(packs).where(eq(packs.slug, slug)).get()) return slug;
  }
}
