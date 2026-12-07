-- Info-Mail „İlanınız yayında“ (Burak 07.12.2026), lib/ilanYayindaMail.js
-- ilanlar.yayinda_mail_at: Zeitpunkt, zu dem die Anzeige für die Mail abgearbeitet wurde (je Anzeige einmal)
-- ilanlar.yayinda_mail_durum: gonderildi | log | hata | atlandi:<grund>
-- users.dil: Oberflächensprache aus SPA/App (Header X-Kb-Dil), für Mails
-- Idempotent.
BEGIN;
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS yayinda_mail_at timestamptz;
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS yayinda_mail_durum varchar(30);
ALTER TABLE users ADD COLUMN IF NOT EXISTS dil varchar(5);

-- Bestand: alle Anzeigen, die schon veröffentlicht sind oder waren, gelten als erledigt
-- (keine nachträglichen Mails). Wartende (kimlik_bekliyor, moderasyonda) bekommen die Mail,
-- sobald sie aktiv werden.
UPDATE ilanlar SET yayinda_mail_at = now(), yayinda_mail_durum = 'atlandi:bestand'
 WHERE yayinda_mail_at IS NULL AND ilan_durum NOT IN ('kimlik_bekliyor', 'moderasyonda');

-- Cron-Abfrage: nur offene Zeilen
CREATE INDEX IF NOT EXISTS ilanlar_yayinda_mail_bekleyen_idx ON ilanlar (id) WHERE yayinda_mail_at IS NULL;

-- Schalter im Admin (Entegrasyonlar): an
INSERT INTO site_ayarlari(anahtar, deger) VALUES ('ilan_yayinda_eposta', '1') ON CONFLICT (anahtar) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON ilanlar, users, site_ayarlari TO sattigitti;
COMMIT;
