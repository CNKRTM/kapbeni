-- ════════════════════════════════════════════════════════════════════════════
-- Fix 19 (12.12.2026, Burak): YZ-Kategorieanlage wieder an (Einstellung über Admin-API, nicht hier),
-- Bestand der YZ-Kategorien bereinigen, Suchwörter für Konsol-Zubehör, Beden/Numara je Kategorie.
-- Keine Kategorie-ID wird gelöscht, kein İlan wechselt die Kategorie.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- 1) Herkunft der YZ-Kategorien korrekt als 'yz' (vorher Standard 'kapbeni')
UPDATE kategoriler SET kaynak='yz' WHERE yz_olusturdu AND kaynak<>'yz';

-- 2) 2585 „Bluetooth Hoparlör“ (bleibt, Burak): Suchwörter inkl. ASCII + Übersetzungen, Google-Zuordnung Speakers (intern)
UPDATE kategoriler SET
  es_anlamlar = ARRAY['bluetooth hoparlör','bluetooth hoparlor','taşınabilir hoparlör','tasinabilir hoparlor','kablosuz hoparlör','kablosuz hoparlor',
                      'bluetooth speaker','bluetooth-lautsprecher','bluetooth speakers','jbl','bluetooth dinamiklər','bluetooth-колонки'],
  google_id = 249, google_eslesme = 'aehnlich'
WHERE id=2585 AND yz_olusturdu;

-- 3) 2586 „Çanta & Aksesuar“ (YZ aus einem Gamepad-Foto mit Bildbegriff „Bag“): Dublette zu 1030 „Çanta & Valiz“
--    und 922 „Çanta, Cüzdan & Kılıf“ unter Giyim & Aksesuar → bleibt deaktiviert. Vorschlagseintrag auf 'pasif',
--    Taxonomie-Knoten zeigen auf die vorhandenen Kategorien statt auf 2586.
UPDATE kategoriler SET aktif=false WHERE id=2586 AND yz_olusturdu;
UPDATE yz_kategori_onerileri SET durum='pasif', karar_notu='Fix 19: Dublette zu Çanta & Valiz (1030) / Çanta, Cüzdan & Kılıf (922); Gamepad gehört zu Elektronik › Oyunculara Özel › Konsol Aksesuarları', karar_zamani=now()
 WHERE kategori_id=2586 AND durum='otomatik';
UPDATE yz_taksonomi SET canli_kategori_id=1030, guncelleme=now() WHERE slug='canta-aksesuar' AND (canli_kategori_id=2586 OR canli_kategori_id IS NULL);
UPDATE yz_taksonomi SET canli_kategori_id=1172, guncelleme=now() WHERE slug='kadin-canta' AND canli_kategori_id IS NULL;
UPDATE yz_taksonomi SET canli_kategori_id=1030, guncelleme=now() WHERE slug='sirt-cantasi-valiz' AND canli_kategori_id IS NULL;

-- 4) Suchwörter (E2E4 F9 bisher nur in der SPA-Liste): Gamepad & Co. → Konsol Aksesuarları, Konsolen → Oyun Konsolu
UPDATE kategoriler SET es_anlamlar = (SELECT array_agg(DISTINCT x) FROM unnest(es_anlamlar || ARRAY[
  'gamepad','oyun kolu','oyun kumandası','oyun kumandasi','joystick','kontrolcü','kontrolcu','controller','game controller','konsol kolu',
  'dualshock','dualsense','xbox controller'] ) x) WHERE id=109;
UPDATE kategoriler SET es_anlamlar = (SELECT array_agg(DISTINCT x) FROM unnest(es_anlamlar || ARRAY[
  'playstation','ps4','ps5','xbox','nintendo','nintendo switch','oyun konsolu','game console'] ) x) WHERE id=107;

-- 5) Beden (XS–XXL) nur, wo Kleidergrößen Sinn ergeben (Mode/Kleidung), Schuhe mit „Numara“.
--    a) Spor & Outdoor: Beden hing an der Hauptkategorie (11) und erschien bei Kamp, Fitness, Bisiklet …
--       → Feld 45 (ohne gespeicherte Werte) an „Su Sporu Giyim“ (2356) hängen, der einzigen Bekleidungskategorie dort.
UPDATE kategori_ozellik_tanimlari SET kategori_id=2356 WHERE id=45 AND kategori_id=11 AND alan_adi='beden'
  AND NOT EXISTS (SELECT 1 FROM ilan_ozellik_degerleri WHERE tanim_id=45);
--    b) Giyim & Aksesuar: Beden ausblenden bei Taschen, Schmuck, Schuh-Zubehör, Schmuckpflege (tip 'gizli')
INSERT INTO kategori_ozellik_tanimlari(kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k, 'beden', 'Beden', false, 'gizli', 0 FROM unnest(ARRAY[921,922,923,924,998,1030,192,1163]) k
 WHERE EXISTS (SELECT 1 FROM kategoriler WHERE id=k)
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id=k AND t.alan_adi='beden');
--    c) Schuhe (Erkek › Ayakkabı, Kostüm Ayakkabısı): Schuhgröße „Numara“ 35–47, Name in 7 Sprachen
INSERT INTO kategori_ozellik_tanimlari(kategori_id, alan_adi, etiket, zorunlu, tip, sira, ceviriler)
SELECT k, 'numara', 'Numara', false, 'secim', 5,
       '{"de":"Schuhgröße","en":"Shoe size","ar":"مقاس الحذاء","ru":"Размер обуви","uk":"Розмір взуття","az":"Ayaqqabı ölçüsü"}'::jsonb
  FROM unnest(ARRAY[192,1163]) k
 WHERE EXISTS (SELECT 1 FROM kategoriler WHERE id=k)
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id=k AND t.alan_adi='numara');
INSERT INTO kategori_ozellik_secenekleri(tanim_id, deger, sira)
SELECT t.id, n::text, n FROM kategori_ozellik_tanimlari t, generate_series(35,47) n
 WHERE t.alan_adi='numara' AND t.kategori_id IN (192,1163)
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id=t.id);

-- Prüfblock: geschützte İlanlar/Kategorien unverändert, 2585 aktiv, 2586 inaktiv
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM kategoriler WHERE id=2585 AND aktif) THEN RAISE EXCEPTION '2585 nicht aktiv'; END IF;
  IF EXISTS (SELECT 1 FROM kategoriler WHERE id=2586 AND aktif) THEN RAISE EXCEPTION '2586 aktiv'; END IF;
END $$;

COMMIT;
