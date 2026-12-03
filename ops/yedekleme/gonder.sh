#!/bin/bash
# Eine vorhandene lokale Sicherungsdatei (erneut) an alle aktiven Ziele liefern, mit sha256-Rücklese.
# Aufruf: gonder.sh <tur full|uploads|base|wal|freeze> <rel-Pfad unter dem Arbeitsordner> [gecmis_id]
ISIM=gonder
source "$(dirname "$(readlink -f "$0")")/ortak.sh"
aktif_pruefen
yedek_kok
TUR=${1:?tur}; REL=${2:?rel}; ID=${3:-0}
[ -f "$KOK/$REL" ] || olmez "$KOK/$REL fehlt"
H=$($CLI hedef-gonder "$ID" "$TUR" "$REL" "$(sha "$KOK/$REL")"); RC=$?
log "$REL → $H"
exit $RC
