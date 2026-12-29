# Deployment

For a Linux server with Docker, Nginx and a domain name. Use separate servers and passwords for staging and production.

## Install

1. Copy `.env.example` to `.env` and fill it in. Use only letters and digits in the database password.
2. `docker compose up -d --build`. The database schema is applied on every start.
3. `docker compose logs api` shows the first admin password if you did not set one.
4. Install `deploy/nginx.conf`, then add HTTPS with Certbot. Sign-in does not work over plain HTTP in production.
5. Sign in, change the password and create a user for each person.

To update: back up, get the new code, and run `docker compose up -d --build`.

## Backups

`deploy/backup.sh` writes one encrypted file holding the database and all uploads. It keeps 30 daily and 12 weekly copies. The server needs the PostgreSQL 18 client tools.

Put these in `/etc/alshifa-backup.env`, readable by root only:

```bash
export DATABASE_URL=postgres://alshifa:PASSWORD@127.0.0.1:5432/alshifa
export STORAGE_DIR=/var/lib/docker/volumes/PROJECT_files/_data   # see: docker volume ls
export BACKUP_DIR=/var/backups/alshifa
export BACKUP_PASSPHRASE_FILE=/root/alshifa-backup.pass
export BACKUP_REMOTE=remote:alshifa   # an rclone target on another machine
```

Then in root's crontab:

```cron
0 2 * * * bash -c '. /etc/alshifa-backup.env && /opt/alshifa/deploy/backup.sh' >> /var/log/alshifa-backup.log 2>&1
```

**Keep a copy of the passphrase away from the server.** Without it, no backup can be opened.

## Restore

Practise this every few months.

1. Create an empty database and an empty folder. The script refuses to write over existing data.
2. Point `DATABASE_URL` and `STORAGE_DIR` at them.
3. `deploy/restore.sh /var/backups/alshifa/daily/alshifa_DATE.tar.enc`
4. Check the counts it prints, open a few invoices and attachments, then point the app at the restored copy.

## Monitoring

Have an uptime service check `https://YOUR-DOMAIN/api/v1/health`. It answers 200 only when the database is reachable.
