-- Sammelliste 2 (05.12.2026): Telefon-Freigabe und Push-Geräte
-- Punkt 10: Verkäufer entscheidet selbst, ob seine Nummer in Inseraten erscheint (Standard: nein)
ALTER TABLE users ADD COLUMN IF NOT EXISTS telefon_aranabilir boolean NOT NULL DEFAULT false;
-- Punkt 19: FCM-Geräte-Token je Benutzer (App). Kein Versand, solange 'fcm' in entegrasyon_ayarlari nicht live ist.
CREATE TABLE IF NOT EXISTS push_cihazlari (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  platform varchar(16) NOT NULL DEFAULT 'android',
  olusturma timestamptz NOT NULL DEFAULT now(),
  son_gorulme timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_cihazlari_user ON push_cihazlari(user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON push_cihazlari TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE push_cihazlari_id_seq TO sattigitti;
