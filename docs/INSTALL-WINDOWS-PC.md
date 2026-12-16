# Run the app on a Windows 11 PC (for trying it out)

This runs the whole app on one PC. Only that PC can use it, and only while it's
on. When you move to the Synology later, your data comes with you (see the last
section).

## 1. Install Docker Desktop (once)

1. Download **Docker Desktop for Windows – AMD64** from docker.com and run it.
   Leave the default options ticked (it uses "WSL 2"). It needs admin rights.
2. Restart the PC if it asks.
3. Open Docker Desktop. Accept the terms. You can skip signing in.
4. Wait until the bottom-left corner says **Engine running**.
5. In Docker Desktop **Settings > General**, keep **Start Docker Desktop when
   you sign in to your computer** ticked, so the app starts by itself each
   morning.

## 2. Get the app files

1. On GitHub, open the greenhouse-erp repository, click the green **Code**
   button, then **Download ZIP**.
2. Unzip it to `C:\greenhouse-erp` so you have, for example,
   `C:\greenhouse-erp\docker-compose.yml`. Unzip programs sometimes add an
   extra folder level; move the files up if they're inside
   `greenhouse-erp-main`.

## 3. Create the settings file

1. Open **Notepad** and paste this, choosing your own password (letters and
   numbers only):

   ```
   DB_PASSWORD=pick-a-password-here
   APP_PORT=3000
   BACKUP_DIR=C:/Users/YOUR-NAME/OneDrive/ERP backups
   ```

2. Change the `BACKUP_DIR` line to a folder in your OneDrive (a work OneDrive
   folder is often called `OneDrive - Company Name`; use forward
   slashes `/`). Make the folder first in File Explorer. The nightly database
   copies go there, so they leave the PC.
3. **File > Save As**, go to `C:\greenhouse-erp`, set **Save as type** to
   **All files**, and name it `.env` (with the dot, nothing after it).

## 4. Start the app

1. Open `C:\greenhouse-erp` in File Explorer, click in the address bar, type
   `cmd` and press Enter. A black command window opens in that folder.
2. Type this and press Enter:

   ```
   docker compose up -d --build
   ```

   The first time takes 5–10 minutes. It's done when you get the prompt back
   and the lines say **Started** or **Running**.
3. Open **http://localhost:3000** in your browser. The first time, it asks you
   to set the Administrator's password (Leah's). Then go to **Users** to give
   everyone else a temporary password; they pick their own the first time
   they sign in.

## 5. Load the spreadsheets (first time only)

1. Copy these files into `C:\greenhouse-erp\import` (names must match
   exactly):
   - `Master lists v2.xlsx`
   - `Liner Sales 2027.xlsm`
   - `2026-27 Plug Program Master Records .xlsm`
   - `Lead Time Database.xlsm` (optional: your lead time history for start-by
     dates; re-running the import updates it and keeps records you left out)
2. In the command window, type:

   ```
   docker compose exec app npm run import -- /import
   ```

3. It prints how many plants, orders and lots it loaded. Refresh the browser.

After the first time, the import won't overwrite the app. While Master Records is still
being filled in, copy the newer Master Records file into the import folder and run

```
docker compose exec app npm run import -- /import --new-lots
```

It adds only the Prop Data rows that aren't in the app yet and leaves everything else
alone. To wipe the app and start over from the spreadsheets (this loses anything entered
in the app), add `--replace` instead.

## Updating to a new version

1. Download the new ZIP and unzip it over `C:\greenhouse-erp`, replacing files.
   Your `.env`, `import` and data are kept.
2. In the command window in that folder:

   ```
   docker compose up -d --build
   ```

## Stopping and starting

- Stop: `docker compose stop`. Start again: `docker compose start`.
- **Never** run `docker compose down -v`. The `-v` deletes the database.
- If the page won't load, check Docker Desktop is open and says Engine running.

## Moving to the Synology later

Install on the Synology with [INSTALL-SYNOLOGY.md](INSTALL-SYNOLOGY.md), but
skip loading the spreadsheets. Instead, copy your newest backup file
(`erp-YYYY-MM-DD.dump`) from the OneDrive backups folder into the Synology's
`backups` folder and follow [RESTORE.md](RESTORE.md). Everything you entered on
the PC moves across.
