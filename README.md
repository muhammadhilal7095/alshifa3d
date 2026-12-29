# AL SHIFA Dental Management System

Clinic, dental laboratory, billing, payroll, expenses and reports for a single branch, in PKR.

NestJS API and a Next.js web app. The database is PostgreSQL, or MySQL/MariaDB when `DATABASE_URL` starts with `mysql://`.

## Run it on your computer

You need Node.js 24. PostgreSQL is included for development.

```bash
npm --prefix backend install
npm --prefix frontend install
node dev.mjs fast
```

`fast` prepares the pages first, so they open at once. While changing the code, use `node dev.mjs` instead: edits show immediately, but pages open slower.

Open http://localhost:3000. The first run prints the `admin` password in the terminal, and you choose a new one when you sign in.

Then, in this order:

1. **Settings > Business**: address, phone, logo and opening hours.
2. **Settings > Services and prices**: the work you charge for.
3. **Settings > Users**: one account per person, each with a role.

## Test it

Keep a database running (`node dev.mjs`, or `npm --prefix backend run db:start`), then:

```bash
npm --prefix backend test
npm --prefix frontend run build
```

Tests create and drop only databases named `alshifa_test_*`.

## Folders

| Folder | Contents |
| --- | --- |
| `backend/src/modules` | One file per business module |
| `backend/src/common` | Sign-in, permissions, money, audit, numbering, PDFs, uploads |
| `backend/migrations` | The schema, applied in file-name order |
| `frontend/app` | Screens |
| `deploy` | Backup, restore and Nginx files |
| `documentation` | [Database rules](documentation/DATABASE.md), [API](documentation/API.md), [permissions](documentation/PERMISSIONS.md), [deployment](documentation/DEPLOYMENT.md) |
