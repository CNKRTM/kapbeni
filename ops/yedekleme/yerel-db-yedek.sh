#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  Lokale tägliche DB-Sicherung (08.12.2026) — läuft OHNE NAS, OHNE Verschlüsselungsschlüssel,
#  OHNE Alarm-Mail. Bewusst getrennt von der vollen Nachtsicherung (gece-yedek.sh), die erst mit
#  Buraks NAS-Ziel und Schlüssel eingeschaltet wird (yedek_ayarlari.aktif bleibt davon unberührt).
#
#  Was: pg_dump -Fc sattigitti_db (+ Rechnungs-PDFs aus /var/lib/kapbeni/fatura als tar.gz)
#  Wohin: /var/backups/kapbeni/yerel-db/ (0700, Dateien 0600, nur root) — gleiche Vertrauensstufe
#  wie die Datenbank selbst auf derselben VM. Schützt gegen Bedien-/Softwarefehler, NICHT gegen
#  den Verlust der VM (dafür braucht es das NAS-Ziel).
#  Prüfung: pg_restore -l muss Tabellendaten zeigen, sha256 als Begleitdatei.
#  Rotation: älter als YEREL_DB_SAKLA_GUN (Standard 14) Tage löschen, mindestens 3 neueste bleiben.
#  Status: durum.json (gelesen von Admin › Yedekleme). Timer: kapbeni-yerel-db.timer (täglich 04:00 TR).
# ════════════════════════════════════════════════════════════════════════════
set -o pipefail
export TZ=Europe/Istanbul LC_ALL=C.UTF-8
DB=${YEDEK_DB:-sattigitti_db}
KOK=${YEREL_DB_KOK:-/var/backups/kapbeni/yerel-db}
SAKLA=${YEREL_DB_SAKLA_GUN:-14}
FATURA_KOK=${FATURA_PDF_KOK:-/var/lib/kapbeni/fatura}
LOGDIR=/var/log/kapbeni-yedek
mkdir -p "$KOK" "$LOGDIR"; chmod 700 "$KOK"
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S %Z')] [yerel-db] $*" | tee -a "$LOGDIR/yerel-db.log" >&2; }
yaz() { # $1 ok(true|false) $2 mesaj  (weitere Felder über Umgebung)
  python3 - "$KOK/durum.json" "$1" "$2" <<'PY'
import json, os, sys, datetime
p, ok, msg = sys.argv[1], sys.argv[2] == 'true', sys.argv[3]
d = {"zaman": datetime.datetime.now().astimezone().isoformat(), "ok": ok, "mesaj": msg,
     "dosya": os.environ.get("Y_DOSYA"), "boyut": int(os.environ.get("Y_BOYUT") or 0), "sha256": os.environ.get("Y_SHA"),
     "tablolar": int(os.environ.get("Y_TD") or 0), "sure_sn": int(os.environ.get("Y_SURE") or 0),
     "fatura_arsiv": os.environ.get("Y_FATURA"), "silinen": int(os.environ.get("Y_SIL") or 0), "saklama_gun": int(os.environ.get("Y_SAKLA") or 0)}
tmp = p + ".teil"; open(tmp, "w").write(json.dumps(d, ensure_ascii=False, indent=1)); os.chmod(tmp, 0o600); os.replace(tmp, p)
PY
}
[ "$(id -u)" -eq 0 ] || { echo "als root ausführen"; exit 1; }
exec 9>/run/kapbeni-yedek.lock
flock -w 900 9 || { log "anderer Sicherungslauf hält die Sperre — übersprungen"; exit 0; }
T0=$(date +%s); STAMP=$(date +%Y-%m-%d-%H%M)
F="$KOK/$DB-$STAMP.dump"
log "START $F"
if ! sudo -u postgres pg_dump -Fc "$DB" > "$F.teil"; then rm -f "$F.teil"; yaz false "pg_dump başarısız"; log "HATA pg_dump"; exit 1; fi
TD=$(pg_restore -l "$F.teil" 2>/dev/null | grep -c 'TABLE DATA'); TD=${TD:-0}
if [ "$TD" -le 0 ]; then rm -f "$F.teil"; yaz false "Döküm okunamadı (TABLE DATA yok)"; log "HATA Dump nicht lesbar"; exit 1; fi
mv "$F.teil" "$F"; chmod 600 "$F"
SHA=$(sha256sum "$F" | cut -d' ' -f1); echo "$SHA  $(basename "$F")" > "$F.sha256"; chmod 600 "$F.sha256"
B=$(stat -c %s "$F")
FA=""
if [ -d "$FATURA_KOK" ] && [ -n "$(ls -A "$FATURA_KOK" 2>/dev/null)" ]; then
  FA="$KOK/fatura-$STAMP.tar.gz"; tar -C "$(dirname "$FATURA_KOK")" -czf "$FA" "$(basename "$FATURA_KOK")" && chmod 600 "$FA" || FA=""
fi
# Rotation: nur Dateien dieses Skripts, die 3 neuesten Dumps bleiben immer
SIL=0
mapfile -t ALT < <(ls -1t "$KOK"/"$DB"-*.dump 2>/dev/null | tail -n +4)
for x in "${ALT[@]}"; do
  if [ -n "$(find "$x" -mtime +"$SAKLA" -print 2>/dev/null)" ]; then rm -f "$x" "$x.sha256"; SIL=$((SIL+1)); fi
done
find "$KOK" -maxdepth 1 -name 'fatura-*.tar.gz' -mtime +"$SAKLA" -delete 2>/dev/null
DUR=$(( $(date +%s) - T0 ))
export Y_DOSYA="$F" Y_BOYUT="$B" Y_SHA="$SHA" Y_TD="$TD" Y_SURE="$DUR" Y_FATURA="$FA" Y_SIL="$SIL" Y_SAKLA="$SAKLA"
yaz true "Yerel veritabanı yedeği alındı"
log "ENDE $B B, $TD Tabellen, sha256 $SHA, ${DUR}s, rotiert $SIL"
