import type { FastifyInstance } from 'fastify';
import {
  adminInviteBodySchema,
  inviteAcceptBodySchema,
  inviteCheckBodySchema,
  type AdminInviteLink,
  type AdminList,
  type AdminUser,
  type InviteInfo,
} from '@mmp/schema';
import { and, asc, eq, gt, ne, sql } from 'drizzle-orm';
import type { AppContext } from '../context';
import type { Db } from '../db';
import { adminInvites, adminUsers, uploads } from '../db/schema';
import { badRequest, conflict, notFound } from '../lib/errors';
import { newId, newToken, nowIso } from '../lib/ids';
import { hashPassword } from '../lib/passwords';
import { parse } from '../lib/validate';
import { createAdminSession, hashToken, requireAdmin, requireOwner, setSessionCookie } from '../services/auth';
import { discardUpload } from '../services/uploads';

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * More people for the panel. The owner makes a one-time link for a username, and whoever opens it
 * chooses the password, so the owner never knows it.
 */
export async function adminAdminRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db, tmpDir } = ctx;

  const usernameTaken = (tx: Pick<Db, 'select'>, username: string) =>
    !!tx.select({ id: adminUsers.id }).from(adminUsers).where(eq(sql`lower(${adminUsers.username})`, username.toLowerCase())).get();

  // ---------- owner only ----------

  await app.register(async (owner) => {
    owner.addHook('preHandler', requireAdmin(ctx));
    owner.addHook('preHandler', requireOwner);

    owner.get('/admin/admins', async (): Promise<AdminList> => ({
      admins: db
        .select({ id: adminUsers.id, username: adminUsers.username, role: adminUsers.role, createdAt: adminUsers.createdAt })
        .from(adminUsers)
        .orderBy(asc(adminUsers.createdAt))
        .all(),
      invites: db
        .select({ id: adminInvites.id, username: adminInvites.username, expiresAt: adminInvites.expiresAt })
        .from(adminInvites)
        .orderBy(asc(adminInvites.createdAt))
        .all(),
    }));

    const freshLink = () => {
      const token = newToken();
      return { token, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + INVITE_TTL_MS).toISOString() };
    };

    owner.post('/admin/admins/invites', async (request): Promise<AdminInviteLink> => {
      const { username } = parse(adminInviteBodySchema, request.body);
      if (usernameTaken(db, username)) throw conflict(`"${username}" already has an account`);
      if (db.select().from(adminInvites).where(eq(sql`lower(${adminInvites.username})`, username.toLowerCase())).get()) {
        throw conflict(`"${username}" is already invited. Make a new link for them instead.`);
      }
      const { token, ...link } = freshLink();
      const id = newId();
      db.insert(adminInvites).values({ id, username, ...link, createdAt: nowIso() }).run();
      return { id, username, expiresAt: link.expiresAt, token };
    });

    /** Links are only stored as hashes, so a lost one is replaced. The old link stops working. */
    owner.post<{ Params: { id: string } }>('/admin/admins/invites/:id/renew', async (request): Promise<AdminInviteLink> => {
      const invite = db.select().from(adminInvites).where(eq(adminInvites.id, request.params.id)).get();
      if (!invite) throw notFound('Invite');
      const { token, ...link } = freshLink();
      db.update(adminInvites).set(link).where(eq(adminInvites.id, invite.id)).run();
      return { id: invite.id, username: invite.username, expiresAt: link.expiresAt, token };
    });

    owner.delete<{ Params: { id: string } }>('/admin/admins/invites/:id', async (request) => {
      db.delete(adminInvites).where(eq(adminInvites.id, request.params.id)).run();
      return { ok: true };
    });

    /** Removes the account and signs it out everywhere. What they published stays. */
    owner.delete<{ Params: { id: string } }>('/admin/admins/:id', async (request) => {
      const user = db.select().from(adminUsers).where(eq(adminUsers.id, request.params.id)).get();
      if (!user) throw notFound('Admin');
      if (user.role === 'owner') throw conflict("The owner's account can't be removed");
      // Uploads marked -1 belong to a running import, which cleans up after itself.
      const unused = db.select({ id: uploads.id }).from(uploads).where(and(eq(uploads.userId, user.id), ne(uploads.received, -1))).all();
      db.delete(adminUsers).where(eq(adminUsers.id, user.id)).run();
      for (const { id } of unused) await discardUpload(db, tmpDir, id);
      return { ok: true };
    });
  });

  // ---------- whoever has the link ----------

  const limit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  const findInvite = (tx: Pick<Db, 'select'>, token: string) => {
    const invite = tx
      .select()
      .from(adminInvites)
      .where(and(eq(adminInvites.tokenHash, hashToken(token)), gt(adminInvites.expiresAt, nowIso())))
      .get();
    if (!invite) throw badRequest('This invite link has expired or was already used. Ask the owner for a new one.');
    return invite;
  };

  app.post('/admin/invite/check', limit, async (request): Promise<InviteInfo> => {
    const invite = findInvite(db, parse(inviteCheckBodySchema, request.body).token);
    return { username: invite.username, communityName: ctx.settings.get('communityName') };
  });

  app.post('/admin/invite/accept', limit, async (request, reply): Promise<AdminUser> => {
    const body = parse(inviteAcceptBodySchema, request.body);
    findInvite(db, body.token);
    const passwordHash = await hashPassword(body.password);
    const user = db.transaction((tx) => {
      // Looked up again, since the link could have been used or withdrawn while hashing.
      const invite = findInvite(tx, body.token);
      if (usernameTaken(tx, invite.username)) throw conflict(`"${invite.username}" already has an account`);
      const created = { id: newId(), username: invite.username, role: 'admin' as const };
      tx.insert(adminUsers).values({ ...created, passwordHash, createdAt: nowIso() }).run();
      tx.delete(adminInvites).where(eq(adminInvites.id, invite.id)).run();
      return created;
    });
    const session = createAdminSession(db, user.id);
    setSessionCookie(ctx, reply, session.token, session.expires);
    return user;
  });
}
