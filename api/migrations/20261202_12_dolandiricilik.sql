-- ════════════════════════════════════════════════════════════════════════════
--  Stufe G3 (09, 02.12.2026): Betrugsschutz ohne güvence/Zahlung.
--  - kullanici_engeller: Nutzer blockieren (keine Konversation/Nachricht/Teklif mehr)
--  - ilan_fotograflar.sha256/dhash: doppelte Fotos über verschiedene Konten erkennen
--  - sikayet.konusma_id/sikayet_edilen_id: Meldung aus dem Chat (z. B. Dolandırıcılık şüphesi)
--  - risk_bayraklari: Kontext (ilan_id, kaynak) + Index für die Admin-Liste „Riskli Hesaplar“
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE TABLE IF NOT EXISTS kullanici_engeller (
  id          bigserial PRIMARY KEY,
  engelleyen  integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  engellenen  integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT NOW(),
  CONSTRAINT kullanici_engeller_tek UNIQUE (engelleyen, engellenen),
  CONSTRAINT kullanici_engeller_kendi CHECK (engelleyen <> engellenen)
);
CREATE INDEX IF NOT EXISTS kullanici_engeller_engellenen_idx ON kullanici_engeller(engellenen);

ALTER TABLE ilan_fotograflar ADD COLUMN IF NOT EXISTS sha256 varchar(64);
ALTER TABLE ilan_fotograflar ADD COLUMN IF NOT EXISTS dhash varchar(16);
CREATE INDEX IF NOT EXISTS ilan_fotograflar_sha256_idx ON ilan_fotograflar(sha256) WHERE sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS ilan_fotograflar_dhash_idx ON ilan_fotograflar(dhash) WHERE dhash IS NOT NULL;

ALTER TABLE sikayet ADD COLUMN IF NOT EXISTS konusma_id integer REFERENCES konusmalar(id) ON DELETE SET NULL;
ALTER TABLE sikayet ADD COLUMN IF NOT EXISTS sikayet_edilen_id integer REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS sikayet_edilen_idx ON sikayet(sikayet_edilen_id) WHERE sikayet_edilen_id IS NOT NULL;

ALTER TABLE risk_bayraklari ADD COLUMN IF NOT EXISTS ilan_id integer REFERENCES ilanlar(id) ON DELETE SET NULL;
ALTER TABLE risk_bayraklari ADD COLUMN IF NOT EXISTS kaynak varchar(40);
ALTER TABLE risk_bayraklari ADD COLUMN IF NOT EXISTS cozuldu boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS risk_bayraklari_kullanici_idx ON risk_bayraklari(kullanici_id, olusturma_tarihi DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON kullanici_engeller TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE kullanici_engeller_id_seq TO sattigitti;
GRANT SELECT, INSERT, UPDATE, DELETE ON risk_bayraklari TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE risk_bayraklari_id_seq TO sattigitti;

COMMIT;
