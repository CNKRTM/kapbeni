-- ════════════════════════════════════════════════════════════════════════════
--  Fix-Paket 8b, Phase 3 (10.12.2026): K8 „Arka planı kaldır“ (nur Süper İlan)
--  ilan_fotograflar.url zeigt nach dem Freistellen auf die freigestellte Fassung,
--  orijinal_url hält das Original (zurückholbar), arka_plan_at den Zeitpunkt.
--  Keine bestehenden Daten geändert.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;
ALTER TABLE ilan_fotograflar ADD COLUMN IF NOT EXISTS orijinal_url varchar(500);
ALTER TABLE ilan_fotograflar ADD COLUMN IF NOT EXISTS arka_plan_at timestamptz;
CREATE INDEX IF NOT EXISTS ilan_fotograflar_orijinal_url_idx ON ilan_fotograflar (orijinal_url) WHERE orijinal_url IS NOT NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON ilan_fotograflar TO sattigitti;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO sattigitti;
COMMIT;
