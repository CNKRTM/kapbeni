#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  PITR-Überwachung + Alarmprüfung (alle 10 min, Y7/Y8). Misst (statt zu behaupten):
#  archive_mode, pg_stat_archiver, Alter des letzten Archivs, Slot kapbeni_pitr
#  (wal_status), pg_receivewal-Prozess, Größe pg_wal/Archiv/Strom, freie Platte.
#  Plattenkette (77-GB-Platte): Warnung < 10 GB → Beschneiden < 6 GB →
#  Notausgang < 3 GB → wal-arsiv.sh lehnt < 2 GB ab. Schwellen per Umgebung testbar.
#  Ergebnis meta/pitr-izleme.json, danach `yedek-cli.js alarm-kontrol` (Mail, Cooldown).
# ════════════════════════════════════════════════════════════════════════════
ISIM=pitr-izleme
source "$(dirname "$(readlink -f "$0")")/../ortak.sh"
aktif_pruefen
yedek_kok
PGOPT=(); [ -n "${PG_PORT:-}" ] && PGOPT+=(-p "$PG_PORT"); [ -n "${PG_HOST:-}" ] && PGOPT+=(-h "$PG_HOST")
q() { sudo -u postgres psql "${PGOPT[@]}" -qAtc "$1" 2>/dev/null; }
WARN=${FREI_WARN_MB:-10240}; TRIM=${FREI_TRIM_MB:-6144}; ACIL=${FREI_ACIL_MB:-3072}
arch=$(q "show archive_mode")
IFS='|' read -r archived failed last_ok last_fail <<< "$(q "select archived_count,failed_count,coalesce(last_archived_time::text,''),coalesce(last_failed_time::text,'') from pg_stat_archiver")"
alter=$(q "select coalesce(extract(epoch from now()-last_archived_time)/60,-1)::int from pg_stat_archiver")
slot=$(q "select coalesce(wal_status,'yok') from pg_replication_slots where slot_name='kapbeni_pitr'"); slot=${slot:-yok}
datadir=$(q "show data_directory")
pgwal=$(du -sb "$datadir/pg_wal" 2>/dev/null | cut -f1); arsiv=$(du -sb "$KOK/pg-wal-arsiv" 2>/dev/null | cut -f1); strom=$(du -sb "$KOK/pg-wal-stream" 2>/dev/null | cut -f1)
recv=$(pgrep -c -f "pg_receivewal -D $KOK/pg-wal-stream" || true)
frei=$(df -Pm "$KOK" | awk 'NR==2{print $4}')
acil=$([ -f "$KOK/meta/pitr-acil-cikis.json" ] && echo aktif || echo hayir)
archive_hata=false; [ "${failed:-0}" -gt 0 ] && [ -n "$last_fail" ] && [[ "$last_fail" > "$last_ok" ]] && archive_hata=true
stufe=normal
if [ "$arch" = on ]; then
  if [ "${frei:-0}" -lt "$ACIL" ] && [ "$acil" = hayir ]; then
    stufe=acil_cikis; "$YDIR/postgres/pitr-acil-cikis.sh" --otomatik >/dev/null 2>&1 && acil=aktif
  elif [ "${frei:-0}" -lt "$TRIM" ]; then
    stufe=budama; "$YDIR/postgres/pitr-saklama.sh" --druck 1 >/dev/null 2>&1; frei=$(df -Pm "$KOK" | awk 'NR==2{print $4}')
  elif [ "${frei:-0}" -lt "$WARN" ]; then stufe=uyari; fi
fi
J="{\"archive_mode\":\"${arch:-?}\",\"archived\":${archived:-0},\"failed\":${failed:-0},\"son_arsiv\":\"$last_ok\",\"son_hata\":\"$last_fail\",\"alter_min\":${alter:--1},\"archive_hata\":$archive_hata,\"slot\":\"$slot\",\"receivewal\":${recv:-0},\"pg_wal_bayt\":${pgwal:-0},\"arsiv_bayt\":${arsiv:-0},\"akis_bayt\":${strom:-0},\"frei_mb\":${frei:-0},\"stufe\":\"$stufe\",\"acil_cikis\":\"$acil\",\"stufen\":{\"warn_mb\":$WARN,\"trim_mb\":$TRIM,\"notausgang_mb\":$ACIL}}"
meta_yaz pitr-izleme "$J"
log "$J"
$CLI alarm-kontrol >/dev/null 2>&1 || log "alarm-kontrol fehlgeschlagen"
echo "$J"
