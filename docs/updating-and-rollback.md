# Update Media Studio and keep your work safe

Use this guide if Media Studio is already installed. The 1.1.0 changes, startup fix and mobile menu are available on GitHub's `main` branch. You do not need to install a second copy or replace your library.

## 1. Stop Studio and make a backup

Let any running jobs finish, then press **Ctrl+C** in the window that started Studio, or run `npm run stop:studio` from its folder. If you configured automatic background startup, stop that too. Do not continue while another copy is using the same library.

Before updating, save a dated backup outside the Studio folder of:

- Your `.env` file and any other private settings files. These may be hidden and can contain API keys; do not share them.
- Your entire `data` folder, including the database, media, saved image edits and inputs kept for submitted jobs.
- Any database or media folders you configured elsewhere. Keep those locations unchanged during the update.

Keep a second copy on another drive or backup service and check that you can read it. Copy the database only after Studio has stopped. Browser-only drafts are not included in a folder backup: keep their original files and save or export work you need through Studio before stopping it.

Studio also makes a database backup before applying required database updates. That backup does **not** include your media or settings and does not replace your own backup.

## 2. Download the update

Open PowerShell on Windows, or Terminal on macOS/Linux, in your existing `media-studio` folder. For example, on Windows:

```powershell
Set-Location E:\MediaStudio\media-studio
```

Check your copy before changing it:

```sh
git status --short
git branch --show-current
git rev-parse HEAD
```

Save the last command's result with your backup; it identifies the version you are updating from. Also record the supporting KIE library folder, its branch, changes and version by running the same three commands in that folder. Use the library selected in your `.env` (`MEDIA_STUDIO_KIE_API_REPO_PATH`); if you configured `KIE_ROOT` in your terminal, that takes precedence. A standard installation keeps `kie-api` beside `media-studio`. If you are unsure which library is selected, check before updating it. Return to the Studio folder afterward.

If either copy lists changes, or uses a branch other than `main`, stop and get help preserving that work. Do not use reset, clean or delete commands to make the update proceed.

For an unchanged copy on `main`, run:

```sh
git pull --ff-only origin main
npm ci
```

Run the commands one at a time. If either fails, keep the error and resolve it before starting Studio. The Git command refuses to overwrite a branch that cannot be updated safely; do not force it.

Keep your existing Node installation. Node 22.23.5 is the verified release version; existing Node 24 installations should not be downgraded without a diagnosed problem. Native Windows testing with Node 24 remains pending. See [prerequisites](prerequisites.md) if a required tool is missing.

## 3. Refresh the supporting Python packages

Run this from the Studio folder after `npm ci`. Startup alone does not always refresh an existing Python environment.

On macOS/Linux:

```sh
npm run setup:shared-env
```

On Windows, supply the existing KIE library folder recorded above. This example uses the standard folder beside Studio; change it if your installation uses another location:

```powershell
node scripts/setup_python.mjs . "E:\MediaStudio\kie-api"
```

If setup rejects an existing Python environment, stop and follow its preservation instructions and the [Python setup guidance](prerequisites.md#python-is-managed-by-onboarding). Do not delete the environment, settings or media to get past the error.

## 4. Start Studio normally

Normal startup uses your saved processing settings. Review unfinished jobs before restarting: live processing can resume work and incur provider charges. For a non-generating inspection, see the optional check below.

```sh
npm run start:studio
```

The launcher prepares the updated app, refreshes required packages when needed and opens your browser. This may take a few minutes. Normal startup builds the production app; it does **not** run developer static-analysis checks. Later launches reuse the prepared build when it is still current.

If an update to the supporting KIE library is available, startup can offer to install it. Accept the update for the latest model and pricing support. Studio keeps the selected library checkout and will not automatically overwrite its tracked local changes. If you previously disabled library updates or use a different branch, check that separately; updating Studio alone does not guarantee the library was updated. See [KIE library update details](pricing-integration.md#sdk-delivery-for-110).

For an existing library that needs database changes, normal startup checks for them, creates a database backup and then lets the app apply the updates. You do not need to run database update commands yourself. If backup or startup fails, keep the error and stop; do not delete the database or create an empty replacement.

Wait for **Media Studio is ready**, then use the address printed in the window. It may choose a different port if the usual one is busy. Keep the window open while using Studio.

## 5. Check your existing work

Before creating anything new:

- Confirm your projects, library, presets and workflows are present.
- Open a few older images or videos and any saved image edits you rely on.
- Check **Settings → Connections**, pricing and the Jobs page.
- Stop and reopen Studio once to confirm it starts again with the same data.

If the library looks empty, stop and check that Studio is using the original database and media locations. Do not generate new work into an unexpected empty library.

## If you need to go back

Stop Studio first and make another backup of the current settings and data. Keep both the before-update and after-update copies; restoring an older backup can lose work created since it was made.

Use the saved Studio version and the matching KIE library version when planning a rollback. Changing the app code alone may not be safe if the database changed. Get help checking compatibility and test any restoration in a separate disposable folder before replacing a working installation. Never overwrite your only copy of the library.

A rollback cannot undo provider charges, restore browser-only drafts or recover files absent from your backup. Keep database, settings, media and saved image-edit files together.

## Optional: inspect without running queued media jobs

For an established installation, this command opens Studio with media submission, queue processing and startup recovery disabled:

```sh
npm run start:studio -- --startup-mode verification
```

This mode refuses to start if the existing database needs updates; it does not apply them. Use normal startup for automatic database updates after backing up and reviewing unfinished jobs. Verification mode is not a guarantee that every external service is disabled: do not invoke optional prompt or Assistant providers during an unpaid check.

Stop this inspection session before starting Studio normally. See [advanced runtime options](advanced-runtime.md) for installation and processing settings, or the [Windows](getting-started-windows.md), [macOS](getting-started-mac.md) and [Linux](getting-started-linux.md) guides for setup help.
