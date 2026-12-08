-- Sitzung 27 (08.12.2026): Staaten für die NFC-Kimlik (ICAO 9303) im Admin ein-/ausschalten.
-- Eine Zeile je Staat, dessen Zustand vom Standard (aktiv) abweicht oder schon einmal geändert wurde.
-- kod = ISO-3166 alpha-2 wie im CSCA-Zertifikat (Kosovo „KS“). Idempotent.
CREATE TABLE IF NOT EXISTS kimlik_ulke_ayarlari (
  kod          char(2) PRIMARY KEY CHECK (kod ~ '^[A-Z]{2}$'),
  aktif        boolean NOT NULL DEFAULT true,
  guncelleyen  integer,                       -- admin_users.id
  guncelleme   timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON kimlik_ulke_ayarlari TO sattigitti;
