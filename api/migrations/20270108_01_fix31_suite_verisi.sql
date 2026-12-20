-- Fix 31 (Punkt 2, Burak 20.12.2026): Was die Test-Suite anlegt, ist öffentlich nie zu sehen.
-- Idempotent, ändert keine bestehenden Daten. Vorher /usr/local/sbin/kapbeni-freeze.sh.
--
-- Erkennung: Die Testinstanz (API :3911, Admin :3922) und die Testprozesse verbinden sich mit
-- application_name 'kapbeni-suite…' (Suite-Skript setzt PGAPPNAME, api/src/db/pool.js setzt es in der
-- Testinstanz). Der Trigger markiert jede dort angelegte Zeile in ilanlar und kategoriler mit suite_verisi.
-- Die öffentliche API (pm2) blendet solche Zeilen aus Listen, Suche, Süper-Leisten, Startseite,
-- Kategorie-Baum und -Zählern aus (lib/oeffentlich.js suiteSql, routes/kategoriler.js, Meili-Feld suite).
BEGIN;

ALTER TABLE ilanlar     ADD COLUMN IF NOT EXISTS suite_verisi boolean NOT NULL DEFAULT false;
ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS suite_verisi boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION kb_suite_isaretle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('application_name', true) LIKE 'kapbeni-suite%' THEN
    NEW.suite_verisi := true;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_kb_suite_ilan ON ilanlar;
CREATE TRIGGER trg_kb_suite_ilan BEFORE INSERT ON ilanlar FOR EACH ROW EXECUTE FUNCTION kb_suite_isaretle();
DROP TRIGGER IF EXISTS trg_kb_suite_kategori ON kategoriler;
CREATE TRIGGER trg_kb_suite_kategori BEFORE INSERT ON kategoriler FOR EACH ROW EXECUTE FUNCTION kb_suite_isaretle();

CREATE INDEX IF NOT EXISTS ilanlar_suite_verisi_idx ON ilanlar (id) WHERE suite_verisi;

COMMIT;
