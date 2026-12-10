-- ════════════════════════════════════════════════════════════════════════════
--  Fix 11 (N2, 10.12.2026): Abzeichen „Kayıtlı satıcı“ zentral in der Datenbank.
--
--  Vorher rechnete nur lib/kurumsal.durumGuncelle() das Abzeichen neu, und das nur
--  nach dem Speichern der Firmendaten. Kimlik-Freigabe (App), Kimlik-Widerruf,
--  Admin-Test-Kimlik, Konto löschen und SQL-Eingriffe ließen users.kayitli_satici
--  stehen (Befund N2: Konto 981 behielt das Abzeichen ohne Kimlik).
--
--  Jetzt: Trigger BEFORE INSERT/UPDATE auf users berechnet kayitli_satici bei jeder
--  Änderung einer beteiligten Spalte neu – egal über welchen Weg. Die Regeln sind
--  dieselben wie in api/src/lib/kurumsal.js (kayitliMi/eksikler/pflicht); der Test
--  api/tests/zzzzzzzzzzzzzzzz_fix11.test.js vergleicht beide.
--
--  Regel: hesap_tipi='kurumsal' + alle Pflichtfelder (je İşletme türü) + gültige
--  VKN/TCKN-Prüfziffer + geprüfte Kimlik des Yetkili (tc_dogrulama_durumu='dogrulandi').
--  Seit 26-K (Kimlik-Pflicht, Burak 08.12.2026) zählt eine nur eingetippte T.C.
--  ('bekliyor') nicht mehr als Kimlik.
-- ════════════════════════════════════════════════════════════════════════════

-- T.C. Kimlik No: 11 Ziffern, erste nicht 0, Prüfziffern 10 und 11 (wie lib/dogrula.tcknGecerli)
CREATE OR REPLACE FUNCTION kb_tckn_gecerli(roh text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  t text := regexp_replace(coalesce(roh, ''), '\D', '', 'g');
  d int[];
  tek int; cift int; s int := 0;
BEGIN
  IF t !~ '^[1-9][0-9]{10}$' THEN RETURN false; END IF;
  d := ARRAY(SELECT substr(t, i, 1)::int FROM generate_series(1, 11) i);
  tek := d[1] + d[3] + d[5] + d[7] + d[9];
  cift := d[2] + d[4] + d[6] + d[8];
  IF (((tek * 7 - cift) % 10) + 10) % 10 <> d[10] THEN RETURN false; END IF;
  FOR i IN 1..10 LOOP s := s + d[i]; END LOOP;
  RETURN s % 10 = d[11];
END $$;

-- VKN: 10 Ziffern, GİB-Algorithmus (wie lib/dogrula.vknGecerli)
CREATE OR REPLACE FUNCTION kb_vkn_gecerli(roh text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v text := regexp_replace(coalesce(roh, ''), '\D', '', 'g');
  t int; toplam int := 0;
BEGIN
  IF v !~ '^[0-9]{10}$' THEN RETURN false; END IF;
  FOR i IN 0..8 LOOP
    t := (substr(v, i + 1, 1)::int + 9 - i) % 10;
    toplam := toplam + CASE WHEN t = 9 THEN 9 ELSE (t * (2 ^ (9 - i))::int) % 9 END;
  END LOOP;
  RETURN (10 - (toplam % 10)) % 10 = substr(v, 10, 1)::int;
END $$;

-- Abzeichen-Regel für eine users-Zeile
CREATE OR REPLACE FUNCTION kb_kayitli_satici_mi(u users) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE
  leer boolean;
  v text;
BEGIN
  IF u.hesap_tipi IS DISTINCT FROM 'kurumsal' THEN RETURN false; END IF;
  IF u.tc_dogrulama_durumu IS DISTINCT FROM 'dogrulandi' THEN RETURN false; END IF;
  leer := btrim(coalesce(u.isletme_turu, '')) = '' OR btrim(coalesce(u.firma_adi, '')) = ''
       OR btrim(coalesce(u.vergi_dairesi, '')) = '' OR btrim(coalesce(u.vkn, '')) = ''
       OR btrim(coalesce(u.ticaret_sicil_no, '')) = '' OR btrim(coalesce(u.ticari_adres, '')) = ''
       OR btrim(coalesce(u.isletme_telefon, '')) = '' OR btrim(coalesce(u.isletme_eposta, '')) = ''
       OR btrim(coalesce(u.yetkili_kisi, '')) = ''
       OR (u.isletme_turu = 'esnaf' AND btrim(coalesce(u.oda_adi, '')) = '');
  IF leer THEN RETURN false; END IF;
  v := regexp_replace(u.vkn, '\D', '', 'g');
  IF length(v) = 11 THEN
    IF NOT kb_tckn_gecerli(v) OR u.isletme_turu = 'sirket' THEN RETURN false; END IF;
  ELSIF NOT kb_vkn_gecerli(v) THEN
    RETURN false;
  END IF;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION kb_kayitli_satici_trg() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  neu boolean := kb_kayitli_satici_mi(NEW);
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.kayitli_satici := neu;
    NEW.kayitli_satici_at := CASE WHEN neu THEN coalesce(NEW.kayitli_satici_at, now()) ELSE NULL END;
    RETURN NEW;
  END IF;
  IF neu IS DISTINCT FROM coalesce(OLD.kayitli_satici, false) THEN
    NEW.kayitli_satici := neu;
    NEW.kayitli_satici_at := CASE WHEN neu THEN now() ELSE NULL END;
    INSERT INTO kurumsal_bilgi_gecmisi(user_id, alan, eski, yeni, degistiren)
      VALUES (NEW.id, 'kayitli_satici', coalesce(OLD.kayitli_satici, false)::text, neu::text, 'sistem');
  ELSE
    -- Unverändert: einen direkten Schreibversuch auf kayitli_satici zurücknehmen
    NEW.kayitli_satici := coalesce(OLD.kayitli_satici, false);
    NEW.kayitli_satici_at := OLD.kayitli_satici_at;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_kayitli_satici ON users;
CREATE TRIGGER trg_kayitli_satici
  BEFORE INSERT OR UPDATE OF hesap_tipi, isletme_turu, firma_adi, vergi_dairesi, vkn, ticaret_sicil_no, ticari_adres,
    isletme_telefon, isletme_eposta, yetkili_kisi, oda_adi, tc_dogrulama_durumu, kayitli_satici, kayitli_satici_at
  ON users FOR EACH ROW EXECUTE FUNCTION kb_kayitli_satici_trg();

-- Einmalige Bereinigung: alle Konten, deren gespeicherter Wert von der Regel abweicht.
-- Ausgenommen: Betreiber-/Burak-Konten 1, 547, 548 (dürfen nicht verändert werden; der
-- Trigger greift dort erst bei der nächsten echten Änderung). Das Setzen von kayitli_satici
-- löst den Trigger aus, der den richtigen Wert einsetzt und die Verlaufszeile schreibt.
UPDATE users u SET kayitli_satici = kb_kayitli_satici_mi(u)
 WHERE coalesce(u.kayitli_satici, false) IS DISTINCT FROM kb_kayitli_satici_mi(u)
   AND u.id NOT IN (1, 547, 548);
