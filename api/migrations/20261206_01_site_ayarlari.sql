-- Einfache Website-Einstellungen, die der Admin pflegt (06.12.2026):
-- Social-Media-Links im Footer und Schalter für die Zahlungsleiste.
CREATE TABLE IF NOT EXISTS site_ayarlari (
  anahtar     text PRIMARY KEY,
  deger       text NOT NULL DEFAULT '',
  guncelleme  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO site_ayarlari(anahtar, deger) VALUES
  ('sosyal_instagram',''),('sosyal_tiktok',''),('sosyal_facebook',''),
  ('sosyal_youtube',''),('sosyal_x',''),('sosyal_nsosyal',''),
  ('odeme_logolari','1')
ON CONFLICT (anahtar) DO NOTHING;
GRANT SELECT, INSERT, UPDATE ON site_ayarlari TO sattigitti;
