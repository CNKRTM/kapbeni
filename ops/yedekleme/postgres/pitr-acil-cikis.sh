#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  PITR-Notausgang (Y7). Opfert die KETTE, nie die Datenbank: wenn die Platte trotz
#  Warnung und Beschneiden eng wird, lehnt wal-arsiv.sh ab → Postgres hielte WAL in
#  pg_wal fest, bis die Platte voll ist (PANIC).
#   --otomatik : archive_command='/bin/true' (ALTER SYSTEM + reload, kein Neustart),
#                Marker meta/pitr-acil-cikis.json + Alarm. Kette ab jetzt UNTERBROCHEN.
#   --geri     : ALTER SYSTEM RESET archive_command + reload, sofort neues Basisabbild.
#   --kuru     : zeigt nur, was passieren würde (Standard).
# ════════════════════════════════════════════════════════════════════════════
ISIM=pitr-acil-cikis
source "$(dirname "$(readlink -f "$0")")/../ortak.sh"
yedek_kok
MOD=${1:---kuru}; MARK=$KOK/meta/pitr-acil-cikis.json
PGOPT=(); [ -n "${PG_PORT:-}" ] && PGOPT+=(-p "$PG_PORT"); [ -n "${PG_HOST:-}" ] && PGOPT+=(-h "$PG_HOST")
q() { sudo -u postgres psql "${PGOPT[@]}" -qAtc "$1"; }
frei=$(df -Pm "$KOK" | awk 'NR==2{print $4}')
case "$MOD" in
  --kuru) echo "KURU: frei ${frei} MB, archive_command='$(q 'show archive_command')'. --otomatik: ALTER SYSTEM SET archive_command='/bin/true'; reload; Marker; Alarm. --geri: RESET; reload; taban-yedek.sh." ;;
  --otomatik)
    [ -f "$MARK" ] && { log "Notausgang bereits aktiv"; exit 0; }
    q "ALTER SYSTEM SET archive_command = '/bin/true'" >/dev/null && q "SELECT pg_reload_conf()" >/dev/null || olmez "ALTER SYSTEM fehlgeschlagen"
    echo "{\"seit\":\"$(date -Iseconds)\",\"grund\":\"lokal ${frei} MB frei\",\"folge\":\"PITR-Kette unterbrochen; nach dem Beheben pitr-acil-cikis.sh --geri\"}" > "$MARK"
    $CLI alarm acil_cikis kritik "PITR acil çıkış AKTİF: archive_command=/bin/true, zincir kesik (boş ${frei} MB)" >/dev/null 2>&1
    log "NOTAUSGANG AKTIV (frei ${frei} MB)" ;;
  --geri)
    q "ALTER SYSTEM RESET archive_command" >/dev/null && q "SELECT pg_reload_conf()" >/dev/null || olmez "RESET fehlgeschlagen"
    rm -f "$MARK"; $CLI alarm-coz acil_cikis >/dev/null 2>&1
    log "Notausgang beendet: archive_command='$(q 'show archive_command')'; neues Basisabbild folgt"
    "$YDIR/postgres/taban-yedek.sh" ;;
  *) echo "Aufruf: $0 --kuru | --otomatik | --geri"; exit 2 ;;
esac
