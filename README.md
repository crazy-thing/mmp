# MMP: Modpack Management Panel

MMP is the self-hosted server for publishing Minecraft modpacks. You run it on your own computer or server, manage your packs in its admin panel, and your players install and update them with the **MML** launcher.

## Install

Follow **[the hosting guide](deploy/README.md)**. It goes from a brand-new computer to a running server in about 20 minutes, and only needs Docker. For HTTPS and a fixed address without touching your router, use **[the Cloudflare Tunnel guide](deploy/cloudflare-tunnel.md)**.

The image is published for amd64 and arm64 in two places, with the same tags:

- Docker Hub: [`crazything1/mmp`](https://hub.docker.com/r/crazything1/mmp)
- GitHub: [`ghcr.io/crazy-thing/mmp`](https://github.com/crazy-thing/mmp/pkgs/container/mmp)

## Features

- **Import packs straight from an export.** Upload a Modrinth `.mrpack` or a CurseForge export. MMP reads every file and its hash. Players download mods from Modrinth or CurseForge, and only your own files (configs, overrides) are stored on your server.
- **Mods that can't be downloaded elsewhere** show up as "Needs Files" on the version. Upload them once and MMP checks they're the right files.
- **More than one admin.** The owner adds admins under **Settings**; each gets a one-time link to choose their own password.
- **Stable and dev channels.** "Make Current" publishes a version to everyone. "Make Dev" publishes it only to the players on your DEV Access list, checked through their Minecraft account.
- **Major and minor releases**, each with its own title, description and changelog, shown in the launcher.
- **Resumable uploads.** Large uploads pick up where they left off after a dropped connection.
- **A join page** you can share on Discord or your website, which connects players' launchers to your server in one click.
- **Server Status** in Settings checks your public address reaches the server and that Mojang, Modrinth and CurseForge are reachable.
- **Update notices.** The panel tells you when a new MMP release is out.

## Configuration

Everything day to day (community name, CurseForge key, public URL, admin password) is set in the panel's **Settings** page. These environment variables cover the rest:

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8080` | Listen port |
| `HOST` | `0.0.0.0` | Listen address |
| `DATA_DIR` | `./data` (`/data` in Docker) | Database (`mmp.db`), stored files (`blobs/`) and temporary uploads (`tmp/`). Back up this folder |
| `SECURE_COOKIES` | `false` | Set `true` when served over HTTPS |
| `TRUST_PROXY` | `false` | Set `true` behind a reverse proxy, so rate limits see real client addresses |
| `PANEL_DIR` | `apps/panel/dist` | The built panel to serve. An empty string turns it off |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |
| `UPDATE_FEED` | MMP's GitHub releases | Where the panel checks for new releases. An empty string turns the check off |

## Building from source

Needs Node 22.12 or newer.

```sh
npm install
npm run build          # builds the panel, then the server
npm start              # http://localhost:8080, data in ./data
```

The first visit opens a setup wizard. It asks for the **setup code** the server prints in its log on first start (also saved as `data/setup-code.txt`), so nobody else can claim a freshly exposed server.

To build the Docker image yourself:

```sh
docker build -t mmp .
docker run -p 8080:8080 -v mmp-data:/data mmp
```

### Development

In two terminals:

```sh
npm run dev:server     # API on :8080, restarts on change
npm run dev:panel      # panel on :5173 with hot reload, proxies /api to :8080
```

Then open http://localhost:5173. To fill a fresh server with demo packs, finish setup in the browser and run:

```sh
npm run seed -- http://localhost:8080 <username> <password>
```

### Tests

```sh
npm test               # importer and server tests (vitest)
npm run typecheck
```

### Layout

```
apps/server         Fastify API; also serves the panel and pack files. SQLite (Drizzle), files on disk.
apps/panel          Admin panel (React, Vite, Tailwind).
packages/schema     @mmp/schema: API and pack manifest types shared with the launcher.
packages/importers  Turns a CurseForge export or Modrinth .mrpack into a manifest.
deploy/             Docker Compose files and the hosting guides.
scripts/            Development helpers.
```

## API

Everything is under `/api/v1`, and the types are in [`packages/schema/src/api.ts`](packages/schema/src/api.ts). Every response carries an `x-mm-api-version` header, so the launcher can tell whether it understands the server.

| Used by | Endpoints |
|---|---|
| Launcher | `GET /launcher/config`, `GET /packs`, `GET /packs/:slug`, `GET /packs/:slug/channels/:channel/manifest`, `GET /packs/:slug/channels/:channel/files/:sha256`, `POST /auth/challenge`, `POST /auth/verify` |
| Website | `GET /public/screenshots`, plus `GET /media/:sha256` and `GET /join` (the shareable join page) outside `/api/v1` |
| Panel | `/admin/setup`, `/admin/setup/check`, `/admin/system/health`, `/admin/system/update`, `/admin/login`, `/admin/logout`, `/admin/me`, `/admin/packs`, `/admin/releases`, `/admin/uploads`, `/admin/media`, `/admin/screenshots`, `/admin/developers`, `/admin/settings` |

Player requests send `Authorization: Bearer <token>` from `/auth/verify`. Without it, the launcher only sees released packs on the stable channel.
