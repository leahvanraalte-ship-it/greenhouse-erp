# Restoring the app from a backup

**Print this page and keep it near the server.** You won't want to be hunting
for it on the day you need it.

Most of the time you don't need this page: restore from inside the app on the
**Backups** tab (**Restore…** next to a copy). Use this page when the app
**won't open at all**, or when you're setting it up on a new machine.

---

## What a restore does

It puts **all** the app's data (orders, lots, spray records, people and
passwords) back to how it was when the copy was made. Anything entered after
that is gone from the app.

Before it changes anything it saves a **safety copy** of the current data
(a file named `...-before-restore.dump`). Restored the wrong copy? Restore the
safety copy and you're back where you started.

The restore is all-or-nothing: if anything goes wrong part way, nothing changes.

---

## Before you start

1. **Find the copy you want.** Copies are in the backups folder (the
   `BACKUP_DIR` line in the `.env` file; usually a `backups` folder next to the
   app, or a OneDrive folder). They're named by date, for example
   `erp-2026-12-15.dump`. Pick the newest one from before things went wrong.
2. **Make sure the file is in the app's backups folder.** If it's somewhere else
   (OneDrive, a USB stick), copy it into that folder first.
3. **Ask everyone to stop using the app** for a few minutes.

---

## Steps

You type the commands below in a terminal, in the app's folder:

- **Codespaces:** the terminal at the bottom of the page (it's already in the app's folder).
- **Windows PC:** open **PowerShell**, then type `cd` and the app's folder, e.g. `cd C:\greenhouse-erp`.
- **Synology:** ask IT, or use **Container Manager > Container > greenhouse-erp-app-1 > Terminal** and skip the `docker compose exec app` part of each command.

### 1. Make sure the app is running

```
docker compose up -d
```

### 2. See the list of copies

```
docker compose exec app npm run restore
```

It lists the copies, newest first.

### 3. Restore the one you picked

Put its name after the `--`:

```
docker compose exec app npm run restore -- erp-2026-12-15.dump
```

It takes about a minute. The last lines say one of these:

- **`Restore OK from ...`** — done. It also says the name of the safety copy and
  how many orders, lots and plants are now in the app. Go to step 4.
- **`Restore FAILED: Nothing was changed ...`** — the app's data is exactly as it
  was. Read the reason, then see the table below.

### 4. Check it

Open the app (you may need to sign in again). Look at the Orders and Lots tabs.
If it looks right, tell everyone they can carry on. If not, **don't enter
anything new**; get help.

---

## If something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| `this copy can't be read (it may be damaged)` | The file is broken or incomplete. | Pick the copy from the day before. |
| `isn't in the backups folder` | The name is wrong, or the file is somewhere else. | Run step 2 again and copy the name exactly. Move the file into the backups folder if needed. |
| `service "app" is not running` | The app isn't started. | Run `docker compose up -d`, wait 30 seconds, try again. |
| The `app` won't start at all | The app itself is broken, not the data. | Use the emergency restore below. |

### Emergency restore (when the app itself won't start)

This uses the database directly. Replace the file name with yours:

```
docker compose stop app
docker compose exec -T db sh -c "psql -U erp -d erp -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'"
docker compose exec -T db pg_restore -U erp -d erp --no-owner < backups/erp-2026-12-15.dump
docker compose start app
```

(If `BACKUP_DIR` in `.env` isn't `./backups`, use that folder instead of
`backups/` in the third line.) This one does **not** make a safety copy first,
so only use it when the normal steps can't run.

---

## Setting up on a new machine (e.g. moving to the Synology)

1. Install the app with [INSTALL-SYNOLOGY.md](INSTALL-SYNOLOGY.md) or
   [INSTALL-WINDOWS-PC.md](INSTALL-WINDOWS-PC.md), but **skip loading the spreadsheets**.
2. Copy your newest backup file into the new machine's backups folder.
3. Follow the steps above. Everything comes across, including people and passwords.

---

## Practise once

On a quiet afternoon, open the **Backups** tab, press **Back up now**, then
**Test** on the new copy. Testing never changes anything, and it proves the
copies really work. Do a test about once a month.
