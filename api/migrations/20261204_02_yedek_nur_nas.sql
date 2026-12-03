-- 03.12.2026 (GO Burak): Yedekleme nur noch auf das externe NAS (wie Cankartim), R2 ist kein
-- Sicherungsziel mehr. Dazu entfallen die Entegrasyonlar „SMTP E-Posta“ (Mails nur über Resend)
-- und „Google ile Giriş (Admin)“. R2 für Medien (provider r2, Tabelle medya_r2) bleibt unberührt.
-- Vorher: pg_dump von entegrasyon_ayarlari, yedek_ayarlari, yedek_dosyalari
-- (/root/db-sicherung/vor-yedek-nur-nas-*.dump).
BEGIN;
-- Nur leere/ungenutzte Zeilen: google_admin war disabled, ohne Geheimnis (nur clientId/redirectUris
-- im config); smtp und r2_yedek hatten keine Zeile.
DELETE FROM entegrasyon_ayarlari
 WHERE provider IN ('google_admin', 'smtp', 'r2_yedek')
   AND mod = 'disabled' AND credentials IS NULL;
-- R2-Schalter aus den Zielen entfernen
UPDATE yedek_ayarlari SET deger = deger - 'r2', updated_at = now() WHERE anahtar = 'hedefler' AND deger ? 'r2';
-- Hauptbuch: nur noch yerel/nas (die Tabelle hatte keine r2-Zeilen)
ALTER TABLE yedek_dosyalari DROP CONSTRAINT IF EXISTS yedek_dosyalari_hedef_check;
ALTER TABLE yedek_dosyalari ADD CONSTRAINT yedek_dosyalari_hedef_check CHECK (hedef IN ('yerel', 'nas'));
COMMIT;
