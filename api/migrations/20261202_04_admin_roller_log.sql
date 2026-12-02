-- ════════════════════════════════════════════════════════════════════════════
--  Stufe C1 (07, 02.12.2026): Admin-Rollen, Rechtebaum, admin_log, Cron-Nachholen
--  Idempotent. Vorher: /usr/local/sbin/kapbeni-freeze.sh
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE TABLE IF NOT EXISTS admin_roller (
  id serial PRIMARY KEY,
  kod varchar(40) UNIQUE NOT NULL,
  ad varchar(80) NOT NULL,
  aciklama text,
  sistem boolean NOT NULL DEFAULT false,          -- sistem=true: nicht löschbar
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now());

CREATE TABLE IF NOT EXISTS admin_rol_yetki (
  rol_id int NOT NULL REFERENCES admin_roller(id) ON DELETE CASCADE,
  modul varchar(40) NOT NULL,
  aksiyon varchar(10) NOT NULL CHECK (aksiyon IN ('oku','duzenle','sil')),
  PRIMARY KEY (rol_id, modul, aksiyon));

ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS rol_id int REFERENCES admin_roller(id);

-- Systemrollen
INSERT INTO admin_roller(kod, ad, aciklama, sistem) VALUES
  ('super_admin', 'Süper Admin', 'Tüm yetkiler (kod içinde sabit, değiştirilemez)', true),
  ('admin',       'Admin',       'Personel yönetimi hariç geniş yetki', true),
  ('moderator',   'Moderatör',   'İlan, şikayet ve mesaj denetimi', true),
  ('destek',      'Destek',      'Destek talepleri, müşteri görüntüleme, ilan gizleme', true),
  ('muhasebe',    'Muhasebe',    'Paketler, kuponlar, abonelikler', true)
ON CONFLICT (kod) DO NOTHING;

-- Standardmatrix (Konzept 2.4). Nur ergänzen, nie löschen (Änderungen aus der UI bleiben).
-- Süper Admin bekommt keine Zeilen: hat im Code immer alles.
INSERT INTO admin_rol_yetki(rol_id, modul, aksiyon)
SELECT r.id, m.modul, m.aksiyon FROM admin_roller r JOIN (VALUES
  -- admin
  ('admin','dashboard','oku'),('admin','raporlar','oku'),
  ('admin','ilanlar','oku'),('admin','ilanlar','duzenle'),('admin','ilanlar','sil'),
  ('admin','musteriler','oku'),('admin','musteriler','duzenle'),
  ('admin','kimlik','oku'),
  ('admin','sikayetler','oku'),('admin','sikayetler','duzenle'),('admin','sikayetler','sil'),
  ('admin','mesajlar','oku'),('admin','mesajlar','duzenle'),
  ('admin','destek','oku'),('admin','destek','duzenle'),
  ('admin','kategoriler','oku'),('admin','kategoriler','duzenle'),('admin','kategoriler','sil'),
  ('admin','vitrin','oku'),('admin','vitrin','duzenle'),('admin','vitrin','sil'),
  ('admin','paketler','oku'),('admin','paketler','duzenle'),
  ('admin','icerik','oku'),('admin','icerik','duzenle'),
  ('admin','ayarlar','oku'),
  ('admin','personel','oku'),
  ('admin','log','oku'),
  -- moderator
  ('moderator','dashboard','oku'),('moderator','raporlar','oku'),
  ('moderator','ilanlar','oku'),('moderator','ilanlar','duzenle'),('moderator','ilanlar','sil'),
  ('moderator','musteriler','oku'),('moderator','musteriler','duzenle'),
  ('moderator','kimlik','oku'),
  ('moderator','sikayetler','oku'),('moderator','sikayetler','duzenle'),
  ('moderator','mesajlar','oku'),('moderator','mesajlar','duzenle'),
  ('moderator','destek','oku'),
  ('moderator','kategoriler','oku'),('moderator','vitrin','oku'),('moderator','icerik','oku'),
  -- destek
  ('destek','dashboard','oku'),
  ('destek','ilanlar','oku'),('destek','ilanlar','duzenle'),
  ('destek','musteriler','oku'),
  ('destek','kimlik','oku'),
  ('destek','sikayetler','oku'),('destek','sikayetler','duzenle'),
  ('destek','mesajlar','oku'),
  ('destek','destek','oku'),('destek','destek','duzenle'),
  ('destek','icerik','oku'),
  -- muhasebe
  ('muhasebe','dashboard','oku'),('muhasebe','raporlar','oku'),
  ('muhasebe','musteriler','oku'),
  ('muhasebe','paketler','oku'),('muhasebe','paketler','duzenle'),
  ('muhasebe','icerik','oku'),
  ('muhasebe','log','oku')
) AS m(kod, modul, aksiyon) ON m.kod = r.kod
ON CONFLICT DO NOTHING;

-- Bestand: alle vorhandenen Admins = Süper Admin (heute alle drei super_admin) → niemand wird ausgesperrt
UPDATE admin_users SET rol_id = (SELECT id FROM admin_roller WHERE kod='super_admin') WHERE rol_id IS NULL;
UPDATE admin_users a SET rol = r.kod FROM admin_roller r WHERE r.id = a.rol_id AND a.rol IS DISTINCT FROM r.kod;

-- Protokoll aller Admin-Aktionen (nur anhängen)
CREATE TABLE IF NOT EXISTS admin_log (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  admin_id int REFERENCES admin_users(id) ON DELETE SET NULL,
  oturum_id uuid,
  modul varchar(40), aksiyon varchar(10),
  olay varchar(100) NOT NULL,
  hedef_tip varchar(40), hedef_id text, hedef_ozet varchar(200),
  onceki jsonb, sonraki jsonb, sebep text,
  yontem varchar(8), yol varchar(200), durum_kodu smallint,
  ip varchar(45), user_agent varchar(400));
CREATE INDEX IF NOT EXISTS admin_log_zeit ON admin_log(created_at DESC);
CREATE INDEX IF NOT EXISTS admin_log_admin ON admin_log(admin_id, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_log_hedef ON admin_log(hedef_tip, hedef_id);

-- Nachholen täglicher Cron-Läufe (Server läuft nachts oft nicht)
CREATE TABLE IF NOT EXISTS cron_kayit (
  ad varchar(60) PRIMARY KEY,
  son_calisma timestamptz NOT NULL,
  sonuc text);

-- İlan-Ablauf: Altdaten aus der Sattım-Gitti-Zeit tragen ein vergangenes son_gecerlilik, obwohl
-- es keine Laufzeitregel gibt (neue İlanlar bekommen keins). Ohne das würde der jetzt geladene
-- Ablauf-Cron sie sofort beenden. Status quo bleibt: kein Ablaufdatum = läuft nicht ab.
UPDATE ilanlar SET son_gecerlilik = NULL
 WHERE ilan_durum='aktif' AND son_gecerlilik IS NOT NULL AND son_gecerlilik < now() AND COALESCE(yayin_durum,'canli')='canli';

COMMIT;

-- Rechte: admin_log nur anhängen (kein UPDATE/DELETE für die App)
GRANT SELECT, INSERT ON admin_log TO sattigitti;
REVOKE UPDATE, DELETE, TRUNCATE ON admin_log FROM sattigitti;
GRANT USAGE, SELECT ON SEQUENCE admin_log_id_seq TO sattigitti;
GRANT SELECT, INSERT, UPDATE, DELETE ON admin_roller, admin_rol_yetki TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE admin_roller_id_seq TO sattigitti;
GRANT SELECT, INSERT, UPDATE ON cron_kayit TO sattigitti;
