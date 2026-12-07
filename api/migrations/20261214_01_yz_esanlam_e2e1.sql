-- E2E-1 F9 (07.12.2026): mehrdeutige Synonyme der YZ-Referenz-Taxonomie bereinigt.
--   „switch“ (Tastatur-Schalter) führte Tastatur → Ağ & Modem, „klavye“/„keyboard“ zählten gleich stark für Tuşlu Çalgılar.
--   Idempotent: entfernt nur die genannten Begriffe und mischt die neuen ein (Admin-Ergänzungen bleiben erhalten).
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.es_neu(alt text[], weg text[], dazu text[]) RETURNS text[] LANGUAGE sql AS $$
  SELECT COALESCE(array_agg(DISTINCT x ORDER BY x), '{}') FROM unnest(alt || dazu) x WHERE NOT (x = ANY(weg))
$$;
UPDATE yz_taksonomi SET es_anlamlar = pg_temp.es_neu(es_anlamlar, ARRAY['switch'],
    ARRAY['network switch','ethernet switch','ag anahtari']), guncelleme = now() WHERE slug = 'ag-modem';
UPDATE yz_taksonomi SET es_anlamlar = pg_temp.es_neu(es_anlamlar, ARRAY['switch'],
    ARRAY['nintendo switch']), guncelleme = now() WHERE slug = 'oyun-konsolu';
UPDATE yz_taksonomi SET es_anlamlar = pg_temp.es_neu(es_anlamlar, ARRAY['klavye','keyboard'],
    ARRAY['dijital piyano','synthesizer','sintisayzer','elektronik org','musical keyboard']), guncelleme = now() WHERE slug = 'tuslu-calgilar';
UPDATE yz_taksonomi SET es_anlamlar = pg_temp.es_neu(es_anlamlar, ARRAY[]::text[],
    ARRAY['keyboard','mekanik klavye','mechanical keyboard','gaming keyboard','oyuncu klavyesi','kablosuz klavye',
          'webcam','web kamera','web kamerasi','mousepad','mouse pad','oyuncu mouse','kablosuz mouse','usb hub']), guncelleme = now()
  WHERE slug = 'bilgisayar-aksesuarlari';
COMMIT;
