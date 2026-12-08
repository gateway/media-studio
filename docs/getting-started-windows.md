# Install Media Studio on Windows

Media Studio runs on your PC and opens in your web browser. You do not need a separate Linux installation.

Already using Studio? Follow the [update and backup guide](updating-and-rollback.md) first. Keep your existing settings and media.

## 1. Check what you already have

Open **PowerShell** from the Start menu and run:

```powershell
git --version
node --version
npm --version
```

If these show version numbers, do not reinstall them just for setup. Node 22.23.5 is the version verified for this release. If you already use Node 24, keep it; its Windows compatibility is still being verified. Do not downgrade your computer's Node installation without diagnosing an actual problem.

If a command is missing, install [Git for Windows](https://git-scm.com/downloads/win) or [Node.js](https://nodejs.org/en/download), as needed, then reopen PowerShell. For a new Node installation, use the verified [22.23.5 version](https://nodejs.org/dist/v22.23.5/).

You do not need to install Python or FFmpeg separately. Setup handles its required tools without replacing your system Python.

## 2. Choose a folder and download Studio

Choose where you want to keep Studio and its media. This example uses `E:\MediaStudio`; change that path if you prefer another drive or folder.

```powershell
New-Item -ItemType Directory -Force E:\MediaStudio
Set-Location E:\MediaStudio
git clone https://github.com/gateway/media-studio.git
Set-Location media-studio
```

If the `media-studio` folder already exists, do not delete it or clone over it. Use the [update guide](updating-and-rollback.md).

## 3. Run setup

From the `media-studio` folder, run:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\onboard_windows.ps1
```

This permission applies to this command only; you do not need to change your computer's permanent PowerShell settings.

Setup downloads the required software, prepares your local library, and asks for your KIE API key. It also creates or reuses the supporting KIE library beside Studio. Keep both folders.

Get your key from [Kie AI](https://kie.ai?ref=e7565cf24a7fad4586341a87eaf21e42). Enter it directly into the setup prompt, not into an AI chat or a screenshot. Kie AI charges for generated media.

You can skip the key. Without it, you can open Studio but cannot generate media. To add it later, stop Studio, rerun the setup command above, and enter your key when asked. Setup saves the key and enables generation; reopen Studio afterward. **Settings → Connections** shows the connection status. Other AI-provider choices during setup are optional; skip them if you only want to create images and videos.

If setup reports an error, keep the error message and fix that step before continuing. You can rerun the same setup command without deleting your settings or library.

## 4. Open Studio

If setup has not already opened Studio, run this from its folder:

```powershell
npm run start:studio
```

The first launch prepares the app for use. This can take a few minutes. You may see build progress in PowerShell; wait until it says **Media Studio is ready**. Your browser should open automatically. Otherwise, open the Studio address printed in the window.

Normal startup builds the app when needed; it does not run developer static-analysis checks. Later launches reuse the prepared app unless it needs rebuilding after an update. Startup also checks for required database updates and backs up the database before applying them. Keep your own media and settings backups too.

The usual address is `http://127.0.0.1:3000/studio`. If another app uses that port, Studio chooses another and prints the correct address. Leave the PowerShell window open while using Studio.

## 5. Stop and reopen Studio

Press **Ctrl+C** in the window that started Studio. Alternatively, open PowerShell in the Studio folder and run:

```powershell
npm run stop:studio
```

To reopen it later, return to the same folder and run `npm run start:studio` again. Your saved settings and media stay in place.

## If something goes wrong

- **The browser does not open:** use the address printed after “Media Studio is ready”.
- **Generation is unavailable:** check your KIE connection in **Settings → Connections**. If you skipped the key, stop Studio and rerun setup to add it as described above.
- **Startup fails:** keep the error message. Do not delete your database, media or settings to retry. Diagnostic logs are in `data\runtime` inside Studio; remove any secrets before sharing logs.
- **An older copy reports “Required analyzer failed”:** update to the startup-build fix using the [update guide](updating-and-rollback.md), then retry normal startup. Do not alter analysis rules or baselines.

For backups and updates, see [Keeping your data safe](updating-and-rollback.md). For optional AI features, start with **Settings → Connections**, then **Settings → AI Models**.
