#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  Uploads stündlich (:05, Y4): /var/www/kapbeni/uploads + belgeler (ohne kyc_temp, tmp)
#  → uploads/JJJJ/MM/TT/kapbeni-uploads-JJJJ-MM-TT-HHMM.tar.zst.enc, Ziele mit Rücklese.
#  Der R2-Medienspiegel (medya_r2) ersetzt das nicht: archiv/belgeler gehen nie nach R2.
#  Unveränderter Inhalt (gleicher Fingerabdruck wie zuletzt) → kein neues Archiv.
# ════════════════════════════════════════════════════════════════════════════
ISIM=uploads-yedek
source "$(dirname "$(readlink -f "$0")")/ortak.sh"
aktif_pruefen
kilit_al 0
yedek_kok
sifreleme_yukle
# Fingerabdruck: Pfad, Größe, mtime aller Dateien
PARMAK=$(cd "$UPLOAD_KOK" && find uploads belgeler -path uploads/kyc_temp -prune -o -path uploads/tmp -prune -o -type f -printf '%p %s %T@\n' 2>/dev/null | sort | sha256sum | cut -d' ' -f1)
if [ "$PARMAK" = "$(cat "$KOK/meta/uploads-parmak" 2>/dev/null)" ] && [ "${YEDEK_ZORLA_UPLOADS:-0}" != 1 ]; then log "unverändert seit dem letzten Archiv — übersprungen"; exit 0; fi
REL=uploads/$(gun_yolu)/kapbeni-uploads-$(damga).tar.zst.$(uzanti); ZIEL=$KOK/$REL
ID=$($CLI kayit-ac uploads "$(basename "$REL")") || olmez "yedek_gecmisi"
hata() { log "HATA: $1"; rm -f "$ZIEL.teil"; $CLI kayit-kapat "$ID" hata "{\"hata\":$(echo "$1" | json_kac)}" >/dev/null 2>&1; exit 1; }
mkdir -p "$(dirname "$ZIEL")"
tar -C "$UPLOAD_KOK" --exclude='uploads/kyc_temp' --exclude='uploads/tmp' -cf - uploads belgeler 2>/dev/null | zstd -q -T2 -3 | sifrele > "$ZIEL.teil" || hata "packen/verschlüsseln"
mv "$ZIEL.teil" "$ZIEL"; chmod 600 "$ZIEL"
SHA=$(sha "$ZIEL"); B=$(boyut "$ZIEL")
N=$(coz "$ZIEL" < "$ZIEL" | zstd -dq | tar -t 2>/dev/null | grep -vc '/$'); N=${N:-0}
[ "$N" -gt 0 ] || hata "Selbstprobe: Archiv leer oder nicht lesbar"
$CLI kayit-kapat "$ID" calisiyor "{\"yerel_yol\":\"$ZIEL\",\"boyut\":$B,\"sha256\":\"$SHA\",\"detay\":{\"rel\":\"$REL\",\"dosya_sayisi\":$N}}" >/dev/null
H=$($CLI hedef-gonder "$ID" uploads "$REL" "$SHA"); RC=$?
$CLI kayit-kapat "$ID" "$([ $RC -eq 0 ] && echo basarili || echo hata)" "{\"detay\":{\"rel\":\"$REL\",\"dosya_sayisi\":$N}$([ $RC -eq 0 ] || echo ',"hata":"Ziel nicht verifiziert"')}" >/dev/null
[ $RC -eq 0 ] && echo "$PARMAK" > "$KOK/meta/uploads-parmak"
log "ENDE #$ID $N Dateien, $B B, Ziele $H"
exit $RC
