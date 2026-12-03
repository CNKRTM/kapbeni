#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  WAL nach außen (alle 5 min, Y7): fertige Segmente aus pg-wal-arsiv/ werden
#  verschlüsselt (pg-pitr/wal/<seg>.zst.enc, flach — der restore_command sucht in
#  einem Ordner) an NAS und R2 geliefert und einmal per sha256 zurückgelesen.
#  Lokal wird nichts gelöscht (das macht yasam.js mit Zwillingsbeweis).
#  Hauptbuch: lokales Segment (yerel, pg-wal-arsiv/…) + Fernkopien (nas/r2, pg-pitr/wal/…).
# ════════════════════════════════════════════════════════════════════════════
ISIM=wal-gonder
source "$(dirname "$(readlink -f "$0")")/../ortak.sh"
aktif_pruefen
yedek_kok
sifreleme_yukle
eval "$($CLI hedefler-env)"
ARSIV=$KOK/pg-wal-arsiv; EXT=$(uzanti)
[ -d "$ARSIV" ] || { log "kein lokales WAL-Archiv ($ARSIV) — PITR nicht eingeschaltet"; exit 0; }
exec 8>"$KOK/meta/wal-gonder.lock"; flock -n 8 || { log "läuft schon"; exit 0; }
BEKANNT=$(sudo -u postgres psql -d "${YEDEK_DB:-sattigitti_db}" -qAtc "SELECT yol FROM yedek_dosyalari WHERE tur='wal' AND silindi_at IS NULL AND (hedef='yerel' OR dogrulandi_at IS NOT NULL)" 2>/dev/null | sort)
gonderildi=0; hata=0
for f in "$ARSIV"/*.zst; do
  [ -f "$f" ] || continue
  n=$(basename "$f"); YREL=pg-wal-arsiv/$n; UREL=pg-pitr/wal/$n.$EXT
  grep -qxF "$YREL" <<< "$BEKANNT" || $CLI dosya-kaydet yerel wal "$YREL" "$(boyut "$f")" "$(sha "$f")" 0 1
  ok=1
  for h in nas r2; do
    [ "$h" = nas ] && [ "$NAS_AKTIF" != 1 ] && continue
    [ "$h" = r2 ] && [ "$R2_AKTIF" != 1 ] && continue
    sudo -u postgres psql -d "${YEDEK_DB:-sattigitti_db}" -qAtc "SELECT 1 FROM yedek_dosyalari WHERE hedef='$h' AND yol='$UREL' AND dogrulandi_at IS NOT NULL AND silindi_at IS NULL" | grep -q 1 || ok=0
  done
  [ $ok = 1 ] && continue
  mkdir -p "$KOK/pg-pitr/wal"
  sifrele < "$f" > "$KOK/$UREL.teil" && mv "$KOK/$UREL.teil" "$KOK/$UREL" || { hata=$((hata+1)); rm -f "$KOK/$UREL.teil"; continue; }
  if $CLI hedef-gonder 0 wal "$UREL" "$(sha "$KOK/$UREL")" yerelsiz >/dev/null; then gonderildi=$((gonderildi+1)); else hata=$((hata+1)); log "nicht verifiziert: $n"; fi
  rm -f "$KOK/$UREL"   # verschlüsselte Zwischenkopie; das Original bleibt in pg-wal-arsiv/
done
meta_yaz wal-gonder "{\"gonderildi\":$gonderildi,\"hata\":$hata,\"yerel\":$(ls "$ARSIV" 2>/dev/null | wc -l)}"
log "fertig: $gonderildi geliefert, $hata Fehler"
[ $hata -eq 0 ]
