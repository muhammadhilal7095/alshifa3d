# Hostinger with its own MySQL database

One Node.js website on Hostinger runs everything: the screens and the API. The records are in the MySQL database of the same hosting account. For a server of your own, see [DEPLOYMENT.md](DEPLOYMENT.md).

Never write a password or a database link in the code or on GitHub. They belong only in Hostinger's **Environment variables**.

## 1. Website settings

| Setting | Value |
| --- | --- |
| Root directory | `./` (the top folder). `backend` works too |
| Framework | Other |
| Build command | `npm run build` |
| Entry file, or start command | `server.js`. Never leave it empty |
| Node version | 24.x, or 22.x |

| Environment variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | `mysql://USER:PASSWORD@127.0.0.1:3306/DATABASE`, with the names from **Databases** in Hostinger |
| `APP_ORIGIN` | the address people open, for example `https://example.com` (www is accepted too) |

No other variable is needed. Use a database that holds nothing else.

The screens are already built, in `backend/screens/built`, because the host may be unable to build them. After a change in `frontend`, run `node screens.mjs` on the computer and commit the result with the change. A test fails when this was forgotten.

## 2. Records from your computer

1. Start the system on the computer and run `node backend/mysql-file.mjs`. It writes `alshifa-mysql-DATE.sql` to your Downloads. Keep that file private.
2. In Hostinger open phpMyAdmin, choose the database, then **Import**, choose the file and press **Import**.
3. Open the website and sign in with the same user name and password as on the computer.

The file only adds records to an empty database. If the website has already made its first user there, it stops with "Duplicate entry STOP" and changes nothing. Then create a new database in Hostinger, import the file into that one, and only afterwards put its name, user and password in `DATABASE_URL` and deploy. From then on enter new work only online: the two databases do not follow each other.

To begin with nothing instead, add the variable `ADMIN_PASSWORD` (at least 10 characters) and deploy. Sign in as `admin` with it and choose a new password.

## 3. Backups

The program writes all records to one file every day, in `alshifa-files/backups` in the account's home folder. It keeps the last 30 days and one file for each of 12 months. These copies help after a mistake, but they are lost together with the hosting account. So every week open **Settings, Backup**, press **Download backup** and keep the file on your own computer. Uploaded pictures have their own button. Only the Super Admin can do this, and a reminder appears when nothing was downloaded for 7 days.

To bring a backup back:

1. In Hostinger create a new, empty database. The old one stays as it is.
2. In phpMyAdmin open the new database, choose **Import**, choose the `alshifa-DATE.sql.gz` file and press **Import**. If it says "Duplicate entry STOP", that database is not empty and nothing in it was changed.
3. Put the new database's name, user and password in `DATABASE_URL` and deploy again.
4. If pictures are missing, unpack the zip of files into `alshifa-files`.

## If something is wrong

| What you see | Reason |
| --- | --- |
| "Almost ready" | The database is empty: do step 2, or add `ADMIN_PASSWORD` |
| "The system could not start", with a reason | Correct the variable it names, then deploy again |
| "The screens are missing" | The folder `backend/screens/built` was not uploaded: run `node screens.mjs`, commit and push |
| Hostinger's own "503 Service Unavailable" page | The program did not run at all: check the settings in step 1, deploy again, then read the build log and the runtime log |
| "Request origin not allowed" | `APP_ORIGIN` is not the address people open |

Uploaded files are kept in `alshifa-files` in the account's home folder, outside the program, so a new deployment should not delete them. Set `STORAGE_DIR` to keep them elsewhere. Upload one file and deploy again to be sure. See step 3 for backups.

MySQL 8.0.23, MariaDB 10.6 or newer is needed. A PostgreSQL link works as well.
