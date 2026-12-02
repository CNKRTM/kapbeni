-- UI A Stufe 2 (02.12.2026): Kayıt mit T.C. kimlik no + Doğum yılı, Telefon freiwillig.
-- Vorher: /usr/local/sbin/kapbeni-freeze.sh
-- - users.phone darf NULL sein (keine SMS-/GSM-Pflicht mehr; UNIQUE bleibt, NULL kollidiert nicht)
-- - users.tc_maske: nur die letzten 2 Ziffern sichtbar (Klartext wird nie gespeichert; Hash in tc_no_hash)
-- - users.dogum_yili: fuer den spaeteren NVI-Abgleich (Ad, Soyad, Doğum yılı, T.C.)
BEGIN;
ALTER TABLE users ALTER COLUMN phone DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tc_maske varchar(11);
ALTER TABLE users ADD COLUMN IF NOT EXISTS dogum_yili smallint;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='users_dogum_yili_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_dogum_yili_check CHECK (dogum_yili IS NULL OR dogum_yili BETWEEN 1900 AND 2100);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS users_tc_no_hash_idx ON users(tc_no_hash);
-- Rechte fuer den API-Benutzer (Tabelle gehoert sattigitti; zur Sicherheit wie in den uebrigen Migrationen)
GRANT SELECT, INSERT, UPDATE, DELETE ON users TO sattigitti;
COMMIT;
