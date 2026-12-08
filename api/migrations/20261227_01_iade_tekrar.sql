-- v1.102.3 (08.12.2026): „Tekrar dene“ für fehlgeschlagene Gateway-İade mit neuer, fortlaufender iade_ref.
-- Gateway (37-Nachtrag): gleiche iade_ref → 200 {durum:"hata", tekrar:true}, kein neuer Versuch bei iyzico.
-- Ein neuer Versuch braucht eine neue iade_ref: KB-IADE-<id>, dann KB-IADE-<id>-2, -3 …
-- Nur manuell im Admin, nach Bestätigung „iyzico panelinde kontrol ettim, iade yapılmamış“ (Admin-Id + Zeit).
-- Rein additiv: keine bestehende Zeile wird geändert.

-- Aktuelle Referenz des Vorgangs (NULL = KB-IADE-<id>, also alle Vorgänge vor v1.102.3) und laufende Nummer
ALTER TABLE siparis_iadeleri ADD COLUMN IF NOT EXISTS iade_ref varchar(64);
ALTER TABLE siparis_iadeleri ADD COLUMN IF NOT EXISTS deneme_sira integer NOT NULL DEFAULT 1;

-- Jeder Aufruf POST /odeme/:id/iade als eigener Eintrag (ref, Zeit, Admin, Ergebnis)
CREATE TABLE IF NOT EXISTS siparis_iade_denemeleri (
  id              serial PRIMARY KEY,
  iade_id         integer NOT NULL REFERENCES siparis_iadeleri(id) ON DELETE CASCADE,
  siparis_id      integer NOT NULL REFERENCES paket_siparisleri(id) ON DELETE CASCADE,
  sira            integer NOT NULL,
  iade_ref        varchar(64) NOT NULL,
  admin_id        integer,                       -- wer den Aufruf ausgelöst hat (NULL = System/Webhook-Fortsetzung)
  onay_admin_id   integer,                       -- Häkchen „iyzico panelinde kontrol ettim …“ bestätigt von
  onay_at         timestamptz,                   -- … und wann
  onay_metni      text,
  sonuc           varchar(20) NOT NULL DEFAULT 'gonderiliyor'
                  CHECK (sonuc IN ('gonderiliyor','tamam','hata','belirsiz','reddedildi','tutar')),
  http_status     integer,
  kod             varchar(40),
  mesaj           text,
  gateway_iade_id varchar(64),
  tekrar          boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  bitis_at        timestamptz
);
CREATE INDEX IF NOT EXISTS siparis_iade_denemeleri_iade_idx ON siparis_iade_denemeleri (iade_id, id);
CREATE INDEX IF NOT EXISTS siparis_iade_denemeleri_ref_idx ON siparis_iade_denemeleri (iade_ref);

GRANT SELECT, INSERT, UPDATE, DELETE ON siparis_iade_denemeleri TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE siparis_iade_denemeleri_id_seq TO sattigitti;
