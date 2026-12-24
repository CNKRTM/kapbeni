-- Burak 23.12.2026: Händler-Import (Datei, API-Schlüssel, KI-Agent) und Hilfe-Ticket. Idempotent. Vorher kapbeni-freeze.sh.
BEGIN;
CREATE TABLE IF NOT EXISTS ice_aktarim (
  id           serial PRIMARY KEY,
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kaynak       varchar(10) NOT NULL CHECK (kaynak IN ('dosya','api')),
  ad           varchar(200),
  bicim        varchar(30),                       -- erkanntes Format (nur intern)
  durum        varchar(14) NOT NULL DEFAULT 'taslak' CHECK (durum IN ('taslak','isleniyor','duraklatildi','bitti','iptal')),
  basliklar    jsonb NOT NULL DEFAULT '[]'::jsonb,
  eslestirme   jsonb NOT NULL DEFAULT '{}'::jsonb, -- Zielfeld → Spalte(n)
  ayar         jsonb NOT NULL DEFAULT '{}'::jsonb, -- Vorgaben: sehir, ilce, durum, teslim, pazarlik, kategori_map
  hak_onay_at  timestamptz,                        -- Händler hat Rechte an Texten/Fotos bestätigt
  mesaj        varchar(40),                        -- Wartegrund (Code)
  tekrar_at    timestamptz,                        -- vorher nicht weiterarbeiten (Stunden-/Tagesgrenze)
  test_instanz boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  baslama_at   timestamptz,
  bitis_at     timestamptz
);
CREATE INDEX IF NOT EXISTS ice_aktarim_user_idx ON ice_aktarim(user_id, id DESC);
CREATE INDEX IF NOT EXISTS ice_aktarim_is_idx ON ice_aktarim(durum) WHERE durum='isleniyor';
CREATE TABLE IF NOT EXISTS ice_aktarim_satir (
  id         bigserial PRIMARY KEY,
  aktarim_id integer NOT NULL REFERENCES ice_aktarim(id) ON DELETE CASCADE,
  sira       integer NOT NULL,
  ham        jsonb NOT NULL,                       -- Zeile wie geliefert (Spalte → Text)
  durum      varchar(12) NOT NULL DEFAULT 'bekliyor' CHECK (durum IN ('bekliyor','isleniyor','tamam','guncellendi','hata','atlandi')),
  kod        varchar(40),
  hata       text,
  uyari      text,
  baslik     varchar(200),
  sku        varchar(120),
  ilan_id    integer REFERENCES ilanlar(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ice_aktarim_satir_idx ON ice_aktarim_satir(aktarim_id, durum, sira);
CREATE TABLE IF NOT EXISTS firma_api_anahtar (
  id serial PRIMARY KEY, user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ad varchar(60) NOT NULL, onek varchar(16) NOT NULL, hash char(64) NOT NULL UNIQUE,  -- nie im Klartext
  created_at timestamptz NOT NULL DEFAULT now(), son_kullanim timestamptz, iptal_at timestamptz
);
CREATE INDEX IF NOT EXISTS firma_api_anahtar_user_idx ON firma_api_anahtar(user_id);
-- Artikelnummer des Händlers → Anzeige (erneuter Import aktualisiert statt doppelt anzulegen)
CREATE TABLE IF NOT EXISTS firma_urun_eslesme (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE, sku varchar(120) NOT NULL,
  ilan_id integer NOT NULL REFERENCES ilanlar(id) ON DELETE CASCADE, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, sku)
);
CREATE INDEX IF NOT EXISTS firma_urun_eslesme_ilan_idx ON firma_urun_eslesme(ilan_id);
-- Sammel-Import zählt für Stunde/Tag/aktiv, aber nicht für die Tempo-Bremse gegen Bots
ALTER TABLE ilan_verme_kaydi ADD COLUMN IF NOT EXISTS toplu boolean NOT NULL DEFAULT false;
-- Hilfe-Ticket der Händler
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS telefon varchar(30);
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS kaynak varchar(20);
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS ek jsonb;
ALTER TABLE yz_kategori_onerileri DROP CONSTRAINT IF EXISTS yz_kategori_onerileri_kaynak_check;
ALTER TABLE yz_kategori_onerileri ADD CONSTRAINT yz_kategori_onerileri_kaynak_check CHECK (kaynak IN ('cihaz','bulut','admin','metin','aktarim'));
INSERT INTO site_ayarlari(anahtar, deger) SELECT 'yz_kategori_kurumsal_gunluk','20'
  WHERE NOT EXISTS (SELECT 1 FROM site_ayarlari WHERE anahtar='yz_kategori_kurumsal_gunluk');
GRANT SELECT, INSERT, UPDATE, DELETE ON ice_aktarim, ice_aktarim_satir, firma_api_anahtar, firma_urun_eslesme TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE ice_aktarim_id_seq, ice_aktarim_satir_id_seq, firma_api_anahtar_id_seq TO sattigitti;
COMMIT;
