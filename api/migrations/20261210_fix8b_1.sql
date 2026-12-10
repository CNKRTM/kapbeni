-- ════════════════════════════════════════════════════════════════════════════
--  Fix-Paket 8b, Phase 1 (10.12.2026)
--  K9.3: Suchverlauf als zusätzlicher Auslöser für „Favorilerime ve son aramalarıma benzer Süper İlanlar“
--    - arama_gecmisi: letzte Suchen JE NUTZER (mit user_id). Gespeichert wird nur, wenn der Nutzer
--      angemeldet ist UND users.push_benzer_super=true (Zustimmung über denselben Schalter).
--      arama_log bleibt unverändert ohne Personenbezug.
--      Je Nutzer und Begriff eine Zeile (anahtar = gefalteter Begriff), neue Suche → Zeit/Filter aktualisiert.
--      Speicherdauer 30 Tage (Cron „arama_gecmisi“ in lib/cron.js), Widerruf → sofort alles gelöscht.
--    - benzer_super_gonderim.kaynak: Anlass der Sendung ('favori' | 'arama'), für Text und Admin-Zähler.
--  Offener Punkt 8a: adresler.tip ('teslimat' = angezeigt „İletişim adresi“, 'fatura' = „Fatura adresi“).
--  Bestehende Daten werden nicht verändert (neue Spalten mit Standardwert). Idempotent.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE TABLE IF NOT EXISTS arama_gecmisi (
  id          bigserial PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now(),   -- Zeitpunkt der letzten Suche mit diesem Begriff
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  anahtar     varchar(100) NOT NULL,                -- gefalteter Begriff (lib/aramaMetin logBegriff)
  begriff     varchar(100) NOT NULL,
  kategori_id integer REFERENCES kategoriler(id) ON DELETE SET NULL,
  sehir       varchar(60),
  min_fiyat   numeric,
  max_fiyat   numeric,
  UNIQUE (user_id, anahtar)
);
CREATE INDEX IF NOT EXISTS arama_gecmisi_user ON arama_gecmisi (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS arama_gecmisi_zeit ON arama_gecmisi (created_at);

ALTER TABLE benzer_super_gonderim ADD COLUMN IF NOT EXISTS kaynak varchar(10) NOT NULL DEFAULT 'favori';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'benzer_super_gonderim_kaynak_chk') THEN
    ALTER TABLE benzer_super_gonderim ADD CONSTRAINT benzer_super_gonderim_kaynak_chk CHECK (kaynak IN ('favori', 'arama'));
  END IF;
END $$;

ALTER TABLE adresler ADD COLUMN IF NOT EXISTS tip varchar(10) NOT NULL DEFAULT 'teslimat';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'adresler_tip_chk') THEN
    ALTER TABLE adresler ADD CONSTRAINT adresler_tip_chk CHECK (tip IN ('teslimat', 'fatura'));
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON arama_gecmisi, benzer_super_gonderim, adresler TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE arama_gecmisi_id_seq, adresler_id_seq TO sattigitti;

COMMIT;
