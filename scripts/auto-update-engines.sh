#!/usr/bin/env bash
set -euo pipefail

# Rollback-safe auto-updater for Gyra's AG-UI, CopilotKit, and browser-use engines.
# Usage: auto-update-engines.sh [browser-use|copilotkit|all] [--scheduled]

TARGET="${1:-all}"
SCHEDULED="${2:-}"
ROOT="/var/opt/projects/gyra"
STATE_FILE="$ROOT/.gyra-engines.json"
LOCK_FILE="/tmp/gyra-engines-update.lock"
VENV_PIP="$ROOT/.venv-browser-use/bin/pip"
VENV_PY="$ROOT/.venv-browser-use/bin/python"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "Another engine update is already in progress."
  exit 0
fi

# Ensure state file exists
if [ ! -f "$STATE_FILE" ]; then
  cat << 'JSON' > "$STATE_FILE"
{
  "autoUpdateEnabled": true,
  "schedule": "daily 04:00",
  "lastRunAt": null,
  "lastStatus": "idle",
  "logs": []
}
JSON
fi

# If invoked from systemd timer, respect autoUpdateEnabled toggle
if [ "$SCHEDULED" = "--scheduled" ]; then
  ENABLED=$(python3 -c "import json; d=json.load(open('$STATE_FILE')); print('1' if d.get('autoUpdateEnabled', True) else '0')" 2>/dev/null || echo "1")
  if [ "$ENABLED" != "1" ]; then
    echo "Scheduled auto-update skipped (disabled in .gyra-engines.json)."
    exit 0
  fi
fi

LOG_LINES=()
log_entry() {
  local msg="[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $1"
  echo "$msg"
  LOG_LINES+=("$msg")
}

OVERALL_STATUS="success"

# Never inherit NODE_ENV=production from gyra.service so npm never prunes devDependencies (typescript, tailwindcss)
unset NODE_ENV

update_browser_use() {
  log_entry "Checking Gyra Cloud Browser runtime..."
  if [ ! -x "$VENV_PIP" ]; then
    log_entry "ERROR: Cloud browser environment not found."
    OVERALL_STATUS="error"
    return
  fi

  local prev_ver
  prev_ver=$("$VENV_PY" -c "import importlib.metadata; print(importlib.metadata.version('browser-use'))" 2>/dev/null || echo "")
  log_entry "Current cloud-browser runtime: ${prev_ver:-unknown}"

  if "$VENV_PIP" install --upgrade --quiet browser-use; then
    local new_ver
    new_ver=$("$VENV_PY" -c "import browser_use, importlib.metadata; print(importlib.metadata.version('browser-use'))" 2>/dev/null || echo "")
    if [ -n "$new_ver" ]; then
      systemctl restart gyra-browser-use.service || true
      sleep 2
      if curl -fsS http://127.0.0.1:3015/health >/dev/null 2>&1; then
        log_entry "OK: cloud-browser updated (${prev_ver} -> ${new_ver}) and health verified."
        return
      fi
    fi
    log_entry "WARN: cloud-browser smoke test failed; rolling back to ${prev_ver}..."
    if [ -n "$prev_ver" ]; then
      "$VENV_PIP" install --quiet "browser-use==${prev_ver}" || true
      systemctl restart gyra-browser-use.service || true
    fi
    OVERALL_STATUS="rolled_back"
  else
    log_entry "ERROR: upgrade failed for cloud-browser."
    OVERALL_STATUS="error"
  fi
}

update_copilotkit() {
  log_entry "Checking Gyra UI & streaming runtime packages..."
  cd "$ROOT"
  cp package.json /tmp/gyra-pkg.bak
  cp package-lock.json /tmp/gyra-lock.bak 2>/dev/null || true

  if npm install --include=dev --no-audit --no-fund @ag-ui/core@latest @copilotkit/react-core@latest @copilotkit/runtime@latest; then
    if cmp -s package.json /tmp/gyra-pkg.bak && cmp -s package-lock.json /tmp/gyra-lock.bak; then
      log_entry "OK: ui-runtime packages already at latest version; skipping rebuild."
      rm -f /tmp/gyra-pkg.bak /tmp/gyra-lock.bak
      return
    fi
    log_entry "Installed updated runtime packages. Backing up .next and running memory-bounded webpack build..."
    rm -rf /tmp/gyra-next.bak
    if [ -d .next ]; then
      cp -a .next /tmp/gyra-next.bak || true
    fi
    if NODE_OPTIONS="--max-old-space-size=1520" npx tsc --noEmit && NEXT_TELEMETRY_DISABLED=1 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1520" ./node_modules/.bin/next build --webpack; then
      systemctl restart gyra.service || true
      sleep 3
      if curl -fsS http://127.0.0.1:3001/coding >/dev/null 2>&1; then
        log_entry "OK: ui-runtime upgraded, built, and live verified."
        rm -rf /tmp/gyra-pkg.bak /tmp/gyra-lock.bak /tmp/gyra-next.bak
        return
      fi
    fi
    log_entry "WARN: Build/health check failed after runtime update; restoring previous .next & packages..."
    cp /tmp/gyra-pkg.bak package.json
    cp /tmp/gyra-lock.bak package-lock.json 2>/dev/null || true
    npm ci --include=dev --no-audit --no-fund || npm install --include=dev --no-audit --no-fund || true
    if [ -d /tmp/gyra-next.bak ]; then
      rm -rf .next
      mv /tmp/gyra-next.bak .next
    fi
    systemctl restart gyra.service || true
    OVERALL_STATUS="rolled_back"
  else
    log_entry "ERROR: package install failed; restoring package manifest."
    cp /tmp/gyra-pkg.bak package.json
    cp /tmp/gyra-lock.bak package-lock.json 2>/dev/null || true
    OVERALL_STATUS="error"
  fi
  rm -f /tmp/gyra-pkg.bak /tmp/gyra-lock.bak
}

if [ "$TARGET" = "browser-use" ] || [ "$TARGET" = "all" ]; then
  update_browser_use
fi

if [ "$TARGET" = "copilotkit" ] || [ "$TARGET" = "all" ]; then
  update_copilotkit
fi

# Persist audit summary to .gyra-engines.json
python3 - "$STATE_FILE" "$OVERALL_STATUS" "${LOG_LINES[@]}" << 'PY'
import json, sys, datetime
path, status = sys.argv[1], sys.argv[2]
new_logs = sys.argv[3:]
try:
    data = json.load(open(path))
except Exception:
    data = {"autoUpdateEnabled": True, "schedule": "daily 04:00", "logs": []}
data["lastRunAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
data["lastStatus"] = status
data["logs"] = (data.get("logs", []) + new_logs)[-40:]
with open(path, "w") as f:
    json.dump(data, f, indent=2)
PY
