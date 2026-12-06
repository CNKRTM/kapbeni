-- ════════════════════════════════════════════════════════════════════════════
--  Etappe 2 Zahlung (08.12.2026): Rechnung über KolayBi, İade, Buchhaltungs-Übersicht.
--  Additiv. Vorher pg_dump nach /root/db-sicherung/.
--  Vorlage: Cankartim 05-muhasebe-finans (shop-invoice.ts, kolaybi/muhasebe.ts, senden.ts,
--  ausgang-protokoll.ts, refund/workflow.ts) – verkleinert auf Paket-/Kredi-Bestellungen.
--  - users.kolaybi_cari_id: KolayBi-Cari je Kunde (wie User.kolaybiContactId)
--  - users.efatura_mukellef: e-Fatura-Registrierung des Kurumsal-Kunden, von Hand erhoben
--    (wie Cankartim efaturaMukellef: ja → e-Fatura, nein → e-Arşiv, nicht erhoben → kein Beleg)
--  - paket_siparisleri: Warteschlangen-/PDF-/Mail-Felder der Rechnung
--  - kolaybi_cikis_log: Ausgangsprotokoll – jeder schreibende Aufruf an KolayBi genau eine Zeile
--  - siparis_iadeleri: İade als Vorgang mit Teilaktionen (Zahlung, Beleg, Hak, Bildirim)
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS kolaybi_cari_id varchar(64);
ALTER TABLE users ADD COLUMN IF NOT EXISTS efatura_mukellef boolean;          -- NULL = nicht erhoben
ALTER TABLE users ADD COLUMN IF NOT EXISTS efatura_kontrol_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS efatura_kontrol_admin integer;

ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS fatura_senaryo varchar(20);        -- EARSIVFATURA | TEMELFATURA
ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS fatura_sonraki_deneme timestamptz; -- Warteschlange (Backoff)
ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS fatura_pdf_yol text;               -- lokale Kopie des KolayBi-PDF
ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS fatura_mail_at timestamptz;
CREATE INDEX IF NOT EXISTS paket_siparisleri_fatura_kuyruk_idx ON paket_siparisleri (fatura_sonraki_deneme)
  WHERE durum = 'odendi' AND fatura_durum IN ('bekliyor','hata');

CREATE TABLE IF NOT EXISTS kolaybi_cikis_log (
  id          bigserial PRIMARY KEY,
  zaman       timestamptz NOT NULL DEFAULT now(),
  pfad        varchar(60) NOT NULL,          -- sprechender Name (cari, urun, fatura, ebelge, iptal …)
  uc_nokta    varchar(200) NOT NULL,         -- Pfad ohne Host
  yontem      varchar(8)  NOT NULL DEFAULT 'POST',
  siparis_id  integer REFERENCES paket_siparisleri(id) ON DELETE SET NULL,
  mod         varchar(10),                   -- test | live
  http_kodu   integer,
  basari      boolean,                       -- success-Feld der Antwort (NULL = unlesbar)
  ozet        jsonb NOT NULL DEFAULT '{}'::jsonb,   -- nur benannte Felder (id, no, uuid), nie Schlüssel
  hata        text
);
CREATE INDEX IF NOT EXISTS kolaybi_cikis_log_zaman_idx ON kolaybi_cikis_log (zaman DESC);
CREATE INDEX IF NOT EXISTS kolaybi_cikis_log_siparis_idx ON kolaybi_cikis_log (siparis_id);

CREATE TABLE IF NOT EXISTS siparis_iadeleri (
  id               serial PRIMARY KEY,
  siparis_id       integer NOT NULL UNIQUE REFERENCES paket_siparisleri(id),
  tutar            numeric(12,2) NOT NULL CHECK (tutar > 0),
  sebep            varchar(20) NOT NULL CHECK (sebep IN ('double_payment','buyer_request','fraud','other')),
  aciklama         text,
  -- Teilaktion Zahlung (iyzico): cancel am Zahltag, sonst refund
  odeme_aksiyon    varchar(10) CHECK (odeme_aksiyon IN ('cancel','refund')),
  odeme_durum      varchar(12) NOT NULL DEFAULT 'bekliyor' CHECK (odeme_durum IN ('bekliyor','basarili','hata')),
  odeme_ref        varchar(64),
  odeme_hata       text,
  -- Teilaktion Beleg (KolayBi): e-Arşiv iptal; e-Fatura nur manuell (wie Cankartim); ohne Rechnung entfällt
  belge_aksiyon    varchar(20) CHECK (belge_aksiyon IN ('e_arsiv_iptal','manuel','gerekmez')),
  belge_durum      varchar(12) NOT NULL DEFAULT 'bekliyor' CHECK (belge_durum IN ('bekliyor','basarili','hata','manuel','gerekmez')),
  belge_hata       text,
  -- Teilaktion Hak (Abo beenden / Kredi zurücknehmen) und Benachrichtigung
  hak_durum        varchar(12) NOT NULL DEFAULT 'bekliyor' CHECK (hak_durum IN ('bekliyor','basarili','hata')),
  hak_detay        jsonb NOT NULL DEFAULT '{}'::jsonb,
  bildirim_durum   varchar(12) NOT NULL DEFAULT 'bekliyor' CHECK (bildirim_durum IN ('bekliyor','basarili','hata','gerekmez')),
  -- Gesamtstatus wird aus den Teilaktionen berechnet, nie von Hand gesetzt
  durum            varchar(12) NOT NULL DEFAULT 'bekliyor' CHECK (durum IN ('bekliyor','isleniyor','tamamlandi','hata','manuel')),
  deneme           integer NOT NULL DEFAULT 0,
  admin_id         integer,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  tamamlandi_at    timestamptz
);
CREATE INDEX IF NOT EXISTS siparis_iadeleri_durum_idx ON siparis_iadeleri (durum, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON kolaybi_cikis_log, siparis_iadeleri TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE kolaybi_cikis_log_id_seq, siparis_iadeleri_id_seq TO sattigitti;

COMMIT;
