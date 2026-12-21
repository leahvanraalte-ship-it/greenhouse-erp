# Greenhouse ERP

The plugs and greenhouse operations app. It replaces the double entry into
*Liner Sales 2027* and *Plug Program Master Records* with one system where
every lot is entered once, linked to the orders it's grown for, and closed
when it leaves the floor.

## What's in here

| Folder | What it is |
| --- | --- |
| `db/migrations/` | The database design, in plain SQL. Each file runs once, in order. |
| `server/` | The app server (TypeScript). |
| `scripts/import/` | One-time import of the current spreadsheets. |
| `scripts/backup.sh` | Nightly database copy, kept 30 days. The **Backups** tab checks it's working. |
| `docker-compose.yml` | Runs the database, the app and the backups together. |

## Running it on the company server

To try it on one Windows PC first: [docs/INSTALL-WINDOWS-PC.md](docs/INSTALL-WINDOWS-PC.md).

Step-by-step for the Synology: [docs/INSTALL-SYNOLOGY.md](docs/INSTALL-SYNOLOGY.md). In short:

1. Install Docker.
2. Copy `.env.example` to `.env` and set a strong `DB_PASSWORD`. Point
   `BACKUP_DIR` at a folder that syncs to SharePoint or OneDrive.
3. `docker compose up -d`
4. Open `http://<server>:3000`.

## Backups

Every night the `backup` container saves a full copy of the database into
`BACKUP_DIR` (kept 30 days). The app's **Backups** tab shows a health check,
and has **Back up now**, **Test** (loads a copy into a throw-away database and
counts what's inside, changing nothing) and **Restore** (makes a safety copy
first; all-or-nothing). Test the newest copy about once a month.

If the app won't open, restore from the command line instead:
[docs/RESTORE.md](docs/RESTORE.md). Print that page and keep it by the server.

## Moving it later

Everything runs from `docker-compose.yml` and one PostgreSQL database, so
moving to a cloud host is: restore the latest backup there and start the same
containers.

## Importing the spreadsheets

```
npm run migrate
npm run import -- "<folder with the spreadsheets>"
```

Columns are found by header text, so moved columns still import. The import
never changes the spreadsheets.

The old spray log goes in separately, and can be run again safely (rows
already in the app are skipped):

```
npm run import-spray -- "<folder>/CURRENT Spray Record Keeping.xlsx"
```

Plant growing info (ideal pH and EC ranges) can be filled from the testing
records. It only fills blanks, so anything typed in the app is never
overwritten, and it lists names it couldn't match:

```
npm run import-growing -- "<folder>/pH and EC testing records.xlsx"
```

The Plant list (each plant's prop type, category and #/ by size) comes in with
the first import. To bring in later changes from the Plant List Reference sheet,
put the Liner Sales file in the import folder. Without `--save` it only shows
what would change. Anything changed in the app is kept:

```
npm run plant-list
npm run plant-list -- --save
```

## Sign-in and permissions

Everyone signs in with their own username and password (made in the app, not
Microsoft 365). The first time the app opens it asks for the Administrator's
password. After that, the **Users** tab has:

- **People**: add someone, set their role, give a temporary password, switch an account off.
- **Permissions**: what each role (Administrator, Owner, Grower, Sales, Staff) can see or change.
- **Sign-in history**: who signed in, and failed attempts.

Locked out (or nobody has a password yet)? From the app's folder run
`docker compose exec app npm run set-password -- leah` (or `npm run set-password -- leah`
without Docker). It prints a temporary password to sign in with.

The list of permission items lives in `server/src/permissions.ts`. Any new
screen, action or data that may need a permission gets an item there and a
decision from Leah before it ships. A change route that isn't on that list is
refused by the server, so nothing slips through.
