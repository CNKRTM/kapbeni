-- Fix-Paket 2 (09.12.2026)
--  1. paket_siparisleri.fatura_mail_atlandi_at: Fatura-Mail an Testkonto/Testadresse bewusst nicht gesendet (Zeitpunkt),
--     damit der Mail-Schritt nicht als offen gilt (lib/fatura.js, lib/gateway.js).
--  2. siparis_iadeleri.kaynak: wer die İade ausgelöst hat – 'admin' (Muhasebe) oder 'musteri' (Stornierung durch den
--     Kunden, Punkt 17). Bestand = 'admin'.
-- Idempotent. Rechte für sattigitti bleiben (nur neue Spalten in vorhandenen Tabellen).
BEGIN;
ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS fatura_mail_atlandi_at timestamptz;
ALTER TABLE siparis_iadeleri ADD COLUMN IF NOT EXISTS kaynak varchar(10) NOT NULL DEFAULT 'admin';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'siparis_iadeleri_kaynak_check') THEN
    ALTER TABLE siparis_iadeleri ADD CONSTRAINT siparis_iadeleri_kaynak_check CHECK (kaynak IN ('admin','musteri'));
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON paket_siparisleri, siparis_iadeleri TO sattigitti;
COMMIT;
