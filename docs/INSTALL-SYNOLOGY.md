# Installing on the Synology (DS923+)

These steps put the app on the company Synology using **Container Manager**.
They take about 20 minutes the first time. Nothing here touches other files
on the Synology.

## 1. Make a folder for the app

1. Open **File Station**.
2. In the `docker` shared folder (Container Manager creates it), make a
   folder called `greenhouse-erp`.
3. Inside it, make a folder called `backups`.

## 2. Put the app's files there

1. On GitHub, open the `greenhouse-erp` repository, click **Code > Download ZIP**.
2. Unzip it on your computer.
3. Upload everything inside the unzipped folder into
   `docker/greenhouse-erp` with File Station (so `docker-compose.yml` sits
   directly in `docker/greenhouse-erp`).

## 3. Set the password

1. In `docker/greenhouse-erp`, copy `.env.example` and name the copy `.env`.
2. Open `.env` in File Station's text editor (or edit on your computer and
   upload it) and set:

   ```
   DB_PASSWORD=<a long password nobody else uses>
   APP_PORT=3000
   BACKUP_DIR=./backups
   ```

   Keep this password somewhere safe, like your password manager.

## 4. Start it

1. Open **Container Manager > Project > Create**.
2. Project name: `greenhouse-erp`.
3. Path: `docker/greenhouse-erp`.
4. Source: **Use existing docker-compose.yml**.
5. Click through to **Done**. The first start builds the app, which takes a
   few minutes.
6. When the project shows **Running**, open `http://<synology address>:3000`
   from a computer in the office.

## 5. Load the spreadsheets (first time only)

Ask Claude for the one-line command for this step when you get here. It reads
the spreadsheets and fills the database.

## 6. Off-site backups

The app writes one database copy per day into `docker/greenhouse-erp/backups`
and keeps 30 days. To get a copy out of the building:

- **Cloud Sync** (Synology package): sync the `backups` folder one-way to
  OneDrive or SharePoint, or
- **Hyper Backup**: include `docker/greenhouse-erp` in your existing backup job.

## Updating the app later

1. Download the new ZIP from GitHub and upload it over the old files
   (keep your `.env` and the `backups` folder).
2. **Container Manager > Project > greenhouse-erp > Action > Build**, then
   **Start**. Your data stays: it lives in the database, not in these files.

## Good to know

- Until sign-in is added, keep the app inside the office network. Don't
  forward port 3000 on the router.
- For use from home, Synology's **VPN Server** package is the safe way in.
- The DS923+ ships with 4 GB of memory. That's plenty for this app.
