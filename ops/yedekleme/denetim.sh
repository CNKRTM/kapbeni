#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  Audit (Y8, nur lesend): Unit-Dateien gleich Repo? Timer-Zustand, letzte Läufe,
#  Riegel (aktif, archive_mode, Slot, conf.d), Hauptbuch gegen Platte.
#  Keine abgetippten Zahlen: alles wird hier gemessen. Exit 1, wenn etwas rot ist.
#  Aufruf: denetim.sh [--json]
# ════════════════════════════════════════════════════════════════════════════
ISIM=denetim
source "$(dirname "$(readlink -f "$0")")/ortak.sh"
SYSD=${YEDEK_SYSTEMD_DIR:-/etc/systemd/system}
KIRMIZI=0; SATIRLAR=()
not() { SATIRLAR+=("$1|$2|$3"); [ "$1" = KIRMIZI ] && KIRMIZI=1; return 0; }
for f in "$YDIR"/systemd/*.bereit; do
  ad=$(basename "$f" .bereit); [[ "$ad" == logrotate-* ]] && continue
  if [ -f "$SYSD/$ad" ]; then
    if cmp -s <(grep -v '^#' "$f") <(grep -v '^#' "$SYSD/$ad"); then not YESIL "$ad" "kurulu, repo ile aynı"
    else not KIRMIZI "$ad" "kurulu ama repodan FARKLI"; fi
    case "$ad" in *.timer) not BILGI "$ad" "systemctl: $(systemctl is-enabled "$ad" 2>/dev/null || echo yok)/$(systemctl is-active "$ad" 2>/dev/null)";; esac
  else not GRI "$ad" "kurulu değil (.bereit)"; fi
done
AKTIF=$($CLI aktif-mi 2>/dev/null); not BILGI aktif "yedek_ayarlari.aktif → ${AKTIF:-okunamadı}"
not BILGI archive_mode "$(sudo -u postgres psql -qAtc 'show archive_mode' 2>/dev/null)"
SLOT=$(sudo -u postgres psql -qAtc "select count(*) from pg_replication_slots where slot_name='kapbeni_pitr'" 2>/dev/null); not BILGI slot "kapbeni_pitr: ${SLOT:-?}"
[ -f /etc/postgresql/16/main/conf.d/90-kapbeni-pitr.conf ] && { cmp -s "$YDIR/postgres/90-kapbeni-pitr.conf.bereit" /etc/postgresql/16/main/conf.d/90-kapbeni-pitr.conf && not YESIL pitr.conf "kurulu, repo ile aynı" || not KIRMIZI pitr.conf "kurulu ama repodan FARKLI"; } || not GRI pitr.conf "kurulu değil"
# Hauptbuch gegen lokale Platte
KOKD=${YEDEK_KOK:-$($CLI kok 2>/dev/null)}
EKSIK=0; N=0
while IFS='|' read -r yol sha; do
  [ -n "$yol" ] || continue; N=$((N+1))
  [ -f "$KOKD/$yol" ] || { EKSIK=$((EKSIK+1)); continue; }
done < <(sudo -u postgres psql -d "${YEDEK_DB:-sattigitti_db}" -qAtc "select yol, sha256 from yedek_dosyalari where hedef='yerel' and silindi_at is null and not test_verisi" 2>/dev/null)
[ $EKSIK -eq 0 ] && not YESIL hauptbuch "$N yerel kayıt, hepsi diskte" || not KIRMIZI hauptbuch "$EKSIK / $N yerel kayıt diskte yok"
SON=$(sudo -u postgres psql -d "${YEDEK_DB:-sattigitti_db}" -qAtc "select tur||' '||durum||' '||to_char(baslangic at time zone 'Europe/Istanbul','YYYY-MM-DD HH24:MI') from yedek_gecmisi where not test_verisi order by id desc limit 3" 2>/dev/null | tr '\n' ';')
not BILGI son_kosular "${SON:-yok}"
if [ "${1:-}" = "--json" ]; then
  printf '%s\n' "${SATIRLAR[@]}" | python3 -c 'import sys,json; print(json.dumps([dict(zip(["durum","oge","not"],l.rstrip("\n").split("|",2))) for l in sys.stdin if l.strip()]))'
else printf '%s\n' "${SATIRLAR[@]}" | column -t -s'|'; fi
exit $KIRMIZI
