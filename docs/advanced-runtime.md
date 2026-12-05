# Advanced Runtime And Operations

This doc is for the operator side of Media Studio: launch commands, alternate ports, development mode, private LAN / TailScale access, backups, and background supervision.

If you just want to install and start generating, use:

- [START_HERE.md](../START_HERE.md)
- [getting-started-mac.md](./getting-started-mac.md)
- [getting-started-windows.md](./getting-started-windows.md)
- [getting-started-linux.md](./getting-started-linux.md)

For an existing installation, complete [safe update and rollback](updating-and-rollback.md) first. A launcher-created database backup does not cover media, environment files or an off-machine recovery copy.

## Normal Launch

From the repo root:

```bash
npm run start:studio
```

That starts:

- the FastAPI control API
- the Next.js web app

Then it checks migration safety, refreshes shared Python dependencies and the production web build if needed, writes logs under `data/runtime/`, waits for Studio to become ready, and opens the browser to:

- `http://127.0.0.1:3000/studio`

Friendlier macOS launchers call the same production-style path:

- `Start Media Studio.command`
- `Stop Media Studio.command`

Explicit platform scripts are available when you do not want to use npm aliases:

- macOS: `./scripts/run_studio_mac.sh` and `./scripts/stop_studio_mac.sh`
- Windows: `powershell -ExecutionPolicy Bypass -File .\scripts\run_studio.ps1` and `powershell -ExecutionPolicy Bypass -File .\scripts\stop_studio.ps1`
- Linux: `./scripts/run_studio_linux.sh` and `./scripts/stop_studio_linux.sh`

Stop from any platform with:

```bash
npm run stop:studio
```

In production mode the shared launcher also checks whether the selected `kie-api` checkout is behind its tracked branch, offers a fast-forward update when the checkout is clean, checks migration status, and creates a local database backup before pending migrations.

## Alternate Ports

If `3000` or `8000` is already in use by another app, the normal launchers automatically choose the next open API and web ports for that launch and wire the web app to the selected API port. To force a specific pair, pass explicit ports:

```bash
npm run start:studio -- --api-port 8010 --web-port 3010
```

If you want the same override through the macOS opener:

```bash
./scripts/open_studio_mac.sh --api-port 8010 --web-port 3010
```

Stop the same pair with:

```bash
npm run stop:studio -- --api-port 8010 --web-port 3010
```

The startup scripts derive the matching web-to-API base URL automatically, so you do not need to hand-edit multiple environment variables just to move to a different local port pair.

## Contributor Hot-Reload Mode

Normal users should use `npm run start:studio` or the platform launcher. Use hot-reload mode only when you are actively working on the code:

```bash
npm run dev
```

Then open:

- `http://127.0.0.1:3000/studio`

This runs the API and web app together with hot reload.

## Private LAN / TailScale Access

If you want to open Studio from another device on your private LAN or TailScale network, add this to `.env`:

```env
MEDIA_STUDIO_ALLOW_PRIVATE_NETWORK_ACCESS=true
```

With private network access enabled, Studio automatically allows active LAN/TailScale IPv4 addresses as Next.js development origins. If a custom proxy or adapter is not detected, add the browser-visible host explicitly:

```env
MEDIA_STUDIO_ALLOWED_DEV_ORIGINS=100.64.x.y
```

Then restart Studio:

```bash
npm run stop:studio
npm run start:studio
```

For an alternate port pair:

```bash
npm run stop:studio -- --api-port 8010 --web-port 3010
npm run start:studio -- --api-port 8010 --web-port 3010
```

If you are using development mode instead of the normal production-style launcher, also set:

```env
MEDIA_STUDIO_WEB_HOST=0.0.0.0
```

If you prefer browser auth instead of the private-network shortcut, use:

```env
MEDIA_STUDIO_ADMIN_USERNAME=your_user
MEDIA_STUDIO_ADMIN_PASSWORD=your_password
```

## Local Backups And Database Safety

Back up the current database:

```bash
./scripts/backup_db.sh
```

Check migration status:

```bash
npm run db:migration-status
```

Create a clean schema-only database:

```bash
./scripts/create_clean_db.sh --output ./data/backups/media-studio-clean.sqlite --overwrite
```

Important:

- `data/` is persistent local app state
- do not commit it
- do not use blanket cleanup commands that can remove it

If you need to sync the repo safely without wiping local runtime data:

```bash
./scripts/safe_sync_repo.sh main
```

## Background Supervision

If you want Media Studio to run under a real process supervisor instead of a Terminal window, use:

- `pm2`
- `launchd`
- `systemd`
- `supervisord`

Detailed supervision examples live here:

- [runtime-and-supervision.md](./runtime-and-supervision.md)

That doc covers:

- `pm2`
- `launchd`
- `systemd`
- `supervisord`
- health checks
- restart behavior
- deployment-style supervision guidance

## Health Check

The main API health endpoint is:

```bash
curl http://127.0.0.1:8000/health
```

It reports queue and runner state in addition to simple process liveness.

## Best Use

Use this doc when you need to:

- change ports
- expose Studio to a private LAN or TailScale network
- run in developer mode
- back up or inspect local DB state
- supervise Media Studio like a longer-running service
