-- ════════════════════════════════════════════════════════════════════════════
--  Fix-Paket 8b, Phase 2 (10.12.2026) – K5: YZ bestimmt das Produkt und legt fehlende Kategorien an
--    - yz_kategori_onerileri: neue Art 'ana_otomatik' (YZ-Hauptkategorie), Zustand 'pasif'
--      (vom Admin deaktiviert), Quelle 'metin' (Erkennung aus Titel/Beschreibung/Fototext ohne Foto).
--    - yz_metin_kullanim: Tageszähler je Nutzer für die Text-Erkennung (POST /api/yz/tanimla).
--    - site_ayarlari: Schwellen und Bremsen (Admin › YZ Kategori Önerileri), nur anlegen, wenn sie fehlen.
--    - yz_bulut_model: Die Umstellung auf claude-haiku-5-5 wurde mit Fix 10 (10.12.2026) zurückgenommen
--      (Burak „bei Opus bleiben“, siehe 20261210_fix10_yz_model_opus.sql). Die beiden Anweisungen unten
--      sind deshalb auskommentiert, damit ein erneuter Lauf das Modell nicht wieder auf Haiku setzt.
--  Bestehende Kategorien und İlanlar werden nicht verändert. Idempotent.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE yz_kategori_onerileri DROP CONSTRAINT IF EXISTS yz_kategori_onerileri_tur_check;
ALTER TABLE yz_kategori_onerileri ADD CONSTRAINT yz_kategori_onerileri_tur_check
  CHECK (tur = ANY (ARRAY['alt_otomatik','alt_oneri','ana_oneri','ana_otomatik']));
ALTER TABLE yz_kategori_onerileri DROP CONSTRAINT IF EXISTS yz_kategori_onerileri_durum_check;
ALTER TABLE yz_kategori_onerileri ADD CONSTRAINT yz_kategori_onerileri_durum_check
  CHECK (durum = ANY (ARRAY['bekliyor','otomatik','kabul','birlestirildi','reddedildi','silindi','pasif']));
ALTER TABLE yz_kategori_onerileri DROP CONSTRAINT IF EXISTS yz_kategori_onerileri_kaynak_check;
ALTER TABLE yz_kategori_onerileri ADD CONSTRAINT yz_kategori_onerileri_kaynak_check
  CHECK (kaynak = ANY (ARRAY['cihaz','bulut','admin','metin']));
CREATE INDEX IF NOT EXISTS yz_kategori_onerileri_user_gun ON yz_kategori_onerileri (user_id, olusturma);

CREATE TABLE IF NOT EXISTS yz_metin_kullanim (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gun     date NOT NULL DEFAULT CURRENT_DATE,
  sayi    integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, gun)
);

INSERT INTO site_ayarlari(anahtar, deger) VALUES
  ('yz_kategori_benzerlik_esik', '0.85'),   -- ab dieser Ähnlichkeit gilt ein Name als schon vorhanden
  ('yz_kategori_min_guven', '0.80'),        -- Mindest-Konfidenz der YZ für eine Neuanlage
  ('yz_kategori_secim_esik', '0.75'),       -- ab hier wird eine vorhandene Kategorie direkt gewählt, sonst 2–3 Vorschläge
  ('yz_kategori_kullanici_gunluk', '2'),    -- Neuanlagen je Nutzer und Tag
  ('yz_otomatik_ana_aktif', '1'),           -- YZ darf Hauptkategorien anlegen (Burak, K5)
  ('yz_metin_aktif', '1'),                  -- Erkennung aus Text (ohne Foto)
  ('yz_metin_gunluk_limit', '20')           -- Text-Erkennungen je Nutzer und Tag
ON CONFLICT (anahtar) DO NOTHING;

-- Fix 10: zurückgenommen (nicht mehr ausführen)
-- INSERT INTO admin_log(admin_id, modul, aksiyon, olay, hedef_tip, hedef_id, onceki, sonraki, yontem, yol)
-- SELECT NULL, 'kategoriler', 'duzenle', 'yz.ayarlar', 'site_ayarlari', 'yz_bulut_model',
--        jsonb_build_object('yz_bulut_model', deger), jsonb_build_object('yz_bulut_model', 'claude-haiku-5-5', 'grund', 'Fix 8b K5: kleines Modell'),
--        'SISTEM', 'sistem:migration 20261210_fix8b_2'
--   FROM site_ayarlari WHERE anahtar='yz_bulut_model' AND deger <> 'claude-haiku-5-5';
-- UPDATE site_ayarlari SET deger='claude-haiku-5-5' WHERE anahtar='yz_bulut_model' AND deger <> 'claude-haiku-5-5';

GRANT SELECT, INSERT, UPDATE, DELETE ON yz_metin_kullanim, yz_kategori_onerileri, site_ayarlari TO sattigitti;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO sattigitti;

COMMIT;
