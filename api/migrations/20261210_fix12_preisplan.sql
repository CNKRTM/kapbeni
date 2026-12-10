-- Fix-Paket 12 (10.12.2026, Freigabe Burak): Preisplan umsetzen (uebergabe/27-preisplan-wettbewerb.md).
--  1. super_fiyatlar führt jetzt den BRUTTOPREIS (inkl. KDV) in brutto_fiyat. fiyat bleibt als abgeleiteter
--     Nettowert (auf 2 Stellen) für Altleser; maßgeblich für Kasse und Anzeige ist brutto_fiyat (lib/superIlan.js).
--     Neue Preise inkl. 20 % KDV: Süper 1/7/30 Gün = 29/99/349 TL, Kurumsal 5/15/40 Einheiten = 499/1.299/2.999 TL.
--     Alte Werte (netto): 34/127/349 und 539/1.429/3.299. Bestehende Bestellungen behalten ihren Betrag
--     (paket_siparisleri.toplam + urun_snapshot), deshalb Änderung an Ort und Stelle (gleiche kod, gleiche id).
--  2. KDV-Satz als Ayar (site_ayarlari.kdv_orani, Standard 20).
--  3. Option A: alte paketler 2–6 (10'lu Paket, Kurumsal 1/3/6/12 Ay) aktif=false (nicht löschen).
--  4. Startaktion „ilk 3 ay ücretsiz“: Schalter + Zeitraum + Hinweistext in site_ayarlari (Standard AUS),
--     Bestellung mit 0 TL über paket_siparisleri.kampanya (ohne Gateway, ohne Rechnung).
-- Bestand: 0 Abonelikler, 0 echte Gewerbekunden; geschützte Bestellungen (KB-000057/225/226/291/293/406/619) unberührt.
BEGIN;

ALTER TABLE super_fiyatlar ADD COLUMN IF NOT EXISTS brutto_fiyat numeric(12,2);
UPDATE super_fiyatlar SET brutto_fiyat = round(fiyat * (100 + kdv_orani) / 100, 2) WHERE brutto_fiyat IS NULL;

-- Neue Preise (inkl. KDV); fiyat = netto aus brutto (auf 2 Stellen)
UPDATE super_fiyatlar s SET brutto_fiyat = v.b, fiyat = round(v.b * 100 / (100 + s.kdv_orani), 2), updated_at = now()
  FROM (VALUES ('super_1', 29.00), ('super_7', 99.00), ('super_30', 349.00),
               ('kurumsal_super_5', 499.00), ('kurumsal_super_15', 1299.00), ('kurumsal_super_40', 2999.00)) AS v(kod, b)
 WHERE s.kod = v.kod;
ALTER TABLE super_fiyatlar ALTER COLUMN brutto_fiyat SET NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'super_fiyatlar_brutto_check') THEN
    ALTER TABLE super_fiyatlar ADD CONSTRAINT super_fiyatlar_brutto_check CHECK (brutto_fiyat > 0);
  END IF;
END $$;
-- Namen wie auf der Paketseite (Plan §9)
UPDATE super_fiyatlar SET ad = 'Kurumsal Başlangıç' WHERE kod = 'kurumsal_super_5';
UPDATE super_fiyatlar SET ad = 'Kurumsal Pro' WHERE kod = 'kurumsal_super_15';
UPDATE super_fiyatlar SET ad = 'Kurumsal Mağaza+' WHERE kod = 'kurumsal_super_40';

-- Option A: alte İlan-hakkı-/Abo-Pakete abschalten (Paket 1 „Bireysel Ücretsiz“ bleibt technisch, wird nirgends gezeigt)
UPDATE paketler SET aktif = false WHERE id BETWEEN 2 AND 6 AND aktif;

-- Kampagnen-Bestellung: 0 TL erlaubt, nur mit Kennzeichen kampanya
ALTER TABLE paket_siparisleri ADD COLUMN IF NOT EXISTS kampanya boolean NOT NULL DEFAULT false;
ALTER TABLE paket_siparisleri DROP CONSTRAINT IF EXISTS paket_siparisleri_toplam_check;
ALTER TABLE paket_siparisleri ADD CONSTRAINT paket_siparisleri_toplam_check CHECK (toplam > 0 OR (kampanya AND toplam = 0));

-- Ayarlar (Standard: Kampagne AUS; Daten leer = beim Einschalten ab heute + 3 Monate)
INSERT INTO site_ayarlari (anahtar, deger) VALUES
  ('kdv_orani', '20'),
  ('kampanya_ucretsiz_acik', '0'),
  ('kampanya_ucretsiz_baslangic', ''),
  ('kampanya_ucretsiz_bitis', ''),
  ('kampanya_super_max_aktif', '5')
ON CONFLICT (anahtar) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON super_fiyatlar, paket_siparisleri, site_ayarlari, paketler TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE super_fiyatlar_id_seq, paket_siparisleri_id_seq TO sattigitti;

COMMIT;
