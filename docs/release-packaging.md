# Release Packaging

Media Studio is local-first software. Public release material should help a user understand what it does, what it needs, how to run it, and how local data is handled.

## Public Docs

These docs are intended to be safe for public release after final review:

- `README.md`
- `START_HERE.md`
- `CONTRIBUTING.md`
- `SECURITY.md`
- `docs/releases/v1.1.0.md` (available on main)
- `docs/updating-and-rollback.md`
- `docs/keyboard-mouse-controls.md`
- `docs/prerequisites.md`
- `docs/getting-started-mac.md`
- `docs/getting-started-linux.md`
- `docs/getting-started-windows.md`
- `docs/runtime-and-supervision.md`
- `docs/advanced-runtime.md`
- `docs/pricing-integration.md`
- `docs/media-assistant.md`
- `docs/media-studio-preset-system.md`
- `docs/graph-studio-design.md`
- `docs/graph-studio-node-authoring.md`
- `docs/graph-studio-node-extension-architecture.md`
- `docs/graph-studio-node-library.md`
- `content/README.md`
- curated portable bundles under `content/media-presets/`, `content/prompt-recipes/`, and `content/graph-workflows/`

## Internal-Only Material

These files are local development notes, audit artifacts, or generated reports. They should not be treated as release docs or marketing material:

- `AGENTS.md`
- `docs/agents/`
- `docs/engineering/`
- `.scratch/`
- `docs/development/`
- `docs/reviews/`
- `docs/API_SECURITY_FULL_REPORT.md`
- `docs/review-remediation-plan.md`
- local screenshots such as `tmp-graph-studio.png`
- local runtime folders such as `data/`, `output/`, `outputs/`, `tmp/`, and `temp/`

The repo ignores development notes and generated artifacts by default. `.gitattributes` also excludes them from generated source archives.

## Release Checklist

Before publishing a public repository or source archive:

- Complete distribution review for the current `LICENSE` and `ADDITIONAL_TERMS.md`.
- Confirm the README license section matches `LICENSE` and `package.json`.
- Run repo hygiene checks so local secrets, databases, logs, review outputs, and generated media are not tracked.
- Confirm macOS, Linux, and Windows setup docs tell the same provider story: KIE is required for generation; Codex Local, OpenRouter, and Local OpenAI-compatible providers are optional prompt providers.
- Confirm onboarding scripts and `/setup` use the same status language: Ready, Connecting, Running, Failed, and Not set up.
- Confirm curated content under `content/` contains only portable exports and no local database state, generated output folders, credentials, or private reference media.

## 1.1.0 status — December 9, 2026

The 1.1.0 application changes, startup fix and mobile menu are merged into main. All 12 hosted checks passed after PR #89 merged at `49b147166b12164e8a5a124a87d4a5a2c1eeff52`; see the [release verification history](releases/v1.1.0.md#before-release). Root, web and lockfile package labels are 1.1.0, but no `v1.1.0` tag was present when checked on December 9. Source availability on main does not establish a separately tested packaged download.

KIE library delivery and public-default fresh/update checks are complete. Earlier local checks and their limits remain in the release notes. Native Windows user testing and physical-device checks remain separate; hosted checks do not establish broader recovery or distribution guarantees. This documentation update adds no runtime test evidence.

`package.json` points to `LICENSE`; the web package points to the root license. The README describes non-commercial source availability and links both `LICENSE` and `ADDITIONAL_TERMS.md`. Review the actual terms, required notices and third-party obligations before distribution. This consistency check does not settle the legal interpretation or approve distribution.

Build a source archive from the approved commit/tree with Git so `.gitattributes` exclusions apply. A raw filesystem ZIP can include ignored private state and dependencies. Inspect the resulting archive: include source, public guides, `LICENSE`, `ADDITIONAL_TERMS.md` and the safe `.env.example`; exclude real environment files, credentials, DBs, media outputs, local agent/design/review notes, dependency environments and generated build artifacts. Inspect every portable content export for machine paths, IDs tied to local state, credentials and private reference media. The current curated content consists of four graph JSON exports and README files; no preset/recipe ZIP collection is implied.

Keep operator evidence, proposed branch manifests and review logs outside public notes. A local archive inspection and synthetic restore rehearsal do not replace final published-artifact inspection or an actual installation backup.
