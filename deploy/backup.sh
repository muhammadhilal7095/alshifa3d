#!/usr/bin/env bash
# Encrypted backup of the database and uploaded files. Run daily from cron.
# Needs: DATABASE_URL, STORAGE_DIR, BACKUP_DIR, BACKUP_PASSPHRASE_FILE. Optional: BACKUP_REMOTE (rclone target).
set -euo pipefail
umask 077
: "${DATABASE_URL:?}" "${STORAGE_DIR:?}" "${BACKUP_DIR:?}" "${BACKUP_PASSPHRASE_FILE:?}"
[ -s "$BACKUP_PASSPHRASE_FILE" ] || { echo "Passphrase file is empty" >&2; exit 1; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
stamp=$(date +%Y-%m-%d_%H%M%S)
mkdir -p "$BACKUP_DIR/daily" "$BACKUP_DIR/weekly" "$STORAGE_DIR"

# Database first: a file uploaded in between is then extra, never missing.
pg_dump --format=custom --no-owner --no-privileges --file="$work/database.dump" "$DATABASE_URL"
tar -C "$STORAGE_DIR" -cf "$work/files.tar" .
out="$BACKUP_DIR/daily/alshifa_$stamp.tar.enc"
tar -C "$work" -cf - database.dump files.tar | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass "file:$BACKUP_PASSPHRASE_FILE" -out "$out.part"
# Prove it can be decrypted and read before trusting it.
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$out.part" | tar -tf - >/dev/null
mv "$out.part" "$out"
[ "$(date +%u)" = 7 ] && cp "$out" "$BACKUP_DIR/weekly/"

# Keep 30 daily and 12 weekly copies.
prune() { { ls -1 "$1"/alshifa_*.tar.enc 2>/dev/null || true; } | sort -r | tail -n "+$(($2 + 1))" | while IFS= read -r f; do rm -f -- "$f"; done; }
prune "$BACKUP_DIR/daily" 30
prune "$BACKUP_DIR/weekly" 12
if [ -n "${BACKUP_REMOTE:-}" ]; then rclone copy "$BACKUP_DIR" "$BACKUP_REMOTE"; fi
echo "Backup written: $out"
