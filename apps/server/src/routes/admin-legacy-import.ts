import type { FastifyInstance } from 'fastify';
import { legacyImportBodySchema, legacyPreviewBodySchema, type LegacyImportStatus, type LegacyPreview } from '@mmp/schema';
import type { AppContext } from '../context';
import { badRequest, conflict } from '../lib/errors';
import { parse } from '../lib/validate';
import { requireAdmin } from '../services/auth';
import { readLegacyDatabase } from '../services/legacy-db';
import { LegacyImporter, findPackByName, findRelease, lacksZip, normalizeSourceUrl } from '../services/legacy-import';
import { discardUpload, getCompletedUpload, uploadPath } from '../services/uploads';

/** Brings packs over from a v4 panel: upload its database, choose what to import, then watch it run. */
export async function adminLegacyImportRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db, tmpDir } = ctx;
  const importer = new LegacyImporter(ctx, app.log);
  app.addHook('preHandler', requireAdmin(ctx));
  app.addHook('onClose', async () => {
    importer.stop();
    await importer.finished();
  });

  /** Reads an uploaded database, throwing the upload away if it turns out to be something else. */
  const read = async (uploadId: string, adminId: string) => {
    const upload = getCompletedUpload(db, uploadId, adminId);
    try {
      return readLegacyDatabase(uploadPath(tmpDir, upload.id));
    } catch (err) {
      await discardUpload(db, tmpDir, upload.id);
      throw err;
    }
  };

  app.get('/admin/legacy-import', async (): Promise<LegacyImportStatus> => importer.status);

  app.post('/admin/legacy-import/preview', async (request): Promise<LegacyPreview> => {
    const { uploadId } = parse(legacyPreviewBodySchema, request.body);
    const data = await read(uploadId, request.admin!.id);
    return {
      usernames: data.usernames.length,
      packs: data.packs.map((pack) => {
        const current = pack.versions.find((v) => v.id === pack.currentVersionId);
        const existing = findPackByName(ctx, pack.name);
        const pending = pack.versions.filter((v) => {
          const release = existing && findRelease(ctx, existing.id, v.name);
          return !release || release.status === 'failed';
        });
        const zips = pack.versions.filter((v) => {
          const release = existing && findRelease(ctx, existing.id, v.name);
          return release && lacksZip(release, v);
        });
        const pendingCurrent = pending.filter((v) => v === current);
        const zipsCurrent = zips.filter((v) => v === current);
        const size = (list: typeof pending) => list.reduce((sum, v) => sum + v.size, 0);
        return {
          id: pack.id,
          name: pack.name,
          status: pack.status,
          versions: pack.versions.length,
          currentVersion: current?.name ?? null,
          exists: !!existing,
          newVersions: pending.length,
          newBytes: size([...pending, ...zips]),
          newCurrent: pendingCurrent.length,
          newCurrentBytes: size([...pendingCurrent, ...zipsCurrent]),
          newZips: zips.length,
          newCurrentZips: zipsCurrent.length,
        };
      }),
    };
  });

  app.post('/admin/legacy-import', async (request): Promise<LegacyImportStatus> => {
    const body = parse(legacyImportBodySchema, request.body);
    if (importer.status.state === 'running') throw conflict('An import from the old panel is already running');
    const data = await read(body.uploadId, request.admin!.id);
    const packs = data.packs.filter((p) => body.packIds.includes(p.id));
    if (packs.length === 0) throw badRequest('Choose at least one modpack');

    const sourceUrl = normalizeSourceUrl(body.sourceUrl);
    try {
      await importer.checkSource(sourceUrl);
    } catch {
      throw badRequest(`Couldn't reach the old server at ${sourceUrl}. Check the address and that it is still running.`);
    }
    importer.start({
      sourceUrl,
      packs,
      currentOnly: body.currentOnly,
      usernames: body.usernames ? data.usernames : [],
      adminId: request.admin!.id,
    });
    await discardUpload(db, tmpDir, body.uploadId);
    return importer.status;
  });

  app.post('/admin/legacy-import/stop', async (): Promise<LegacyImportStatus> => {
    importer.stop();
    return importer.status;
  });
}
