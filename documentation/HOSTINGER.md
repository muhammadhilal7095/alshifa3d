# Hostinger with a Neon database

One Node.js website on Hostinger runs everything: the screens and the API. The database is on Neon. For a server of your own, see [DEPLOYMENT.md](DEPLOYMENT.md).

Never write a password or a database link in the code or on GitHub. They belong only in Hostinger's **Environment variables**.

## 1. Database (Neon)

1. Create a project at neon.tech. Choose the region nearest to you.
2. Press **Connect** and copy the connection string. It starts with `postgresql://`. A MySQL database does not work.

## 2. Website (Hostinger)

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
| `DATABASE_URL` | the link copied from Neon |
| `APP_ORIGIN` | the address people open, for example `https://example.com` (www is accepted too) |
| `ADMIN_PASSWORD` | a first password of at least 10 characters; you change it when you first sign in |

Deploy and open the address. The tables and the `admin` user are created on the first start.

## 3. Move the records from your computer

1. Start the system on the computer.
2. Paste the Neon link into `neon-link.txt` in the project folder. Git ignores this file.
3. Run `node backend/copy-data.mjs`.

It copies everything in one step, compares every table, and refuses if the online database already has records. People then sign in online with the same passwords as on the computer. Delete `neon-link.txt` afterwards, and from then on enter new work only online: the two databases do not follow each other.

## If something is wrong

| What you see | Reason |
| --- | --- |
| "The system could not start", with a reason | Correct the variable it names, then deploy again |
| An empty 503 page | The program did not run at all: check the root directory and entry file, then the runtime log |
| "Request origin not allowed" | `APP_ORIGIN` is not the address people open |

Uploaded files are kept in `alshifa-files` in the account's home folder, outside the program, so a new deployment should not delete them. Set `STORAGE_DIR` to keep them elsewhere. Upload one file and deploy again to be sure. Back up both the database and this folder.
