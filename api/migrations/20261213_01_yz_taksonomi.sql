-- Paket E (Sammelliste 4 P17/P18, 07.12.2026): YZ-Referenz-Taxonomie, getrennt vom Live-Baum `kategoriler`.
--  yz_taksonomi          Referenzknoten (Import aus api/data/yz-taksonomi-19.json, kaynak='referans')
--                        bzw. von der YZ angelegte Knoten (kaynak='yz'); canli_kategori_id = Live-Zuordnung
--  yz_yasakli            verbotene Produktgruppen (nie eine Kategorie dafür anlegen)
--  yz_kategori_onerileri Protokoll + Prüfliste: automatisch angelegte Unterkategorien, Vorschläge für Hauptkategorien
--  yz_ogrenme            lernende Zuordnung (Stufe 2, gratis): Marke/Modell → Live-Kategorie aus bestätigten Anzeigen
--  yz_bulut_kullanim     Tageszähler der Cloud-Stufe je Nutzer
--  yz_bulut_onay         Einwilligung (KVKK, Übermittlung ins Ausland) je Nutzer für die Cloud-Stufe
CREATE TABLE IF NOT EXISTS yz_taksonomi (
  id                serial PRIMARY KEY,
  yol               text NOT NULL UNIQUE,
  ad                text NOT NULL,
  slug              text NOT NULL UNIQUE,
  ebene             smallint NOT NULL CHECK (ebene BETWEEN 1 AND 4),
  ust_id            integer REFERENCES yz_taksonomi(id) ON DELETE CASCADE,
  es_anlamlar       text[] NOT NULL DEFAULT '{}',
  ozellikler        text[] NOT NULL DEFAULT '{}',
  canli_kategori_id integer REFERENCES kategoriler(id) ON DELETE SET NULL,
  kaynak            text NOT NULL DEFAULT 'referans' CHECK (kaynak IN ('referans','yz')),
  aktif             boolean NOT NULL DEFAULT true,
  olusturma         timestamptz NOT NULL DEFAULT now(),
  guncelleme        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS yz_taksonomi_ust_idx ON yz_taksonomi(ust_id);
CREATE INDEX IF NOT EXISTS yz_taksonomi_canli_idx ON yz_taksonomi(canli_kategori_id);

CREATE TABLE IF NOT EXISTS yz_yasakli (
  id       serial PRIMARY KEY,
  grup     text NOT NULL UNIQUE,
  ornekler text[] NOT NULL DEFAULT '{}',
  dayanak  text,
  sira     integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS yz_kategori_onerileri (
  id                serial PRIMARY KEY,
  tur               text NOT NULL CHECK (tur IN ('alt_otomatik','alt_oneri','ana_oneri')),
  ad                text NOT NULL,
  yol               text,
  ust_kategori_id   integer REFERENCES kategoriler(id) ON DELETE SET NULL,
  kategori_id       integer REFERENCES kategoriler(id) ON DELETE SET NULL,   -- angelegte Live-Kategorie
  taksonomi_id      integer REFERENCES yz_taksonomi(id) ON DELETE SET NULL,
  durum             text NOT NULL DEFAULT 'bekliyor'
                    CHECK (durum IN ('bekliyor','otomatik','kabul','birlestirildi','reddedildi','silindi')),
  kaynak            text NOT NULL DEFAULT 'cihaz' CHECK (kaynak IN ('cihaz','bulut','admin')),
  ceviri            text NOT NULL DEFAULT 'yok' CHECK (ceviri IN ('tam','eksik','yok')),
  ipuclari          jsonb,
  adet              integer NOT NULL DEFAULT 1,
  user_id           integer REFERENCES users(id) ON DELETE SET NULL,
  hedef_kategori_id integer REFERENCES kategoriler(id) ON DELETE SET NULL,
  karar_admin_id    integer,
  karar_notu        text,
  karar_zamani      timestamptz,
  olusturma         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS yz_oneri_durum_idx ON yz_kategori_onerileri(durum, olusturma DESC);

CREATE TABLE IF NOT EXISTS yz_ogrenme (
  anahtar     text NOT NULL,
  kategori_id integer NOT NULL REFERENCES kategoriler(id) ON DELETE CASCADE,
  sayac       integer NOT NULL DEFAULT 1,
  son         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (anahtar, kategori_id)
);

CREATE TABLE IF NOT EXISTS yz_bulut_kullanim (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gun     date NOT NULL DEFAULT CURRENT_DATE,
  sayi    integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, gun)
);

CREATE TABLE IF NOT EXISTS yz_bulut_onay (
  user_id     integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  metin_surum text NOT NULL,
  zaman       timestamptz NOT NULL DEFAULT now()
);

-- Übersetzte Namen automatisch angelegter Kategorien ({de,en,ar,ru,uk,az}); statische Namen bleiben in i18n/<dil>/katalog.ts
ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS ceviriler jsonb;
ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS yz_olusturdu boolean NOT NULL DEFAULT false;

-- Schalter (Admin › YZ Kategori Önerileri). Cloud-Stufe bleibt aus, bis Burak sie einschaltet (Kosten, KVKK).
INSERT INTO site_ayarlari(anahtar, deger) VALUES
  ('yz_bulut_aktif','0'), ('yz_bulut_gunluk_limit','5'), ('yz_bulut_aylik_limit','500'),
  ('yz_bulut_model','claude-opus-5-5'),
  ('yz_otomatik_alt_aktif','1'), ('yz_otomatik_alt_gunluk','20')
ON CONFLICT (anahtar) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON yz_taksonomi, yz_yasakli, yz_kategori_onerileri, yz_ogrenme,
  yz_bulut_kullanim, yz_bulut_onay TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE yz_taksonomi_id_seq, yz_yasakli_id_seq, yz_kategori_onerileri_id_seq TO sattigitti;
