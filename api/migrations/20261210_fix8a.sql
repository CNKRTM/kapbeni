-- ════════════════════════════════════════════════════════════════════════════
--  Fix-Paket 8a (10.12.2026) – Server-Teil
--  K6: Video nur für Süper İlan (lib/videoSuper.js)
--    - ilanlar.video_gizli_at: seit wann das Video ohne aktives Süper ist (pflegt der Tagesjob
--      „video_super“ in lib/cron.js; NULL = sichtbar bzw. kein Video). Kein Rückwärts-Befüllen hier:
--      der erste Joblauf setzt den Zeitpunkt (Bestand: Ende des letzten Süper bzw. jetzt).
--    - video_silme_log: Protokoll der nach 90 Tagen ohne Süper gelöschten Videos.
--    - Schalter medya_ayarlari.video_yalniz_super braucht keine Zeile (Standard 1 in lib/medyaAyar.js).
--  E12: push_log.durum 'kayit_hatasi' braucht keine Schemaänderung (varchar(20), kein CHECK).
--  Bestehende Daten werden nicht verändert. Idempotent.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS video_gizli_at timestamptz;
CREATE INDEX IF NOT EXISTS ilanlar_video_gizli_at_idx ON ilanlar (video_gizli_at) WHERE video_gizli_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS video_silme_log (
  id          bigserial PRIMARY KEY,
  ilan_id     integer,                 -- bewusst ohne FK: Protokoll überdauert das İlan
  user_id     integer,
  video_url   varchar(500),
  poster_url  varchar(500),
  gizli_at    timestamptz,             -- seit wann ohne Süper
  sebep       varchar(40) NOT NULL DEFAULT 'super_yok_90_gun',
  silindi_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS video_silme_log_zeit ON video_silme_log (silindi_at DESC);
CREATE INDEX IF NOT EXISTS video_silme_log_ilan ON video_silme_log (ilan_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON video_silme_log TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE video_silme_log_id_seq TO sattigitti;

COMMIT;
