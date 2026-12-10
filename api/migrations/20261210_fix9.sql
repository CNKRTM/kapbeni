-- Fix-Paket 9 (10.12.2026), G5: Süper-Kontingent für Gewerbekonten ohne Zahlung (Kulanz/Test) aus dem Admin.
-- Neue Spalten an super_kontingent; bestehende Zeilen bleiben unverändert (kaynak='siparis').
BEGIN;

ALTER TABLE super_kontingent
  ADD COLUMN IF NOT EXISTS kaynak varchar(12) NOT NULL DEFAULT 'siparis',
  ADD COLUMN IF NOT EXISTS admin_id integer REFERENCES admin_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sebep text,
  ADD COLUMN IF NOT EXISTS iptal_sebebi text,
  ADD COLUMN IF NOT EXISTS iptal_admin_id integer REFERENCES admin_users(id) ON DELETE SET NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'super_kontingent_kaynak_check') THEN
    ALTER TABLE super_kontingent ADD CONSTRAINT super_kontingent_kaynak_check CHECK (kaynak IN ('siparis', 'admin'));
  END IF;
  -- Admin-Kontingent: Begründung Pflicht, keine Bestellung
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'super_kontingent_admin_check') THEN
    ALTER TABLE super_kontingent ADD CONSTRAINT super_kontingent_admin_check
      CHECK (kaynak <> 'admin' OR (siparis_id IS NULL AND sebep IS NOT NULL AND length(btrim(sebep)) >= 5));
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON super_kontingent TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE super_kontingent_id_seq TO sattigitti;

COMMIT;
