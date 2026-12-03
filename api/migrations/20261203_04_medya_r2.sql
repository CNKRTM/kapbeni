-- v1.64: Medienspeicher R2 + 3-Monats-Regel (03.12.2026)
CREATE TABLE IF NOT EXISTS medya_r2 (
  key text PRIMARY KEY,                 -- <ordner>/<datei>, nur öffentliche Ordner
  durum text NOT NULL DEFAULT 'yuklendi' CHECK (durum IN ('yuklendi','silinecek')),
  boyut integer,
  guncellendi timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS medya_r2_silinecek ON medya_r2(durum) WHERE durum='silinecek';
-- Letzte Aktivität; Bestand startet heute, damit niemandes Bilder sofort fallen.
ALTER TABLE users ADD COLUMN IF NOT EXISTS son_giris_at timestamptz;
UPDATE users SET son_giris_at=NOW() WHERE son_giris_at IS NULL;
