-- Burak 24.12.2026: Startaktion „3 Monate bis zu 5.000 Anzeigen gleichzeitig kostenlos“ je Firmenkonto.
-- Der zugesagte Zeitraum steht je Konto fest; Ausschalten oder geänderte Zahlen berühren ihn nicht (lib/firmaPaket.js).
BEGIN;
CREATE TABLE IF NOT EXISTS firma_aktion (
  user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  ilan integer NOT NULL CHECK (ilan BETWEEN 1 AND 100000),
  baslangic timestamptz NOT NULL,
  bitis timestamptz NOT NULL,
  uyari_at timestamptz          -- Vorabhinweis vor dem Ende gesendet
);
GRANT SELECT, INSERT, UPDATE, DELETE ON firma_aktion TO sattigitti;
COMMIT;
