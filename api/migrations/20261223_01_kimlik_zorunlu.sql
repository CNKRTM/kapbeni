-- Paket 26-K (08.12.2026): Kimlik-Pflicht für alle, Dokumenttyp, 2-Tage-Erinnerung.
-- Nur neue Spalten (idempotent), keine Datenänderung am Bestand.
ALTER TABLE kimlik_bekleme ADD COLUMN IF NOT EXISTS hatirlatma_son_at timestamptz;

-- Dokumenttyp der geprüften Kimlik: tc_kimlik | yabanci_kimlik | pasaport | kimlik_karti (fremde ID-Karte)
ALTER TABLE users ADD COLUMN IF NOT EXISTS kimlik_belge_turu varchar(20);
-- Ausstellerstaat aus der MRZ (ICAO-Code, z. B. TUR, DEU)
ALTER TABLE users ADD COLUMN IF NOT EXISTS kimlik_belge_ulke varchar(3);
-- Art der türkischen Kennnummer: tckn | ykn (Yabancı Kimlik Numarası, beginnt mit 99)
ALTER TABLE users ADD COLUMN IF NOT EXISTS kimlik_no_turu varchar(4);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='users_kimlik_belge_turu_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_kimlik_belge_turu_check
      CHECK (kimlik_belge_turu IS NULL OR kimlik_belge_turu IN ('tc_kimlik','yabanci_kimlik','pasaport','kimlik_karti'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='users_kimlik_no_turu_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_kimlik_no_turu_check CHECK (kimlik_no_turu IS NULL OR kimlik_no_turu IN ('tckn','ykn'));
  END IF;
END $$;
