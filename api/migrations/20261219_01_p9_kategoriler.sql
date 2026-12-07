-- P9 Kategorien vollständig pflegbar (08.12.2026)
-- 1) Merkmalsfelder (kategori_ozellik_tanimlari) bekommen Übersetzungen ihres Etiketts je Sprache
--    (de/en/ar/ru/uk/az; TR = etiket). Website: lib/dil tk() bevorzugt diese DB-Werte.
-- 2) Kategorien: Zeitstempel der letzten Admin-Änderung (nur Anzeige im Admin).
-- Keine Daten gelöscht. Die Übernahme der statischen Übersetzungen aus i18n/<dil>/katalog.ts
-- in die DB macht das Skript api/scripts/kategori-ceviri-aktar.js (wiederholbar, füllt nur Lücken).
BEGIN;
ALTER TABLE kategori_ozellik_tanimlari ADD COLUMN IF NOT EXISTS ceviriler jsonb;
ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS guncelleme timestamptz;
GRANT SELECT, INSERT, UPDATE ON kategoriler, kategori_ozellik_tanimlari, kategori_ozellik_secenekleri TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE kategoriler_id_seq, kategori_ozellik_tanimlari_id_seq, kategori_ozellik_secenekleri_id_seq TO sattigitti;
COMMIT;
