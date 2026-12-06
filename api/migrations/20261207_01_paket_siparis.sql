-- ════════════════════════════════════════════════════════════════════════════
--  Etappe 1 Zahlung (07.12.2026): Paket-/Kredi-Bestellungen mit iyzico Checkout Form.
--  Additiv. Vorher pg_dump nach /root/db-sicherung/.
--  - paket_siparisleri: eine Bestellung je Kauf (Paket oder Kredi), Beträge aus der DB,
--    Status beklemede → odendi | basarisiz | iptal | iade, iyzico-Kennungen,
--    Rechnungs-Schnappschuss und Felder für Etappe 2 (KolayBi).
--  - siparis_onaylari: Einwilligung Mesafeli Satış / Ön Bilgilendirme (Zeit, IP, UA, Text-Hash).
--  - siparis_olaylari: Ereignisprotokoll je Bestellung (nie Kartendaten).
--  - kredi_paketleri: bisher fest in routes/krediler.js, jetzt in der DB (gleiche Werte).
--  - paketler.kdv_orani / fiyat_kdv_dahil / kolaybi_urun_id.
--  - Rechte-Modul „finans“ für die Rollen admin (oku) und muhasebe (oku, duzenle).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- Preise in paketler.fiyat gelten als Brutto (inkl. KDV), solange Burak nichts anderes sagt.
ALTER TABLE paketler ADD COLUMN IF NOT EXISTS kdv_orani numeric(5,2) NOT NULL DEFAULT 20;
ALTER TABLE paketler ADD COLUMN IF NOT EXISTS fiyat_kdv_dahil boolean NOT NULL DEFAULT true;
ALTER TABLE paketler ADD COLUMN IF NOT EXISTS kolaybi_urun_id varchar(64);

CREATE TABLE IF NOT EXISTS kredi_paketleri (
  id              serial PRIMARY KEY,
  kredi_tutari    numeric(12,2) NOT NULL CHECK (kredi_tutari > 0),
  fiyat           numeric(12,2) NOT NULL CHECK (fiyat > 0),     -- Brutto inkl. KDV
  kdv_orani       numeric(5,2)  NOT NULL DEFAULT 20,
  aktif           boolean       NOT NULL DEFAULT true,
  sira            integer       NOT NULL DEFAULT 0,
  kolaybi_urun_id varchar(64),
  created_at      timestamptz   NOT NULL DEFAULT now()
);
-- Übernahme der bisherigen Code-Konstante PAKETLER aus routes/krediler.js (keine neuen Werte)
INSERT INTO kredi_paketleri (kredi_tutari, fiyat, sira)
SELECT v.t, v.f, v.s FROM (VALUES (500,475,1),(1000,900,2),(2500,2125,3),(5000,4000,4),(10000,7500,5)) AS v(t,f,s)
WHERE NOT EXISTS (SELECT 1 FROM kredi_paketleri);

CREATE SEQUENCE IF NOT EXISTS paket_siparis_no_seq START 1;

CREATE TABLE IF NOT EXISTS paket_siparisleri (
  id                     serial PRIMARY KEY,
  siparis_no             varchar(20) NOT NULL UNIQUE DEFAULT ('KB-' || lpad(nextval('paket_siparis_no_seq')::text, 6, '0')),
  user_id                integer REFERENCES users(id) ON DELETE SET NULL,   -- Beleg bleibt, auch wenn das Konto geht
  musteri_no             varchar(20),
  tur                    varchar(10) NOT NULL CHECK (tur IN ('bireysel','kurumsal')),
  kalem_tipi             varchar(10) NOT NULL DEFAULT 'paket' CHECK (kalem_tipi IN ('paket','kredi')),
  paket_id               integer REFERENCES paketler(id),
  kredi_paket_id         integer REFERENCES kredi_paketleri(id),
  urun_adi               varchar(200) NOT NULL,
  urun_snapshot          jsonb NOT NULL DEFAULT '{}'::jsonb,
  kupon_id               integer REFERENCES paket_kuponlari(id),
  kupon_kodu             varchar(50),
  -- Beträge (TRY). liste_fiyati/indirim/toplam brutto; ara_toplam netto; kdv_tutari = toplam − ara_toplam
  liste_fiyati           numeric(12,2) NOT NULL,
  indirim                numeric(12,2) NOT NULL DEFAULT 0,
  ara_toplam             numeric(12,2) NOT NULL,
  kdv_orani              numeric(5,2)  NOT NULL,
  kdv_tutari             numeric(12,2) NOT NULL,
  toplam                 numeric(12,2) NOT NULL CHECK (toplam > 0),
  para_birimi            char(3) NOT NULL DEFAULT 'TRY',
  durum                  varchar(12) NOT NULL DEFAULT 'beklemede' CHECK (durum IN ('beklemede','odendi','basarisiz','iptal','iade')),
  durum_sebebi           text,
  -- Zahlungsanbieter
  saglayici              varchar(20) NOT NULL DEFAULT 'iyzico',
  saglayici_mod          varchar(10),                 -- test (= Sandbox) | live
  iyzico_token           varchar(200) UNIQUE,
  iyzico_conversation_id varchar(64),
  iyzico_payment_id      varchar(64),
  iyzico_payment_tx_id   varchar(64),                 -- itemTransactions[0].paymentTransactionId (für Erstattung, Etappe 4)
  iyzico_odeme_durumu    varchar(20),                 -- paymentStatus der letzten Abfrage
  odenen_tutar           numeric(12,2),               -- paidPrice laut iyzico
  taksit                 smallint,
  odeme_son_tarih        timestamptz NOT NULL DEFAULT (now() + interval '30 minutes'),
  odendi_at              timestamptz,
  basarisiz_at           timestamptz,
  iptal_at               timestamptz,
  iade_at                timestamptz,
  -- Gutschrift
  abonelik_id            integer REFERENCES abonelikler(id),
  kredi_hareket_id       integer REFERENCES kredi_hareketler(id),
  -- Rechnung (Etappe 2, KolayBi). Nach erfolgreicher Zahlung: fatura_durum='bekliyor'.
  fatura_durum           varchar(12) NOT NULL DEFAULT 'yok' CHECK (fatura_durum IN ('yok','bekliyor','olusturuldu','gonderildi','hata','iptal')),
  fatura_tipi            varchar(10) CHECK (fatura_tipi IN ('e_fatura','e_arsiv')),
  kolaybi_belge_id       varchar(64),
  kolaybi_cari_id        varchar(64),
  fatura_no              varchar(32),
  fatura_uuid            varchar(64),                 -- GİB ETTN
  fatura_url             text,
  fatura_tarihi          timestamptz,
  fatura_hata            text,
  fatura_deneme          integer NOT NULL DEFAULT 0,
  -- Rechnungsadresse als Schnappschuss zum Kaufzeitpunkt
  fatura_ad_soyad        varchar(200),
  fatura_unvan           varchar(250),
  fatura_vkn             varchar(11),
  fatura_vergi_dairesi   varchar(120),
  fatura_adres           text,
  fatura_il              varchar(80),
  fatura_ilce            varchar(80),
  fatura_posta_kodu      varchar(10),
  fatura_ulke            varchar(60) NOT NULL DEFAULT 'Türkiye',
  fatura_eposta          varchar(200),
  fatura_telefon         varchar(20),
  -- Herkunft
  kaynak                 varchar(10) NOT NULL DEFAULT 'web' CHECK (kaynak IN ('web','app','admin')),
  ip                     varchar(64),
  user_agent             text,
  test_verisi            boolean NOT NULL DEFAULT false,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK ((kalem_tipi = 'paket' AND paket_id IS NOT NULL) OR (kalem_tipi = 'kredi' AND kredi_paket_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS paket_siparisleri_user_idx  ON paket_siparisleri (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS paket_siparisleri_durum_idx ON paket_siparisleri (durum, created_at DESC);
CREATE INDEX IF NOT EXISTS paket_siparisleri_acik_idx  ON paket_siparisleri (odeme_son_tarih) WHERE durum = 'beklemede';
CREATE INDEX IF NOT EXISTS paket_siparisleri_fatura_idx ON paket_siparisleri (fatura_durum) WHERE durum = 'odendi';

CREATE TABLE IF NOT EXISTS siparis_onaylari (
  id          serial PRIMARY KEY,
  siparis_id  integer NOT NULL REFERENCES paket_siparisleri(id) ON DELETE CASCADE,
  user_id     integer REFERENCES users(id) ON DELETE SET NULL,
  belge       varchar(30) NOT NULL CHECK (belge IN ('mesafeli_satis','on_bilgilendirme')),
  belge_surum varchar(40),
  belge_hash  varchar(64),          -- sha256 des Textes, der beim Kauf ausgeliefert war
  kabul_at    timestamptz NOT NULL DEFAULT now(),
  ip          varchar(64),
  user_agent  text,
  UNIQUE (siparis_id, belge)
);

CREATE TABLE IF NOT EXISTS siparis_olaylari (
  id          bigserial PRIMARY KEY,
  siparis_id  integer NOT NULL REFERENCES paket_siparisleri(id) ON DELETE CASCADE,
  olay        varchar(40) NOT NULL,
  detay       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS siparis_olaylari_siparis_idx ON siparis_olaylari (siparis_id, id);

ALTER TABLE abonelikler ADD COLUMN IF NOT EXISTS siparis_id integer REFERENCES paket_siparisleri(id);

-- Rechte: neues Modul „finans“ (Süper Admin hat im Code ohnehin alles)
INSERT INTO admin_rol_yetki (rol_id, modul, aksiyon)
SELECT r.id, 'finans', a FROM admin_roller r, unnest(ARRAY['oku','duzenle']) AS a WHERE r.kod = 'muhasebe'
ON CONFLICT DO NOTHING;
INSERT INTO admin_rol_yetki (rol_id, modul, aksiyon)
SELECT r.id, 'finans', 'oku' FROM admin_roller r WHERE r.kod = 'admin'
ON CONFLICT DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON paket_siparisleri, siparis_onaylari, siparis_olaylari, kredi_paketleri TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE paket_siparis_no_seq, paket_siparisleri_id_seq, siparis_onaylari_id_seq, siparis_olaylari_id_seq, kredi_paketleri_id_seq TO sattigitti;

COMMIT;
