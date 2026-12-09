-- ════════════════════════════════════════════════════════════════════════════
--  Fix-Paket 6 (09.12.2026, GO Burak, Freigabe Anwalt mit Schalter in Hesabım):
--  Push mit Produktvorschau – „Favorilerime benzer Süper İlanlar“.
--
--  - users.push_benzer_super: ausdrückliche Zustimmung, Standard AUS (nur ein Klick des
--    Nutzers schaltet an). push_benzer_super_at = Zeitpunkt der letzten Änderung.
--  - bildirim_izin_log: Nachweis jeder Zustimmung und jedes Widerrufs (nur INSERT).
--  - benzer_super_gonderim: je Empfänger und İlan höchstens einmal (keine Wiederholung),
--    Grundlage für Tageshöchstzahl und Admin-Zähler. Bleibt auch nach Ablauf von push_log.
--  - site_ayarlari: Tageshöchstzahl (0–2, 0 = aus) und Ruhezeiten (TSİ, Stunde 0–23).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS push_benzer_super boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS push_benzer_super_at timestamptz;

CREATE TABLE IF NOT EXISTS bildirim_izin_log (
  id          bigserial PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now(),
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  izin        varchar(40) NOT NULL,            -- z. B. 'benzer_super'
  deger       boolean NOT NULL,                -- true = Zustimmung, false = Widerruf
  kaynak      varchar(10),                     -- web | app
  dil         varchar(5),
  metin_surum varchar(20)                      -- Fassung des Schaltertextes (Nachweis, was angezeigt wurde)
);
CREATE INDEX IF NOT EXISTS bildirim_izin_log_user ON bildirim_izin_log(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS benzer_super_gonderim (
  id             bigserial PRIMARY KEY,
  created_at     timestamptz NOT NULL DEFAULT now(),
  user_id        integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ilan_id        integer NOT NULL REFERENCES ilanlar(id) ON DELETE CASCADE,
  kaynak_ilan_id integer REFERENCES ilanlar(id) ON DELETE SET NULL,   -- favorisierte Anzeige (Anlass)
  bildirim_id    integer,
  push_durum     varchar(20),                  -- Ergebnis aus lib/push.js gonderDetay (gonderildi, yapilandirilmamis, cihaz_yok, …)
  push_cihaz     smallint NOT NULL DEFAULT 0,  -- erreichte Geräte
  UNIQUE (user_id, ilan_id)
);
CREATE INDEX IF NOT EXISTS benzer_super_gonderim_zeit ON benzer_super_gonderim(created_at DESC);
CREATE INDEX IF NOT EXISTS benzer_super_gonderim_user ON benzer_super_gonderim(user_id, created_at DESC);

INSERT INTO site_ayarlari(anahtar, deger) VALUES
  ('benzer_super_gunluk_max', '1'),
  ('benzer_super_sessiz_bas', '22'),
  ('benzer_super_sessiz_bit', '9')
ON CONFLICT (anahtar) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON bildirim_izin_log, benzer_super_gonderim TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE bildirim_izin_log_id_seq, benzer_super_gonderim_id_seq TO sattigitti;

COMMIT;
