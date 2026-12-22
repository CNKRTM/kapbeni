-- Fix 35 (Burak 22.12.2026): Stückzahl je İlan, dauerhafte Einstell-Grenzen, automatische Pause.
-- Idempotent. Vorher /usr/local/sbin/kapbeni-freeze.sh.
BEGIN;
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS stok_adet integer NOT NULL DEFAULT 1;       -- noch verfügbar (0 nur bei satildi)
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS satilan_adet integer NOT NULL DEFAULT 0;    -- vom Verkäufer als verkauft gemeldet
UPDATE ilanlar SET stok_adet=0, satilan_adet=1 WHERE ilan_durum='satildi' AND stok_adet=1 AND satilan_adet=0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ilanlar_stok_check') THEN
    ALTER TABLE ilanlar ADD CONSTRAINT ilanlar_stok_check CHECK (stok_adet BETWEEN 0 AND 99999 AND satilan_adet >= 0);
  END IF;
END $$;

-- Zähler der Einstell-Vorgänge: bleibt stehen, wenn ein İlan gelöscht wird (sonst Löschen + neu = Grenze umgangen).
CREATE TABLE IF NOT EXISTS ilan_verme_kaydi (
  id           bigserial PRIMARY KEY,
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tekrar_onay  boolean NOT NULL DEFAULT false,      -- „Farklı ürün“ trotz Ähnlichkeit bestätigt
  olusturma    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ilan_verme_kaydi_idx ON ilan_verme_kaydi (user_id, olusturma DESC);

ALTER TABLE users ADD COLUMN IF NOT EXISTS ilan_durak_bitis timestamptz;                 -- Einstellen pausiert bis (auffälliges Tempo)
ALTER TABLE ilan_verme_kaydi OWNER TO sattigitti;   -- Migration läuft als postgres, die API als sattigitti
COMMIT;
