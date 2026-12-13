-- ════════════════════════════════════════════════════════════════════════════
--  Fix 21 (13.12.2026, GO Burak): Firmendaten Compendus in Künye, Footer, Kontakt und Rechtstexte.
--    Quelle: kapbeni/genehmigungen.md, Abschnitt „Firmendaten Compendus“ (Burak 12.12.2026).
--    - Die Werte stehen in site_ayarlari (sirket_*, Admin › Sistem Ayarları) und werden über
--      GET /api/site/genel an Footer, Künye, Hakkımızda, Destek und die Rechtstexte ({{token}}) geliefert.
--    - Telefon = Support/Kundenanfragen 0(324) 606 05 23 (zugleich Kundendienst-Nummer, Burak).
--      Keine Handynummer, keine 0850-Nummer.
--    - Oda (Kammer) unbekannt → sirket_odaAdi bleibt leer (Zeile wird ausgeblendet). Nichts erfunden.
--    - Nur geänderte Werte werden geschrieben; je Migration ein admin_log-Eintrag (yontem SISTEM).
--  Idempotent.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE TEMP TABLE _f21(anahtar text PRIMARY KEY, deger text NOT NULL) ON COMMIT DROP;
INSERT INTO _f21 VALUES
  ('sirket_unvan',          'COMPENDUS BİLİŞİM TEKNOLOJİLERİ İTHALAT VE İHRACAT LTD. ŞTİ.'),
  ('sirket_adres',          'Akdeniz Konutları 7, C-Blok, Kat 3, Daire 5'),
  ('sirket_postaKodu',      '33210'),
  ('sirket_ilce',           'Mezitli'),
  ('sirket_il',             'Mersin'),
  ('sirket_telefon',        '0(324) 606 05 23'),
  ('sirket_eposta',         'info@compendus.com'),
  ('sirket_kep',            'compendusbilisimteknolojileri@hs01.kep.tr'),
  ('sirket_vkn',            '2111094303'),
  ('sirket_vergiDairesi',   'İstiklal'),
  ('sirket_mersis',         '0211109430300001'),
  ('sirket_ticaretSicilNo', '51048');

INSERT INTO admin_log(admin_id, modul, aksiyon, olay, hedef_tip, hedef_id, onceki, sonraki, sebep, yontem, yol)
SELECT NULL, 'ayarlar', 'duzenle', 'site.sistem_ayarlari', 'ayar', 'sirket',
       jsonb_object_agg(f.anahtar, s.deger), jsonb_object_agg(f.anahtar, f.deger),
       'Fix 21: Firmendaten Compendus (Burak 12./13.12.2026)', 'SISTEM', 'sistem:migration 20270104_01_fix21_firmendaten'
  FROM _f21 f LEFT JOIN site_ayarlari s ON s.anahtar = f.anahtar
 WHERE s.deger IS DISTINCT FROM f.deger
HAVING count(*) > 0;

INSERT INTO site_ayarlari(anahtar, deger, guncelleme)
SELECT anahtar, deger, now() FROM _f21
ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleme = now()
 WHERE site_ayarlari.deger IS DISTINCT FROM EXCLUDED.deger;

COMMIT;
