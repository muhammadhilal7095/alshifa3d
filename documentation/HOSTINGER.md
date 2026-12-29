# Hostinger with its own MySQL database

One Node.js website on Hostinger runs everything: the screens and the API. The records are in the MySQL database of the same hosting account. For a server of your own, see [DEPLOYMENT.md](DEPLOYMENT.md).

Never write a password or a database link in the code or on GitHub. They belong only in Hostinger's **Environment variables**.

## 1. Website settings

| Setting | Value |
| --- | --- |
| Root directory | `./` (the top folder, not `backend`) |
| Framework | Other |
| Build command | `npm run build` |
| Entry file, or start command | `server.js`, or `npm start` |
| Node version | 24.x, or 22.x |

| Environment variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | `mysql://USER:PASSWORD@127.0.0.1:3306/DATABASE`, with the names from **Databases** in Hostinger |
| `APP_ORIGIN` | the address people open, for example `https://example.com` (www is accepted too) |

No other variable is needed. Use a database that holds nothing else.

## 2. Records from your computer

1. Start the system on the computer and run `node backend/mysql-file.mjs`. It writes `alshifa-mysql-DATE.sql` to your Downloads. Keep that file private.
2. In Hostinger open phpMyAdmin, choose the database, then **Import**, choose the file and press **Import**.
3. Open the website and sign in with the same user name and password as on the computer.

The file only adds records to an empty database. If the website has already made its first user there, it stops with "Duplicate entry STOP" and changes nothing. Then create a new database in Hostinger, import the file into that one, and only afterwards put its name, user and password in `DATABASE_URL` and deploy. From then on enter new work only online: the two databases do not follow each other.

To begin with nothing instead, add the variable `ADMIN_PASSWORD` (at least 10 characters) and deploy. Sign in as `admin` with it and choose a new password.

## If something is wrong

| What you see | Reason |
| --- | --- |
| "Almost ready" | The database is empty: do step 2, or add `ADMIN_PASSWORD` |
| "The system could not start", with a reason | Correct the variable it names, then deploy again |
| "The screens are missing" | The root directory is still `backend`: use the settings in step 1 |
| An empty 503 page | The program did not run at all: check the root directory and entry file, then the runtime log |
| "Request origin not allowed" | `APP_ORIGIN` is not the address people open |

Uploaded files are kept in `alshifa-files` in the account's home folder, outside the program, so a new deployment should not delete them. Set `STORAGE_DIR` to keep them elsewhere. Upload one file and deploy again to be sure. Back up both the database (phpMyAdmin, **Export**) and this folder.

MySQL 8.0.23, MariaDB 10.6 or newer is needed. A PostgreSQL link works as well.
