#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  Einrichtung der PDF-Engine (einmalig, als root). Idempotent.
#  - apt: chromium-browser (Snap) + fonts-noto-core (türkische Zeichen)
#  - Nutzer kapbeni-pdf ohne Login (UID>=1000, Home /home/kapbeni-pdf: Snap verlangt beides; linger)
#  - Job-Ordner /var/lib/kapbeni-pdf/jobs
#  - Token zufällig, nur in /etc/kapbeni.env (PDF_ENGINE_TOKEN), Wert wird nie ausgegeben
#  - npm ci + tsc, Unit installieren und starten
# ════════════════════════════════════════════════════════════════════════════
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
[ "$(id -u)" -eq 0 ] || { echo "als root"; exit 1; }
command -v chromium >/dev/null || [ -x /snap/bin/chromium ] || DEBIAN_FRONTEND=noninteractive apt-get install -y chromium-browser fonts-noto-core
dpkg -s fonts-noto-core >/dev/null 2>&1 || DEBIAN_FRONTEND=noninteractive apt-get install -y fonts-noto-core
# Normale UID (>=1000), aber ohne Login: Snap verweigert System-UIDs. Passwort gesperrt, Shell nologin.
id kapbeni-pdf >/dev/null 2>&1 || useradd --create-home --home-dir /home/kapbeni-pdf --shell /usr/sbin/nologin --comment "Kap Beni PDF-Engine" kapbeni-pdf
passwd -l kapbeni-pdf >/dev/null
loginctl enable-linger kapbeni-pdf      # User-Manager für das Snap-Prozess-Tracking
install -d -m 0750 -o kapbeni-pdf -g kapbeni-pdf /var/lib/kapbeni-pdf /var/lib/kapbeni-pdf/jobs
if ! grep -q '^PDF_ENGINE_TOKEN=' /etc/kapbeni.env; then
  printf '\n# PDF-Engine (kapbeni-pdf, 127.0.0.1:3920)\nPDF_ENGINE_TOKEN=%s\nPDF_ENGINE_URL=http://127.0.0.1:3920\n' "$(openssl rand -hex 32)" >> /etc/kapbeni.env
  echo "PDF_ENGINE_TOKEN in /etc/kapbeni.env angehängt"
fi
if [ -f package-lock.json ]; then npm ci --no-audit --no-fund --loglevel=error; else npm install --no-audit --no-fund --loglevel=error; fi
npx tsc -p .
npm prune --omit=dev --no-audit --no-fund --loglevel=error
install -m 0644 kapbeni-pdf.service /etc/systemd/system/kapbeni-pdf.service
chmod 755 start.sh
systemctl daemon-reload
# Snap-Chromium läuft in der Slice des Nutzers (nicht im Dienst-cgroup) → dort begrenzen
systemctl set-property "user-$(id -u kapbeni-pdf).slice" MemoryMax=1500M CPUQuota=150%
systemctl enable --now kapbeni-pdf
sleep 2; curl -s http://127.0.0.1:3920/health; echo
