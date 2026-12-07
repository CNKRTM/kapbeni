-- ════════════════════════════════════════════════════════════════════════════
--  Süper İlan (Sitzung 21, 07.12.2026, GO Burak). NUR ADDITIV – darf vor dem Deploy laufen.
--  Datenändernde Schritte (Backfill boost_bitis, paketler-Korrektur, alte Pakete aus)
--  stehen in 20261207_super_ilan_daten.sql und laufen erst beim Deploy.
--
--  - ilanlar.boost_bitis: zusammen mit boost_type='super' die einzige Wahrheit
--    („Süper bis Datum“). vitamin_tier / one_cikarildi werden nicht mehr gelesen.
--  - ilanlar.super_uyari_at: Erinnerung „läuft morgen ab“ verschickt (wird bei Verlängerung geleert).
--  - super_fiyatlar: Preise bireysel (1/7/30 Tage) und kurumsal (Kontingent „Süper-Wochen“),
--    im Admin pflegbar. Preise brutto inkl. 20 % KDV.
--  - super_kategori_faktor: Faktor je Hauptkategorie (Start 1,0 überall).
--  - super_kontingent: gekaufte Kurumsal-Einheiten (1 Einheit = 1 İlan 7 Tage Süper), verfallen nach 30 Tagen.
--  - super_hareketleri: Protokoll jeder Süper-Vergabe/-Verlängerung (Bestellung, Kontingent, İade).
--  - paket_siparisleri: kalem_tipi 'super' / 'super_kurumsal', super_fiyat_id, ilan_id.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS boost_bitis timestamptz;
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS super_uyari_at timestamptz;
CREATE INDEX IF NOT EXISTS ilanlar_super_bitis_idx ON ilanlar (boost_bitis) WHERE boost_type = 'super';

CREATE TABLE IF NOT EXISTS super_fiyatlar (
  id              serial PRIMARY KEY,
  kod             varchar(40)  NOT NULL UNIQUE,
  tur             varchar(10)  NOT NULL CHECK (tur IN ('bireysel','kurumsal')),
  ad              varchar(120) NOT NULL,
  gun             integer      NOT NULL CHECK (gun BETWEEN 1 AND 365),      -- bireysel: Süper-Tage; kurumsal: Laufzeit des Kontingents
  birim           integer      CHECK (birim > 0),                           -- nur kurumsal: Anzahl „Süper-Wochen“
  birim_gun       integer      NOT NULL DEFAULT 7 CHECK (birim_gun BETWEEN 1 AND 60),   -- Tage je Einheit (kurumsal)
  fiyat           numeric(12,2) NOT NULL CHECK (fiyat > 0),                 -- brutto inkl. KDV
  kdv_orani       numeric(5,2)  NOT NULL DEFAULT 20,
  aktif           boolean      NOT NULL DEFAULT true,
  sira            integer      NOT NULL DEFAULT 0,
  kolaybi_urun_id varchar(64),
  created_at      timestamptz  NOT NULL DEFAULT now(),
  updated_at      timestamptz  NOT NULL DEFAULT now(),
  CHECK ((tur = 'bireysel' AND birim IS NULL) OR (tur = 'kurumsal' AND birim IS NOT NULL))
);

-- Startpreise (Bauplan 21; super_30 auf Buraks Entscheidung 07.12.2026: 349 TL statt 1.232 TL)
INSERT INTO super_fiyatlar (kod, tur, ad, gun, birim, fiyat, sira) VALUES
  ('super_1',           'bireysel', 'Süper İlan 1 Gün',            1, NULL,   34, 1),
  ('super_7',           'bireysel', 'Süper İlan 7 Gün',            7, NULL,  127, 2),
  ('super_30',          'bireysel', 'Süper İlan 30 Gün',          30, NULL,  349, 3),
  ('kurumsal_super_5',  'kurumsal', 'Kurumsal Süper 5 Hafta',     30,    5,  539, 11),
  ('kurumsal_super_15', 'kurumsal', 'Kurumsal Süper 15 Hafta',    30,   15, 1429, 12),
  ('kurumsal_super_40', 'kurumsal', 'Kurumsal Süper 40 Hafta',    30,   40, 3299, 13)
ON CONFLICT (kod) DO NOTHING;

CREATE TABLE IF NOT EXISTS super_kategori_faktor (
  kategori_id integer PRIMARY KEY REFERENCES kategoriler(id) ON DELETE CASCADE,
  faktor      numeric(4,2) NOT NULL DEFAULT 1 CHECK (faktor BETWEEN 0.5 AND 10),
  updated_at  timestamptz  NOT NULL DEFAULT now()
);
-- je Hauptkategorie eine Zeile mit 1,0 (Burak entscheidet ×2 für Vasıta/Emlak später)
INSERT INTO super_kategori_faktor (kategori_id, faktor)
SELECT id, 1 FROM kategoriler WHERE ust_id IS NULL
ON CONFLICT (kategori_id) DO NOTHING;

-- Bestellungen: neue Kalem-Typen
ALTER TABLE paket_siparisleri ALTER COLUMN kalem_tipi TYPE varchar(20);
ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS super_fiyat_id integer REFERENCES super_fiyatlar(id);
ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS ilan_id integer REFERENCES ilanlar(id) ON DELETE SET NULL;
ALTER TABLE paket_siparisleri DROP CONSTRAINT IF EXISTS paket_siparisleri_kalem_tipi_check;
ALTER TABLE paket_siparisleri ADD CONSTRAINT paket_siparisleri_kalem_tipi_check
  CHECK (kalem_tipi IN ('paket','kredi','super','super_kurumsal'));
ALTER TABLE paket_siparisleri DROP CONSTRAINT IF EXISTS paket_siparisleri_check;
ALTER TABLE paket_siparisleri DROP CONSTRAINT IF EXISTS paket_siparisleri_kalem_ref_check;
ALTER TABLE paket_siparisleri ADD CONSTRAINT paket_siparisleri_kalem_ref_check CHECK (
     (kalem_tipi = 'paket' AND paket_id IS NOT NULL)
  OR (kalem_tipi = 'kredi' AND kredi_paket_id IS NOT NULL)
  OR (kalem_tipi IN ('super','super_kurumsal') AND super_fiyat_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS paket_siparisleri_ilan_idx ON paket_siparisleri (ilan_id) WHERE ilan_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS super_kontingent (
  id             serial PRIMARY KEY,
  user_id        integer REFERENCES users(id) ON DELETE SET NULL,
  siparis_id     integer UNIQUE REFERENCES paket_siparisleri(id),
  super_fiyat_id integer REFERENCES super_fiyatlar(id),
  birim_toplam   integer NOT NULL CHECK (birim_toplam > 0),
  birim_kalan    integer NOT NULL CHECK (birim_kalan >= 0 AND birim_kalan <= birim_toplam),
  birim_gun      integer NOT NULL DEFAULT 7,
  baslangic      timestamptz NOT NULL DEFAULT now(),
  bitis          timestamptz NOT NULL,              -- danach verfallen ungenutzte Einheiten
  iptal_at       timestamptz,                       -- İade
  test_verisi    boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS super_kontingent_user_idx ON super_kontingent (user_id, bitis);

CREATE TABLE IF NOT EXISTS super_hareketleri (
  id             bigserial PRIMARY KEY,
  ilan_id        integer REFERENCES ilanlar(id) ON DELETE SET NULL,
  user_id        integer REFERENCES users(id) ON DELETE SET NULL,
  kaynak         varchar(12) NOT NULL CHECK (kaynak IN ('siparis','kontingent','iade','admin')),
  siparis_id     integer REFERENCES paket_siparisleri(id) ON DELETE SET NULL,
  kontingent_id  integer REFERENCES super_kontingent(id) ON DELETE SET NULL,
  gun            integer NOT NULL,
  onceki_bitis   timestamptz,
  yeni_bitis     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS super_hareketleri_ilan_idx ON super_hareketleri (ilan_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON super_fiyatlar, super_kategori_faktor, super_kontingent, super_hareketleri TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE super_fiyatlar_id_seq, super_kontingent_id_seq, super_hareketleri_id_seq TO sattigitti;

COMMIT;
