# Kap Beni – Notfallblatt Sicherung / Wiederherstellung

Ausdrucken und zusammen mit dem Schlüssel aufbewahren. Alle Pfade auf der VM `kapbeni.com` (Tailscale 100.96.249.76).

## 0. Ohne diese Dinge geht nichts
- Schlüsseldatei `/etc/kapbeni-yedek/yedek.anahtar` (openssl, AES-256). Kopie auf Papier / im Passwortmanager. Fingerabdruck steht in Admin → Yedekleme → Yapılandırma.
- Zugang zum externen NAS (rsync/ssh, Schlüssel `/root/.ssh/kapbeni_yedek`). Das NAS ist das einzige Fernziel (wie bei Cankartim); R2 ist seit 03.12.2026 kein Sicherungsziel mehr (der R2-Bucket `kapbeni-medya` spiegelt nur Medien und ist keine Sicherung).

## 1. Lage prüfen (nur lesen)
```
/opt/kapbeni/ops/yedekleme/denetim.sh          # Units, Riegel, Hauptbuch gegen Platte
sudo -u postgres psql -d sattigitti_db -c "select id,tur,durum,bitis,hedefler from yedek_gecmisi order by id desc limit 5"
```

## 2. Vor jedem Eingriff einfrieren
```
/opt/kapbeni/ops/yedekleme/dondur.sh acil      # verschlüsselter Freeze, an das NAS mit Rücklese
```

## 3. Datenbank zurückholen – immer zuerst in die Wegwerf-DB
- Admin → Yedekleme → Geri yükleme → „Tam geri yükleme“ (letzte Nacht) oder „PITR“ (Minute wählen, vorher „Kuru çalışma“).
- Per Hand: `ops/yedekleme/geri-yukle.sh --rel <full/...tar.zst.enc> --smoke 3913`
  bzw. `ops/yedekleme/postgres/pitr-geri-yukle.sh --hedef "2026-12-04 10:15:00+03" --uzak`
- Ergebnis liegt in `sattigitti_geri`. Zahlen prüfen (users, ilanlar, kategoriler, admin_users).

## 4. Umschalten auf den wiederhergestellten Stand (bewusst, von Hand, nur Burak)
Die Oberfläche schreibt nie über die Live-DB. Wenn `sattigitti_geri` stimmt:
```
pm2 stop kapbeni-api kapbeni-admin
sudo -u postgres pg_dump -Fc sattigitti_db > /root/db-sicherung/vor-umschalten-$(date +%Y%m%d-%H%M).dump
sudo -u postgres psql -c "ALTER DATABASE sattigitti_db RENAME TO sattigitti_alt_$(date +%Y%m%d)"
sudo -u postgres psql -c "ALTER DATABASE sattigitti_geri RENAME TO sattigitti_db"
pm2 start kapbeni-api kapbeni-admin && curl -s localhost:3001/api/health
```
Danach Meilisearch neu indexieren (Admin → Ayarlar) und `sattigitti_alt_*` erst nach Tagen löschen.

## 5. Einzelnen Kunden zurückholen
Admin → Geri yükleme → „Seçici geri yükleme“ (Quelle `sattigitti_geri`, nur INSERT, Bestätigungswort GERİ YÜKLE, nur Süper Admin). KVKK-gelöschte Konten werden nie zurückgeholt. Fotos: aus dem Uploads-Archiv von Hand.

## 6. Server komplett verloren
1. Neue VM, Repo klonen, Postgres 16, `/etc/kapbeni-yedek/yedek.anahtar` zurücklegen.
2. Letzte Sicherung vom NAS holen: `rsync -e "ssh -i KEY" nutzer@host:full/JJJJ/MM/TT/<datei> .` (ohne NAS-Zugang gibt es keine Fernkopie).
3. Entschlüsseln und entpacken:
   `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:/etc/kapbeni-yedek/yedek.anahtar -in X.tar.zst.enc | zstd -d | tar x`
4. `MANIFEST` lesen; `sattigitti_db.dump` mit `pg_restore --no-owner --role=sattigitti -d sattigitti_db` einspielen; `etc/` (Konfiguration) und Uploads-Archiv zurücklegen.
5. Achtung: das Freeze-Archiv enthält `/etc/kapbeni.env` – nur verschlüsselt weitergeben.

## 7. Ausschalten
Admin → „Pasif yap“, dann `ops/yedekleme/devre-disi.sh --evet` (Timer, archive_command, Slot). Sicherungen bleiben erhalten.
