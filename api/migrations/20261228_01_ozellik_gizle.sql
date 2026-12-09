-- Sammelliste 27, P8 (09.12.2026): unpassende geerbte Merkmale ausblenden.
-- Ein Eintrag mit tip='gizli' auf einer tieferen Kategorie überdeckt das gleichnamige Feld der Eltern
-- (lib/ozellik.js tanimlarGetir: tiefste Ebene gewinnt, 'gizli' wird danach entfernt).
-- Vorhandene Werte in ilan_ozellik_degerleri bleiben unverändert. Idempotent.
BEGIN;
-- Beden (XS–XXL, von spor-outdoor geerbt) passt nicht zu Bisiklet (268) und ihren Unterkategorien
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT 268, 'beden', 'Beden', false, 'gizli', 0
 WHERE EXISTS (SELECT 1 FROM kategoriler WHERE id = 268 AND slug = 'bisiklet')
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari WHERE kategori_id = 268 AND alan_adi = 'beden');
-- Depolama (16 GB–1 TB, von telefon geerbt) passt nicht zu Telefon Aksesuarları (51): Kulaklık, Kılıf, Şarj …
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT 51, 'depolama', 'Depolama', false, 'gizli', 0
 WHERE EXISTS (SELECT 1 FROM kategoriler WHERE id = 51 AND slug = 'telefon-aksesuarlari')
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari WHERE kategori_id = 51 AND alan_adi = 'depolama');
COMMIT;
