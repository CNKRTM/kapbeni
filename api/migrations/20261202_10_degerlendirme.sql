-- Stufe G1 (09, 02.12.2026): Değerlendirmeler Käufer <-> Verkäufer
--  * degerlendirmeler (bisher leer, Altschema mit 'beklemede'/'onaylandi') wird die einzige Bewertungstabelle:
--      rol = Rolle des BEWERTETEN in diesem Geschäft: 'satici' (Käufer bewertet Verkäufer) | 'alici' (Verkäufer bewertet Käufer)
--      durum = 'yayinda' (sofort sichtbar, keine Vorabprüfung) | 'gizli' (vom Admin ausgeblendet, Grund Pflicht)
--      je İlan und Paar genau eine Bewertung (UNIQUE), Antwort des Bewerteten (cevap) einmal möglich.
--  * degerlendirme_sikayetleri: Şikayet auf eine Bewertung (je Nutzer einmal).
--  * users.*_puan_ort/_say: Schnitt + Anzahl je Rolle, von der API nach jeder Änderung neu berechnet
--    (Karten, Suche, Profil lesen nur diese Spalten). users.puan (Altwert 5.00) wird NICHT mehr angezeigt.
--  * ilanlar.alici_id / satildi_at: beim „Satıldı“ optional gewählter Käufer (aus Mesaj/Teklif-Partnern).
--  * puanlamalar (Treuhand-Altlast, leer, an islemler gebunden) bleibt unangetastet.
BEGIN;
ALTER TABLE degerlendirmeler
  ADD COLUMN IF NOT EXISTS cevap text,
  ADD COLUMN IF NOT EXISTS cevap_at timestamptz,
  ADD COLUMN IF NOT EXISTS gizli_sebep text,
  ADD COLUMN IF NOT EXISTS gizli_admin_id integer,
  ADD COLUMN IF NOT EXISTS gizli_at timestamptz,
  ADD COLUMN IF NOT EXISTS sikayet_sayisi integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS test_verisi boolean NOT NULL DEFAULT false;
-- Tabelle ist leer (geprüft 02.12.2026); Altstatus trotzdem sauber abbilden
UPDATE degerlendirmeler SET durum = CASE WHEN durum IN ('reddedildi','gizli') THEN 'gizli' ELSE 'yayinda' END
 WHERE durum IS NULL OR durum NOT IN ('yayinda','gizli');
ALTER TABLE degerlendirmeler ALTER COLUMN durum SET DEFAULT 'yayinda';
ALTER TABLE degerlendirmeler ALTER COLUMN created_at SET DEFAULT now();
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='degerlendirmeler_puan_chk') THEN
    ALTER TABLE degerlendirmeler ADD CONSTRAINT degerlendirmeler_puan_chk CHECK (puan BETWEEN 1 AND 5);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='degerlendirmeler_rol_chk') THEN
    ALTER TABLE degerlendirmeler ADD CONSTRAINT degerlendirmeler_rol_chk CHECK (rol IN ('satici','alici'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='degerlendirmeler_durum_chk') THEN
    ALTER TABLE degerlendirmeler ADD CONSTRAINT degerlendirmeler_durum_chk CHECK (durum IN ('yayinda','gizli'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='degerlendirmeler_tek') THEN
    ALTER TABLE degerlendirmeler ADD CONSTRAINT degerlendirmeler_tek UNIQUE (ilan_id, degerlendiren, degerlendirilen);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS degerlendirmeler_hedef_idx ON degerlendirmeler(degerlendirilen, rol) WHERE durum='yayinda';
CREATE INDEX IF NOT EXISTS degerlendirmeler_veren_idx ON degerlendirmeler(degerlendiren);

CREATE TABLE IF NOT EXISTS degerlendirme_sikayetleri (
  id serial PRIMARY KEY,
  degerlendirme_id integer NOT NULL REFERENCES degerlendirmeler(id) ON DELETE CASCADE,
  sikayet_eden integer REFERENCES users(id) ON DELETE SET NULL,
  neden varchar(40) NOT NULL,
  aciklama text,
  durum varchar(20) NOT NULL DEFAULT 'beklemede',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (degerlendirme_id, sikayet_eden)
);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS satici_puan_ort numeric(2,1),
  ADD COLUMN IF NOT EXISTS satici_puan_say integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS alici_puan_ort numeric(2,1),
  ADD COLUMN IF NOT EXISTS alici_puan_say integer NOT NULL DEFAULT 0;

ALTER TABLE ilanlar
  ADD COLUMN IF NOT EXISTS alici_id integer REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS satildi_at timestamptz;

GRANT SELECT, INSERT, UPDATE, DELETE ON degerlendirmeler, degerlendirme_sikayetleri, users, ilanlar TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE degerlendirmeler_id_seq, degerlendirme_sikayetleri_id_seq TO sattigitti;

-- Admin-Rechte: eigenes Modul „degerlendirmeler“ (vorher unter „sikayetler“) — gleiche Rechte übernehmen
INSERT INTO admin_rol_yetki (rol_id, modul, aksiyon)
SELECT y.rol_id, 'degerlendirmeler', y.aksiyon FROM admin_rol_yetki y
 WHERE y.modul='sikayetler'
   AND NOT EXISTS (SELECT 1 FROM admin_rol_yetki z WHERE z.rol_id=y.rol_id AND z.modul='degerlendirmeler' AND z.aksiyon=y.aksiyon);
COMMIT;
