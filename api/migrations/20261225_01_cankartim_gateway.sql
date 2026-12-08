-- Paket 26-G (08.12.2026): Anbindung CNKRT-Zahlungs-Gateway (lib/gateway.js).
-- Nur additiv: neue Spalten (NULL-fähig) und neue Tabellen. Idempotent.

ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS gateway_odeme_id varchar(64);
CREATE UNIQUE INDEX IF NOT EXISTS paket_siparisleri_gateway_odeme_id_key
  ON paket_siparisleri (gateway_odeme_id) WHERE gateway_odeme_id IS NOT NULL;
-- K4: nur die Maske der T.C./YKN, die an das Gateway ging (Klartext wird nie gespeichert)
ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS fatura_tckn_maske varchar(16);
ALTER TABLE siparis_iadeleri ADD COLUMN IF NOT EXISTS gateway_iade_id varchar(64);

-- Eingehende Webhooks (Idempotenz über olay_id)
CREATE TABLE IF NOT EXISTS gateway_olaylari (
  id          bigserial PRIMARY KEY,
  olay_id     varchar(100),
  tip         varchar(60) NOT NULL,
  odeme_id    varchar(64),
  siparis_no  varchar(40),
  siparis_id  integer REFERENCES paket_siparisleri(id) ON DELETE SET NULL,
  durum       varchar(20) NOT NULL DEFAULT 'alindi' CHECK (durum IN ('alindi','islendi','hata','yok_sayildi')),
  hata        text,
  govde       jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  islendi_at  timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS gateway_olaylari_olay_id_key ON gateway_olaylari (olay_id) WHERE olay_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS gateway_olaylari_zaman_idx ON gateway_olaylari (created_at DESC);
CREATE INDEX IF NOT EXISTS gateway_olaylari_siparis_idx ON gateway_olaylari (siparis_id);

-- Verbrauchte Nonces der Webhooks (Wiederholungsschutz, Cron löscht nach 1 Tag)
CREATE TABLE IF NOT EXISTS gateway_nonce (
  nonce       varchar(64) PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Ausgehende Aufrufe (ohne Inhalte, ohne Schlüssel) für die Admin-Kachel
CREATE TABLE IF NOT EXISTS gateway_cagrilari (
  id          bigserial PRIMARY KEY,
  method      varchar(8) NOT NULL,
  yol         varchar(200) NOT NULL,
  status      integer,
  sure_ms     integer,
  hata        varchar(300),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gateway_cagrilari_zaman_idx ON gateway_cagrilari (created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON gateway_olaylari, gateway_nonce, gateway_cagrilari TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE gateway_olaylari_id_seq, gateway_cagrilari_id_seq TO sattigitti;
