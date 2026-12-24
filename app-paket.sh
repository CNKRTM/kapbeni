#!/usr/bin/env bash
# App-Oberfläche bauen und als signiertes Paket veröffentlichen; Apps ab 0.34.0 holen sie sich selbst (kein neues APK).
#   ./app-paket.sh           bauen + veröffentlichen (deploy.sh ruft das am Ende auf)
#   ./app-paket.sh --geri    vorige Fassung wieder ausliefern
set -euo pipefail
cd "$(dirname "$0")"
[ "${1:-}" = "--geri" ] && exec node araclar/app-paket.js geri test
(cd Kapbeni_Prod/src && KAPBENI_APP_SURUM="${KAPBENI_APP_SURUM:-0.34.0}" npx vite build --mode app > /tmp/kapbeni-app-build.log 2>&1) || { tail -5 /tmp/kapbeni-app-build.log; exit 1; }
node araclar/app-paket.js yayinla test
