#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  Verschlüsselter Freeze (Y8) vor Eingriffen per Hand: ruft das bestehende
#  /usr/local/sbin/kapbeni-freeze.sh in einen Arbeitsordner, packt, VERSCHLÜSSELT
#  (der Freeze enthält /etc/kapbeni.env im Klartext), liefert an das NAS mit
#  Rücklese und löscht den Klartext sofort. Läuft nicht, solange eine Sicherung läuft.
#  Ziel: freeze/JJJJ/MM/TT/kapbeni-freeze-<etikett>-JJJJMMTT-HHMMSS.tar.zst.enc
#  Aufruf: dondur.sh <etikett>
# ════════════════════════════════════════════════════════════════════════════
ISIM=dondur
source "$(dirname "$(readlink -f "$0")")/ortak.sh"
ETIKET=$(echo "${1:-elle}" | tr 'A-Z' 'a-z' | tr -c 'a-z0-9-' '-' | sed 's/-\+/-/g; s/^-//; s/-$//' | cut -c1-40); ETIKET=${ETIKET:-elle}
FREEZE=${YEDEK_FREEZE_SKRIPT:-/usr/local/sbin/kapbeni-freeze.sh}
aktif_pruefen
kilit_al 0
yedek_kok
sifreleme_yukle
[ -x "$FREEZE" ] || olmez "$FREEZE fehlt"
TS=$(date +%Y%m%d-%H%M%S); NAME=kapbeni-freeze-$ETIKET-$TS; REL=freeze/$(gun_yolu)/$NAME.tar.zst.$(uzanti)
IS=$(mktemp -d "$KOK/.is-dondur-XXXXXX"); chmod 700 "$IS"
ID=$($CLI kayit-ac dondur "$NAME") || olmez "yedek_gecmisi"
hata() { log "HATA: $1"; rm -rf "$IS"; rm -f "$KOK/$REL.teil"; $CLI kayit-kapat "$ID" hata "{\"hata\":$(echo "$1" | json_kac)}" >/dev/null 2>&1; exit 1; }
"$FREEZE" "$IS/$NAME" > "$IS/freeze.log" 2>&1 || hata "kapbeni-freeze.sh: $(tail -2 "$IS/freeze.log" | tr '\n' ' ')"
mkdir -p "$(dirname "$KOK/$REL")"
tar -C "$IS" -cf - "$NAME" | zstd -q -T2 -6 | sifrele > "$KOK/$REL.teil" || hata "packen/verschlüsseln"
mv "$KOK/$REL.teil" "$KOK/$REL"; chmod 600 "$KOK/$REL"
rm -rf "$IS"   # Klartext (inkl. kapbeni.env) sofort weg
SHA=$(sha "$KOK/$REL"); B=$(boyut "$KOK/$REL")
$CLI kayit-kapat "$ID" calisiyor "{\"yerel_yol\":\"$KOK/$REL\",\"boyut\":$B,\"sha256\":\"$SHA\",\"detay\":{\"rel\":\"$REL\",\"etiket\":\"$ETIKET\"}}" >/dev/null
H=$($CLI hedef-gonder "$ID" freeze "$REL" "$SHA"); RC=$?
$CLI kayit-kapat "$ID" "$([ $RC -eq 0 ] && echo basarili || echo hata)" "{\"detay\":{\"rel\":\"$REL\",\"etiket\":\"$ETIKET\"}$([ $RC -eq 0 ] || echo ',"hata":"Ziel nicht verifiziert"')}" >/dev/null
log "ENDE #$ID $REL $B B, Ziele $H"
exit $RC
