-- ════════════════════════════════════════════════════════════════════════════
--  Fix 24 (13.12.2026, GO Burak): Cayma hakkı und İade für kostenpflichtige Pakete.
--  1. siparis_onaylari nimmt zusätzlich die Pflicht-Zustimmung „Hizmetin hemen başlamasını onaylıyorum; …“
--     (belge 'cayma_feragat') auf: Zeitpunkt (kabul_at), Nutzer, Textfassung (belge_surum + sha256 + Wortlaut),
--     Oberflächensprache, IP, User-Agent. Grundlage: Mesafeli Sözleşmeler Yönetmeliği m.15.
--  2. siparis_iade_talepleri: Antrag „İade talep et“ des Kunden für ein noch nicht gestartetes Paket binnen
--     14 Tagen. Nur Antrag + Admin-Vermerk (onaylandi/reddedildi); Geld fließt NICHT automatisch zurück –
--     die Erstattung selbst macht der Admin wie bisher über Paket Siparişleri › İade et.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE siparis_onaylari DROP CONSTRAINT IF EXISTS siparis_onaylari_belge_check;
ALTER TABLE siparis_onaylari ADD CONSTRAINT siparis_onaylari_belge_check
  CHECK (belge IN ('mesafeli_satis', 'on_bilgilendirme', 'cayma_feragat'));
ALTER TABLE siparis_onaylari ADD COLUMN IF NOT EXISTS metin text;          -- bestätigter Wortlaut (Türkisch, Vertragssprache)
ALTER TABLE siparis_onaylari ADD COLUMN IF NOT EXISTS dil varchar(5);      -- Oberflächensprache beim Haken

CREATE TABLE IF NOT EXISTS siparis_iade_talepleri (
  id          serial PRIMARY KEY,
  siparis_id  integer NOT NULL UNIQUE REFERENCES paket_siparisleri(id) ON DELETE CASCADE,
  user_id     integer REFERENCES users(id) ON DELETE SET NULL,
  tutar       numeric(12,2) NOT NULL,                 -- volle Erstattung (bezahlter Betrag) zum Antragszeitpunkt
  musteri_notu varchar(300),
  durum       varchar(12) NOT NULL DEFAULT 'bekliyor' CHECK (durum IN ('bekliyor', 'onaylandi', 'reddedildi')),
  admin_id    integer,
  admin_notu  varchar(500),
  karar_at    timestamptz,
  ip          varchar(64),
  user_agent  text,
  test_verisi boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS siparis_iade_talepleri_durum_idx ON siparis_iade_talepleri (durum, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON siparis_iade_talepleri TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE siparis_iade_talepleri_id_seq TO sattigitti;

COMMIT;
