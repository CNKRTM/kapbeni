-- ════════════════════════════════════════════════════════════════════════════
--  P1 Hero-Slider: hero_slider wird die einzige Quelle der Startseiten-Folien (07.12.2026)
--  - kategori_slug: Hauptkategorie der Folie (Label, Mini-Karte, „Yakında“-Etikett)
--  - etiket: Label über der Überschrift (leer = Kategoriename)
--  - cta2_text/cta2_link: zweiter Knopf (bis zu 2 Knöpfe je Folie)
--  - ceviri: Übersetzungen je Sprache, z. B. {"de":{"baslik":"…","alt_baslik":"…","etiket":"…",
--    "cta_text":"…","cta2_text":"…"}, "en":{…}}. Türkisch steht in den bisherigen Spalten
--    (Standard und Rückfall). Erlaubte Sprachen: de, en, ar, ru, uk, az.
--  Nur Struktur, keine Datenänderung außer kategori_slug aus vorhandenem cta_link.
--  Inhalte übernimmt api/scripts/seed-vitrin-kategori.js.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;
ALTER TABLE hero_slider ADD COLUMN IF NOT EXISTS kategori_slug varchar(80);
ALTER TABLE hero_slider ADD COLUMN IF NOT EXISTS etiket varchar(60);
ALTER TABLE hero_slider ADD COLUMN IF NOT EXISTS cta2_text varchar(100);
ALTER TABLE hero_slider ADD COLUMN IF NOT EXISTS cta2_link varchar(300);
ALTER TABLE hero_slider ADD COLUMN IF NOT EXISTS ceviri jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Bestehende Folien: Kategorie aus dem Ziel-Link ableiten (z. B. /kategori/elektronik?kelime=klima)
UPDATE hero_slider SET kategori_slug = substring(cta_link from '^/kategori/([a-z0-9-]+)')
 WHERE kategori_slug IS NULL AND cta_link ~ '^/kategori/[a-z0-9-]+';

GRANT SELECT, INSERT, UPDATE, DELETE ON hero_slider TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE hero_slider_id_seq TO sattigitti;
COMMIT;
