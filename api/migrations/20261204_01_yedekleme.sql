-- Yedekleme (Portierung des Cankartim-Sicherungssystems, Stufe Y0, 03.12.2026).
-- Nur neue Tabellen (additiv). Ausgeliefert INAKTIV: yedek_ayarlari.aktif = false.
-- Keine Geheimnisse in diesen Tabellen: Zugangsdaten stehen in entegrasyon_ayarlari
-- (r2_yedek, nas_yedek, verschlüsselt) bzw. als Datei (/etc/kapbeni-yedek, /root/.ssh).
BEGIN;

-- Einstellungen (gleiche Form wie medya_ayarlari). Einzige Quelle für „darf laufen“: aktif.
CREATE TABLE IF NOT EXISTS yedek_ayarlari (
  anahtar     varchar(50) PRIMARY KEY,
  deger       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  admin_id    integer
);

-- Ein Eintrag je Sicherungslauf (Skripte schreiben über ops/yedekleme/yedek-cli.js).
-- hedefler: { yerel|nas|r2: { durum: 'dogrulandi'|'bekliyor'|'hata'|'kapali', yol, sha256_uzak, dogrulandi_at, hata } }
CREATE TABLE IF NOT EXISTS yedek_gecmisi (
  id          serial PRIMARY KEY,
  tur         varchar(12) NOT NULL CHECK (tur IN ('gece','uploads','taban','dondur','elle')),
  dosya       text,
  yerel_yol   text,
  boyut       bigint,
  sha256      varchar(64),
  sifreli     boolean NOT NULL DEFAULT true,
  durum       varchar(12) NOT NULL DEFAULT 'calisiyor' CHECK (durum IN ('calisiyor','basarili','hata')),
  baslangic   timestamptz NOT NULL DEFAULT now(),
  bitis       timestamptz,
  hata        text,
  hedefler    jsonb NOT NULL DEFAULT '{}'::jsonb,
  detay       jsonb,
  test_verisi boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS yedek_gecmisi_tur_zaman ON yedek_gecmisi(tur, baslangic DESC);

-- Hauptbuch: jede Datei je Ziel. Gelöscht wird nur gegen diesen Beweis (yasam.js).
CREATE TABLE IF NOT EXISTS yedek_dosyalari (
  id             serial PRIMARY KEY,
  yol            text NOT NULL,          -- relativ, z. B. full/2026/12/04/kapbeni-gece-2026-12-04-0530.tar.zst.enc
  tur            varchar(12) NOT NULL CHECK (tur IN ('full','uploads','base','wal','freeze')),
  hedef          varchar(6) NOT NULL CHECK (hedef IN ('yerel','nas','r2')),
  boyut          bigint,
  sha256         varchar(64),
  mtime          timestamptz,
  ctime          timestamptz NOT NULL DEFAULT now(),
  dogrulandi_at  timestamptz,            -- sha256 auf dem Ziel zurückgelesen
  silindi_at     timestamptz,
  silme_gerekce  text,
  plan_id        bigint,
  gecmis_id      integer REFERENCES yedek_gecmisi(id) ON DELETE SET NULL,
  test_verisi    boolean NOT NULL DEFAULT false,
  UNIQUE (hedef, yol)
);
CREATE INDEX IF NOT EXISTS yedek_dosyalari_tur ON yedek_dosyalari(tur, hedef) WHERE silindi_at IS NULL;

-- Alarme (feste Regeln im Code). Je Typ höchstens ein offener Eintrag.
CREATE TABLE IF NOT EXISTS yedek_olaylari (
  id          serial PRIMARY KEY,
  tip         varchar(40) NOT NULL,
  seviye      varchar(8) NOT NULL DEFAULT 'uyari' CHECK (seviye IN ('bilgi','uyari','kritik')),
  mesaj       text NOT NULL,
  ilk         timestamptz NOT NULL DEFAULT now(),
  son         timestamptz NOT NULL DEFAULT now(),
  adet        integer NOT NULL DEFAULT 1,
  cozuldu_at  timestamptz,
  mail_at     timestamptz,
  test        boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX IF NOT EXISTS yedek_olaylari_acik ON yedek_olaylari(tip) WHERE cozuldu_at IS NULL;

-- Wiederherstellungen und Tests (nie in sattigitti_db aus der Oberfläche).
CREATE TABLE IF NOT EXISTS yedek_geri_yukleme (
  id           serial PRIMARY KEY,
  tur          varchar(12) NOT NULL CHECK (tur IN ('tam','pitr','secici','kuru','aylik_test','pitr_test')),
  kaynak       text,
  hedef_db     varchar(63),
  hedef_zaman  timestamptz,
  durum        varchar(12) NOT NULL DEFAULT 'bekliyor' CHECK (durum IN ('bekliyor','calisiyor','basarili','hata')),
  adimlar      jsonb NOT NULL DEFAULT '[]'::jsonb,
  ozet         jsonb,
  admin_id     integer,
  baslangic    timestamptz NOT NULL DEFAULT now(),
  bitis        timestamptz,
  test_verisi  boolean NOT NULL DEFAULT false,
  CHECK (hedef_db IS NULL OR hedef_db <> 'sattigitti_db' OR tur = 'secici')
);
CREATE INDEX IF NOT EXISTS yedek_geri_yukleme_tur ON yedek_geri_yukleme(tur, baslangic DESC);

-- Auslieferungszustand: alles aus. Zeitpläne nur zur Anzeige (systemd-Timer sind maßgeblich).
INSERT INTO yedek_ayarlari(anahtar, deger) VALUES
  ('aktif', 'false'::jsonb),
  ('zamanlama', '{"gece":"05:30","uploads":"her saat :05","taban":"04:30","wal_gonder":"5 dk","izleme":"10 dk","yasam":"10 dk","pitr_saklama":"05:15","test":"her ayın 1''i 03:00","saat_dilimi":"Europe/Istanbul"}'::jsonb),
  ('hedefler', '{"yerel":{"kok":"/var/backups/kapbeni"},"nas":{"aktif":false},"r2":{"aktif":false}}'::jsonb),
  ('saklama', '{"yerel_gece":2,"yerel_taban":1,"gfs":{"gunluk":30,"haftalik":12,"aylik":12,"yillik":3},"uploads_gun":14,"wal_yerel_gun":7,"wal_harici_gun":30,"freeze_son":3,"kuyruk_alarm_saat":48}'::jsonb),
  ('sifreleme', '{"yontem":"openssl","anahtar_dosya":"/etc/kapbeni-yedek/yedek.anahtar","alicilar_dosya":"/etc/kapbeni-yedek/alicilar.txt","kimlik_dosya":"/root/.kapbeni-yedek/test-kimlik.txt"}'::jsonb),
  ('bildirim', '{"eposta":"","cooldown_dk":120}'::jsonb)
ON CONFLICT (anahtar) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON yedek_ayarlari, yedek_gecmisi, yedek_dosyalari, yedek_olaylari, yedek_geri_yukleme TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE yedek_gecmisi_id_seq, yedek_dosyalari_id_seq, yedek_olaylari_id_seq, yedek_geri_yukleme_id_seq TO sattigitti;

COMMIT;
