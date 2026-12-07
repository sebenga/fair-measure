#!/usr/bin/env bash
# Restart Fair Measure local backend (:8000) and frontend (:8100).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "Stopping anything on 8000/8100…"
lsof -tiTCP:8000 -sTCP:LISTEN | xargs kill -9 2>/dev/null || true
lsof -tiTCP:8100 -sTCP:LISTEN | xargs kill -9 2>/dev/null || true
pkill -9 -f "manage.py runserver" 2>/dev/null || true
pkill -9 -f "ng serve" 2>/dev/null || true
sleep 1

echo "Starting backend…"
cd "$ROOT"
unset DATABASE_URL
unset DJANGO_SETTINGS_MODULE
nohup ./backend/.venv/bin/python manage.py runserver 127.0.0.1:8000 \
  > /tmp/fm-backend.log 2>&1 &
echo "  backend pid $!"

echo "Starting frontend…"
cd "$ROOT/frontend"
nohup npm start -- --host 0.0.0.0 --port 8100 \
  > /tmp/fm-frontend.log 2>&1 &
echo "  frontend pid $!"

echo "Waiting for ready…"
for i in $(seq 1 60); do
  BE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8000/healthz 2>/dev/null || echo 000)
  FE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8100/ 2>/dev/null || echo 000)
  if [ "$BE" = "200" ] && [ "$FE" = "200" ]; then
    echo "Ready — backend $BE, frontend $FE"
    echo "Open http://127.0.0.1:8100/"
    exit 0
  fi
  sleep 2
done

echo "Timed out. Check /tmp/fm-backend.log and /tmp/fm-frontend.log"
tail -20 /tmp/fm-backend.log || true
tail -20 /tmp/fm-frontend.log || true
exit 1
