-- Stufe D1 (02.12.2026): T.C.-Prüfmodul (services/tcDogrulama.js).
-- Vorher: /usr/local/sbin/kapbeni-freeze.sh
-- - tc_hmac: HMAC-SHA256 mit Server-Schlüssel (Dublettenprüfung), ersetzt tc_no_hash bei neuem Speichern
-- - tc_dogrulama_durumu: 'yok' | 'bekliyor' | 'dogrulandi' | 'hatali'
-- - tc_dogrulandi: true NUR bei 'dogrulandi' (Prüfziffer allein zählt nicht)
-- Altbestand mit tc_no_hash → 'bekliyor' (Verfahren 'algoritma'). tc_no_hash bleibt als Spalte.
-- Alte „doğrulandı“-Herleitung aus kyc_dogrulandi/e_devlet_dogrulandi (Selfie-KYC, simulierte OTP)
-- gilt nicht mehr als T.C.-Prüfung.
BEGIN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tc_hmac varchar(64);
ALTER TABLE users ADD COLUMN IF NOT EXISTS tc_dogrulama_durumu varchar(12) NOT NULL DEFAULT 'yok';
ALTER TABLE users ADD COLUMN IF NOT EXISTS tc_dogrulama_zamani timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tc_dogrulama_yontemi varchar(20);
ALTER TABLE users ADD COLUMN IF NOT EXISTS tc_dogrulama_referans varchar(120);
ALTER TABLE users ADD COLUMN IF NOT EXISTS tc_dogrulandi boolean NOT NULL DEFAULT false;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='users_tc_dogrulama_durumu_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_tc_dogrulama_durumu_check
      CHECK (tc_dogrulama_durumu IN ('yok','bekliyor','dogrulandi','hatali'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS users_tc_hmac_idx ON users(tc_hmac);
UPDATE users SET tc_dogrulama_durumu='bekliyor', tc_dogrulama_yontemi='algoritma',
       tc_dogrulama_zamani=COALESCE(tc_dogrulama_zamani, updated_at, created_at)
 WHERE (tc_no_hash IS NOT NULL OR tc_hmac IS NOT NULL) AND tc_dogrulama_durumu='yok';
UPDATE users SET tc_dogrulandi=false WHERE tc_dogrulama_durumu<>'dogrulandi' AND tc_dogrulandi;
GRANT SELECT, INSERT, UPDATE, DELETE ON users TO sattigitti;
COMMIT;
