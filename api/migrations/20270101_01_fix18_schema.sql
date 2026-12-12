-- Fix 18 (12.12.2026), Teil 1/3: Schema für den Kategoriebaum nach Google Product Taxonomy.
-- google_taksonomi = Referenz (nur intern). kategoriler bekommt google_id, Zuordnungsart, Quelle, Pfad (yol),
-- Prüffall (kontrol) und Suchwörter (es_anlamlar). Ebenen bis 4. Pfad und Ebene pflegt ein Trigger.
BEGIN;
CREATE TABLE IF NOT EXISTS google_taksonomi (
  id       integer PRIMARY KEY,                 -- Google-ID (stabil über Versionen)
  ust_id   integer REFERENCES google_taksonomi(id) DEFERRABLE INITIALLY DEFERRED,
  ebene    smallint NOT NULL CHECK (ebene BETWEEN 1 AND 7),
  yol_tr   text NOT NULL,
  yol_en   text NOT NULL,
  ad       jsonb NOT NULL,                      -- Google-Namen {tr,en,de,ru,ar}, nur intern
  durum    text NOT NULL DEFAULT 'normal' CHECK (durum IN ('normal','haric','pruefen')),
  grund    text,
  surum    text NOT NULL DEFAULT '2021-09-21'
);
CREATE INDEX IF NOT EXISTS google_taksonomi_ust_idx ON google_taksonomi(ust_id);

ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS google_id integer REFERENCES google_taksonomi(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS google_eslesme text
  CHECK (google_eslesme IN ('exakt','aehnlich','ust','marka_model','yok'));
ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS kaynak text NOT NULL DEFAULT 'kapbeni'
  CHECK (kaynak IN ('kapbeni','google','yz'));
ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS yol integer[];                       -- IDs Ebene 1 … diese Kategorie
ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS kontrol boolean NOT NULL DEFAULT false; -- Prüffall: bleibt inaktiv, Admin schaltet einzeln frei
ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS kontrol_grund text;
ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS es_anlamlar text[] NOT NULL DEFAULT '{}'; -- Suchwörter (TR, mit ASCII-Varianten)
UPDATE kategoriler SET kaynak = 'yz' WHERE yz_olusturdu AND kaynak = 'kapbeni';
CREATE INDEX IF NOT EXISTS kategoriler_google_idx ON kategoriler(google_id);
CREATE UNIQUE INDEX IF NOT EXISTS kategoriler_google_kaynak_uq ON kategoriler(google_id) WHERE kaynak = 'google';
CREATE INDEX IF NOT EXISTS kategoriler_yol_gin ON kategoriler USING gin(yol);
ALTER TABLE kategoriler DROP CONSTRAINT IF EXISTS kategoriler_level_chk;
ALTER TABLE kategoriler ADD CONSTRAINT kategoriler_level_chk CHECK (level BETWEEN 1 AND 4);

-- Pfad für den Bestand
WITH RECURSIVE b AS (
  SELECT id, ARRAY[id] AS yol FROM kategoriler WHERE COALESCE(parent_id, ust_id) IS NULL
  UNION ALL
  SELECT k.id, b.yol || k.id FROM kategoriler k JOIN b ON COALESCE(k.parent_id, k.ust_id) = b.id
)
UPDATE kategoriler k SET yol = b.yol FROM b WHERE b.id = k.id;

-- Pfad und Ebene automatisch: beim Anlegen und beim Umhängen (auch für den ganzen Teilbaum)
CREATE OR REPLACE FUNCTION kb_kategori_yol() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE p integer; py integer[];
BEGIN
  p := COALESCE(NEW.parent_id, NEW.ust_id);
  IF p IS NULL THEN NEW.yol := ARRAY[NEW.id]; NEW.level := 1;
  ELSE
    SELECT yol INTO py FROM kategoriler WHERE id = p;
    IF py IS NULL THEN RAISE EXCEPTION 'Elternkategorie % ohne Pfad', p; END IF;
    IF NEW.id = ANY(py) THEN RAISE EXCEPTION 'Kategorie % kann nicht unter sich selbst hängen', NEW.id; END IF;
    NEW.yol := py || NEW.id; NEW.level := array_length(NEW.yol, 1);
  END IF;
  IF NEW.level > 4 THEN RAISE EXCEPTION 'En fazla 4 seviye'; END IF;
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS trg_kategori_yol ON kategoriler;
CREATE TRIGGER trg_kategori_yol BEFORE INSERT OR UPDATE OF parent_id, ust_id ON kategoriler
  FOR EACH ROW EXECUTE FUNCTION kb_kategori_yol();

CREATE OR REPLACE FUNCTION kb_kategori_yol_alt() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  IF NEW.yol IS DISTINCT FROM OLD.yol THEN
    UPDATE kategoriler c SET yol = NEW.yol || c.yol[array_position(c.yol, NEW.id) + 1 :],
                             level = array_length(NEW.yol, 1) + array_length(c.yol, 1) - array_position(c.yol, NEW.id)
     WHERE c.yol @> ARRAY[NEW.id] AND c.id <> NEW.id;
  END IF;
  RETURN NULL;
END $f$;
DROP TRIGGER IF EXISTS trg_kategori_yol_alt ON kategoriler;
CREATE TRIGGER trg_kategori_yol_alt AFTER UPDATE OF parent_id, ust_id ON kategoriler
  FOR EACH ROW EXECUTE FUNCTION kb_kategori_yol_alt();

GRANT SELECT ON google_taksonomi TO sattigitti;
GRANT SELECT, INSERT, UPDATE ON kategoriler TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE kategoriler_id_seq TO sattigitti;
COMMIT;
