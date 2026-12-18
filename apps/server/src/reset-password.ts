/**
 * Resets a panel admin's password from the command line, for when nobody can sign in.
 *
 *   npm run reset-password -w @mmp/server [-- <username>]     (development)
 *   docker exec -it mmp node apps/server/dist/reset-password.js [<username>]
 *
 * The new password is typed at a hidden prompt, never passed as an argument (which would land in
 * shell history). Signs that account out everywhere. Safe to run while the server is up.
 */
import { join } from 'node:path';
import { stdin, stdout } from 'node:process';
import { eq } from 'drizzle-orm';
import { loadConfig } from './config';
import { openDatabase } from './db';
import { adminSessions, adminUsers } from './db/schema';
import { hashPassword } from './lib/passwords';

const MIN_LENGTH = 10;
const MAX_LENGTH = 200;

/** Reads one line without echoing it. */
function promptHidden(question: string): Promise<string> {
  if (!stdin.isTTY) throw new Error('Run this in an interactive terminal (with docker exec, add -it).');
  return new Promise((resolve, reject) => {
    stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const done = (err?: Error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stdout.write('\n');
      if (err) reject(err);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return done();
        if (ch === '\u0003') return done(new Error('Cancelled.'));
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function main() {
  const config = loadConfig();
  const { db, close } = openDatabase(join(config.dataDir, 'mmp.db'));
  try {
    const users = db.select({ id: adminUsers.id, username: adminUsers.username }).from(adminUsers).all();
    if (users.length === 0) {
      console.log('There are no admin accounts yet. Start the server and use the setup code it prints.');
      return 1;
    }

    const wanted = process.argv[2];
    const user = wanted
      ? users.find((u) => u.username.toLowerCase() === wanted.toLowerCase())
      : users.length === 1
        ? users[0]
        : undefined;
    if (!user) {
      console.log(wanted ? `No admin named "${wanted}".` : 'Several admins exist; name the one to reset.');
      console.log(`Admins: ${users.map((u) => u.username).join(', ')}`);
      return 1;
    }

    console.log(`Resetting the password for ${user.username} (data: ${config.dataDir})`);
    const password = await promptHidden(`New password (at least ${MIN_LENGTH} characters): `);
    if (password.length < MIN_LENGTH || password.length > MAX_LENGTH) {
      console.log(`The password must be ${MIN_LENGTH}-${MAX_LENGTH} characters. Nothing was changed.`);
      return 1;
    }
    if ((await promptHidden('Type it again: ')) !== password) {
      console.log("The passwords didn't match. Nothing was changed.");
      return 1;
    }

    const passwordHash = await hashPassword(password);
    db.transaction((tx) => {
      tx.update(adminUsers)
        .set({ passwordHash })
        .where(eq(adminUsers.id, user.id))
        .run();
      tx.delete(adminSessions).where(eq(adminSessions.userId, user.id)).run();
    });
    console.log(`Done. ${user.username} can sign in with the new password; other sign-ins were ended.`);
    return 0;
  } finally {
    close();
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
