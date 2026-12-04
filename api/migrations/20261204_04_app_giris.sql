-- Google-/Apple-Anmeldung in der Android-App (App-Vertrag 2, Sitzung 17, 04.12.2026), Route routes/auth.js.
-- Vorher: pg_dump -Fc nach /root/db-sicherung/vor_app_giris_*.dump
-- Nach dem OAuth-Callback mit istemci=app leitet der Server auf kapbeni://giris?tek=<einmalcode>.
-- Die App tauscht den Code per POST /api/auth/app/tek-kod gegen dieselbe JSON-Antwort wie /auth/giris.
-- Gespeichert wird nur der SHA-256 des Codes; 2 Minuten gültig, genau einmal einlösbar.
BEGIN;
CREATE TABLE IF NOT EXISTS app_giris_kodlari (
  kod_hash      char(64) PRIMARY KEY,
  user_id       integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  yontem        varchar(10) NOT NULL CHECK (yontem IN ('google','apple')),
  bilgi         text,
  son           timestamptz NOT NULL,
  kullanildi_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS app_giris_kodlari_user_idx ON app_giris_kodlari(user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON app_giris_kodlari TO sattigitti;
COMMIT;
