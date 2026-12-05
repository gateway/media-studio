# Safe update and rollback

Use this guide for an existing installation. The 1.1.0 candidate is not published yet: replace the revision placeholders below only with approved, available commits. Do not treat these instructions as approval to migrate or restore a populated installation.

## Before changing source or dependencies

1. Record the Studio and selected SDK commits (`git rev-parse HEAD` in each checkout), branch names and `git status --short`. Preserve local source changes separately. Stop if either checkout has unreviewed changes; do not reset, clean or overwrite them. Record the Node version and the selected SDK path privately.
2. Check resolved `MEDIA_STUDIO_DB_PATH`, `MEDIA_STUDIO_DATA_ROOT`, output/download/upload paths and any media outside the data root. Keep `.env` and provider credentials private. Relative paths depend on the installation; never infer a new empty database from a missing path.
3. Let active jobs finish or explicitly decide their disposition. Stop Studio with its owning launcher and stop any configured supervisor from restarting it. Confirm no API or worker still uses this database. Do not start a second API against it.
4. Make a complete, dated recovery copy outside the checkout: `.env` and other private configuration, the entire data root, all externally configured original/generated media directories, portable workflow/recipe/preset exports where needed, and a consistent SQLite backup. Preserve browser drafts separately by retaining original files and applying/exporting work through normal controls; browser storage is not part of a filesystem backup.
5. Keep an off-machine copy and verify it is readable. A backup on the same disk alone does not cover disk loss. Record checksums/file counts and test restoration into an explicitly disposable location before approving the update. Never test a restore over the working library.

The database helper uses SQLite’s backup API and writes a new backup file; its source connection is not opened with an enforced SQLite read-only URI. Run read-only integrity/content checks against the returned copy. A strictly read-only source extraction uses the same SQLite backup API with `mode=ro`, without starting the app or changing its configuration. From the original checkout on macOS/Linux, with its existing shared environment, pass the actual paths explicitly:

```bash
npm run db:backup -- --source "/absolute/path/to/current.db" --backup-dir "/absolute/path/to/new-backup-directory"
npm run db:migration-status -- --db "/absolute/path/to/current.db"
```

On native Windows PowerShell, use the PowerShell wrappers with the same explicit paths:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\backup_db.ps1 --source "C:\absolute\path\to\current.db" --backup-dir "D:\new-backup-directory"
powershell -ExecutionPolicy Bypass -File .\scripts\with_shared_python.ps1 .\scripts\migration_status.py --db "C:\absolute\path\to\current.db"
```

Use a new backup directory for each checkpoint: names have one-second timestamp precision. Confirm the source exists before either helper; migration status opens SQLite and must not be pointed at a missing path. Check the returned backup read-only with SQLite `PRAGMA integrity_check` and representative record counts; a nonempty file alone is insufficient. The helper backs up only SQLite, not `.env`, media or applied image-guidance files. Copy the stopped installation’s data/media/configuration as well, including `studio-image-drafts` and `studio-image-job-inputs` under the data root.

Automatic pre-migration backups cover the database only. Verification startup disables paid submission, worker polling, pricing refresh and startup recovery, but does not replace backup prerequisites. It rejects pending migrations on an established installation. Do not use clean-database or bootstrap/reset commands as an update shortcut.

## Select and verify the candidate

After the backups and release approval, fetch the approved refs and fast-forward only clean source branches. In each checkout, use the actual approved commit in place of the placeholder:

```bash
git fetch origin
git merge --ff-only APPROVED_COMMIT
git rev-parse HEAD
```

If a fast-forward is impossible, stop and resolve source ownership separately. Do not force it. The [SDK pricing dependency](pricing-integration.md#sdk-delivery-for-110) was delivered as `284136515bc98e9e0ed1ce45283e7580dac18654`, and actual public-default fresh setup and fast-forward update verification passed. This does not update a dirty, opted-out or already running installation; verify its selected checkout and loaded revision before acceptance. The launcher updates the selected SDK’s branch, not a Studio release’s matching SDK version; hold `MEDIA_STUDIO_UPDATE_KIE_API=never` in the process environment while verifying pinned revisions.

Keep existing `.env`, database and media paths. With Node.js 22.23.5, install locked web dependencies using `npm ci`. Refresh the shared Python packages using `npm run setup:shared-env` on macOS/Linux, or `node scripts/setup_python.mjs . "C:\absolute\path\to\selected-kie-api"` on Windows. The latter path must match the selected SDK in `.env`/the process environment. These steps change dependency environments; they do not back up the library. If the existing Python environment is rejected, preserve it as described in [prerequisites](prerequisites.md#python-is-managed-by-onboarding) rather than deleting it.

Inspect migration status again. An upgrade from v1.0.4 includes migrations 56 (provider connections/task overrides) and 57 (the matching built-in Storyboard v2 recipe update); the theme adds no further migration relative to current main. Older installations may have additional pending migrations. Review and approve the actual pending list against the verified backup. Build with `npm run build:web`, then start the owned installation in verification mode:

```bash
npm run start:studio -- --startup-mode verification
```

Check the printed URL, original projects/library counts and representative original media, workflows, presets, recipes, saved guidance and queue details. Confirm the API reports live submission and runner inactive. Do not submit generation or clear pending jobs during this check. Verification mode does not disable all optional external text providers; do not invoke prompt/Assistant tasks as part of an unpaid acceptance. Stop after checking. Enabling live processing/recovery is a separate deliberate action after acceptance.

## Roll back without overwriting current work

Stop the owned services and supervisor again. Preserve a second checkpoint of any post-update database, `.env` and media before rollback; restoring an older backup can lose new records and files.

For a source-only rollback with no intervening schema/data incompatibility, switch each clean checkout to its recorded previous commit (`git switch --detach PREVIOUS_COMMIT`), select the recorded SDK, reinstall dependencies for those revisions and rebuild the web app. Preserve rather than discard generated or local changes if Git refuses the switch. Keep the same data/configuration paths and first launch in verification mode only if that previous revision supports it.

If a migration ran or compatibility is uncertain, source rollback alone is insufficient. Rehearse a matched restoration of the recorded Studio/SDK revisions, environment, SQLite backup and corresponding data/media snapshot into an approved disposable location. Validate integrity, representative records and media paths there before an explicit restore decision. Do not restore just a database into newer or mismatched files. Never overwrite the only copy of the current library.

Rollback cannot undo completed provider charges or already dispatched work. A source switch does not restore deleted/changed media, browser storage or saved-state changes. Native Windows/Linux interaction and the actual installation’s off-machine restore remain acceptance gates; a synthetic local rehearsal does not prove them.
