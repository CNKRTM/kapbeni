#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  Nachtsicherung (Y1/Y2/Y3) — läuft als eigener Prozess (systemd), nie im Webprozess.
#  Inhalt: pg_dump -Fc sattigitti_db, pg_dumpall --globals-only, uploads + belgeler
#  (ohne kyc_temp/tmp), /etc-Dateien (kapbeni.env, nginx, cloudflared, meilisearch),
#  ufw-Regeln, pm2-Dump, MANIFEST.json (sha256 je Teil). Ohne node_modules/dist.
#  Ablauf: lokal bauen → tar | zstd | Verschlüsselung → sha256 → Hauptbuch →
#  Ziel NAS (mit Rücklese; R2 als Ziel entfiel am 03.12.2026) → yasam.js. Archiv:
#    full/JJJJ/MM/TT/kapbeni-gece-JJJJ-MM-TT-HHMM.tar.zst.enc   (age: .age)
#  Aufruf: gece-yedek.sh [--tur gece|elle]
# ════════════════════════════════════════════════════════════════════════════
ISIM=gece-yedek
source "$(dirname "$(readlink -f "$0")")/ortak.sh"
TUR=gece; [ "${1:-}" = "--tur" ] && TUR=${2:-gece}
aktif_pruefen
kilit_al 600
yedek_kok
sifreleme_yukle
DB=${YEDEK_DB:-sattigitti_db}
STAMP=$(damga); REL=full/$(gun_yolu)/kapbeni-gece-$STAMP.tar.zst.$(uzanti)
ZIEL=$KOK/$REL; IS=$(mktemp -d "$KOK/.is-gece-XXXXXX")
ID=$($CLI kayit-ac "$TUR" "$(basename "$REL")") || olmez "yedek_gecmisi nicht beschreibbar"
temizle() { rm -rf "$IS"; rm -f "$ZIEL.teil"; }
hata() { log "HATA: $1"; $CLI kayit-kapat "$ID" hata "{\"hata\":$(echo "$1" | json_kac)}" >/dev/null 2>&1; temizle; exit 1; }
trap 'hata "abgebrochen (Signal)"' INT TERM
log "START #$ID $REL (Verfahren $YONTEM)"
T0=$(date +%s)
mkdir -p "$IS/kapbeni/db" "$IS/kapbeni/etc" "$IS/kapbeni/sistem"; chmod 700 "$IS"
# 1) Datenbank (als postgres über peer, kein Passwort im Prozess)
# (Ausgabe über stdout: postgres braucht keinen Zugriff auf den Arbeitsordner)
sudo -u postgres pg_dump -Fc "$DB" > "$IS/kapbeni/db/$DB.dump" || hata "pg_dump"
sudo -u postgres pg_dumpall --globals-only > "$IS/kapbeni/db/globals.sql" || hata "pg_dumpall --globals-only"
pg_restore -l "$IS/kapbeni/db/$DB.dump" >/dev/null || hata "Dump nicht lesbar"
# 2) Dateien (uploads, belgeler) ohne kyc_temp/tmp
tar -C "$UPLOAD_KOK" --exclude='uploads/kyc_temp' --exclude='uploads/tmp' -cf "$IS/kapbeni/dosyalar.tar" uploads belgeler 2>/dev/null \
  || [ -d "$UPLOAD_KOK/uploads" ] || hata "uploads fehlen"
# 2b) Rechnungs-PDFs aus KolayBi (Etappe 2, lib/fatura.js), falls vorhanden
[ -d /var/lib/kapbeni/fatura ] && tar -C /var/lib/kapbeni -cf "$IS/kapbeni/fatura.tar" fatura 2>/dev/null
# 3) Systemdateien (enthalten Geheimnisse → nur verschlüsselt verlassen sie den Ordner)
for f in /etc/kapbeni.env /etc/nginx/sites-available/kapbeni.com /etc/cloudflared /etc/meilisearch.toml /etc/systemd/system/meilisearch.service /usr/local/sbin/kapbeni-freeze.sh; do
  [ -e "$f" ] && cp -a --parents "$f" "$IS/kapbeni/etc/" 2>/dev/null
done
ufw show added > "$IS/kapbeni/sistem/ufw.txt" 2>&1 || true
cp -a /root/.pm2/dump.pm2 "$IS/kapbeni/sistem/pm2-dump.json" 2>/dev/null || true
git -C "$REPO" rev-parse HEAD > "$IS/kapbeni/sistem/git-commit.txt" 2>/dev/null || true
cat "$REPO/VERSION" > "$IS/kapbeni/sistem/version.txt" 2>/dev/null || true
# 4) MANIFEST mit sha256 je Teil
( cd "$IS/kapbeni" && find . -type f ! -name MANIFEST.json -printf '%P\n' | sort | while read -r f; do
    printf '{"dosya":"%s","boyut":%s,"sha256":"%s"}\n' "$f" "$(stat -c %s "$f")" "$(sha256sum "$f" | cut -d' ' -f1)"; done ) \
  | python3 -c 'import json,sys,datetime; t=[json.loads(l) for l in sys.stdin if l.strip()]; print(json.dumps({"tur":"gece","olusturma":datetime.datetime.now().astimezone().isoformat(),"parcalar":t},indent=1))' \
  > "$IS/kapbeni/MANIFEST.json" || hata "MANIFEST"
# 5) packen + verschlüsseln (Teildatei → rename)
mkdir -p "$(dirname "$ZIEL")"
tar -C "$IS" -cf - kapbeni | zstd -q -T2 -10 | sifrele > "$ZIEL.teil" || hata "packen/verschlüsseln"
sync -f "$ZIEL.teil" 2>/dev/null; mv "$ZIEL.teil" "$ZIEL"; chmod 600 "$ZIEL"
SHA=$(sha "$ZIEL"); B=$(boyut "$ZIEL")
# 6) Selbstprobe: entschlüsseln, entpacken, Dump-Inhalt zählen
TD=$(coz "$ZIEL" < "$ZIEL" | zstd -dq | tar -xO kapbeni/db/$DB.dump | { pg_restore -l 2>/dev/null; cat >/dev/null; } | grep -c 'TABLE DATA') ; TD=${TD:-0}
[ "$TD" -gt 0 ] || hata "Selbstprobe: entschlüsseltes Archiv enthält keinen lesbaren Dump"
rm -rf "$IS"
log "Archiv $B B sha256 $SHA, $TD Tabellen im Dump"
$CLI kayit-kapat "$ID" calisiyor "{\"dosya\":\"$(basename "$REL")\",\"yerel_yol\":\"$ZIEL\",\"boyut\":$B,\"sha256\":\"$SHA\",\"detay\":{\"rel\":\"$REL\",\"tablolar\":$TD,\"yontem\":\"$YONTEM\"}}" >/dev/null
# kayit-kapat setzt bitis; der Lauf ist erst nach den Zielen fertig
# 7) Ziel NAS mit Rücklese
H=$($CLI hedef-gonder "$ID" full "$REL" "$SHA"); RC=$?
log "Ziele: $H"
DUR=$(( $(date +%s)-T0 ))
if [ $RC -eq 0 ]; then
  $CLI kayit-kapat "$ID" basarili "{\"detay\":{\"rel\":\"$REL\",\"tablolar\":$TD,\"yontem\":\"$YONTEM\",\"sure_sn\":$DUR}}" >/dev/null
  $CLI alarm-coz gece_hata >/dev/null 2>&1
else
  $CLI kayit-kapat "$ID" hata "{\"hata\":\"Ein Ziel nicht verifiziert (Archiv lokal vorhanden)\",\"detay\":{\"rel\":\"$REL\",\"tablolar\":$TD,\"sure_sn\":$DUR}}" >/dev/null
  $CLI alarm gece_hata kritik "Gece yedeği #$ID: bir harici hedef doğrulanamadı ($H)" >/dev/null 2>&1
fi
meta_yaz gece-yedek "{\"id\":$ID,\"rel\":\"$REL\",\"ok\":$([ $RC -eq 0 ] && echo true || echo false),\"sure_sn\":$DUR}"
# 8) Lebenszyklus (lokale Freigabe nur mit bewiesenem Zwilling)
node "$YDIR/yasam.js" calistir >/dev/null 2>&1 || log "yasam.js meldet Fehler (siehe yasam.log)"
log "ENDE #$ID rc=$RC ${DUR}s"
exit $RC
