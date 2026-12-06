-- ════════════════════════════════════════════════════════════════════════════
--  Paket D1 (Sammelliste 4, Punkte 16, 20, 21, 23, 25, 26) – 07.12.2026
--  1. Push-Einstellungen je Konto (Art-Schalter + Ton), Standard: alles an, Ton Kap Beni
--  2. push_cihazlari: Gerätesprache, Installations-ID, App-Version, Marke/Modell
--  3. push_log: jeder Push-Versuch (Diagnose im Admin, Dedupe je Ereignis/Gerät)
--  4. App-Verwaltung (Muster Cankartım): Versionen, Absturzmeldungen, Installationen, Tageszählung
--  Keine T.C., keine IP, keine Inhalte in den App-Tabellen (KVKK: Diagnose, nicht mit Person verknüpft).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS push_mesaj boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS push_teklif boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS push_fiyat boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS push_hesap boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS push_degerlendirme boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS push_ses varchar(10) NOT NULL DEFAULT 'kapbeni';
DO $$ BEGIN
  ALTER TABLE users ADD CONSTRAINT users_push_ses_chk CHECK (push_ses IN ('kapbeni','telefon','sessiz'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE push_cihazlari
  ADD COLUMN IF NOT EXISTS dil varchar(5) NOT NULL DEFAULT 'tr',
  ADD COLUMN IF NOT EXISTS install_id varchar(64),
  ADD COLUMN IF NOT EXISTS app_surum varchar(20),
  ADD COLUMN IF NOT EXISTS surum_kodu integer,
  ADD COLUMN IF NOT EXISTS marka varchar(40),
  ADD COLUMN IF NOT EXISTS model varchar(60),
  ADD COLUMN IF NOT EXISTS os_surum varchar(20),
  ADD COLUMN IF NOT EXISTS bildirim_izni varchar(12);

CREATE TABLE IF NOT EXISTS push_log (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id integer REFERENCES users(id) ON DELETE CASCADE,
  cihaz_id integer,
  platform varchar(10),
  olay varchar(80),            -- Dedupe-Schlüssel, z. B. mesaj:123, bildirim:45, deneme:<zeit>
  tur varchar(20),             -- mesajlar | teklifler | fiyat | hesap | degerlendirme
  kanal varchar(40),           -- Android-Kanal-ID (kb_mesajlar_v1 …)
  dil varchar(5),
  durum varchar(20) NOT NULL,  -- gonderiliyor | gonderildi | hata | gecersiz | yapilandirilmamis | cihaz_yok | kapali
  hata varchar(200),
  deneme smallint NOT NULL DEFAULT 1,
  sure_ms integer
);
CREATE UNIQUE INDEX IF NOT EXISTS push_log_dedupe ON push_log(olay, cihaz_id) WHERE olay IS NOT NULL AND cihaz_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS push_log_zeit ON push_log(created_at DESC);
CREATE INDEX IF NOT EXISTS push_log_user ON push_log(user_id, created_at DESC);

-- Versiyon Yönetimi: je Plattform und Kanal (store | test)
CREATE TABLE IF NOT EXISTS app_surum (
  platform varchar(10) NOT NULL,
  kanal varchar(10) NOT NULL,
  son_surum varchar(20),
  son_kod integer,
  min_surum varchar(20),
  min_kod integer,
  apk_url text,
  sha256 varchar(64),
  yenilikler jsonb NOT NULL DEFAULT '{}'::jsonb,   -- {tr:"…", de:"…", …}
  guncelleme timestamptz NOT NULL DEFAULT now(),
  guncelleyen integer,
  PRIMARY KEY (platform, kanal),
  CHECK (platform IN ('android','ios')),
  CHECK (kanal IN ('store','test'))
);
INSERT INTO app_surum(platform, kanal, son_surum, son_kod, apk_url, yenilikler)
VALUES ('android', 'test', '0.4.4', 21, 'https://kapbeni.com/indir/KapBeni-0.4.4-test.apk', '{}'::jsonb)
ON CONFLICT DO NOTHING;

-- Uygulama hataları: Gruppen (sig) + einzelne Meldungen
CREATE TABLE IF NOT EXISTS app_hata_grup (
  sig varchar(40) PRIMARY KEY,
  kind varchar(16) NOT NULL,
  mesaj text,
  ilk_satir text,
  ekran varchar(120),
  platform varchar(10),
  durum varchar(16) NOT NULL DEFAULT 'yeni',   -- yeni | inceleniyor | duzeltildi | yoksay
  fix_surum varchar(20),
  notiz text,
  n integer NOT NULL DEFAULT 0,
  ilk_gorulme timestamptz NOT NULL DEFAULT now(),
  son_gorulme timestamptz NOT NULL DEFAULT now(),
  tekrar_at timestamptz,
  son_surum varchar(20),
  CHECK (durum IN ('yeni','inceleniyor','duzeltildi','yoksay'))
);
CREATE TABLE IF NOT EXISTS app_hata (
  id bigserial PRIMARY KEY,
  rapor_id varchar(64) UNIQUE,
  sig varchar(40) NOT NULL REFERENCES app_hata_grup(sig) ON DELETE CASCADE,
  ts timestamptz NOT NULL,
  kind varchar(16) NOT NULL,
  fatal boolean NOT NULL DEFAULT false,
  mesaj text,
  stack text,
  component_stack text,
  ekran varchar(120),
  app_surum varchar(20),
  surum_kodu integer,
  build varchar(10),
  platform varchar(10),
  os_surum varchar(20),
  marka varchar(40),
  uretici varchar(40),
  model varchar(60),
  dil varchar(5),
  install_id varchar(64),
  adet integer NOT NULL DEFAULT 1,
  alindi timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_hata_sig ON app_hata(sig, ts DESC);
CREATE INDEX IF NOT EXISTS app_hata_alindi ON app_hata(alindi);

-- Installationen (installId beim Erststart) + Tageszählung der Öffnungen
CREATE TABLE IF NOT EXISTS app_kurulum (
  install_id varchar(64) PRIMARY KEY,
  platform varchar(10) NOT NULL,
  app_surum varchar(20),
  surum_kodu integer,
  os_surum varchar(20),
  dil varchar(5),
  marka varchar(40),
  model varchar(60),
  user_id integer REFERENCES users(id) ON DELETE SET NULL,
  ilk_gorulme timestamptz NOT NULL DEFAULT now(),
  son_gorulme timestamptz NOT NULL DEFAULT now(),
  acilis integer NOT NULL DEFAULT 1,
  son_kaynak varchar(12)
);
CREATE INDEX IF NOT EXISTS app_kurulum_son ON app_kurulum(son_gorulme DESC);
CREATE TABLE IF NOT EXISTS app_gunluk (
  gun date NOT NULL,
  platform varchar(10) NOT NULL,
  kaynak varchar(12) NOT NULL,
  sayi integer NOT NULL DEFAULT 0,
  PRIMARY KEY (gun, platform, kaynak)
);

INSERT INTO site_ayarlari(anahtar, deger) VALUES ('app_hata_saklama_gun', '90') ON CONFLICT DO NOTHING;

-- Rolle „admin“ bekommt das neue Modul (Süper Admin hat im Code ohnehin alles)
INSERT INTO admin_rol_yetki(rol_id, modul, aksiyon)
SELECT r.id, 'uygulama', a FROM admin_roller r, unnest(ARRAY['oku','duzenle']) a WHERE r.kod='admin'
ON CONFLICT DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON push_log, app_surum, app_hata_grup, app_hata, app_kurulum, app_gunluk TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE push_log_id_seq, app_hata_id_seq TO sattigitti;

COMMIT;
