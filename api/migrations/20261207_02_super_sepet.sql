-- ════════════════════════════════════════════════════════════════════════════
--  Süper-Sammelkasse, KDV netto + 20 %, Login-Link (Sitzung 24, 07.12.2026, GO Burak).
--  Bauplan: kapbeni/uebergabe/24-super-sammelkasse-plan.md. Nur additiv, idempotent.
--
--  - super_fiyatlar.fiyat gilt ab jetzt als NETTO (Kommentar; Werte bleiben 34/127/349, 539/1429/3299).
--  - paket_siparisleri: kalem_tipi 'super_sepet' (mehrere İlanlar, eine Zahlung) + Kopf-Beträge für
--    Belegrabatt (Kupon später): netto_toplam, indirim_netto, matrah, toplam_kurus.
--  - siparis_kalemleri: eine Zeile je İlan mit netto/kdv/tutar in Kuruş (Gateway: netto + tutar je Zeile).
--  - giris_baglantilari: Login-Link aus der Mail (nur Hash, einmal, 30 min, Zweck super_kasse).
--  - giris_baglanti_log: jede Anforderung, Einlösung, jeder Fehlversuch und jede gesperrte Aktion.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

COMMENT ON COLUMN super_fiyatlar.fiyat IS 'NETTO ohne KDV (seit 07.12.2026, Burak: Preise + 20 % KDV). Brutto je Zeile: round(round(netto,2) × 1,2, 2) – lib/kdv.js';

-- Kopf-Beträge (für alle neuen Bestellungen gefüllt; Altbestand bleibt NULL)
ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS netto_toplam  numeric(12,2);
ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS indirim_netto numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS matrah        numeric(12,2);
ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS toplam_kurus  integer;
-- Kupon-Kopf: vorhandene Spalten kupon_id / kupon_kodu (heute NULL bei Süper) werden mitbenutzt.

ALTER TABLE paket_siparisleri DROP CONSTRAINT IF EXISTS paket_siparisleri_kalem_tipi_check;
ALTER TABLE paket_siparisleri ADD CONSTRAINT paket_siparisleri_kalem_tipi_check
  CHECK (kalem_tipi IN ('paket','kredi','super','super_kurumsal','super_sepet'));
ALTER TABLE paket_siparisleri DROP CONSTRAINT IF EXISTS paket_siparisleri_kalem_ref_check;
ALTER TABLE paket_siparisleri ADD CONSTRAINT paket_siparisleri_kalem_ref_check CHECK (
     (kalem_tipi = 'paket' AND paket_id IS NOT NULL)
  OR (kalem_tipi = 'kredi' AND kredi_paket_id IS NOT NULL)
  OR (kalem_tipi IN ('super','super_kurumsal') AND super_fiyat_id IS NOT NULL)
  OR (kalem_tipi = 'super_sepet'));

CREATE TABLE IF NOT EXISTS siparis_kalemleri (
  id             serial PRIMARY KEY,
  siparis_id     integer NOT NULL REFERENCES paket_siparisleri(id) ON DELETE CASCADE,
  sira           integer NOT NULL,
  kalem_tipi     varchar(20) NOT NULL DEFAULT 'super' CHECK (kalem_tipi IN ('super')),
  ilan_id        integer REFERENCES ilanlar(id) ON DELETE SET NULL,
  super_fiyat_id integer REFERENCES super_fiyatlar(id),
  kod            varchar(40)  NOT NULL,                 -- z. B. SUPER_ILAN_7GUN (Gateway: erlaubte Leistung)
  ad             varchar(400) NOT NULL,                 -- fester Rechnungstext ohne Datum/Nummer (D-1-Artikel)
  aciklama       varchar(200),                          -- „İlan No …“ (nur Açıklama-Spalte)
  adet           integer NOT NULL DEFAULT 1 CHECK (adet > 0),
  gun            integer NOT NULL CHECK (gun > 0),
  faktor         numeric(4,2) NOT NULL DEFAULT 1,
  netto_kurus    integer NOT NULL CHECK (netto_kurus > 0),
  kdv_orani      numeric(5,2) NOT NULL DEFAULT 20,
  kdv_kurus      integer NOT NULL CHECK (kdv_kurus >= 0),
  tutar_kurus    integer NOT NULL CHECK (tutar_kurus > 0),  -- brutto der Zeile
  snapshot       jsonb NOT NULL DEFAULT '{}'::jsonb,
  uygulandi_at   timestamptz,
  onceki_bitis   timestamptz,
  yeni_bitis     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (siparis_id, sira),
  UNIQUE (siparis_id, ilan_id),
  CHECK (tutar_kurus = netto_kurus + kdv_kurus)
);
CREATE INDEX IF NOT EXISTS siparis_kalemleri_ilan_idx ON siparis_kalemleri (ilan_id);

CREATE TABLE IF NOT EXISTS giris_baglantilari (
  id            serial PRIMARY KEY,
  user_id       integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amac          varchar(30) NOT NULL CHECK (amac IN ('super_kasse')),
  token_hash    char(64) NOT NULL UNIQUE,              -- sha256(Token), der Token selbst wird nie gespeichert
  ilan_id       integer REFERENCES ilanlar(id) ON DELETE SET NULL,
  kaynak        varchar(20) NOT NULL CHECK (kaynak IN ('app','info_mail','test')),
  istek_ip      varchar(64),
  son_kullanma  timestamptz NOT NULL,
  kullanildi_at timestamptz,
  kullanim_ip   varchar(64),
  kullanim_ua   varchar(300),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS giris_baglantilari_user_idx ON giris_baglantilari (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS giris_baglanti_log (
  id          bigserial PRIMARY KEY,
  baglanti_id integer REFERENCES giris_baglantilari(id) ON DELETE SET NULL,
  user_id     integer REFERENCES users(id) ON DELETE SET NULL,
  olay        varchar(30) NOT NULL,   -- istendi|gonderildi|limit|kullanildi|gecersiz|suresi_doldu|tekrar|engellendi|hata
  ip          varchar(64),
  user_agent  varchar(300),
  detay       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS giris_baglanti_log_zeit_idx ON giris_baglanti_log (created_at DESC);
CREATE INDEX IF NOT EXISTS giris_baglanti_log_user_idx ON giris_baglanti_log (user_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON siparis_kalemleri, giris_baglantilari, giris_baglanti_log TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE siparis_kalemleri_id_seq, giris_baglantilari_id_seq, giris_baglanti_log_id_seq TO sattigitti;

COMMIT;
