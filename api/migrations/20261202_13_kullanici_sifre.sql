-- E2E 1 (02.12.2026): Şifremi unuttum für Kunden. Token nur als SHA-256, 30 min, einmal nutzbar.
CREATE TABLE IF NOT EXISTS kullanici_sifre_sifirlama (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash char(64) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  kullanildi_at timestamptz,
  ip varchar(64),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kullanici_sifre_sifirlama_user_idx ON kullanici_sifre_sifirlama(user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON kullanici_sifre_sifirlama TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE kullanici_sifre_sifirlama_id_seq TO sattigitti;
