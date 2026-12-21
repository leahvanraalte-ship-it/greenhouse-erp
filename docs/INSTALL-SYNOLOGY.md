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

This copies your current orders, Millgrove needs and lots into the app. Your
spreadsheets are only read, never changed.

1. In File Station, make a folder `docker/greenhouse-erp/import`.
2. Upload these files into it (names must match exactly):
   - `Master lists v2.xlsx`
   - `Liner Sales 2027.xlsm`
   - `2026-27 Plug Program Master Records .xlsm`
   - `Lead Time Database.xlsm` (optional: your lead time history for start-by
     dates; re-running the import updates it and keeps records you left out)
3. In Container Manager, open **Container**, select the one whose name ends in
   `app`, click **Action > Open terminal** (or **Details > Terminal > Create**),
   and choose **bash**.
4. Type this line and press Enter:

   ```
   npm run import -- /import
   ```

5. It prints how many plants, orders and lots it loaded. Refresh the app in
   your browser.

After the first time, the import won't overwrite the app. While Master Records is still
being filled in, copy the newer Master Records file into the import folder and run

```
npm run import -- /import --new-lots
```

It adds only the Prop Data rows that aren't in the app yet and leaves everything else
alone. To wipe the app and start over from the spreadsheets (this loses anything entered
in the app), add `--replace` instead.

## 6. Off-site backups

The app writes one database copy per day into `docker/greenhouse-erp/backups`
and keeps 30 days. To get a copy out of the building:

- **Cloud Sync** (Synology package): sync the `backups` folder one-way to
  OneDrive or SharePoint, or
- **Hyper Backup**: include `docker/greenhouse-erp` in your existing backup job.

Once one of those is set up, add `BACKUP_OFFSITE=yes` to `.env` and rebuild, so
the app's **Backups** tab stops warning that the copies are only on this machine.
Then open the **Backups** tab, press **Back up now**, and **Test** the new copy.
How to restore: [RESTORE.md](RESTORE.md).

## 7. Keep it safe (do this before real data goes in)

1. **Never forward port 3000 (or any port) to the app from the router.** The app should only be
   reachable inside the office, or from outside through IT's VPN.
2. **Use https.** In DSM, open **Control Panel > Login Portal > Advanced > Reverse Proxy**, add a rule
   from `https://<synology name>:3443` to `http://localhost:3000`, and give it the Synology's
   certificate (**Control Panel > Security > Certificate**). Then everyone opens the https address.
   Without it, passwords cross the office Wi-Fi unscrambled. The app notices https by itself and
   locks its sign-in cookie to it.
3. **DB_PASSWORD** in `.env` must be a long, new password, never `change-me`.
4. **Set the Administrator password right away** after the first start: until someone does, whoever
   opens the app first is asked to set it.
5. Keep DSM and Container Manager up to date, and rebuild the app now and then
   (**Updating the app later** below) so its libraries get their fixes.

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
