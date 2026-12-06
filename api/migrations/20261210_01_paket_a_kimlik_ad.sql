-- Paket A (Sammelliste 4, Punkte 3, 14, 15 – Burak 06.12.2026)
--
-- P3  Namensanzeige: users.ad_goster (Standard aus = maskiert „B*** Ö***“). Eine Funktion
--     kb_gorunen_ad(users) liefert den Namen, den ANDERE Nutzer sehen – zentral für alle
--     Stellen (İlan, Satıcı-Profil, Mesajlar, Değerlendirmeler, Teklifler, Bildirimler, Suche).
--     Reihenfolge: gelöschtes Konto → „Silinmiş Üye“; Kurumsal mit Firmenname → Firmenname;
--     Takma ad aktiv → Takma ad; ad_goster → voller Name; sonst Anfangsbuchstabe + *** je Namensteil.
--     Spiegel in JS: api/src/lib/gorunenAd.js (gleiche Regeln).
-- P15 İlan ohne geprüfte Kimlik: ilanlar.ilan_durum='kimlik_bekliyor' (nicht öffentlich).
--     kimlik_bekleme = ein Eintrag je Verkäufer mit wartenden İlanlar (Erinnerungen 1/3 Tage,
--     Löschdatum = Beginn + 7 Tage, Admin kann verlängern). kimlik_bekleme_log = Protokoll.
ALTER TABLE users ADD COLUMN IF NOT EXISTS ad_goster boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION kb_ad_maske(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT NULLIF(array_to_string(ARRAY(
    SELECT (CASE WHEN left(w, 1) = 'i' THEN 'İ' WHEN left(w, 1) = 'ı' THEN 'I' ELSE upper(left(w, 1)) END) || '***'
      FROM regexp_split_to_table(btrim(coalesce(t, '')), '\s+') AS w WHERE w <> ''), ' '), '')
$$;

CREATE OR REPLACE FUNCTION kb_gorunen_ad(u users) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN u.silindi_at IS NOT NULL OR u.durum = 'silindi' THEN 'Silinmiş Üye'
    WHEN u.hesap_tipi = 'kurumsal' AND NULLIF(btrim(coalesce(u.firma_adi, '')), '') IS NOT NULL THEN btrim(u.firma_adi)
    WHEN coalesce(u.takma_ad_aktif, false) AND NULLIF(btrim(coalesce(u.takma_ad, '')), '') IS NOT NULL THEN btrim(u.takma_ad)
    WHEN u.ad_goster THEN coalesce(NULLIF(btrim(concat_ws(' ', btrim(u.ad), btrim(u.soyad))), ''), 'Üye')
    ELSE coalesce(NULLIF(concat_ws(' ', kb_ad_maske(u.ad), kb_ad_maske(u.soyad)), ''), 'Üye')
  END
$$;

CREATE TABLE IF NOT EXISTS kimlik_bekleme (
  user_id        integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  baslangic      timestamptz NOT NULL DEFAULT now(),
  hatirlatma1_at timestamptz,
  hatirlatma3_at timestamptz,
  silme_tarihi   timestamptz NOT NULL DEFAULT now() + interval '7 days',
  uzatma_sayisi  integer NOT NULL DEFAULT 0,
  son_uzatan     integer,
  guncelleme     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kimlik_bekleme_log (
  id         bigserial PRIMARY KEY,
  user_id    integer,
  islem      varchar(30) NOT NULL,   -- kayit | hatirlatma1 | hatirlatma3 | silindi | yayinlandi | uzatildi | admin_sil | test_dogrulandi | temizlendi
  detay      jsonb,
  admin_id   integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kimlik_bekleme_log_zeit ON kimlik_bekleme_log (created_at DESC);
CREATE INDEX IF NOT EXISTS kimlik_bekleme_log_user ON kimlik_bekleme_log (user_id);
CREATE INDEX IF NOT EXISTS ilanlar_kimlik_bekliyor_idx ON ilanlar (user_id) WHERE ilan_durum = 'kimlik_bekliyor';

GRANT SELECT, INSERT, UPDATE, DELETE ON kimlik_bekleme, kimlik_bekleme_log TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE kimlik_bekleme_log_id_seq TO sattigitti;
GRANT EXECUTE ON FUNCTION kb_ad_maske(text), kb_gorunen_ad(users) TO sattigitti;
