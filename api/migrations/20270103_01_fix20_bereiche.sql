-- Fix 20 (12.12.2026, Burak): Bereiche Araç, Emlak und Kiralama ausblenden – nicht entfernen.
-- Schalter je Bereich, Standard 0 (= ausgeblendet). Admin › Kategoriler › „Bölüm görünürlüğü“, Logik api/src/lib/bereich.js.
-- Kategorien, İlanlar und Einstellungen bleiben unverändert; Schalter auf 1 stellt alles wie vorher her.
INSERT INTO site_ayarlari(anahtar, deger) VALUES
  ('bereich_arac_goster', '0'),
  ('bereich_emlak_goster', '0'),
  ('bereich_kiralama_goster', '0')
ON CONFLICT (anahtar) DO NOTHING;
