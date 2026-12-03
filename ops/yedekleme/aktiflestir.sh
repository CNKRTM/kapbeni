#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  Einschalten in Stufen (nur Burak bzw. auf sein GO; siehe NOTFALL-BLATT.md / Kılavuz).
#  Startet NICHTS neu (kein Postgres-Neustart, kein pm2). Schaltet yedek_ayarlari.aktif
#  NICHT um — das tut der Schalter im Admin (Audit-Log).
#   --anahtar     Schlüsseldatei /etc/kapbeni-yedek/yedek.anahtar (openssl) und
#                 SSH-Schlüssel /root/.ssh/kapbeni_yedek anlegen, falls fehlend; zeigt nur Fingerabdrücke.
#   --temel       Units ohne PITR installieren, Timer gece/uploads/yasam/izleme/test einschalten.
#   --pitr        PITR vorbereiten: conf.d-Datei, Ordner, Units (receivewal NICHT gestartet).
#                 Danach von Hand: Postgres-Neustart, receivewal, pg_switch_wal, taban-yedek.sh.
#   --pitr-timer  Timer taban/wal-gonder/pitr-saklama einschalten (nach dem ersten Basisabbild).
# ════════════════════════════════════════════════════════════════════════════
ISIM=aktiflestir
source "$(dirname "$(readlink -f "$0")")/ortak.sh"
[ "$(id -u)" -eq 0 ] || olmez "als root ausführen"
SYSD=/etc/systemd/system; KOKD=/var/backups/kapbeni
kur() { for u in "$@"; do install -m 0644 "$YDIR/systemd/$u.bereit" "$SYSD/$u"; log "installiert: $u"; done; }
case "${1:-}" in
  --anahtar)
    install -d -m 0700 /etc/kapbeni-yedek
    if [ ! -s /etc/kapbeni-yedek/yedek.anahtar ]; then
      ( umask 077; openssl rand -base64 48 > /etc/kapbeni-yedek/yedek.anahtar ); log "Schlüsseldatei angelegt"
    else log "Schlüsseldatei vorhanden (unverändert)"; fi
    echo "Fingerabdruck (sha256, erste 16): $(sha256sum /etc/kapbeni-yedek/yedek.anahtar | cut -c1-16)"
    echo "WICHTIG: Inhalt von /etc/kapbeni-yedek/yedek.anahtar auf Papier/in den Passwortmanager — ohne ihn sind die Sicherungen wertlos."
    [ -s /root/.ssh/kapbeni_yedek ] || { ssh-keygen -q -t ed25519 -N '' -C kapbeni-yedek@kapbeni-com -f /root/.ssh/kapbeni_yedek; log "SSH-Schlüssel angelegt"; }
    echo "Öffentlicher NAS-Schlüssel: /root/.ssh/kapbeni_yedek.pub (auf der TrueNAS mit rrsync-Beschränkung eintragen)" ;;
  --temel)
    install -d -m 0750 "$KOKD" "$KOKD/meta"; install -d -m 0750 "$LOGDIR"
    kur kapbeni-yedek-{gece,uploads,yasam,izleme,test}.{service,timer} kapbeni-yedek-{taban,wal-gonder,pitr-saklama}.service
    install -m 0644 "$YDIR/systemd/logrotate-kapbeni-yedek.bereit" /etc/logrotate.d/kapbeni-yedek
    systemctl daemon-reload
    systemctl enable --now kapbeni-yedek-{gece,uploads,yasam,izleme,test}.timer
    systemctl list-timers 'kapbeni-yedek-*' --no-pager
    echo "Nächster Schritt: Admin → Yedekleme → „Yedekleme aktif“ einschalten, dann „Şimdi yedekle“." ;;
  --pitr)
    install -d -m 0750 -g postgres "$KOKD"; chgrp postgres "$KOKD"
    install -d -m 0700 -o postgres -g postgres "$KOKD/pg-wal-arsiv" "$KOKD/pg-wal-stream"
    install -m 0644 -o root -g root "$YDIR/postgres/90-kapbeni-pitr.conf.bereit" /etc/postgresql/16/main/conf.d/90-kapbeni-pitr.conf
    kur kapbeni-pg-receivewal.service kapbeni-yedek-{taban,wal-gonder,pitr-saklama}.{service,timer}
    systemctl daemon-reload
    echo "Vorbereitet. archive_mode bleibt off bis zum Neustart. Jetzt (außerhalb 04:15–05:45):"
    echo "  systemctl restart postgresql@16-main && curl -s localhost:3001/api/health"
    echo "  systemctl enable --now kapbeni-pg-receivewal        # legt den Slot an"
    echo "  sudo -u postgres psql -c 'show archive_mode' -c 'select pg_switch_wal()'"
    echo "  $YDIR/postgres/taban-yedek.sh && $YDIR/postgres/pitr-izleme.sh"
    echo "  $0 --pitr-timer" ;;
  --pitr-timer)
    [ "$(sudo -u postgres psql -qAtc 'show archive_mode')" = on ] || olmez "archive_mode ist nicht on"
    systemctl enable --now kapbeni-yedek-{taban,wal-gonder,pitr-saklama}.timer
    systemctl list-timers 'kapbeni-*' --no-pager ;;
  *) echo "Aufruf: $0 --anahtar | --temel | --pitr | --pitr-timer"; exit 2 ;;
esac
