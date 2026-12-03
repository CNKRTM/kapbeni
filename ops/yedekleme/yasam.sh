#!/bin/bash
# Lebenszyklus + Selbstheilung (alle 10 min, Y4): Wrapper mit Log und aktif-Prüfung um yasam.js.
ISIM=yasam
source "$(dirname "$(readlink -f "$0")")/ortak.sh"
aktif_pruefen
node "$YDIR/yasam.js" calistir 2>&1 | tee -a "$LOGDIR/$ISIM.log"
