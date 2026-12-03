#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  archive_command (Y7, läuft als postgres): Segment %p → <ARSIV>/<%f>.zst, LOKAL, geprüft.
#  Exit 0 NUR bei heiler Kopie. Regeln:
#   (1) nie direkt nach außen — das macht wal-gonder.sh (verschlüsselt, mit Rücklese)
#   (2) idempotent: gleiche heile Datei schon da → 0
#   (3) unter FREI_MIN_MB frei → Exit 1 (Postgres behält das Segment, Alarm über pitr-izleme.sh)
#  Aufruf (conf.d): wal-arsiv.sh "%p" "%f" [Archivordner]
#  Wirkt erst, wenn 90-kapbeni-pitr.conf installiert und Postgres neu gestartet ist.
# ════════════════════════════════════════════════════════════════════════════
set -u
QUELLE=$1; NAME=$2
ZIEL_DIR=${3:-/var/backups/kapbeni/pg-wal-arsiv}; ZIEL=$ZIEL_DIR/$NAME.zst
LOG=$ZIEL_DIR/../wal-arsiv.log; [ -w "$(dirname "$LOG")" ] || LOG=/tmp/kapbeni-wal-arsiv.log
FREI_MIN_MB=${FREI_MIN_MB:-2048}
zeit() { TZ=Europe/Istanbul date '+%F %T %Z'; }
mkdir -p "$ZIEL_DIR" 2>/dev/null
frei=$(df -Pm "$ZIEL_DIR" | awk 'NR==2{print $4}')
if [ "${frei:-0}" -lt "$FREI_MIN_MB" ]; then echo "[$(zeit)] ABGELEHNT $NAME: nur ${frei} MB frei (< $FREI_MIN_MB)" >> "$LOG"; exit 1; fi
gross=$(stat -c %s "$QUELLE")
heil() { zstd -tq "$1" 2>/dev/null && [ "$(zstd -dc "$1" | wc -c)" = "$gross" ] && [ "$(zstd -dc "$1" | sha256sum | cut -d' ' -f1)" = "$(sha256sum "$QUELLE" | cut -d' ' -f1)" ]; }
if [ -f "$ZIEL" ]; then heil "$ZIEL" && exit 0; rm -f "$ZIEL"; fi
if zstd -q -3 -c "$QUELLE" > "$ZIEL.tmp" && heil "$ZIEL.tmp"; then
  sync -f "$ZIEL.tmp" 2>/dev/null || sync
  mv "$ZIEL.tmp" "$ZIEL" && exit 0
fi
rm -f "$ZIEL.tmp"; echo "[$(zeit)] FEHLER $NAME: Kopie/Prüfung fehlgeschlagen" >> "$LOG"; exit 1
