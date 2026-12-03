#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  PITR-Wiederherstellung (Y7): Basisabbild + WAL bis --hedef → zweite Instanz auf
#  Port 5433 (Socket im Arbeitsordner, nur lokal) → pg_dump → sattigitti_geri.
#  NIE in sattigitti_db; der Primär-Cluster (5432) wird nur gelesen.
#  WAL-Quellen: lokales Archiv (pg-wal-arsiv/*.zst), lokaler Strom (pg-wal-stream/),
#  mit --uzak zusätzlich alle Fernsegmente (NAS/R2, vorher entschlüsselt).
#  Aufruf: pitr-geri-yukle.sh --hedef "2026-12-04 10:15:00+03" [--taban <rel>] [--is <id>]
#          [--tur pitr|pitr_test] [--db sattigitti_db] [--port 5433] [--uzak]
#  Test (Wegwerf-Cluster): PG_PORT/PG_HOST = Quell-Cluster, YEDEK_KOK = Testordner.
# ════════════════════════════════════════════════════════════════════════════
ISIM=pitr-geri-yukle
source "$(dirname "$(readlink -f "$0")")/../ortak.sh"
HEDEF=""; TABAN=""; IS=""; TUR=pitr; QDB=${YEDEK_DB:-sattigitti_db}; PORT=5433; UZAK=0
while [ $# -gt 0 ]; do case "$1" in
  --hedef) HEDEF=$2; shift 2;; --taban) TABAN=$2; shift 2;; --is) IS=$2; shift 2;; --tur) TUR=$2; shift 2;;
  --db) QDB=$2; shift 2;; --port) PORT=$2; shift 2;; --uzak) UZAK=1; shift;; *) olmez "unbekannt: $1";; esac; done
HEDEF_DB=sattigitti_geri
aktif_pruefen
yedek_kok
sifreleme_yukle
[ -n "$HEDEF" ] || olmez "--hedef fehlt"
date -d "$HEDEF" >/dev/null 2>&1 || olmez "Zielzeit nicht lesbar: $HEDEF"
[ -n "$IS" ] || IS=$($CLI geri-ac "$TUR" "${TABAN:-otomatik}" "$HEDEF")
adim() { $CLI geri-adim "$IS" "$1" "$2" "${3:-}" >/dev/null 2>&1; log "#$IS $1: $2 ${3:-}"; }
PGOPT=(); [ -n "${PG_PORT:-}" ] && PGOPT+=(-p "$PG_PORT"); [ -n "${PG_HOST:-}" ] && PGOPT+=(-h "$PG_HOST")
pq() { sudo -u postgres psql "${PGOPT[@]}" -qAtc "$1"; }
chgrp postgres "$KOK" && chmod 750 "$KOK"
W=$(mktemp -d "$KOK/.is-pitr-XXXXXX"); D=$W/data; chown postgres:postgres "$W"; chmod 700 "$W"
dur() { sudo -u postgres "$PG_BIN/pg_ctl" -D "$D" stop -m fast >/dev/null 2>&1 || true; }
bitir() { dur; [ -f "$W/postgres.log" ] && cp "$W/postgres.log" "$LOGDIR/pitr-instanz.log" 2>/dev/null; rm -rf "$W"; }
hata() { adim "$1" hata "${2:-}"; $CLI geri-kapat "$IS" hata "{\"hata\":$(echo "$1: ${2:-}" | json_kac)}" >/dev/null 2>&1; bitir; exit 1; }
trap 'hata abbruch Signal' INT TERM
T0=$(date +%s)
ss -ltn | grep -q ":$PORT " && hata port "Port $PORT belegt"
# 1) Basisabbild wählen: jüngstes, das VOR der Zielzeit begann (Datum aus dem Namen, Istanbul)
if [ -z "$TABAN" ]; then
  HZ=$(TZ=Europe/Istanbul date -d "$HEDEF" +%Y-%m-%d-%H%M)
  TABAN=$(sudo -u postgres psql -d "${YEDEK_DB:-sattigitti_db}" -qAtc "SELECT yol FROM yedek_dosyalari WHERE tur='base' AND silindi_at IS NULL AND test_verisi=$([ "${YEDEK_TEST:-0}" = 1 ] && echo true || echo false) ORDER BY yol DESC" \
    | sort -u -r | while read -r y; do s=$(basename "$y" | sed -n 's/.*kapbeni-taban-\([0-9-]*\)\.tar.*/\1/p'); [[ "$s" < "$HZ" || "$s" == "$HZ" ]] && { echo "$y"; break; }; done)
fi
[ -n "$TABAN" ] || hata taban "kein Basisabbild vor $HEDEF"
G=$($CLI getir "$TABAN" "$W/taban" 2>&1) || hata getir "$G"
adim taban tamam "$TABAN $G"
coz "$TABAN" < "$W/taban" | tar -xf - -C "$W" || hata coz "entschlüsseln/entpacken"
rm -f "$W/taban"
SRC=$(ls -d "$W"/kapbeni-taban-* | head -1)
mkdir -p "$D/pg_wal"; tar -xzf "$SRC/base.tar.gz" -C "$D" || hata entpacken base.tar.gz
tar -xzf "$SRC/pg_wal.tar.gz" -C "$D/pg_wal" || hata entpacken pg_wal.tar.gz
rm -rf "$SRC"
# 2) Fern-WAL (optional) entschlüsselt bereitlegen
mkdir -p "$W/wal-uzak"
if [ $UZAK = 1 ]; then
  n=0
  for rel in $(sudo -u postgres psql -d "${YEDEK_DB:-sattigitti_db}" -qAtc "SELECT DISTINCT yol FROM yedek_dosyalari WHERE tur='wal' AND hedef IN ('nas','r2') AND dogrulandi_at IS NOT NULL AND silindi_at IS NULL"); do
    seg=$(basename "$rel"); seg=${seg%.*}
    [ -f "$KOK/pg-wal-arsiv/$seg" ] && continue
    $CLI getir "$rel" "$W/wal-uzak/.x" >/dev/null 2>&1 && coz "$rel" < "$W/wal-uzak/.x" > "$W/wal-uzak/$seg" && n=$((n+1))
  done; rm -f "$W/wal-uzak/.x"
  adim wal_uzak tamam "$n Segmente von NAS/R2"
fi
chown -R postgres:postgres "$W"; chmod 700 "$D"
# 3) eigene Konfiguration (Debian hält postgresql.conf unter /etc; das Abbild bringt keine mit)
par() { v=$(pq "show $1"); echo "${v:-$2}"; }
cat > "$D/postgresql.conf" <<CONF
port = $PORT
listen_addresses = ''
unix_socket_directories = '$W'
# Wiederherstellung verlangt diese Werte ≥ Primär (sonst „insufficient parameter settings“)
max_connections = $(par max_connections 100)
max_worker_processes = $(par max_worker_processes 8)
max_wal_senders = $(par max_wal_senders 10)
max_prepared_transactions = $(par max_prepared_transactions 0)
max_locks_per_transaction = $(par max_locks_per_transaction 64)
shared_buffers = 128MB
archive_mode = off
logging_collector = off
hba_file = '$D/pg_hba.conf'
ident_file = '$D/pg_ident.conf'
restore_command = 'for f in $KOK/pg-wal-arsiv/%f.zst $W/wal-uzak/%f; do [ -f "\$f" ] || continue; case "\$f" in *.zst) zstd -dcq "\$f" > "%p";; *) cp "\$f" "%p";; esac; exit \$?; done; s=$KOK/pg-wal-stream/%f; [ -f "\$s" ] && cp "\$s" "%p" && exit 0; [ -f "\$s.gz" ] && gzip -dc "\$s.gz" > "%p" && exit 0; exit 1'
recovery_target_time = '$HEDEF'
recovery_target_action = 'promote'
CONF
printf 'local all all peer\n' > "$D/pg_hba.conf"; : > "$D/pg_ident.conf"; : > "$D/postgresql.auto.conf"; touch "$D/recovery.signal"
chown postgres:postgres "$D"/postgresql.conf "$D"/pg_hba.conf "$D"/pg_ident.conf "$D"/postgresql.auto.conf "$D"/recovery.signal
chmod 711 "$KOK/pg-wal-arsiv" 2>/dev/null
# 4) Instanz starten und warten, bis sie das Ziel erreicht und promotet hat
sudo -u postgres "$PG_BIN/pg_ctl" -D "$D" -l "$W/postgres.log" -w -t 600 start >/dev/null 2>&1 || hata instanz "startet nicht: $(tail -3 "$W/postgres.log" | tr '\n' ' ')"
for i in $(seq 1 300); do
  sudo -u postgres psql -h "$W" -p "$PORT" -qAtc "select pg_is_in_recovery()" 2>/dev/null | grep -q f && break
  sudo -u postgres "$PG_BIN/pg_ctl" -D "$D" status >/dev/null 2>&1 || break   # Instanz hat aufgegeben (Ziel hinter dem WAL-Ende)
  sleep 2
done
sudo -u postgres psql -h "$W" -p "$PORT" -qAtc "select pg_is_in_recovery()" 2>/dev/null | grep -q f || hata instanz "Ziel nicht erreicht: $(grep -E 'FATAL|recovery' "$W/postgres.log" | tail -3 | tr '\n' ' ')"
ERREICHT=$(grep -m1 -oE 'recovery stopping before .* time [0-9-]+ [0-9:.+]+' "$W/postgres.log" | grep -oE '[0-9-]+ [0-9:.+]+$')
adim instanz tamam "Port $PORT, gestoppt vor ${ERREICHT:-?} (Ziel $HEDEF)"
# 5) pg_dump → sattigitti_geri (als sattigitti)
sudo -u postgres pg_dump -h "$W" -p "$PORT" -Fc "$QDB" > "$W/geri.dump" || hata pg_dump "aus der Instanz"
dur
sudo -u postgres psql -qAtc "DROP DATABASE IF EXISTS $HEDEF_DB WITH (FORCE)" >/dev/null && sudo -u postgres psql -qAtc "CREATE DATABASE $HEDEF_DB OWNER sattigitti" >/dev/null || hata db "$HEDEF_DB neu"
sudo -u postgres pg_restore -d "$HEDEF_DB" --role=sattigitti --no-owner --no-privileges < "$W/geri.dump" 2> "$W/restore.err"
FE=$(grep -c 'error:' "$W/restore.err"); [ "$FE" -eq 0 ] || hata pg_restore "$FE Fehler: $(grep -m2 'error:' "$W/restore.err" | tr '\n' ' ')"
TB=$(sudo -u postgres psql -d "$HEDEF_DB" -qAtc "select count(*) from pg_tables where schemaname='public'")
adim pg_restore tamam "$HEDEF_DB: $TB Tabellen"
DUR=$(( $(date +%s)-T0 ))
OZET="{\"taban\":\"$TABAN\",\"hedef\":\"$HEDEF\",\"erreicht\":\"${ERREICHT:-}\",\"tablolar\":$TB,\"kaynak_db\":\"$QDB\",\"hedef_db\":\"$HEDEF_DB\",\"sure_sn\":$DUR}"
$CLI geri-kapat "$IS" basarili "$OZET" >/dev/null
bitir
log "ENDE #$IS $OZET"
echo "$OZET"
