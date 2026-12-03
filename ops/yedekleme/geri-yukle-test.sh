#!/bin/bash
# ════════════════════════════════════════════════════════════════════════════
#  Monatlicher Wiederherstellungstest (am 1. um 03:00, Y5): jüngste erfolgreiche
#  Nachtsicherung von einem FERNZIEL (NAS, sonst R2; ohne Fernziel lokal) →
#  sha256 → entschlüsseln → sattigitti_geri → Zählung → Smoke über zweite API →
#  yedek_geri_yukleme (tur aylik_test, Reiter „Rapor“). Danach wird die
#  Wegwerf-DB gelöscht (personenbezogene Daten bleiben nicht liegen).
#  Aufruf: geri-yukle-test.sh [--smoke <port>]   (Standard 3911)
# ════════════════════════════════════════════════════════════════════════════
ISIM=geri-yukle-test
source "$(dirname "$(readlink -f "$0")")/ortak.sh"
PORT=3911; [ "${1:-}" = "--smoke" ] && PORT=${2:-3911}
aktif_pruefen
kilit_al 1800
eval "$($CLI hedefler-env)"
TEST_SQL="$([ "${YEDEK_TEST:-0}" = 1 ] && echo true || echo false)"
REL=$(sudo -u postgres psql -d "${YEDEK_DB:-sattigitti_db}" -qAtc "SELECT detay->>'rel' FROM yedek_gecmisi WHERE tur IN ('gece','elle') AND durum='basarili' AND test_verisi=$TEST_SQL AND detay ? 'rel' ORDER BY bitis DESC LIMIT 1")
[ -n "$REL" ] || { IS=$($CLI geri-ac aylik_test ""); $CLI geri-adim "$IS" secim hata "keine erfolgreiche Nachtsicherung" >/dev/null; $CLI geri-kapat "$IS" hata '{"hata":"keine erfolgreiche Nachtsicherung"}' >/dev/null; olmez "keine erfolgreiche Nachtsicherung"; }
KAYNAK=yerel; [ "$R2_AKTIF" = 1 ] && KAYNAK=r2; [ "$NAS_AKTIF" = 1 ] && KAYNAK=nas
log "Test mit $REL von $KAYNAK, Smoke-Port $PORT"
"$YDIR/geri-yukle.sh" --rel "$REL" --tur aylik_test --kaynak "$KAYNAK" --smoke "$PORT" --sonra-sil
