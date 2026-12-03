#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  Yedekleme: gemeinsame Teile aller Skripte (wird per `source` geladen).
#  - Zeit in Europe/Istanbul (die VM läuft in UTC); Protokolle tragen beide Zeiten.
#  - Erster Schritt jedes Skripts: aktif_pruefen → bei yedek_ayarlari.aktif=false
#    Logzeile „pasif“ und Exit 0, ohne irgendeine Wirkung.
#  - Ein Lauf gleichzeitig: flock auf /run/kapbeni-yedek.lock (deploy.sh soll darauf warten).
#  - Verschlüsselung: openssl AES-256 (pbkdf2, Schlüsseldatei) oder age (Empfängerdatei).
#    Schlüsselwerte erscheinen nie in Log oder Prozessliste (nur -pass file:).
# ════════════════════════════════════════════════════════════════════════════
set -o pipefail
export TZ=Europe/Istanbul
export LC_ALL=C.UTF-8
REPO=${YEDEK_REPO:-/opt/kapbeni}
YDIR=$REPO/ops/yedekleme
CLI="node $YDIR/yedek-cli.js"
LOGDIR=${YEDEK_LOGDIR:-/var/log/kapbeni-yedek}
KILIT=${YEDEK_KILIT:-/run/kapbeni-yedek.lock}
PG_BIN=${PG_BIN:-/usr/lib/postgresql/16/bin}
UPLOAD_KOK=${YEDEK_UPLOAD_KOK:-/var/www/kapbeni}
mkdir -p "$LOGDIR" 2>/dev/null

zaman() { printf '%s | UTC %s' "$(date '+%Y-%m-%d %H:%M:%S %Z')" "$(TZ=UTC date '+%H:%M:%S')"; }
log() { echo "[$(zaman)] [$ISIM] $*" | tee -a "$LOGDIR/$ISIM.log" >&2; }
olmez() { log "HATA: $*"; exit 1; }

# Arbeitsordner (Hauptbuch-Wurzel); YEDEK_KOK übersteuert für Tests
yedek_kok() { KOK=${YEDEK_KOK:-$($CLI kok)}; [ -n "$KOK" ] || olmez "kein Arbeitsordner"; mkdir -p "$KOK/meta"; chmod 750 "$KOK" 2>/dev/null; export KOK; }

aktif_pruefen() {
  local d; d=$($CLI aktif-mi 2>/dev/null); local rc=$?
  if [ $rc -eq 3 ]; then log "pasif (yedek_ayarlari.aktif=false) — nichts getan"; exit 0; fi
  [ $rc -eq 0 ] || olmez "aktif-mi nicht lesbar (DB?) — sicherheitshalber nichts getan"
  [ "$d" = "zorla" ] && log "YEDEK_ZORLA=1 (nur Testlauf)"
  return 0
}

kilit_al() {   # $1 = Wartezeit in s (0 = nicht warten)
  exec 9>"$KILIT" || olmez "Sperrdatei $KILIT"
  flock -w "${1:-0}" 9 || { log "anderer Sicherungslauf hält $KILIT — übersprungen"; exit 0; }
}

sifreleme_yukle() { eval "$($CLI sifreleme-env)"; }
uzanti() { [ "$YONTEM" = "age" ] && echo age || echo enc; }

# stdin → stdout verschlüsseln
sifrele() {
  if [ "$YONTEM" = "age" ]; then
    command -v age >/dev/null || olmez "age nicht installiert (Verfahren age gewählt)"
    [ -s "$ALICILAR_DOSYA" ] || olmez "Empfängerdatei $ALICILAR_DOSYA fehlt"
    age -R "$ALICILAR_DOSYA"
  else
    [ -s "$ANAHTAR_DOSYA" ] || olmez "Schlüsseldatei $ANAHTAR_DOSYA fehlt (aktiflestir.sh --anahtar)"
    openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:$ANAHTAR_DOSYA"
  fi
}
# stdin → stdout entschlüsseln (Verfahren aus der Dateiendung $1)
coz() {
  case "$1" in
    *.age) command -v age >/dev/null || olmez "age fehlt"; [ -s "$KIMLIK_DOSYA" ] || olmez "age-Identität $KIMLIK_DOSYA fehlt (privater Schlüssel liegt nicht auf der VM)"; age -d -i "$KIMLIK_DOSYA" ;;
    *) [ -s "$ANAHTAR_DOSYA" ] || olmez "Schlüsseldatei $ANAHTAR_DOSYA fehlt"; openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$ANAHTAR_DOSYA" ;;
  esac
}

sha() { sha256sum "$1" | cut -d' ' -f1; }
boyut() { stat -c %s "$1"; }
# Ordnerdatum in Istanbul-Zeit: full/JJJJ/MM/TT
gun_yolu() { date +%Y/%m/%d; }
damga() { date +%Y-%m-%d-%H%M; }
json_kac() { python3 -c 'import json,sys; print(json.dumps(sys.stdin.read().strip()))'; }
meta_yaz() { $CLI meta-yaz "$1" "$2" >/dev/null 2>&1 || true; }
