#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  Ausschalten (Y8). Aufruf: devre-disi.sh --evet
#  - yedek_ayarlari.aktif=false, alle kapbeni-yedek-Timer aus
#  - archive_command per ALTER SYSTEM auf /bin/true (Reload genügt), conf.d-Datei
#    entfernt → archive_mode=off erst beim nächsten geplanten Neustart
#  - pg_receivewal stoppen, Slot kapbeni_pitr löschen (hält sonst WAL fest)
#  Die PITR-Kette ist danach bewusst unterbrochen; die Oberfläche zeigt das.
#  Löscht keine Sicherungen.
# ════════════════════════════════════════════════════════════════════════════
ISIM=devre-disi
source "$(dirname "$(readlink -f "$0")")/ortak.sh"
[ "${1:-}" = "--evet" ] || { echo "Aufruf: $0 --evet   (schaltet alle Sicherungen aus)"; exit 2; }
q() { sudo -u postgres psql -qAtc "$1"; }
sudo -u postgres psql -d "${YEDEK_DB:-sattigitti_db}" -qAtc "UPDATE yedek_ayarlari SET deger='false'::jsonb, updated_at=now() WHERE anahtar='aktif'" >/dev/null && log "aktif=false"
for t in $(systemctl list-unit-files 'kapbeni-yedek-*.timer' --no-legend 2>/dev/null | awk '{print $1}'); do systemctl disable --now "$t" && log "aus: $t"; done
if [ "$(q 'show archive_mode')" = on ]; then
  q "ALTER SYSTEM SET archive_command = '/bin/true'" >/dev/null && q "SELECT pg_reload_conf()" >/dev/null && log "archive_command=/bin/true (Kette unterbrochen)"
fi
rm -f /etc/postgresql/16/main/conf.d/90-kapbeni-pitr.conf && log "conf.d-Datei entfernt (archive_mode=off ab dem nächsten Neustart)"
systemctl disable --now kapbeni-pg-receivewal 2>/dev/null && log "pg_receivewal gestoppt"
[ "$(q "select count(*) from pg_replication_slots where slot_name='kapbeni_pitr'")" = 1 ] && q "select pg_drop_replication_slot('kapbeni_pitr')" >/dev/null && log "Slot kapbeni_pitr gelöscht"
log "fertig. Nach dem nächsten Postgres-Neustart zusätzlich: sudo -u postgres psql -c 'ALTER SYSTEM RESET archive_command'"
