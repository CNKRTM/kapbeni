-- Stufe D3 (07, 02.12.2026): Örnek-İlanlar im Süper-Bereich
--  * ilanlar.test_verisi: Muster-/Testdaten kennzeichnen (Etikett „Örnek“ auf Karte und Detail).
--    Angelegt und entfernt werden sie nur über api/scripts/ornek-ilanlar.js (Testkonto users.id=15).
--  * hero_slider 2 und 7: unbelegte Werbeaussagen („en iyi fiyatlar“, „büyük tasarruf“) neutral
--    umgeschrieben; Slide 4 („çok daha uygun fiyata“) ebenso. Idempotent über den alten Text.
BEGIN;
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS test_verisi boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS ilanlar_test_verisi_idx ON ilanlar(test_verisi) WHERE test_verisi;

UPDATE hero_slider SET baslik='İkinci el elektronik',
       alt_baslik='Telefon, tablet, bilgisayar: ilanlara göz at, satıcıyla doğrudan yazış.',
       guncellendi_at=NOW()
 WHERE id=2 AND alt_baslik ILIKE '%en iyi fiyat%';
UPDATE hero_slider SET baslik='Klima ve beyaz eşya',
       alt_baslik='Sıfır ve ikinci el klimalar: ilanları karşılaştır, satıcıya mesaj gönder.',
       guncellendi_at=NOW()
 WHERE id=7 AND alt_baslik ILIKE '%tasarruf%';
UPDATE hero_slider SET alt_baslik='Spor & Outdoor: kamp, su sporları, bisiklet ve daha fazlası.',
       guncellendi_at=NOW()
 WHERE id=4 AND alt_baslik ILIKE '%çok daha uygun%';

GRANT SELECT, INSERT, UPDATE, DELETE ON ilanlar TO sattigitti;
GRANT SELECT, INSERT, UPDATE, DELETE ON hero_slider TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE ilanlar_id_seq, ilan_numarasi_seq TO sattigitti;
COMMIT;
