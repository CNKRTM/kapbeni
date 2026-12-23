-- Portalbewertung (Burak 23.12.2026: „Ja, mit Zustimmung“): Antwort des Nutzers und Versandstand der Einladung.
-- Idempotent. Vorher /usr/local/sbin/kapbeni-freeze.sh.
BEGIN;
CREATE TABLE IF NOT EXISTS portal_davetleri (
  id           bigserial PRIMARY KEY,
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  satis_id     bigint NOT NULL,                        -- satis_kayitlari.id, ergibt die Nummer KB-<id>-A|S
  taraf        char(1) NOT NULL CHECK (taraf IN ('A','S')),   -- Alıcı / Satıcı
  kabul        boolean NOT NULL,                       -- true = ausdrückliche Zustimmung, false = abgelehnt
  metin_surum  text NOT NULL,                          -- Fassung des gezeigten Zustimmungstextes
  dil          text NOT NULL DEFAULT 'tr',
  durum        text NOT NULL CHECK (durum IN ('bekliyor','gonderildi','atlandi','hata','red')),
  deneme       integer NOT NULL DEFAULT 0,
  sonraki_at   timestamptz NOT NULL DEFAULT now(),
  son_sonuc    text,
  gonderildi_at timestamptz,
  olusturma    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (satis_id, taraf)
);
CREATE INDEX IF NOT EXISTS portal_davetleri_bekleyen_idx ON portal_davetleri (sonraki_at) WHERE durum='bekliyor';
CREATE INDEX IF NOT EXISTS portal_davetleri_user_idx ON portal_davetleri (user_id, olusturma DESC);
ALTER TABLE portal_davetleri OWNER TO sattigitti;      -- Migration läuft als postgres, die API als sattigitti
COMMIT;
