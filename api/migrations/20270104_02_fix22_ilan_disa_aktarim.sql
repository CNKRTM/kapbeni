-- ════════════════════════════════════════════════════════════════════════════
--  Fix 22 (13.12.2026, GO Burak): „İlanlarımı indir“ – kostenloser Export der eigenen İlanlar
--  (ZIP mit ilanlar.json, ilanlar.csv und einem Ordner je İlan mit den eigenen Fotos).
--  Hintergrund: Datenmitnahme wie im Rekabet-Kurulu-Beschluss 23-39/754-263 (genehmigungen.md).
--    - Eine Zeile je Export-Auftrag. Dient zugleich als Rate-Limit (3 je 24 h und Konto).
--    - Der Download-Link trägt ein Zufalls-Token; in der DB steht nur sein SHA-256 (token_hash).
--    - Keine Inhalte in dieser Tabelle (keine Titel, keine Texte), nur Zähler.
--    - Die Datei liegt außerhalb der öffentlichen Verzeichnisse und wird nach Ablauf gelöscht (silindi_at).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE TABLE IF NOT EXISTS ilan_disa_aktarim (
  id             bigserial PRIMARY KEY,
  user_id        integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  durum          varchar(12) NOT NULL DEFAULT 'hazirlaniyor'
                 CHECK (durum IN ('hazirlaniyor', 'hazir', 'hata', 'silindi')),
  token_hash     char(64) UNIQUE,
  dosya          varchar(100),
  ilan_sayisi    integer,
  foto_sayisi    integer,
  boyut          bigint,
  hata           varchar(200),
  kaynak         varchar(10),
  created_at     timestamptz NOT NULL DEFAULT now(),
  hazir_at       timestamptz,
  son_gecerlilik timestamptz,
  indirildi_at   timestamptz,
  silindi_at     timestamptz
);
CREATE INDEX IF NOT EXISTS ilan_disa_aktarim_user_idx ON ilan_disa_aktarim(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ilan_disa_aktarim_offen_idx ON ilan_disa_aktarim(son_gecerlilik) WHERE silindi_at IS NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON ilan_disa_aktarim TO sattigitti;
GRANT USAGE, SELECT, UPDATE ON SEQUENCE ilan_disa_aktarim_id_seq TO sattigitti;

COMMIT;
