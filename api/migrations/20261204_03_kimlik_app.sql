-- Kimlik-Kontrolle mit der Android-App (Sitzung 17, 04.12.2026), Route routes/kimlikApp.js.
-- Vorher: pg_dump -Fc nach /root/db-sicherung/
-- - kimlik_app_kodlari: Kopplungs-Code (nur HMAC), Oturum + Nonce (AA), Ablauf, Fehlversuche, Status
-- - kimlik_app_sonuclari: Ergebnis je Prüfung (Verfahren, DSC-/CSCA-Fingerprint, AA/CA-Art, App-Version,
--   Kontrollliste ohne personenbezogene Daten). Keine Chip-Rohdaten, kein Name/Geburtsdatum, keine Gesichtswerte.
-- - users.kimlik_kontrol_yontemi/-zamani: letztes erfolgreiches Verfahren ('nfc' | 'nfc_yuz').
--   Bei Erfolg zusätzlich tc_dogrulama_durumu='dogrulandi' (bestehende Anzeigen „doğrulandı“).
BEGIN;
CREATE TABLE IF NOT EXISTS kimlik_app_kodlari (
  id          uuid PRIMARY KEY,
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kod_hash    char(64) NOT NULL,
  durum       varchar(12) NOT NULL DEFAULT 'acik'
              CHECK (durum IN ('acik','baslatildi','tamamlandi','iptal','kilitli')),
  kod_son     timestamptz NOT NULL,
  oturum      uuid UNIQUE,
  nonce       bytea,
  oturum_son  timestamptz,
  hata_sayisi smallint NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT NOW(),
  baslat_at   timestamptz,
  tamam_at    timestamptz
);
CREATE INDEX IF NOT EXISTS kimlik_app_kodlari_hash_idx ON kimlik_app_kodlari(kod_hash) WHERE durum='acik';
CREATE INDEX IF NOT EXISTS kimlik_app_kodlari_user_idx ON kimlik_app_kodlari(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS kimlik_app_sonuclari (
  id          serial PRIMARY KEY,
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kod_id      uuid REFERENCES kimlik_app_kodlari(id) ON DELETE SET NULL,
  durum       varchar(12) NOT NULL CHECK (durum IN ('dogrulandi','hatali')),
  yontem      varchar(12) CHECK (yontem IN ('nfc','nfc_yuz')),
  dsc_sha256  char(64),
  csca_sha256 char(64),
  aa_turu     varchar(16) CHECK (aa_turu IN ('aa_rsa','aa_ecdsa','ca_cihazda')),
  uygulama    varchar(20),
  kontroller  jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS kimlik_app_sonuclari_user_idx ON kimlik_app_sonuclari(user_id, id DESC);

ALTER TABLE users ADD COLUMN IF NOT EXISTS kimlik_kontrol_yontemi varchar(12);
ALTER TABLE users ADD COLUMN IF NOT EXISTS kimlik_kontrol_zamani timestamptz;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='users_kimlik_kontrol_yontemi_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_kimlik_kontrol_yontemi_check
      CHECK (kimlik_kontrol_yontemi IS NULL OR kimlik_kontrol_yontemi IN ('nfc','nfc_yuz'));
  END IF;
END $$;

ALTER TABLE kimlik_app_kodlari OWNER TO sattigitti;
ALTER TABLE kimlik_app_sonuclari OWNER TO sattigitti;
GRANT SELECT, INSERT, UPDATE, DELETE ON kimlik_app_kodlari, kimlik_app_sonuclari, users TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE kimlik_app_sonuclari_id_seq TO sattigitti;
COMMIT;
