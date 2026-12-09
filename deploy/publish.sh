#!/usr/bin/env bash
# Run on your own computer (Git Bash): builds the app and sends it to the server.
# deploy/publish.sh you@your-server        (stop the local backend first: it holds the jar open)
set -euo pipefail
server=${1:?Give the server, for example admin@accounts.example.co.zw}
cd "$(dirname "$0")/.."
(cd backend && ./mvnw -q -B -DskipTests clean package)
(cd frontend && npx ng build)
ssh "$server" 'rm -rf /tmp/akery && mkdir -p /tmp/akery/web'
scp backend/target/accounting-0.0.1-SNAPSHOT.jar "$server:/tmp/akery/accounting.jar"
scp -r frontend/dist/*/browser/. "$server:/tmp/akery/web/"
# The database changes itself at start, so a backup is taken first.
ssh -t "$server" 'sudo /opt/akery/bin/backup.sh \
  && sudo cp /tmp/akery/accounting.jar /opt/akery/accounting.jar \
  && sudo rm -rf /opt/akery/web && sudo cp -r /tmp/akery/web /opt/akery/web && sudo chmod -R a+rX /opt/akery/web \
  && sudo systemctl restart akery && sleep 20 && curl -fsS http://127.0.0.1:8095/actuator/health'
