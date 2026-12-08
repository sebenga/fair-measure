#!/usr/bin/env bash
# Restart Fair Measure local backend (:8000) and frontend (:8100).
# Frontend uses ng serve with polling so the browser live-reloads after file changes.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "Stopping anything on 8000/8100…"
lsof -tiTCP:8000 -sTCP:LISTEN | xargs kill -9 2>/dev/null || true
lsof -tiTCP:8100 -sTCP:LISTEN | xargs kill -9 2>/dev/null || true
pkill -9 -f "manage.py runserver" 2>/dev/null || true
pkill -9 -f "ng serve" 2>/dev/null || true
pkill -9 -f "npm start -- --host" 2>/dev/null || true
sleep 1

# Detach with a new session so Cursor/shell aborts do not kill the servers (macOS-safe).
export FM_ROOT="$ROOT"
python3 - <<'PY'
import os, subprocess

root = os.environ["FM_ROOT"]
be_py = os.path.join(root, "backend", ".venv", "bin", "python")
fe = os.path.join(root, "frontend")

env = os.environ.copy()
env.pop("DATABASE_URL", None)
env.pop("DJANGO_SETTINGS_MODULE", None)

with open("/tmp/fm-backend.log", "wb", buffering=0) as log:
    subprocess.Popen(
        [be_py, "manage.py", "runserver", "127.0.0.1:8000"],
        cwd=root,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=log,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
print("  backend started")

with open("/tmp/fm-frontend.log", "wb", buffering=0) as log:
    subprocess.Popen(
        ["npm", "start", "--", "--host", "0.0.0.0", "--port", "8100"],
        cwd=fe,
        stdin=subprocess.DEVNULL,
        stdout=log,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
print("  frontend started (live reload + poll 2s)")
PY

echo "Waiting for ready…"
for i in $(seq 1 75); do
  BE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8000/healthz 2>/dev/null || echo 000)
  FE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8100/ 2>/dev/null || echo 000)
  if [ "$BE" = "200" ] && [ "$FE" = "200" ]; then
    if grep -qE "Local:|Application bundle generation complete" /tmp/fm-frontend.log 2>/dev/null; then
      echo "Ready — backend $BE, frontend $FE"
      echo "Open http://127.0.0.1:8100/  (browser refreshes itself after code changes)"
      exit 0
    fi
  fi
  sleep 2
done

echo "Timed out. Check /tmp/fm-backend.log and /tmp/fm-frontend.log"
tail -20 /tmp/fm-backend.log || true
tail -20 /tmp/fm-frontend.log || true
exit 1
