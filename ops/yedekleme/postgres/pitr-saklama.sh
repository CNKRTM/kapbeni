#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  PITR-Aufbewahrung (täglich 05:15, Y7): lokal WAL 7 Tage / 1 Basisabbild — gelöscht
#  wird nur, was einen BEWIESENEN Zwilling auf NAS oder R2 hat (yasam.js prüft das
#  unmittelbar vor dem Löschen erneut gegen das Hauptbuch). Fernkopien: nur per
#  freigegebenem Plan (Admin → Yedekleme → Dosyalar, SİL).
#  --druck <tage>: von pitr-izleme.sh bei Plattendruck (kürzere lokale WAL-Frist).
# ════════════════════════════════════════════════════════════════════════════
ISIM=pitr-saklama
source "$(dirname "$(readlink -f "$0")")/../ortak.sh"
aktif_pruefen
[ "${1:-}" = "--druck" ] && export YEDEK_WAL_YEREL_GUN=${2:-1} && log "Plattendruck: lokale WAL-Frist ${YEDEK_WAL_YEREL_GUN} Tag(e)"
node "$YDIR/yasam.js" calistir | tee -a "$LOGDIR/$ISIM.log"
