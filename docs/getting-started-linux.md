# Getting Started On Linux

Updating an existing installation? Follow [safe update and rollback](updating-and-rollback.md) first; keep your database, environment and media backups together. The verified release runtime is Node.js 22.23.5.

This is the normal local install path for Linux desktops and workstations.

## Requirements

- `git`
- Node.js 22.23.5 with `npm`
- a funded Kie AI account for live generation
- a `KIE_API_KEY`

## Install

```bash
git clone https://github.com/gateway/media-studio.git
cd media-studio
./scripts/onboard_linux.sh
```

The onboarding script will:

- reuse or clone the sibling KIE API repo
- download private Python 3.11 and create or reuse its shared virtualenv
- install the API and web dependencies
- create `.env`
- create the local database
- prompt for your KIE API key
- report Codex Local availability on this machine
- optionally set Codex Local as the default local AI provider for prompt enhancement and Prompt Recipe drafting
- leave OpenRouter and local OpenAI-compatible endpoints for later setup in `Settings → Connections`, then choose task models in `Settings → AI Models`

Python does not need to be installed beforehand. Both Python packages use
`kie-api/.venv`, backed by `kie-api/.media-studio-runtime`, without changing
system Python or shell profiles. Setup verifies imports and the model list.
See [Python setup and existing environments](prerequisites.md#python-is-managed-by-onboarding).

## Start And Stop

Start Studio:

```bash
./scripts/run_studio_linux.sh
```

Stop Studio:

```bash
./scripts/stop_studio_linux.sh
```

The start command runs the API and web app together in one terminal, checks the selected `kie-api` checkout against its tracked branch, offers a fast-forward update when safe, checks migration safety, creates a database backup before pending migrations, refreshes shared Python dependencies and the production web build if needed, writes logs under `data/runtime/`, waits for readiness, and opens Studio.

Alternate ports:

```bash
./scripts/run_studio_linux.sh --api-port 8010 --web-port 3010
```

If the default ports are busy, Studio automatically chooses the next open API and web ports for that launch. Passing explicit ports keeps startup strict: if one of those ports is busy, startup stops and asks you to choose another pair.

Contributor hot-reload mode:

```bash
npm run dev
```

Use hot-reload mode only when editing the code. Normal users should use `./scripts/run_studio_linux.sh` or `npm run start:studio`.
