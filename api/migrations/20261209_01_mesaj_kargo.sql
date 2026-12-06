-- Sammelliste 3, Punkt 2 (Burak 06.12.2026): Kargo-Nummer im Chat austauschen.
-- Kap Beni verfolgt KEINE Sendung: keine Statusabfrage, keine Kargo-API. Der Verkäufer teilt
-- Firma + Takip-Nummer, der Link führt auf die Takip-Seite der Kargo-Firma.
-- mesajlar.tip: 'metin' (Standard) | 'kargo'; mesajlar.ek: strukturierte Daten {firma, takip_no}.
ALTER TABLE mesajlar ADD COLUMN IF NOT EXISTS tip varchar(20) NOT NULL DEFAULT 'metin';
ALTER TABLE mesajlar ADD COLUMN IF NOT EXISTS ek jsonb;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mesajlar_tip_check') THEN
    ALTER TABLE mesajlar ADD CONSTRAINT mesajlar_tip_check CHECK (tip IN ('metin','kargo'));
  END IF;
END $$;
