-- ════════════════════════════════════════════════════════════════════════════
--  Fix 17 (11.12.2026): „Beyaz arka plan“ schon beim Einstellen wählbar.
--  Wählt der Kunde Weiß, bevor das Süper aktiv ist (z. B. Kauf nach dem Veröffentlichen), liegt die
--  freigestellte Fassung hier „vorgemerkt“ und wird beim Aktivieren des Süper (superIlan.superUzat)
--  übernommen: url → freigestellt, orijinal_url → Original. Öffentlich nie sichtbar.
--  Keine bestehenden Daten geändert.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;
ALTER TABLE ilan_fotograflar ADD COLUMN IF NOT EXISTS arka_plan_bekleyen_url varchar(500);
ALTER TABLE ilan_fotograflar ADD COLUMN IF NOT EXISTS arka_plan_bekleyen_at timestamptz;
CREATE INDEX IF NOT EXISTS ilan_fotograflar_ap_bekleyen_idx ON ilan_fotograflar (ilan_id) WHERE arka_plan_bekleyen_url IS NOT NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON ilan_fotograflar TO sattigitti;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO sattigitti;
COMMIT;
