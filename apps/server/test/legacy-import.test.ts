import { readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { AdminPack, AdminRelease, LegacyImportStatus, LegacyPreview, Media } from '@mmp/schema';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeZip } from '../../../packages/importers/test/fixtures';
import { releases } from '../src/db/schema';
import { currentSetupCode } from '../src/services/setup';
import { PNG, createTestServer, sessionCookie, uploadFile, type TestServer } from './helpers';

const OLD = 'http://old.example:10000';

let server: TestServer;
let cookie: string;
/** What the old server has in /uploads. Anything else gets its index page with status 200, like v4. */
let files: Map<string, Buffer>;
let requested: string[];
let online: boolean;

const oldServer = (async (input: string | URL | Request) => {
  if (!online) throw new TypeError('fetch failed');
  const path = decodeURIComponent(new URL(String(input)).pathname).replace('/uploads/', '');
  requested.push(path);
  const file = files.get(path);
  if (!file) return new Response('<html></html>', { headers: { 'content-type': 'text/html; charset=UTF-8' } });
  return new Response(new Uint8Array(file), { headers: { 'content-type': 'application/octet-stream' } });
}) as typeof fetch;

const version = (id: number, name: string, extra: object = {}) => ({
  id: String(id),
  name,
  zip: `Pack (new)-${name}.zip`,
  size: '1000',
  changelog: `<p>${name}<script>alert(1)</script></p>`,
  date: 'December 1st, 2025',
  visible: true,
  ...extra,
});

async function legacyDb(packs: Record<string, unknown>[], usernames: string[] = []): Promise<string> {
  const path = join(server.dir, `old-${Math.random()}.db`);
  const sqlite = new Database(path);
  sqlite.exec(`create table "test__modpacks" ("_id", _extra, "id", "name", "description", "screenshots", "thumbnail", "background", "mainVersion", "versions", "__v", "index", "banner", "status");
    create table "test__usernames" ("_id", _extra, "username")`);
  const insert = sqlite.prepare(
    'insert into test__modpacks (id, name, screenshots, thumbnail, background, banner, mainVersion, versions, "index", status) values (?,?,?,?,?,?,?,?,?,?)',
  );
  for (const p of packs) {
    insert.run(
      p.id, p.name, JSON.stringify(p.screenshots ?? []), p.thumbnail ?? null, p.background ?? null, p.banner ?? null,
      p.mainVersion ? JSON.stringify(p.mainVersion) : null, JSON.stringify(p.versions ?? []), p.index ?? 0, p.status ?? 'released',
    );
  }
  for (const u of usernames) sqlite.prepare('insert into test__usernames (username) values (?)').run(u);
  sqlite.close();
  return uploadFile(server.app, cookie, 'cluster.db', await readFile(path), 4096);
}

const call = async <T>(method: 'GET' | 'POST', url: string, payload?: object) => {
  const res = await server.app.inject({ method, url: `/api/v1/admin${url}`, headers: { cookie }, payload });
  return { code: res.statusCode, body: res.json() as T };
};

async function runImport(uploadId: string, packIds: string[], extra: object = {}): Promise<LegacyImportStatus> {
  const started = await call('POST', '/legacy-import', { uploadId, sourceUrl: `${OLD}/uploads/`, packIds, ...extra });
  expect(started.code, JSON.stringify(started.body)).toBe(200);
  for (;;) {
    const { body } = await call<LegacyImportStatus>('GET', '/legacy-import');
    if (body.state !== 'running') return body;
    await new Promise((r) => setTimeout(r, 10));
  }
}

const packsNow = async () => (await call<AdminPack[]>('GET', '/packs')).body;
const releasesOf = async (pack: AdminPack) => (await call<AdminRelease[]>('GET', `/packs/${pack.id}/releases`)).body;

beforeEach(async () => {
  files = new Map();
  requested = [];
  online = true;
  server = await createTestServer(oldServer);
  const res = await server.app.inject({
    method: 'POST',
    url: '/api/v1/admin/setup',
    payload: { code: currentSetupCode(server.ctx.settings), username: 'owner', password: 'correct horse battery', communityName: 'Migos' },
  });
  cookie = sessionCookie(res);

  const zip = join(server.dir, 'pack.zip');
  await writeZip(zip, {
    'modrinth.index.json': JSON.stringify({ formatVersion: 1, game: 'minecraft', versionId: '1', name: 'T', files: [], dependencies: { minecraft: '1.21.1' } }),
    'overrides/config/a.json': '{}',
  });
  for (const name of ['v1.0.0', 'v1.1.0', 'v1.2.0']) files.set(`modpacks/Pack (new)-${name}.zip`, await readFile(zip));
});
afterEach(() => server.close());

describe('importing from a v4 panel', () => {
  const current = version(1765000000000, 'v1.1.0');
  const pack = () => ({
    id: '1',
    name: 'My Pack',
    status: 'dev',
    thumbnail: 'Logo (1).png-1765',
    banner: 'gone.png',
    screenshots: ['one.png', null, 'null', '../../etc/passwd'],
    mainVersion: current,
    versions: [version(1764000000000, 'v1.0.0', { visible: 'False', clean: 'True' }), current],
  });

  it('brings over packs, images, versions, the current version and usernames', async () => {
    files.set('thumbnails/Logo (1).png-1765', PNG);
    files.set('screenshots/one.png', PNG);
    server.accounts.set('steve', { id: 'a'.repeat(32), name: 'Steve' });
    const uploadId = await legacyDb([pack(), { id: '2', name: 'Empty', status: 'unreleased', index: 1, mainVersion: version(5, 'deleted') }], ['steve']);

    const preview = await call<LegacyPreview>('POST', '/legacy-import/preview', { uploadId });
    expect(preview.body).toMatchObject({
      usernames: 1,
      packs: [{ name: 'My Pack', versions: 2, currentVersion: 'v1.1.0', newVersions: 2, newBytes: 2000, newCurrentBytes: 1000, exists: false }, { name: 'Empty', versions: 0, currentVersion: null }],
    });

    const status = await runImport(uploadId, ['1', '2'], { usernames: true });
    expect(status).toMatchObject({ state: 'finished', done: 2, total: 2, ready: 2, failed: 0 });
    expect(status.warnings).toEqual(['My Pack banner: "gone.png" is not on the old server.']);
    expect(requested.some((path) => path.includes('passwd'))).toBe(false);

    const [mine, empty] = await packsNow();
    expect(mine).toMatchObject({ name: 'My Pack', status: 'dev', banner: null });
    expect(mine!.thumbnail).toMatch(/^[0-9a-f]{64}$/);
    expect(empty).toMatchObject({ name: 'Empty', status: 'unreleased' });
    expect((await call<Media[]>('GET', `/screenshots?pack=${mine!.id}`)).body).toHaveLength(1);

    const [newer, older] = await releasesOf(mine!);
    expect(newer).toMatchObject({ name: 'v1.1.0', status: 'ready', changelogHtml: '<p>v1.1.0</p>', changelogVisible: true, cleanInstall: false });
    expect(older).toMatchObject({ name: 'v1.0.0', changelogVisible: false, cleanInstall: true, createdAt: new Date(1764000000000).toISOString() });
    expect(mine!.channels.stable).toBe(newer!.id);
    expect((await call('GET', '/developers')).body).toMatchObject([{ username: 'Steve' }]);
  });

  it('keeps a version whose zip is missing, and fills it in when run again', async () => {
    files.delete('modpacks/Pack (new)-v1.0.0.zip');
    expect(await runImport(await legacyDb([pack()]), ['1'])).toMatchObject({ ready: 1, failed: 1 });
    const [mine] = await packsNow();
    expect((await releasesOf(mine!))[1]).toMatchObject({ name: 'v1.0.0', status: 'failed', changelogHtml: '<p>v1.0.0</p>' });

    files.set('modpacks/Pack (new)-v1.0.0.zip', files.get('modpacks/Pack (new)-v1.1.0.zip')!);
    const uploadId = await legacyDb([pack()]);
    expect((await call<LegacyPreview>('POST', '/legacy-import/preview', { uploadId })).body.packs).toMatchObject([
      { exists: true, versions: 2, newVersions: 1, newCurrent: 0 },
    ]);
    expect(await runImport(uploadId, ['1'])).toMatchObject({ ready: 1, skipped: 1, failed: 0 });
    expect(await packsNow()).toHaveLength(1);
    expect((await releasesOf(mine!)).map((r) => r.status)).toEqual(['ready', 'ready']);
  });

  it("doesn't change an existing pack's details or Current version", async () => {
    await runImport(await legacyDb([pack()]), ['1']);
    const [before] = await packsNow();
    const next = version(1766000000000, 'v1.2.0');
    await runImport(await legacyDb([{ ...pack(), name: 'MY PACK', status: 'released', mainVersion: next, versions: [current, next] }]), ['1']);
    expect(await packsNow()).toEqual([before]);
    expect(await releasesOf(before!)).toHaveLength(3);
  });

  it('adds the original zips to versions imported before zips were kept', async () => {
    await runImport(await legacyDb([pack()]), ['1']);
    const [mine] = await packsNow();
    expect(await readdir(join(server.dir, 'zips', mine!.slug))).toHaveLength(2);
    await rm(join(server.dir, 'zips'), { recursive: true });
    server.ctx.db.update(releases).set({ sourceZip: null }).run();

    const uploadId = await legacyDb([pack()]);
    expect((await call<LegacyPreview>('POST', '/legacy-import/preview', { uploadId })).body.packs).toMatchObject([
      { newVersions: 0, newZips: 2, newBytes: 2000, newCurrentZips: 1 },
    ]);
    expect(await runImport(uploadId, ['1'])).toMatchObject({ state: 'finished', skipped: 2, zips: 2, ready: 0 });
    expect((await releasesOf(mine!)).map((r) => [r.hasZip, r.status])).toEqual([[true, 'ready'], [true, 'ready']]);
    expect((await readdir(join(server.dir, 'zips', mine!.slug))).sort()).toEqual(['Pack (new)-v1.0.0.zip', 'Pack (new)-v1.1.0.zip']);
  });

  it('can import only the current version', async () => {
    expect(await runImport(await legacyDb([pack()]), ['1'], { currentOnly: true })).toMatchObject({ total: 1, ready: 1 });
    const [mine] = await packsNow();
    expect((await releasesOf(mine!)).map((r) => r.name)).toEqual(['v1.1.0']);
  });

  it('refuses other files, unreachable servers and signed-out callers', async () => {
    const junk = await uploadFile(server.app, cookie, 'x.db', Buffer.from('not a database'));
    expect((await call('POST', '/legacy-import/preview', { uploadId: junk })).code).toBe(400);
    const own = await uploadFile(server.app, cookie, 'mmp.db', await readFile(join(server.dir, 'mmp.db')), 8192);
    expect((await call('POST', '/legacy-import/preview', { uploadId: own })).code).toBe(400);

    const uploadId = await legacyDb([pack()]);
    online = false;
    const res = await call<{ message: string }>('POST', '/legacy-import', { uploadId, sourceUrl: OLD, packIds: ['1'] });
    expect(res).toMatchObject({ code: 400, body: { message: expect.stringContaining("Couldn't reach the old server") } });
    expect(await packsNow()).toEqual([]);
    // The upload is still there, so a corrected address works without choosing the file again.
    online = true;
    expect(await runImport(uploadId, ['1'])).toMatchObject({ state: 'finished' });

    expect((await server.app.inject({ url: '/api/v1/admin/legacy-import' })).statusCode).toBe(401);
  });
});
