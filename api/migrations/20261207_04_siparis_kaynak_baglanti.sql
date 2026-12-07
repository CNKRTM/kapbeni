-- Sammelkasse-Nacharbeit (07.12.2026): Bestellungen aus der Link-Sitzung (Login-Link aus der Mail)
-- tragen kaynak='web_baglanti' (routes/odeme.js). Spalte war varchar(10) mit CHECK web|app|admin →
-- jede Sammelkasse über den Link scheiterte mit „value too long“ (500 „İşlem yapılamadı“).
-- Keine Datenänderung, nur Typ und CHECK erweitert.
BEGIN;
ALTER TABLE paket_siparisleri ALTER COLUMN kaynak TYPE varchar(20);
ALTER TABLE paket_siparisleri DROP CONSTRAINT IF EXISTS paket_siparisleri_kaynak_check;
ALTER TABLE paket_siparisleri ADD CONSTRAINT paket_siparisleri_kaynak_check
  CHECK (kaynak IN ('web','app','admin','web_baglanti'));
COMMIT;
