# Hostinger with a Neon database

Three parts: the database on Neon, and two Node.js websites on Hostinger, both from this GitHub repository. For a server of your own, see [DEPLOYMENT.md](DEPLOYMENT.md).

Never write a password or a database link in the code or on GitHub. They belong only in Hostinger's **Environment variables**.

## 1. Database (Neon)

1. Create a project at neon.tech. Choose the region nearest to you.
2. Press **Connect** and copy the connection string. It starts with `postgresql://`.

## 2. The system (first website)

Use a subdomain, for example `api.example.com`.

| Setting | Value |
| --- | --- |
| Root directory | `backend` |
| Build command | `npm run build` |
| Start command, or entry file | `npm start`, or `dist/src/main.js` |
| Node version | 24.x, or 22.x |

| Environment variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | the link copied from Neon |
| `APP_ORIGIN` | the address of the second website, for example `https://clinic.example.com` |
| `ADMIN_PASSWORD` | a first password of at least 10 characters; you change it when you first sign in |

Deploy, then open `https://api.example.com/api/v1/health`. The tables and the `admin` user are created on the first start.

## 3. The screens (second website)

Use the address people will open, for example `clinic.example.com`.

| Setting | Value |
| --- | --- |
| Root directory | `frontend` |
| Framework | Next.js |
| Build command | `npm run build` |
| Start command | `npm start` |

| Environment variable | Value |
| --- | --- |
| `API_URL` | the address of the first website, for example `https://api.example.com` |

`API_URL` is fixed when the pages are built, so deploy again after changing it.

## If something is wrong

| What you see | Reason |
| --- | --- |
| `DATABASE_URL must be set in production` in the log | The variable is missing on the first website |
| "Request origin not allowed" | `APP_ORIGIN` is not exactly the address people open |
| The login page opens but signing in always fails | `API_URL` is wrong, or it was changed without a new deployment |

Uploaded files are kept in `alshifa-files` in the account's home folder, outside the program, so a new deployment should not delete them. Set `STORAGE_DIR` to keep them elsewhere. Upload one file and deploy again to be sure. Back up both the database and this folder.
