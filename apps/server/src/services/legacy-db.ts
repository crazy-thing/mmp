import Database from 'better-sqlite3';
import type { PackStatus } from '@mmp/schema';
import { badRequest } from '../lib/errors';

/**
 * Reads the v4 panel's data from an SQLite copy of its MongoDB: one table per collection
 * ("test__modpacks", "test__usernames"), with lists and objects stored as JSON text.
 */
export interface LegacyVersion {
  id: string;
  name: string;
  zip: string;
  size: number;
  changelog: string;
  date: string;
  visible: boolean;
  clean: boolean;
}

export interface LegacyPack {
  id: string;
  name: string;
  status: PackStatus;
  order: number;
  thumbnail: string | null;
  banner: string | null;
  background: string | null;
  screenshots: string[];
  /** Newest first, except that the current version comes before all others. */
  versions: LegacyVersion[];
  currentVersionId: string | null;
}

export interface LegacyData {
  packs: LegacyPack[];
  usernames: string[];
}

type Row = Record<string, unknown>;

const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '');

/** v4 wrote some booleans as the strings "true" and "True". */
const flag = (value: unknown, fallback: boolean) =>
  value === undefined || value === null || value === '' ? fallback : value === 1 || String(value).toLowerCase() === 'true';

const json = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

/** A file name in v4's uploads folder. Anything that isn't a plain name is dropped. */
const fileName = (value: unknown): string | null => {
  const name = typeof value === 'string' ? value.trim() : '';
  return !name || name === 'null' || name === '.' || name === '..' || /[/\\]/.test(name) ? null : name;
};

function toVersion(value: unknown): LegacyVersion | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Row;
  const id = text(v.id);
  const name = text(v.name).slice(0, 64);
  if (!id || !name) return null;
  return {
    id,
    name,
    zip: fileName(v.zip) ?? '',
    size: Number(v.size) || 0,
    changelog: typeof v.changelog === 'string' ? v.changelog.slice(0, 500_000) : '',
    date: text(v.date).slice(0, 64),
    visible: flag(v.visible, true),
    clean: flag(v.clean, false),
  };
}

function toPack(row: Row): LegacyPack | null {
  const id = text(row.id);
  const name = text(row.name).slice(0, 80);
  if (!id || !name) return null;

  const list = json(row.versions);
  const versions = (Array.isArray(list) ? list : []).map(toVersion).filter((v) => v !== null);
  // v4 kept pointing at a current version after it was deleted, so only one still in the list counts.
  const currentId = toVersion(json(row.mainVersion))?.id;
  const current = versions.find((v) => v.id === currentId);
  versions.sort((a, b) => Number(b.id === current?.id) - Number(a.id === current?.id) || Number(b.id) - Number(a.id));

  const shots = json(row.screenshots);
  const order = Number(row.index ?? NaN);
  const status = text(row.status);
  return {
    id,
    name,
    status: status === 'released' || status === 'dev' ? status : 'unreleased',
    order: Number.isFinite(order) ? order : Number.MAX_SAFE_INTEGER,
    thumbnail: fileName(row.thumbnail),
    banner: fileName(row.banner),
    background: fileName(row.background),
    screenshots: (Array.isArray(shots) ? shots : []).map(fileName).filter((s) => s !== null),
    versions,
    currentVersionId: current?.id ?? null,
  };
}

export function readLegacyDatabase(path: string): LegacyData {
  const notLegacy = () =>
    badRequest('This is not a database from the old panel. Choose the SQLite file made from its MongoDB.');
  let sqlite: Database.Database;
  try {
    sqlite = new Database(path, { readonly: true, fileMustExist: true });
  } catch {
    throw notLegacy();
  }
  try {
    const tables = (sqlite.prepare("select name from sqlite_master where type = 'table'").all() as { name: string }[]).map((t) => t.name);
    const rowsOf = (collection: string, columns: string[]): Row[] | null => {
      for (const table of tables) {
        if (table !== collection && !table.endsWith(`_${collection}`)) continue;
        const quoted = `"${table.replaceAll('"', '""')}"`;
        const found = new Set((sqlite.prepare(`pragma table_info(${quoted})`).all() as { name: string }[]).map((c) => c.name));
        if (columns.every((c) => found.has(c))) return sqlite.prepare(`select * from ${quoted}`).all() as Row[];
      }
      return null;
    };

    const packRows = rowsOf('modpacks', ['id', 'name', 'versions', 'mainVersion']);
    if (!packRows) throw notLegacy();
    return {
      packs: packRows.map(toPack).filter((p) => p !== null).sort((a, b) => a.order - b.order),
      usernames: [
        ...new Set((rowsOf('usernames', ['username']) ?? []).map((r) => text(r.username)).filter((u) => /^[A-Za-z0-9_]{1,16}$/.test(u))),
      ],
    };
  } catch (err) {
    if (err instanceof Database.SqliteError) throw notLegacy();
    throw err;
  } finally {
    sqlite.close();
  }
}
