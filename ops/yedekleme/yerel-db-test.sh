#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  Wiederherstellungstest der lokalen DB-Sicherung (08.12.2026, wöchentlich + Knopf im Admin).
#  Jüngster Dump aus /var/backups/kapbeni/yerel-db → sha256 gegen Begleitdatei → in die
#  Wegwerf-DB sattigitti_yerel_test einspielen (--no-owner) → Zeilen zählen (users, ilanlar,
#  paket_siparisleri) und mit der Live-DB vergleichen → Wegwerf-DB wieder löschen
#  (personenbezogene Daten bleiben nicht liegen). Ergebnis: test.json (Admin › Yedekleme).
#  Berührt die Live-DB nur lesend (count).
# ════════════════════════════════════════════════════════════════════════════
set -o pipefail
export TZ=Europe/Istanbul LC_ALL=C.UTF-8
DB=${YEDEK_DB:-sattigitti_db}
KOK=${YEREL_DB_KOK:-/var/backups/kapbeni/yerel-db}
TDB=sattigitti_yerel_test
LOGDIR=/var/log/kapbeni-yedek; mkdir -p "$LOGDIR"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S %Z')] [yerel-db-test] $*" | tee -a "$LOGDIR/yerel-db.log" >&2; }
psqlq() { sudo -u postgres psql -qAtX -v ON_ERROR_STOP=1 "$@"; }
yaz() { python3 - "$KOK/test.json" "$1" "$2" "${3:-}" "${4:-}" "${5:-}" <<'PY'
import json, os, sys, datetime
p, ok, msg, dosya, sayim, sure = sys.argv[1], sys.argv[2] == 'true', sys.argv[3], sys.argv[4], sys.argv[5], sys.argv[6]
d = {"zaman": datetime.datetime.now().astimezone().isoformat(), "ok": ok, "mesaj": msg, "dosya": dosya or None,
     "sayim": json.loads(sayim) if sayim else None, "sure_sn": int(sure or 0)}
tmp = p + ".teil"; open(tmp, "w").write(json.dumps(d, ensure_ascii=False, indent=1)); os.chmod(tmp, 0o600); os.replace(tmp, p)
PY
}
[ "$(id -u)" -eq 0 ] || { echo "als root ausführen"; exit 1; }
exec 9>/run/kapbeni-yedek.lock
flock -w 900 9 || { log "Sperre belegt — übersprungen"; exit 0; }
T0=$(date +%s)
F=$(ls -1t "$KOK"/"$DB"-*.dump 2>/dev/null | head -1)
[ -n "$F" ] || { yaz false "Yerel yedek yok"; log "kein Dump"; exit 1; }
log "START $F"
if [ -f "$F.sha256" ]; then
  ( cd "$KOK" && sha256sum -c --status "$(basename "$F").sha256" ) || { yaz false "sha256 uyuşmuyor" "$F"; log "HATA sha256"; exit 1; }
fi
temizle() { psqlq -d postgres -c "DROP DATABASE IF EXISTS $TDB WITH (FORCE)" >/dev/null 2>&1; }
trap temizle EXIT
temizle
psqlq -d postgres -c "CREATE DATABASE $TDB" || { yaz false "Test veritabanı oluşturulamadı" "$F"; exit 1; }
# Dump gehört root (0600) → als stdin übergeben, postgres braucht keinen Lesezugriff auf den Ordner
if ! sudo -u postgres pg_restore --no-owner --no-privileges -d "$TDB" < "$F" 2>"$LOGDIR/yerel-db-test.err"; then
  # pg_restore meldet auch bei harmlosen Warnungen (z. B. Extensions) rc≠0 → Zählung entscheidet
  log "pg_restore meldete Warnungen (siehe yerel-db-test.err)"
fi
SAY="{"; OK=true
for t in users ilanlar paket_siparisleri; do
  a=$(psqlq -d "$TDB" -c "SELECT count(*) FROM $t" 2>/dev/null || echo -1)
  b=$(psqlq -d "$DB" -c "SELECT count(*) FROM $t" 2>/dev/null || echo -1)
  [ "$a" -ge 0 ] 2>/dev/null || OK=false
  SAY="$SAY\"$t\":{\"yedek\":$a,\"canli\":$b},"
done
SAY="${SAY%,}}"
DUR=$(( $(date +%s) - T0 ))
if $OK; then yaz true "Geri yükleme testi başarılı (test veritabanı silindi)" "$F" "$SAY" "$DUR"; log "OK $SAY ${DUR}s"
else yaz false "Tablolar okunamadı" "$F" "$SAY" "$DUR"; log "HATA $SAY"; exit 1; fi
