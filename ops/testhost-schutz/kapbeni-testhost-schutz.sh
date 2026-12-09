#!/bin/bash
# ═══════════════════════════════════════════════════════════════════════════
#  Zugriffsschutz für test.kapbeni.com ein-/ausschalten und pflegen (09.12.2026)
#  Installiert nach /usr/local/sbin/kapbeni-testhost-schutz.sh (root).
#
#    kapbeni-testhost-schutz.sh durum                 Schalter, erlaubte IPs, Schlüssel vorhanden?
#    kapbeni-testhost-schutz.sh an | aus              Schutz ein- bzw. ausschalten
#    kapbeni-testhost-schutz.sh ip-ekle <ip|cidr> [Notiz]
#    kapbeni-testhost-schutz.sh ip-sil  <ip|cidr>
#    kapbeni-testhost-schutz.sh son-red [n]           letzte gesperrte Zugriffe (IP zum Freigeben)
#    kapbeni-testhost-schutz.sh anahtar-yeni          neuen Zugangsschlüssel erzeugen (alter ungültig)
#    kapbeni-testhost-schutz.sh anahtar-link          Schlüssel-Link anzeigen (GEHEIM, nur für Burak)
#    kapbeni-testhost-schutz.sh kur                   Grundeinrichtung (idempotent, Schalter bleibt)
#
#  Nur test.kapbeni.com ist betroffen, nie kapbeni.com. Jede Änderung: nginx -t, bei Fehler
#  zurück zum vorigen Stand, sonst „systemctl reload nginx“ (ohne Unterbrechung).
#  Ausgenommen sind /api/health und die Zahlungs-Rückwege (siehe nginx-http.conf).
# ═══════════════════════════════════════════════════════════════════════════
set -euo pipefail

D=/etc/kapbeni/testhost
SCHALTER=$D/schalter.conf
IPS=$D/izinli-ip.conf
ANAHTAR=$D/anahtar
MAP=$D/anahtar.map
RED_LOG=/var/log/nginx/kapbeni-testhost-red.log
LOG=/var/log/kapbeni-testhost-schutz.log

[ "$(id -u)" -eq 0 ] || { echo "Nur als root."; exit 1; }

protokoll() { echo "$(date -Is) $*" >> "$LOG"; }

# nginx prüfen und neu laden; bei Fehler die gesicherten Dateien zurückspielen
uygula() {
  if nginx -t -q 2>/tmp/kb-th-nginx.err; then
    systemctl reload nginx
    rm -f "$D"/*.yedek
  else
    echo "nginx -t fehlgeschlagen – vorheriger Stand wird wiederhergestellt:"; cat /tmp/kb-th-nginx.err
    for f in "$D"/*.yedek; do [ -e "$f" ] && mv -f "$f" "${f%.yedek}"; done
    exit 1
  fi
}
sichern() { for f in "$@"; do [ -e "$f" ] && cp -p "$f" "$f.yedek"; done; return 0; }

ip_gueltig() { python3 -c 'import ipaddress,sys; ipaddress.ip_network(sys.argv[1], strict=False)' "$1" 2>/dev/null; }

map_schreiben() {
  local k; k="$(tr -dc 'a-f0-9' < "$ANAHTAR")"
  [ ${#k} -ge 32 ] || { echo "Schlüssel fehlt oder zu kurz."; exit 1; }
  umask 077; printf '# vom Skript erzeugt – nicht von Hand ändern\n"%s" 1;\n' "$k" > "$MAP"
}

kur() {
  install -d -m 0750 "$D"
  [ -e "$SCHALTER" ] || printf '# 0 = aus, 1 = an (nur über kapbeni-testhost-schutz.sh ändern)\nmap $host $kb_th_schalter { default 0; }\n' > "$SCHALTER"
  if [ ! -e "$IPS" ]; then
    cat > "$IPS" <<'EOT'
# Erlaubte Besucher-IPs für test.kapbeni.com (geo-Format „<ip|cidr> 1;“). Pflege: kapbeni-testhost-schutz.sh ip-ekle/ip-sil
213.153.153.226 1;   # Büro/LAN Burak (öffentliche IP am 09.12.2026, auch Admin-Allowlist)
2a02:e0:682f:6300::/64 1;   # LAN per IPv6 (aus Admin-Allowlist, Präfix kann wechseln)
80.151.53.117 1;   # bekannte Anschluss-IP Telekom (aus Admin-Allowlist, kann wechseln)
EOT
  fi
  if [ ! -s "$ANAHTAR" ]; then umask 077; openssl rand -hex 24 > "$ANAHTAR"; fi
  chmod 600 "$ANAHTAR"
  map_schreiben
  touch "$RED_LOG"
}

durum() {
  local s; s="$(grep -o 'default [01]' "$SCHALTER" | awk '{print $2}')"
  echo "Schutz test.kapbeni.com: $([ "$s" = 1 ] && echo AN || echo AUS)"
  echo "Erlaubte IPs (zusätzlich immer 127.0.0.1 und Tailscale 100.64.0.0/10):"
  grep -v '^\s*#' "$IPS" | sed '/^\s*$/d; s/^/  /'
  echo "Zugangsschlüssel: $([ -s "$ANAHTAR" ] && echo vorhanden || echo FEHLT) (anzeigen: anahtar-link)"
  echo "Gesperrte Zugriffe gesamt: $(wc -l < "$RED_LOG" 2>/dev/null || echo 0)"
}

schalter() {
  sichern "$SCHALTER"
  sed -i "s/default [01];/default $1;/" "$SCHALTER"
  uygula; protokoll "schalter=$1"; durum
}

case "${1:-durum}" in
  kur)   kur; uygula; protokoll "kur"; durum ;;
  durum) durum ;;
  an)    schalter 1 ;;
  aus)   schalter 0 ;;
  ip-ekle)
    ip="${2:-}"; ip_gueltig "$ip" || { echo "Ungültige IP/CIDR: '$ip'"; exit 1; }
    grep -qE "^${ip//./\\.}[[:space:]]" "$IPS" && { echo "$ip steht schon in der Liste."; exit 0; }
    notiz="$(echo "${*:3}" | tr -d ';{}\n\r' | cut -c1-80)"
    sichern "$IPS"
    echo "$ip 1;   # ${notiz:-ohne Notiz}, $(date +%F)" >> "$IPS"
    uygula; protokoll "ip-ekle $ip"; echo "Hinzugefügt: $ip" ;;
  ip-sil)
    ip="${2:-}"; ip_gueltig "$ip" || { echo "Ungültige IP/CIDR: '$ip'"; exit 1; }
    sichern "$IPS"
    sed -i "\#^${ip//./\\.}[[:space:]]#d" "$IPS"   # „#“ als Trenner, CIDR enthält „/“
    uygula; protokoll "ip-sil $ip"; echo "Entfernt: $ip" ;;
  son-red)
    n="${2:-20}"; [[ "$n" =~ ^[0-9]+$ ]] || n=20
    echo "Letzte $n gesperrte Zugriffe:"; tail -n "$n" "$RED_LOG" 2>/dev/null || true
    echo; echo "Häufigste IPs (letzte 500):"
    tail -n 500 "$RED_LOG" 2>/dev/null | awk '{print $2}' | sort | uniq -c | sort -rn | head -10 ;;
  anahtar-yeni)
    sichern "$ANAHTAR" "$MAP"
    umask 077; openssl rand -hex 24 > "$ANAHTAR"; map_schreiben
    uygula; protokoll "anahtar-yeni"; echo "Neuer Schlüssel erzeugt. Alte Cookies/Links gelten nicht mehr." ;;
  anahtar-link)
    echo "GEHEIM – nicht in Chat/Berichte kopieren:"
    echo "  Link:   https://test.kapbeni.com/_test-erisim?k=$(cat "$ANAHTAR")"
    echo "  Header: X-Kapbeni-Test-Anahtar: $(cat "$ANAHTAR")" ;;
  *) sed -n '3,16p' "$0"; exit 1 ;;
esac
