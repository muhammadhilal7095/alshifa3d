#!/usr/bin/env bash
# Restores a backup into an EMPTY database and an EMPTY folder, so it can never overwrite live data.
# Usage: DATABASE_URL=... STORAGE_DIR=... BACKUP_PASSPHRASE_FILE=... ./restore.sh alshifa_....tar.enc
set -euo pipefail
umask 077
: "${1:?Give the backup file}" "${DATABASE_URL:?}" "${STORAGE_DIR:?}" "${BACKUP_PASSPHRASE_FILE:?}"
tables=$(psql "$DATABASE_URL" -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")
[ "$tables" = 0 ] || { echo "The target database is not empty. Create a new one." >&2; exit 1; }
[ -z "$(ls -A "$STORAGE_DIR" 2>/dev/null)" ] || { echo "The target files folder is not empty." >&2; exit 1; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$1" | tar -C "$work" -xf -
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname="$DATABASE_URL" "$work/database.dump"
mkdir -p "$STORAGE_DIR" && tar -C "$STORAGE_DIR" -xf "$work/files.tar"
psql "$DATABASE_URL" -Atc "SELECT 'Restored: '||(SELECT count(*) FROM patients)||' patients, '||(SELECT count(*) FROM invoices)||' invoices, '||(SELECT count(*) FROM payments)||' payments'"
