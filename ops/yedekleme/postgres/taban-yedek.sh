#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  Basisabbild (täglich 04:30 Istanbul, Y7): pg_basebackup -Ft -z -X stream -c fast
#  (das Abbild ist auch ohne Archiv in sich konsistent) → eine verschlüsselte Datei
#  pg-pitr/base/JJJJ/MM/TT/kapbeni-taban-JJJJ-MM-TT-HHMM.tar.enc → Ziele mit Rücklese.
#  Läuft als root, pg_basebackup als postgres (peer). Die PITR-Kette beginnt beim
#  ersten Abbild nach archive_mode=on.
#  Umgebung für Tests: PG_PORT, PG_HOST (Socket-Ordner) eines Wegwerf-Clusters.
# ════════════════════════════════════════════════════════════════════════════
ISIM=taban-yedek
source "$(dirname "$(readlink -f "$0")")/../ortak.sh"
aktif_pruefen
kilit_al 1800
yedek_kok
sifreleme_yukle
chgrp postgres "$KOK" && chmod 750 "$KOK"   # postgres muss den Arbeitsordner betreten können
STAMP=$(damga); NAME=kapbeni-taban-$STAMP; REL=pg-pitr/base/$(gun_yolu)/$NAME.tar.$(uzanti)
IS=$(mktemp -d "$KOK/.is-taban-XXXXXX"); chown postgres:postgres "$IS"; chmod 700 "$IS"
ID=$($CLI kayit-ac taban "$NAME") || olmez "yedek_gecmisi"
hata() { log "HATA: $1"; rm -rf "$IS"; rm -f "$KOK/$REL.teil"; $CLI kayit-kapat "$ID" hata "{\"hata\":$(echo "$1" | json_kac)}" >/dev/null 2>&1; exit 1; }
T0=$(date +%s); ZAMAN=$(date -Iseconds)
PGOPT=(); [ -n "${PG_PORT:-}" ] && PGOPT+=(-p "$PG_PORT"); [ -n "${PG_HOST:-}" ] && PGOPT+=(-h "$PG_HOST")
sudo -u postgres pg_basebackup "${PGOPT[@]}" -D "$IS/$NAME" -Ft -z -X stream -c fast -l "$NAME" 2> "$IS/err" || hata "pg_basebackup: $(tail -2 "$IS/err" | tr '\n' ' ')"
BASLANGIC_WAL=$(tar -xzOf "$IS/$NAME/base.tar.gz" backup_label 2>/dev/null | sed -n 's/^START WAL LOCATION: .* (file \([0-9A-F]*\))$/\1/p')
mkdir -p "$(dirname "$KOK/$REL")"
tar -C "$IS" -cf - "$NAME" | sifrele > "$KOK/$REL.teil" || hata "verschlüsseln"
mv "$KOK/$REL.teil" "$KOK/$REL"; chmod 600 "$KOK/$REL"; rm -rf "$IS"
SHA=$(sha "$KOK/$REL"); B=$(boyut "$KOK/$REL")
$CLI kayit-kapat "$ID" calisiyor "{\"yerel_yol\":\"$KOK/$REL\",\"boyut\":$B,\"sha256\":\"$SHA\",\"detay\":{\"rel\":\"$REL\",\"baslangic_wal\":\"$BASLANGIC_WAL\",\"zaman\":\"$ZAMAN\"}}" >/dev/null
H=$($CLI hedef-gonder "$ID" base "$REL" "$SHA"); RC=$?
$CLI kayit-kapat "$ID" "$([ $RC -eq 0 ] && echo basarili || echo hata)" "{\"detay\":{\"rel\":\"$REL\",\"baslangic_wal\":\"$BASLANGIC_WAL\",\"zaman\":\"$ZAMAN\",\"sure_sn\":$(( $(date +%s)-T0 ))}$([ $RC -eq 0 ] || echo ',"hata":"Ziel nicht verifiziert"')}" >/dev/null
meta_yaz taban-yedek "{\"id\":$ID,\"rel\":\"$REL\",\"baslangic_wal\":\"$BASLANGIC_WAL\",\"ok\":$([ $RC -eq 0 ] && echo true || echo false)}"
log "ENDE #$ID $REL $B B, Start-WAL $BASLANGIC_WAL, Ziele $H"
echo "$REL"
exit $RC
