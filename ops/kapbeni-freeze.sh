#!/bin/bash
# ══════════════════════════════════════════════════════════════════════════
#  KapBeni FULL FREEZE
#  Erstellt einen vollstaendigen, pruefsummen-gesicherten Snapshot des
#  Servers: Code, Datenbank, Uploads, Suchindex, Configs und Zertifikate.
#
#  Aufruf:  sudo /usr/local/sbin/kapbeni-freeze.sh [ZIELVERZEICHNIS]
#  Default: /opt/_archiv/kapbeni-freeze-<YYYYmmdd-HHMMSS>
#
#  Nachfolger des Freeze vom 22.07.2026 (der noch /opt/sattigitti und
#  /etc/sattigitti.env sicherte). Diese Fassung sichert den Stand nach der
#  Umstellung auf /opt/kapbeni + /etc/kapbeni.env.
# ══════════════════════════════════════════════════════════════════════════
set -euo pipefail

TS="$(date +%Y%m%d-%H%M%S)"
DEST="${1:-/opt/_archiv/kapbeni-freeze-$TS}"
ENV_FILE="/etc/kapbeni.env"

APP_DIR="/opt/kapbeni"
UPLOADS_LIVE="/var/www/kapbeni/uploads"
UPLOADS_LEGACY="/var/www/sattigitti/uploads"
MEILI_DIR="/opt/meilisearch"

[ "$(id -u)" -eq 0 ] || { echo "FEHLER: als root ausfuehren."; exit 1; }
[ -f "$ENV_FILE" ] || { echo "FEHLER: $ENV_FILE fehlt."; exit 1; }

# DB-Zugangsdaten aus der env holen
set -a; . "$ENV_FILE"; set +a
: "${DB_NAME:?DB_NAME fehlt in $ENV_FILE}"
: "${DB_USER:?DB_USER fehlt in $ENV_FILE}"

echo "══ KapBeni FULL FREEZE ══"
echo "Ziel: $DEST"
echo ""

mkdir -p "$DEST/db" "$DEST/config/nginx" "$DEST/config/systemd"

# ── 1) Code ───────────────────────────────────────────────────────────────
# Vollstaendig inkl. node_modules und kyc/venv, damit der Restore ohne
# Netzwerk/npm-install auskommt. Nur Build-Caches werden ausgelassen.
echo "1/7  Code: $APP_DIR"
tar czf "$DEST/opt-kapbeni.tar.gz" \
    --exclude='*/__pycache__' \
    --exclude='*/.vite' \
    --exclude='*.tar.gz' \
    -C /opt kapbeni
echo "     -> $(du -h "$DEST/opt-kapbeni.tar.gz" | cut -f1)"

# ── 2) Datenbank ──────────────────────────────────────────────────────────
# pg_dump ist transaktional konsistent, kein Dienst-Stop noetig.
echo "2/7  Datenbank: $DB_NAME"
# Ausgabe nach stdout und als root umleiten — der User 'postgres' hat keine
# Schreibrechte im root-eigenen Zielverzeichnis.
sudo -u postgres pg_dump -Fc -d "$DB_NAME"  > "$DEST/db/${DB_NAME}.dump"
sudo -u postgres pg_dump      -d "$DB_NAME" | gzip -9 > "$DEST/db/${DB_NAME}.sql.gz"
sudo -u postgres pg_dumpall --globals-only > "$DEST/db/globals.sql"
TBL=$(sudo -u postgres pg_restore -l "$DEST/db/${DB_NAME}.dump" | grep -c 'TABLE DATA' || true)
echo "     -> $(du -h "$DEST/db/${DB_NAME}.dump" | cut -f1) custom + $(du -h "$DEST/db/${DB_NAME}.sql.gz" | cut -f1) sql.gz, $TBL Tabellen mit Daten"

# ── 3) Uploads ────────────────────────────────────────────────────────────
echo "3/7  Uploads"
tar czf "$DEST/uploads-kapbeni.tar.gz" -C "$(dirname "$UPLOADS_LIVE")" "$(basename "$UPLOADS_LIVE")"
echo "     -> live:   $(du -h "$DEST/uploads-kapbeni.tar.gz" | cut -f1)"
if [ -d "$UPLOADS_LEGACY" ]; then
    tar czf "$DEST/uploads-sattigitti-legacy.tar.gz" -C "$(dirname "$UPLOADS_LEGACY")" "$(basename "$UPLOADS_LEGACY")"
    echo "     -> legacy: $(du -h "$DEST/uploads-sattigitti-legacy.tar.gz" | cut -f1)"
fi

# ── 4) Meilisearch ────────────────────────────────────────────────────────
# Der Index wird von der API beim Start ohnehin neu aufgebaut
# ("[Meili] Reindexed ..."), der Snapshot ist also nur Bequemlichkeit.
echo "4/7  Meilisearch: $MEILI_DIR"
tar czf "$DEST/meilisearch.tar.gz" -C /opt "$(basename "$MEILI_DIR")"
echo "     -> $(du -h "$DEST/meilisearch.tar.gz" | cut -f1)"

# ── 5) Configs ────────────────────────────────────────────────────────────
echo "5/7  Configs"
cp -a "$ENV_FILE"                       "$DEST/config/kapbeni.env"
cp -a "$APP_DIR/ecosystem.config.js"    "$DEST/config/"
[ -f /etc/meilisearch.toml ] && cp -a /etc/meilisearch.toml "$DEST/config/"
[ -f /root/.pm2/dump.pm2 ]   && cp -a /root/.pm2/dump.pm2   "$DEST/config/pm2-dump.pm2"
[ -f /etc/samba/smb.conf ]   && cp -a /etc/samba/smb.conf   "$DEST/config/samba-smb.conf"
cp -a "$0" "$DEST/config/$(basename "$0")"

cp -a /etc/nginx/nginx.conf "$DEST/config/nginx/"
cp -aL /etc/nginx/sites-available "$DEST/config/nginx/"
[ -d /etc/nginx/conf.d ] && cp -a /etc/nginx/conf.d "$DEST/config/nginx/"
# Symlinks lassen sich nicht pruefsummen (Lehre aus dem Freeze vom 22.07.,
# dort schlugen 3 sites-enabled-Eintraege fehl) -> als Liste + Befehl sichern.
{
    echo "# Aktive vhosts zum Zeitpunkt des Freeze."
    echo "# Wiederherstellen mit:"
    echo "#   while read -r n; do ln -sfn /etc/nginx/sites-available/\$n /etc/nginx/sites-enabled/\$n; done < sites-enabled.txt"
    for l in /etc/nginx/sites-enabled/*; do [ -e "$l" ] && basename "$l"; done
} > "$DEST/config/nginx/sites-enabled.txt"

for u in meilisearch pm2-root; do
    systemctl cat "$u" >"$DEST/config/systemd/$u.service" 2>/dev/null || true
done

if [ -d /etc/letsencrypt ]; then
    # Ohne Zertifikate scheitert nginx -t nach dem Restore an den
    # ssl_certificate-Direktiven der wiederhergestellten vhosts.
    tar czf "$DEST/letsencrypt.tar.gz" -C /etc letsencrypt
    echo "     -> letsencrypt: $(du -h "$DEST/letsencrypt.tar.gz" | cut -f1)"
fi
echo "     -> configs gesichert"

# ── 6) MANIFEST ───────────────────────────────────────────────────────────
echo "6/7  MANIFEST"
{
cat <<HEADER
KapBeni — FULL FREEZE
=====================
Erstellt: $(date -u '+%Y-%m-%d %H:%M:%S') UTC   (Host: $(hostname), intern $(hostname -I | awk '{print $1}'))
Verzeichnis: $DEST
Erzeugt von: $(basename "$0")

STAND
-----
Layout nach der Umstellung auf /opt/kapbeni (Juli 2026):
  Frontend-Quelle + ausgelieferter Build : /opt/kapbeni/Kapbeni_Prod/src (+ /dist)
  Backend  API   : /opt/kapbeni/api    (pm2 kapbeni-api,   Port 3001)
  Backend  Admin : /opt/kapbeni/admin  (pm2 kapbeni-admin, Port 3002)
  Backend  KYC   : /opt/kapbeni/kyc    (pm2 kapbeni-kyc,   Port 8001, KYC_ENABLED=${KYC_ENABLED:-?})
  Secrets        : /etc/kapbeni.env
  Uploads        : $UPLOADS_LIVE
  nginx          : kapbeni.com + sattimgitti.transas24.com (:443) und :3003
                   teilen sich root /opt/kapbeni/Kapbeni_Prod/src/dist;
                   00-catchall weist unbekannte Hosts ab (444 / ssl_reject_handshake)

INHALT
------
opt-kapbeni.tar.gz              -> /opt/kapbeni  (komplett, inkl. node_modules und kyc/venv)
db/${DB_NAME}.dump              -> Postgres custom-format Dump (pg_restore), $TBL Tabellen mit Daten
db/${DB_NAME}.sql.gz            -> Postgres plain SQL Dump (psql)
db/globals.sql                  -> Rollen/Passwoerter (pg_dumpall --globals-only)
uploads-kapbeni.tar.gz          -> $UPLOADS_LIVE  (LIVE)
uploads-sattigitti-legacy.tar.gz-> $UPLOADS_LEGACY  (Altbestand, nicht mehr aktiv bedient)
meilisearch.tar.gz              -> $MEILI_DIR  (Index; wird beim API-Start ohnehin neu aufgebaut)
letsencrypt.tar.gz              -> /etc/letsencrypt  (Zertifikate + private Keys)
config/kapbeni.env              -> /etc/kapbeni.env  (SECRETS!)
config/ecosystem.config.js      -> PM2-Prozessdefinition
config/pm2-dump.pm2             -> PM2-Laufzeitzustand
config/meilisearch.toml         -> /etc/meilisearch.toml (enthaelt master_key)
config/samba-smb.conf           -> /etc/samba/smb.conf
config/nginx/                   -> nginx.conf, sites-available/, conf.d/, sites-enabled.txt
config/systemd/                 -> Unit-Dateien meilisearch, pm2-root
config/$(basename "$0")         -> dieses Freeze-Skript
SHA256SUMS.txt                  -> Pruefsummen ALLER Dateien (sha256sum -c SHA256SUMS.txt)

WIEDERHERSTELLUNG
-----------------
Voraussetzungen auf dem Zielsystem: nginx, postgresql, redis, node, pm2,
meilisearch-Binary unter /usr/local/bin/meilisearch.

0) Integritaet:  cd <freeze> && sha256sum -c SHA256SUMS.txt

1) Code:        tar -xzpf opt-kapbeni.tar.gz -C /opt
                # Bei abweichendem Zielpfad: kyc/venv neu anlegen, dessen
                # Shebangs zeigen absolut auf /opt/kapbeni/kyc/venv/bin/python.

2) Uploads:     mkdir -p /var/www/kapbeni
                tar -xzpf uploads-kapbeni.tar.gz -C /var/www/kapbeni
                chown -R www-data:www-data /var/www/kapbeni

3) Meili:       systemctl stop meilisearch
                tar -xzpf meilisearch.tar.gz -C /opt
                cp config/meilisearch.toml /etc/
                systemctl start meilisearch

4) Configs:     cp config/kapbeni.env /etc/kapbeni.env && chmod 600 /etc/kapbeni.env
                cp config/nginx/nginx.conf /etc/nginx/
                cp -r config/nginx/sites-available /etc/nginx/
                [ -d config/nginx/conf.d ] && cp -r config/nginx/conf.d /etc/nginx/
                tar -xzpf letsencrypt.tar.gz -C /etc
                while read -r n; do case "\$n" in '#'*) continue;; esac; \\
                  ln -sfn /etc/nginx/sites-available/\$n /etc/nginx/sites-enabled/\$n; \\
                done < config/nginx/sites-enabled.txt
                nginx -t && systemctl reload nginx

5) Datenbank:   # Das Freeze liegt bewusst auf 0600 (Secrets), der User
                # 'postgres' kann die Dateien also NICHT selbst oeffnen.
                # Darum per stdin einlesen — root oeffnet, postgres liest den fd.
                sudo -u postgres psql < db/globals.sql            # Rolle '$DB_USER'
                sudo -u postgres createdb -O $DB_USER $DB_NAME    # falls DB fehlt
                sudo -u postgres pg_restore -d $DB_NAME --clean --if-exists < db/${DB_NAME}.dump

                # Alternative (plain SQL):
                #   zcat db/${DB_NAME}.sql.gz | sudo -u postgres psql -d $DB_NAME
                # Inhalt vorab pruefen (als root):  pg_restore -l db/${DB_NAME}.dump

6) Dienste:     cp config/pm2-dump.pm2 /root/.pm2/dump.pm2
                pm2 resurrect && pm2 save
                # alternativ: pm2 start /opt/kapbeni/ecosystem.config.js && pm2 save
                pm2 startup   # falls pm2-root Unit noch nicht existiert

7) Pruefen:     curl -s -o /dev/null -w '%{http_code}\\n' http://localhost:3001/api/health
                curl -s -o /dev/null -w '%{http_code}\\n' http://localhost:3002/admin
                curl -s -o /dev/null -w '%{http_code}\\n' http://localhost:3003/

HINWEISE
--------
- Dieses Archiv enthaelt KLARTEXT-SECRETS (config/kapbeni.env, meilisearch.toml
  master_key, letsencrypt private keys). Entsprechend behandeln.
- Alle Dateien liegen auf 0600/root. Werkzeuge, die als anderer User laufen
  (pg_restore/psql als 'postgres'), koennen sie nicht direkt oeffnen —
  deshalb in Schritt 5 die Umleitung per "<" statt -f/Dateiargument.
- Bei Migration auf neue Domains/IP: Zertifikate besser per certbot neu
  ausstellen statt letsencrypt.tar.gz einzuspielen.
- DB-Rolle, DB-Name und JWT_SECRET heissen weiterhin "sattigitti" — das ist
  Absicht, nicht vergessener Rest. Beim Umzug bewusst entscheiden.
HEADER

# ── Firewall: liegt ausserhalb des Tarball-Umfangs ────────────────────────
# ufw haelt seine Regeln unter /etc/ufw und /lib/ufw, nicht in /opt oder in
# der DB. Ohne diesen Abschnitt stuende eine wiederhergestellte Maschine
# entweder offen oder ausgesperrt da. Deshalb der Stand im Klartext, zum
# Nachbauen von Hand.
cat <<'UFWKOPF'

FIREWALL (ufw) — NICHT im Tarball enthalten, muss beim Restore neu gesetzt werden
--------------------------------------------------------------------------------
UFWKOPF
if command -v ufw >/dev/null 2>&1; then
    echo "Stand zum Zeitpunkt dieses Freeze (\`ufw status verbose\`):"
    echo
    ufw status verbose 2>/dev/null | sed 's/^/  /'
    echo
    echo "Nachbauen (SSH-Regel steht bewusst zuerst — vor 'ufw enable' setzen,"
    echo "sonst sperrt man sich aus). Quelle: \`ufw show added\`, das genau die"
    echo "Befehle ausgibt, mit denen die Regeln angelegt wurden:"
    echo
    # 'ufw show added' liefert die Regeln als fertige Befehlszeilen. Frueher
    # wurde hier 'ufw status numbered' zerlegt — das ergab Unsinn wie
    # "ufw allow 1]", weil die laufende Nummer als Feld mitgezaehlt wurde.
    ufw show added 2>/dev/null | grep -E '^ufw ' | sort -t' ' -k3 \
      | awk '/ 22\/tcp|\/ssh/ {print "  "$0; next} {spaeter[n++]=$0}
             END {for(i=0;i<n;i++) print "  "spaeter[i]}'
    echo "  ufw default deny incoming"
    echo "  ufw default allow outgoing"
    echo "  ufw enable"
else
    echo "ufw ist auf diesem Host nicht installiert."
fi
} > "$DEST/MANIFEST.txt"

# ── 7) Pruefsummen ────────────────────────────────────────────────────────
# -type f schliesst Symlinks aus, die sich nicht pruefsummen lassen.
echo "7/7  SHA256SUMS"
( cd "$DEST" && find . -type f ! -name SHA256SUMS.txt -print0 \
    | sort -z | xargs -0 sha256sum > SHA256SUMS.txt )
echo "     -> $(wc -l < "$DEST/SHA256SUMS.txt") Dateien"

chmod -R go-rwx "$DEST"

echo ""
echo "══ FERTIG ══"
echo "Ablageort: $DEST"
echo "Groesse:   $(du -sh "$DEST" | cut -f1)"
echo ""
echo "Pruefen mit:  cd $DEST && sha256sum -c SHA256SUMS.txt"
