#!/bin/bash
# Trägt COMPENDUS_REVIEWS_KEY verdeckt in /etc/kapbeni.env ein und lädt die API neu (Portalbewertung, 23.12.2026).
# Prüft die Verbindung mit der echten, namenlosen Verkäufernote; dabei gehen keine Nutzerdaten raus.
set -eu
F=/etc/kapbeni.env
read -rsp "Bewertungs-Schluessel aus dem Kundenportal einfuegen (bleibt unsichtbar), dann Enter: " A; echo
A="$(printf '%s' "$A" | tr -d '[:space:]')"
[[ "$A" =~ ^[A-Za-z0-9_+/=.-]{16,200}$ ]] || { echo "Das sieht nicht wie ein Schluessel aus - nichts geaendert."; exit 1; }
umask 077; T=$(mktemp /etc/kapbeni.env.XXXXXX)
grep -v '^COMPENDUS_REVIEWS_KEY=' "$F" > "$T"
[ -z "$(tail -c1 "$T")" ] || echo >> "$T"
printf 'COMPENDUS_REVIEWS_KEY=%s\n' "$A" >> "$T"
chmod 600 "$T"; mv "$T" "$F"
pm2 reload kapbeni-api >/dev/null
echo "Gespeichert, API laedt neu ..."
for i in $(seq 1 45); do curl -sf -m 3 -o /dev/null http://127.0.0.1:3001/api/health && break; sleep 1; done
cd /opt/kapbeni/api && node -e '
require("dotenv").config({ path: "/etc/kapbeni.env" });
require("./src/lib/portalDavet").saticiPuaniBildir().then((v) => { console.log("Verbunden. Verkaeufernote: " + v.count + " Bewertungen."); process.exit(0); },
  (e) => { console.log("Verbindung fehlgeschlagen: " + e.message + " - bitte Claude Bescheid geben."); process.exit(1); });'
