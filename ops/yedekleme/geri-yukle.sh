#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  Tam geri yükleme (Y5): Nachtsicherung → sattigitti_geri. NIE in sattigitti_db.
#  Holen (lokal | NAS | R2) → sha256 gegen das Hauptbuch → entschlüsseln → MANIFEST
#  prüfen → sattigitti_geri neu (OWNER sattigitti) → pg_restore als sattigitti →
#  Zählung (Tabellen, users, ilanlar, kategoriler, admin_users) gegen den Dump →
#  optional Smoke über eine zweite API (Port) → yedek_geri_yukleme.
#  Aufruf: geri-yukle.sh --rel <full/…> [--is <id>] [--tur tam|aylik_test] [--kaynak yerel|nas|r2] [--smoke <port>] [--sonra-sil]
# ════════════════════════════════════════════════════════════════════════════
ISIM=geri-yukle
source "$(dirname "$(readlink -f "$0")")/ortak.sh"
REL=""; IS=""; TUR=tam; KAYNAK=""; SMOKE=""; SONRA_SIL=0
while [ $# -gt 0 ]; do case "$1" in
  --rel) REL=$2; shift 2;; --is) IS=$2; shift 2;; --tur) TUR=$2; shift 2;; --kaynak) KAYNAK=$2; shift 2;;
  --smoke) SMOKE=$2; shift 2;; --sonra-sil) SONRA_SIL=1; shift;; *) olmez "unbekannt: $1";; esac; done
HEDEF_DB=sattigitti_geri   # fest verdrahtet — die Oberfläche kann kein anderes Ziel wählen
[ "$HEDEF_DB" != "${YEDEK_DB:-sattigitti_db}" ] || olmez "Ziel = Live-DB, abgebrochen"
aktif_pruefen
yedek_kok
sifreleme_yukle
[ -n "$IS" ] || IS=$($CLI geri-ac "$TUR" "$REL")
adim() { $CLI geri-adim "$IS" "$1" "$2" "${3:-}" >/dev/null 2>&1; log "#$IS $1: $2 ${3:-}"; }
W=$(mktemp -d "$KOK/.is-geri-XXXXXX")
bitir() { rm -rf "$W"; }
hata() { adim "$1" hata "${2:-}"; $CLI geri-kapat "$IS" hata "{\"hata\":$(echo "$1: ${2:-}" | json_kac)}" >/dev/null 2>&1; bitir; exit 1; }
trap 'hata abbruch "Signal"' INT TERM
T0=$(date +%s)
[ -n "$REL" ] || hata secim "keine Sicherung angegeben"
case "$REL" in full/*) ;; *) hata secim "nur Nachtsicherungen (full/…)";; esac
# 1) holen + sha256
G=$($CLI getir "$REL" "$W/arsiv" $KAYNAK 2>&1) || hata getir "$G"
adim getir tamam "$G"
# 2) entschlüsseln + entpacken
mkdir "$W/a"
coz "$REL" < "$W/arsiv" | zstd -dq | tar -xf - -C "$W/a" || hata coz "entschlüsseln/entpacken"
rm -f "$W/arsiv"
D=$W/a/kapbeni
python3 - "$D" <<'PY' || hata manifest "MANIFEST stimmt nicht"
import json,sys,hashlib,os
d=sys.argv[1]; m=json.load(open(os.path.join(d,'MANIFEST.json')))
for p in m['parcalar']:
    h=hashlib.sha256(open(os.path.join(d,p['dosya']),'rb').read()).hexdigest()
    if h!=p['sha256']: print('ungleich',p['dosya']); sys.exit(1)
PY
adim manifest tamam "$(python3 -c "import json;print(len(json.load(open('$D/MANIFEST.json'))['parcalar']))") Teile sha256 gleich"
DUMP=$(ls "$D"/db/*.dump | grep -v globals | head -1); [ -f "$DUMP" ] || hata dump "kein Dump im Archiv"
# 3) Wegwerf-DB neu, laden als sattigitti
sudo -u postgres psql -v ON_ERROR_STOP=1 -qAtc "DROP DATABASE IF EXISTS $HEDEF_DB WITH (FORCE)" >/dev/null || hata db "drop $HEDEF_DB"
sudo -u postgres psql -v ON_ERROR_STOP=1 -qAtc "CREATE DATABASE $HEDEF_DB OWNER sattigitti" >/dev/null || hata db "create $HEDEF_DB"
sudo -u postgres pg_restore -d "$HEDEF_DB" --role=sattigitti --no-owner --no-privileges < "$DUMP" 2> "$W/restore.err"
FEHLER=$(grep -c 'error:' "$W/restore.err"); [ "$FEHLER" -eq 0 ] || hata pg_restore "$FEHLER Fehler: $(grep -m2 'error:' "$W/restore.err" | tr '\n' ' ')"
adim pg_restore tamam "$HEDEF_DB als sattigitti geladen"
# 4) Zählung gegen den Dump (exakt: COPY-Zeilen im Dump)
q() { sudo -u postgres psql -d "$HEDEF_DB" -qAtc "$1"; }
TD=$(pg_restore -l "$DUMP" | grep -c 'TABLE DATA')
TB=$(q "select count(*) from pg_tables where schemaname='public'")
SATIR="{"; OK=1
for t in users ilanlar kategoriler admin_users; do
  a=$(pg_restore --data-only -t "$t" -f - "$DUMP" 2>/dev/null | awk '/^COPY /{f=1;next} /^\\\.$/{f=0} f' | wc -l)
  b=$(q "select count(*) from $t")
  [ "$a" = "$b" ] || OK=0
  SATIR="$SATIR\"$t\":{\"dump\":$a,\"geri\":$b},"
done
SATIR="${SATIR%,}}"
[ "$TD" -le "$TB" ] || OK=0
adim sayim "$([ $OK = 1 ] && echo tamam || echo hata)" "$TB Tabellen (Dump $TD mit Daten), $SATIR"
# 5) Smoke über zweite API
SM=null
if [ -n "$SMOKE" ]; then
  SM=$($CLI smoke "$SMOKE" 2>&1); RC=$?
  [ $RC -eq 0 ] || OK=0
  adim smoke "$([ $RC -eq 0 ] && echo tamam || echo hata)" "$SM"
  echo "$SM" | python3 -c 'import json,sys; json.load(sys.stdin)' 2>/dev/null || SM="$(echo "$SM" | json_kac)"
fi
if [ $SONRA_SIL = 1 ]; then sudo -u postgres psql -qAtc "DROP DATABASE IF EXISTS $HEDEF_DB WITH (FORCE)" >/dev/null && adim temizlik tamam "$HEDEF_DB gelöscht"; fi
DUR=$(( $(date +%s)-T0 ))
OZET="{\"rel\":\"$REL\",\"getir\":$G,\"tablolar\":$TB,\"dump_tablo_veri\":$TD,\"satirlar\":$SATIR,\"smoke\":$SM,\"sure_sn\":$DUR,\"hedef_db\":\"$HEDEF_DB\",\"silindi\":$([ $SONRA_SIL = 1 ] && echo true || echo false)}"
$CLI geri-kapat "$IS" "$([ $OK = 1 ] && echo basarili || echo hata)" "$OZET" >/dev/null
bitir
log "ENDE #$IS ok=$OK ${DUR}s"
echo "$OZET"
[ $OK = 1 ]
