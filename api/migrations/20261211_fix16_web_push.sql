-- ════════════════════════════════════════════════════════════════════════════
--  Fix 16 (11.12.2026, Burak „bauen fehler ausmerzen“): Web-Push (Browser-Benachrichtigungen)
--
--  1. web_push_abonelik: ein Browser-Abo (PushSubscription) je Endpoint. Gehört immer genau einem Konto
--     (Kontowechsel im selben Browser → Abo wandert zum neuen Konto, wie push_cihazlari.token).
--     dil = Sprache der Website beim Abonnieren (Push-Text in dieser Sprache), Rückfall Türkisch.
--     Keine IP, keine Inhalte; ua nur gekürzt (Diagnose im Admin).
--  2. push_log.web_abo_id: Protokoll und Dedupe je Ereignis (olay) und Browser-Abo
--     (gleiche Regel wie push_log_dedupe für App-Geräte).
--  3. site_ayarlari limit_kurumsal_ilan_saat: Stundenbremse für neue, verifizierte Kurumsal-Konten
--     mit aktivem Süper-Kontingent (Standard 30 statt 3 İlanlar/Stunde, lib/dolandiricilik.js).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE TABLE IF NOT EXISTS web_push_abonelik (
  id           serial PRIMARY KEY,
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint     text NOT NULL UNIQUE,
  p256dh       varchar(200) NOT NULL,
  auth         varchar(64) NOT NULL,
  dil          varchar(5) NOT NULL DEFAULT 'tr',
  ua           varchar(160),
  olusturma    timestamptz NOT NULL DEFAULT now(),
  son_gorulme  timestamptz NOT NULL DEFAULT now(),
  son_basari   timestamptz,
  hata_sayisi  smallint NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS web_push_abonelik_user ON web_push_abonelik(user_id);

ALTER TABLE push_log ADD COLUMN IF NOT EXISTS web_abo_id integer;
CREATE UNIQUE INDEX IF NOT EXISTS push_log_dedupe_web ON push_log(olay, web_abo_id)
  WHERE olay IS NOT NULL AND web_abo_id IS NOT NULL;

INSERT INTO site_ayarlari(anahtar, deger) VALUES ('limit_kurumsal_ilan_saat', '30')
  ON CONFLICT (anahtar) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON web_push_abonelik TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE web_push_abonelik_id_seq TO sattigitti;

COMMIT;
