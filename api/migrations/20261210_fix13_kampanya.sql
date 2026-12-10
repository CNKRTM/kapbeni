-- ════════════════════════════════════════════════════════════════════════════
--  Fix-Paket 13 (10.12.2026, Burak „Ja, Fix 13“)
--
--  1. Bestellungen der Startaktion tragen saglayici='kampanya' (vorher Spaltenstandard 'iyzico', obwohl kein
--     Zahlungsanbieter beteiligt war). Bestand nachziehen und per CHECK festhalten: kampanya ⇒ saglayici 'kampanya'.
--
--  2. Eine aktive Aktion hat immer ein Enddatum (Standard Start + 3 Monate).
--     Warum ein Trigger: Die Regel „ohne Datum 3 Monate“ setzte bisher nur der Admin-Endpunkt. Wer den Schalter
--     per SQL oder über einen anderen Weg auf '1' stellt, bekam eine unbefristete Aktion. Ein CHECK geht nicht,
--     weil Schalter und Daten in getrennten Zeilen von site_ayarlari stehen. Der Trigger ergänzt deshalb nach
--     jeder Änderung der drei Zeilen fehlende Daten (Start = heute in Europe/Istanbul, Ende = Start + 3 Monate),
--     egal von wo die Änderung kommt. Zusätzlich leitet lib/kampanya.js durum() beim Lesen ein Ende ab, falls der
--     Trigger umgangen wurde (Restore, COPY, session_replication_role = replica).
--     Monatsende wie KA.ayEkle: 30.11. + 3 Monate = 28./29.02. (date + interval '3 months').
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

UPDATE paket_siparisleri SET saglayici = 'kampanya', updated_at = now() WHERE kampanya AND saglayici <> 'kampanya';
ALTER TABLE paket_siparisleri DROP CONSTRAINT IF EXISTS paket_siparisleri_kampanya_saglayici_check;
ALTER TABLE paket_siparisleri ADD CONSTRAINT paket_siparisleri_kampanya_saglayici_check CHECK (NOT kampanya OR saglayici = 'kampanya');

CREATE OR REPLACE FUNCTION kb_kampanya_bitis_zorla() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE
  v_acik text; v_bas text; v_bit text; v_bas_d date;
  v_heute date := (now() AT TIME ZONE 'Europe/Istanbul')::date;
BEGIN
  -- eigene Schreibvorgänge lösen den Trigger erneut aus; die zweite Ebene findet dann vollständige Daten vor
  IF pg_trigger_depth() > 2 THEN RETURN NULL; END IF;
  SELECT deger INTO v_acik FROM site_ayarlari WHERE anahtar = 'kampanya_ucretsiz_acik';
  IF coalesce(v_acik, '') <> '1' THEN RETURN NULL; END IF;
  SELECT deger INTO v_bit FROM site_ayarlari WHERE anahtar = 'kampanya_ucretsiz_bitis';
  IF coalesce(v_bit, '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN NULL; END IF;
  SELECT deger INTO v_bas FROM site_ayarlari WHERE anahtar = 'kampanya_ucretsiz_baslangic';
  IF coalesce(v_bas, '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    v_bas_d := v_bas::date;
  ELSE
    v_bas_d := v_heute;
    INSERT INTO site_ayarlari (anahtar, deger, guncelleme) VALUES ('kampanya_ucretsiz_baslangic', to_char(v_bas_d, 'YYYY-MM-DD'), now())
      ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleme = now();
  END IF;
  INSERT INTO site_ayarlari (anahtar, deger, guncelleme)
    VALUES ('kampanya_ucretsiz_bitis', to_char((v_bas_d + interval '3 months')::date, 'YYYY-MM-DD'), now())
    ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleme = now();
  RAISE LOG 'kapbeni kampanya: Enddatum ergänzt (Start %, Ende %)', v_bas_d, (v_bas_d + interval '3 months')::date;
  RETURN NULL;
END
$fn$;

DROP TRIGGER IF EXISTS trg_kampanya_bitis ON site_ayarlari;
CREATE TRIGGER trg_kampanya_bitis AFTER INSERT OR UPDATE ON site_ayarlari
  FOR EACH ROW WHEN (NEW.anahtar IN ('kampanya_ucretsiz_acik', 'kampanya_ucretsiz_baslangic', 'kampanya_ucretsiz_bitis'))
  EXECUTE FUNCTION kb_kampanya_bitis_zorla();

-- Bestand: läuft die Aktion gerade ohne Datum, jetzt ergänzen (Schalter steht auf Staging auf 0 → keine Änderung)
UPDATE site_ayarlari SET deger = deger WHERE anahtar = 'kampanya_ucretsiz_acik' AND deger = '1';

GRANT SELECT, INSERT, UPDATE, DELETE ON paket_siparisleri, site_ayarlari TO sattigitti;

COMMIT;
