#!/usr/bin/env bash
# Copies the whole database into one compressed file and removes old copies.
# Settings (environment): BACKUP_DIR, DB_NAME, KEEP_DAYS, MYSQL_CNF (login file), OFFSITE (an rclone remote), MYSQL_BIN
set -euo pipefail
BACKUP_DIR=${BACKUP_DIR:-/var/backups/akery}
DB_NAME=${DB_NAME:-telaccount}
KEEP_DAYS=${KEEP_DAYS:-30}
MYSQL_CNF=${MYSQL_CNF:-/etc/akery/mysql.cnf}
BIN=${MYSQL_BIN:+$MYSQL_BIN/}

umask 077
mkdir -p "$BACKUP_DIR"
file="$BACKUP_DIR/$DB_NAME-$(date +%Y%m%d-%H%M%S).sql.gz"
# A password goes in the login file, never on the command line where others can see it.
"${BIN}mysqldump" --defaults-extra-file="$MYSQL_CNF" --single-transaction --routines --triggers --hex-blob \
  --no-tablespaces --set-gtid-purged=OFF "$DB_NAME" | gzip > "$file.part"
gzip -t "$file.part"
mv "$file.part" "$file"
find "$BACKUP_DIR" -name "$DB_NAME-*.sql.gz" -mtime +"$KEEP_DAYS" -delete
echo "Saved $file ($(du -h "$file" | cut -f1))"

# A copy on the same disk does not survive losing the server.
if [ -n "${OFFSITE:-}" ]; then
  rclone copy "$file" "$OFFSITE"
  echo "Copied to $OFFSITE"
fi
