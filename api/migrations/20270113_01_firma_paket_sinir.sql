-- Burak 24.12.2026: Anzeigenzahl je Firmenpaket, Pause nach Paketablauf (nichts wird gelöscht), Ankündigung 30 Tage vorher.
BEGIN;
ALTER TABLE super_fiyatlar ADD COLUMN IF NOT EXISTS ilan_siniri integer CHECK (ilan_siniri IS NULL OR ilan_siniri BETWEEN 1 AND 100000);
UPDATE super_fiyatlar SET ilan_siniri = CASE kod WHEN 'kurumsal_super_5' THEN 250 WHEN 'kurumsal_super_15' THEN 2000 WHEN 'kurumsal_super_40' THEN 5000 END
  WHERE kod IN ('kurumsal_super_5','kurumsal_super_15','kurumsal_super_40') AND ilan_siniri IS NULL;
-- Der gekaufte Wert steht am Kontingent: spätere Änderungen der Preisliste berühren laufende Pakete nicht.
ALTER TABLE super_kontingent ADD COLUMN IF NOT EXISTS ilan_siniri integer;
ALTER TABLE super_kontingent ADD COLUMN IF NOT EXISTS bitis_uyari_at timestamptz;
UPDATE super_kontingent k SET ilan_siniri=f.ilan_siniri FROM super_fiyatlar f WHERE f.id=k.super_fiyat_id AND k.ilan_siniri IS NULL;
-- Nur automatisch pausierte Anzeigen kommen mit einem neuen Paket von selbst zurück.
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS paket_durak_at timestamptz;
CREATE INDEX IF NOT EXISTS ilanlar_paket_durak_idx ON ilanlar(user_id) WHERE paket_durak_at IS NOT NULL;
CREATE OR REPLACE FUNCTION kb_paket_durak_temizle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.ilan_durum IS DISTINCT FROM OLD.ilan_durum AND NEW.paket_durak_at IS NOT DISTINCT FROM OLD.paket_durak_at THEN NEW.paket_durak_at := NULL; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_kb_paket_durak ON ilanlar;
CREATE TRIGGER trg_kb_paket_durak BEFORE UPDATE OF ilan_durum ON ilanlar FOR EACH ROW EXECUTE FUNCTION kb_paket_durak_temizle();
CREATE TABLE IF NOT EXISTS firma_sinir_durum (
  user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  duyuru_at timestamptz,        -- Ankündigung „Grenze ändert sich“ gesendet
  asim_at timestamptz,          -- über der Grenze seit
  bitis_at timestamptz,         -- ab dann wird pausiert
  hatirlatma_at timestamptz,
  durak_sinir integer           -- Grenze beim Pausieren; erst eine höhere Grenze holt Anzeigen zurück
);
GRANT SELECT, INSERT, UPDATE, DELETE ON firma_sinir_durum TO sattigitti;
COMMIT;
