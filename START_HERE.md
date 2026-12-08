# Start Here

This is the fastest way to get `media-studio` running for the first time. Existing users should follow [safe update and rollback](docs/updating-and-rollback.md) before changing an installation.

Media Studio is a local Next.js + FastAPI app that sits on top of the shared Python `kie-api` layer. It gives you your own image and video generation dashboard instead of another subscription-hosted tool website, and it uses Kie AI for pay-as-you-go generation.

The shortest way to think about it:
- local dashboard
- shared Python generation backend
- your own prompts, presets, queue, and outputs
- pay-as-you-go model usage through Kie AI

## Choose your workspace

- **Studio:** image and video generation, presets, revisions and your local media library.
- **Graph Studio (experimental):** reusable visual workflows across image, video, audio and prompt processing.
- **Media Assistant (experimental):** help preparing and revising work inside Graph Studio, with separate confirmation for applying changes and starting generation.

See the [product overview](README.md) and [documentation map](docs/README.md) for current guides and the distinction between implemented behavior and design proposals.

## What you need

- `git`
- Node.js with `node` and `npm`. Version 22.23.5 is the verified release runtime. Keep an existing Node 24 installation while its compatibility is checked rather than automatically downgrading.
- a `KIE_API_KEY` for live generation through Kie AI

Video thumbnail and playback derivative support is installed through the shared `kie-api` Python environment. You do not need a separate FFmpeg install for normal setup.

Onboarding downloads an isolated Python 3.11 runtime and creates one shared
environment for both Python packages. Your system Python is unchanged.

If this machine still needs Git or Node.js:

- [docs/prerequisites.md](docs/prerequisites.md)

Kie AI, pronounced "key AI," is the external model marketplace and provider used by Media Studio. The models do not run on your machine. The app runs locally, but live image and video jobs are sent to Kie AI.

Kie AI uses a credit-based pay-as-you-go system. As of April 3, 2026, Kie AI pages describe entry-level credit purchases starting at $5, and some current model pages cite 1,000 credits for $5. Each model has its own credit usage, so different image and video jobs cost different amounts.

Get a Kie AI key here:

- [kie.ai](https://kie.ai?ref=e7565cf24a7fad4586341a87eaf21e42)

## Fastest setup

Clone the repo, run one setup script, add your KIE key, and you can start generating right away.

macOS:

```bash
git clone https://github.com/gateway/media-studio.git
cd media-studio
./scripts/onboard_mac.sh
```

Windows:

```powershell
git clone https://github.com/gateway/media-studio.git
cd media-studio
powershell -ExecutionPolicy Bypass -File .\scripts\onboard_windows.ps1
```

Linux:

```bash
git clone https://github.com/gateway/media-studio.git
cd media-studio
./scripts/onboard_linux.sh
```

Those scripts will:

- reuse an existing sibling `../kie-api` or `../kie-ai/kie_codex_bootstrap` checkout when present
- clone the required `gateway/kie-api` repo if no supported sibling checkout exists
- create the shared Python virtualenv
- install API and web dependencies
- create `.env`
- generate a unique local control token for the dashboard and API
- create a clean local database
- prompt for `KIE_API_KEY`
- check whether Codex Local is ready
- optionally set Codex Local as the default local AI provider for prompt enhancement and Prompt Recipe drafting

If you skip the KIE key during setup, Media Studio still installs cleanly, but live generation stays off until you add it.

## First step to use the models

The first real step is to get and add a valid `KIE_API_KEY`.

Without that key, the app can install and open, but it will stay in offline-safe mode and will not submit live image or video jobs.

## After setup

For a normal Mac user, the easiest way to reopen the app later is:

- double-click the `Media Studio.app` Desktop icon offered during onboarding (existing users: `npm run desktop:install:mac`)
- or double-click `Start Media Studio.command` in the checkout
- double-click `Stop Media Studio.command` when you want to stop it

That Mac launcher starts the API and web app together in one Terminal window in production mode, waits for Studio to be ready, and opens your browser directly to `/studio`.

For Windows or Linux, the equivalent normal launch path is:

```bash
npm run start:studio
```

Stop it later with:

```bash
npm run stop:studio
```

Normal Mac, Windows and Linux startup builds the production app when needed without running developer static-analysis checks. Those checks remain part of development and release verification.

Those commands use the same shared launcher as the platform scripts. On startup it checks whether the selected `kie-api` checkout is behind its tracked branch, offers to fast-forward it when safe, checks database migration status, creates a database backup before pending migrations, refreshes shared Python dependencies and the production web build if needed, starts the API and web app together, waits for readiness, and opens Studio.

If you ever close that launcher window by mistake or the local app feels stuck, the easiest reset is:

- double-click `Stop Media Studio.command`
- double-click `Start Media Studio.command`

The launcher also tries to auto-clean stale local Media Studio processes if only part of the app is still running.

If you prefer Terminal but still want the same production-style local run, use:

```bash
./scripts/run_studio_mac.sh
```

Equivalent explicit platform scripts are:

```bash
./scripts/run_studio_linux.sh
./scripts/stop_studio_linux.sh
```

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\run_studio.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\stop_studio.ps1
```

## Contributor Hot-Reload Mode

Normal users should use the platform launcher or `npm run start:studio`. Use hot-reload mode only when you are editing the code and intentionally want the development server:

```bash
npm run dev
```

That path can show dev-only UI such as the Next.js badge or overlay.

Then open the URL printed by the launcher. On a default free-port launch, those routes are:

- `http://127.0.0.1:3000/studio`
- `http://127.0.0.1:3000/settings`
- `http://127.0.0.1:3000/pricing`

If port `3000` is already in use, the launcher automatically picks another web port and prints the actual Studio URL for that launch.

## What to look at first

- `/setup`
  Opens Settings → Connections for provider readiness and setup. Settings → General owns queue and startup recovery controls.
- `/studio`
  Main generation interface.
- `/pricing`
  Shows the current pricing catalog and how request totals are estimated.
- `/jobs`
  Shows queue state, outputs, and saved estimate snapshots for submitted batches.

## Optional extras

- `OPENROUTER_API_KEY`
  For hosted prompt enhancement. Optional, and you can add it later in `Settings → Connections`.
- `MEDIA_LOCAL_OPENAI_BASE_URL`
  For a local OpenAI-compatible endpoint if you choose to switch later in `Settings → Connections`.
- `MEDIA_LOCAL_OPENAI_API_KEY`
  Only if that local endpoint requires auth.
- `MEDIA_STUDIO_ADMIN_USERNAME` and `MEDIA_STUDIO_ADMIN_PASSWORD`
  Add these if you want browser auth instead of localhost-only access.
- `MEDIA_STUDIO_ALLOW_PRIVATE_NETWORK_ACCESS=true`
  Optional shortcut for private LAN / TailScale access without browser auth.
- `MEDIA_STUDIO_API_PORT` and `MEDIA_STUDIO_WEB_PORT`
  Optional if you want Studio to run on a different local port pair.

Terminal launchers also accept direct overrides, for example:

```bash
npm run start:studio -- --api-port 8010 --web-port 3010
```

If the default ports are already busy, the shared launcher automatically picks the next open local ports for that launch.

## If you want more detail

- [README.md](README.md)
- [docs/getting-started-mac.md](docs/getting-started-mac.md)
- [docs/getting-started-windows.md](docs/getting-started-windows.md)
- [docs/getting-started-linux.md](docs/getting-started-linux.md)
- [docs/runtime-and-supervision.md](docs/runtime-and-supervision.md)
