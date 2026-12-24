import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { groups } from '../db/schema';
import { newId, nowIso } from '../lib/ids';
import { DEVELOPERS_GROUP } from './auth';

export function ensureDevelopersGroup(db: Db): string {
  const existing = db.select().from(groups).where(eq(groups.name, DEVELOPERS_GROUP)).get();
  if (existing) return existing.id;
  const id = newId();
  db.insert(groups).values({ id, name: DEVELOPERS_GROUP, createdAt: nowIso() }).run();
  return id;
}
