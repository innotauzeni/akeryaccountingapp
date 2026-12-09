#!/usr/bin/env bash
# restore.sh <backup.sql.gz> <database>
# Loads a backup into a NEW database, so the live one cannot be overwritten by mistake.
set -euo pipefail
file=${1:?Give the backup file}
target=${2:?Give the name of a new database, for example telaccount_test}
MYSQL_CNF=${MYSQL_CNF:-/etc/akery/mysql.cnf}
BIN=${MYSQL_BIN:+$MYSQL_BIN/}
[[ "$target" =~ ^[A-Za-z0-9_]+$ ]] || { echo "Letters, numbers and _ only in the database name"; exit 1; }
mysql=("${BIN}mysql" --defaults-extra-file="$MYSQL_CNF")

gzip -t "$file"
exists=$("${mysql[@]}" -N -e "select count(*) from information_schema.schemata where schema_name = '$target'" | tr -d '\r')
[ "$exists" = "0" ] || { echo "$target already exists. Choose a new name"; exit 1; }
"${mysql[@]}" -e "create database \`$target\` character set utf8mb4"
gunzip -c "$file" | "${mysql[@]}" "$target"
echo "Restored into $target"
