-- Kupon-System (08.12.2026, GO Burak Audit-Pakete; Bauplan uebergabe/24-audit-kupon-cankartim.md).
-- Vorhandene Tabelle paket_kuponlari (leer) wird erweitert statt ersetzt (FK paket_siparisleri.kupon_id bleibt).
--  - Wert als numeric(12,2) (Kuruş-genau), Prozent 0,01–100 per CHECK, Festbetrag = NETTO (KDV hariç).
--  - Höchstrabatt (max_indirim), Mindestbetrag (min_tutar, netto), Start (baslangic), Limit je Kunde.
--  - kapsam: für welche Leistungen ('super' = Süper bireysel inkl. Sammelkasse, 'super_kurumsal', 'paket').
--  - urun_kodlari: optional einzelne Produkte (super_fiyatlar.kod bzw. 'paket_<id>'), leer = alle im Kapsam.
--  - test_verisi: Testkupon (Admin zeigt „TEST“).
-- Neu: kupon_kullanimlari (Reservierung beim Start der Zahlung, Verbrauch erst nach bestätigter Zahlung,
--      Freigabe bei Fehlschlag/Ablauf, Rückgabe bei İade) und kupon_denemeleri (Rate-Limit/Fehlversuche).
-- Keine Datenänderung an bestehenden Zeilen (Tabelle ist leer); nur Typ/Spalten/CHECKs.
BEGIN;

ALTER TABLE paket_kuponlari ALTER COLUMN indirim_degeri TYPE numeric(12,2);
ALTER TABLE paket_kuponlari ALTER COLUMN gecerlilik_bitis TYPE timestamptz USING gecerlilik_bitis AT TIME ZONE 'Europe/Istanbul';
ALTER TABLE paket_kuponlari
  ADD COLUMN IF NOT EXISTS aciklama          varchar(200),
  ADD COLUMN IF NOT EXISTS baslangic         timestamptz,
  ADD COLUMN IF NOT EXISTS max_indirim       numeric(12,2),
  ADD COLUMN IF NOT EXISTS min_tutar         numeric(12,2),
  ADD COLUMN IF NOT EXISTS kisi_basi_limit   integer,
  ADD COLUMN IF NOT EXISTS kapsam            text[] NOT NULL DEFAULT ARRAY['super','super_kurumsal','paket']::text[],
  ADD COLUMN IF NOT EXISTS urun_kodlari      text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS test_verisi       boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS olusturan_admin_id integer,
  ADD COLUMN IF NOT EXISTS updated_at        timestamptz NOT NULL DEFAULT now();

ALTER TABLE paket_kuponlari DROP CONSTRAINT IF EXISTS paket_kuponlari_tip_check;
ALTER TABLE paket_kuponlari ADD CONSTRAINT paket_kuponlari_tip_check CHECK (indirim_tipi IN ('yuzde','sabit'));
ALTER TABLE paket_kuponlari DROP CONSTRAINT IF EXISTS paket_kuponlari_deger_check;
ALTER TABLE paket_kuponlari ADD CONSTRAINT paket_kuponlari_deger_check
  CHECK (indirim_degeri > 0 AND (indirim_tipi <> 'yuzde' OR indirim_degeri <= 100));
ALTER TABLE paket_kuponlari DROP CONSTRAINT IF EXISTS paket_kuponlari_limit_check;
ALTER TABLE paket_kuponlari ADD CONSTRAINT paket_kuponlari_limit_check
  CHECK ((kullanim_limiti IS NULL OR kullanim_limiti > 0) AND (kisi_basi_limit IS NULL OR kisi_basi_limit > 0)
     AND (max_indirim IS NULL OR max_indirim > 0) AND (min_tutar IS NULL OR min_tutar >= 0)
     AND (baslangic IS NULL OR gecerlilik_bitis IS NULL OR baslangic < gecerlilik_bitis));
-- Codes immer in Großbuchstaben (Suche über upper(kod))
CREATE UNIQUE INDEX IF NOT EXISTS paket_kuponlari_kod_upper_idx ON paket_kuponlari (upper(kod));

CREATE TABLE IF NOT EXISTS kupon_kullanimlari (
  id             serial PRIMARY KEY,
  kupon_id       integer NOT NULL REFERENCES paket_kuponlari(id),
  siparis_id     integer NOT NULL UNIQUE REFERENCES paket_siparisleri(id) ON DELETE CASCADE,
  user_id        integer,
  durum          varchar(12) NOT NULL DEFAULT 'rezerve' CHECK (durum IN ('rezerve','kullanildi','iptal','iade')),
  indirim_netto  numeric(12,2) NOT NULL DEFAULT 0,
  indirim_brutto numeric(12,2) NOT NULL DEFAULT 0,
  son_tarih      timestamptz NOT NULL,           -- Reservierung gilt bis zum Ablauf der Bestellung
  test_verisi    boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  kullanildi_at  timestamptz,
  iptal_at       timestamptz
);
CREATE INDEX IF NOT EXISTS kupon_kullanimlari_kupon_idx ON kupon_kullanimlari (kupon_id, durum);
CREATE INDEX IF NOT EXISTS kupon_kullanimlari_user_idx ON kupon_kullanimlari (kupon_id, user_id);

CREATE TABLE IF NOT EXISTS kupon_denemeleri (
  id         bigserial PRIMARY KEY,
  user_id    integer,
  ip         varchar(64),
  basarili   boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kupon_denemeleri_user_idx ON kupon_denemeleri (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS kupon_denemeleri_ip_idx ON kupon_denemeleri (ip, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON paket_kuponlari, kupon_kullanimlari, kupon_denemeleri TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE paket_kuponlari_id_seq, kupon_kullanimlari_id_seq, kupon_denemeleri_id_seq TO sattigitti;

COMMIT;
