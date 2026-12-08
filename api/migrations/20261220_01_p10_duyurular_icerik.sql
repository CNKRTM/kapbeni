-- P10 (08.12.2026): Duyurular (Hinweisband Web/App), Laufband und „Nasıl çalışır?“ pflegbar, FAQ-Pflege im Admin.
-- Neue Tabellen duyurular + duyuru_gonderimler; Startseiten-Texte als JSON in site_ayarlari
-- (icerik_laufband, icerik_nasil_calisir), Startwerte = bisherige feste Texte samt vorhandener Übersetzungen
-- aus src/i18n/<dil>/anasayfa.ts. Es wird nichts gelöscht. Die FAQ-Pflege nutzt die P2-Tabelle yardim_makaleleri.
BEGIN;

CREATE TABLE IF NOT EXISTS duyurular (
  id                serial PRIMARY KEY,
  tur               varchar(20) NOT NULL DEFAULT 'bilgi' CHECK (tur IN ('bilgi','uyari','kampanya')),
  hedef             varchar(10) NOT NULL DEFAULT 'hepsi' CHECK (hedef IN ('hepsi','web','app')),
  baslik            jsonb NOT NULL DEFAULT '{}'::jsonb,   -- {tr, de, en, ar, ru, uk, az}, optional
  metin             jsonb NOT NULL DEFAULT '{}'::jsonb,   -- {tr, …}, tr Pflicht
  link              varchar(300),
  link_metin        jsonb NOT NULL DEFAULT '{}'::jsonb,
  baslangic         timestamptz,
  bitis             timestamptz,
  kapatilabilir     boolean NOT NULL DEFAULT true,
  aktif             boolean NOT NULL DEFAULT false,
  sira              integer NOT NULL DEFAULT 0,
  ornek             boolean NOT NULL DEFAULT false,      -- Musterdaten, Website zeigt „Örnek“
  olusturan_admin   integer,
  guncelleyen_admin integer,
  olusturma         timestamptz NOT NULL DEFAULT now(),
  guncelleme        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS duyurular_aktif_idx ON duyurular (aktif, sira);

-- Protokoll jedes Bildirim-Versands (Test an ein Konto oder Sammelversand)
CREATE TABLE IF NOT EXISTS duyuru_gonderimler (
  id            serial PRIMARY KEY,
  duyuru_id     integer NOT NULL REFERENCES duyurular(id),
  mod           varchar(10) NOT NULL CHECK (mod IN ('test','toplu')),
  admin_id      integer,
  alici_sayisi  integer NOT NULL DEFAULT 0,
  sadece_izinli boolean NOT NULL DEFAULT false,          -- kampanya: nur users.bildirim_promosyon
  sadece_test   boolean NOT NULL DEFAULT true,           -- Staging: nur test_verisi-Konten
  olusturma     timestamptz NOT NULL DEFAULT now()
);

-- Musterdatensatz, ausgeschaltet (keine erfundene Ankündigung)
INSERT INTO duyurular (tur, hedef, baslik, metin, aktif, ornek, sira)
SELECT 'bilgi', 'hepsi', $j${"tr":"Örnek duyuru","de":"Beispielankündigung","en":"Sample announcement","ar":"إعلان تجريبي","ru":"Пример объявления","uk":"Приклад оголошення","az":"Nümunə elan"}$j$::jsonb, $j${"tr":"Bu bir örnek duyurudur, yalnızca test için gösterilir.","de":"Dies ist eine Beispielankündigung und dient nur zum Testen.","en":"This is a sample announcement, shown for testing only.","ar":"هذا إعلان تجريبي يُعرض لأغراض الاختبار فقط.","ru":"Это пример объявления, он показывается только для проверки.","uk":"Це приклад оголошення, він показується лише для перевірки.","az":"Bu nümunə elandır, yalnız yoxlama üçün göstərilir."}$j$::jsonb, false, true, 10
WHERE NOT EXISTS (SELECT 1 FROM duyurular WHERE ornek);

INSERT INTO site_ayarlari (anahtar, deger) VALUES
  ('icerik_laufband', $j$[{"ikon":"ti-message-circle","metin":{"tr":"Satıcıyla doğrudan mesajlaş","de":"Schreib dem Verkäufer direkt","en":"Message the seller directly","ar":"راسل البائع مباشرة","ru":"Пишите продавцу напрямую","uk":"Пишіть продавцю напряму","az":"Satıcı ilə birbaşa yazış"},"aktif":true},{"ikon":"ti-tag","metin":{"tr":"Teklif ver, fiyatta anlaş","de":"Mach ein Preisangebot, einigt euch auf den Preis","en":"Make an offer, agree on a price","ar":"قدّم عرض سعر واتفق على السعر","ru":"Предложите цену и договоритесь","uk":"Запропонуйте ціну й домовтеся","az":"Təklif ver, qiymətdə razılaş"},"aktif":true},{"ikon":"ti-building-store","metin":{"tr":"Bireysel ve kurumsal satıcılar","de":"Private und gewerbliche Verkäufer","en":"Private and business sellers","ar":"بائعون أفراد وشركات","ru":"Частные и корпоративные продавцы","uk":"Приватні та корпоративні продавці","az":"Fərdi və korporativ satıcılar"},"aktif":true},{"ikon":"ti-heart","metin":{"tr":"Favorilerine ekle","de":"Zu deinen Favoriten hinzufügen","en":"Add to your favourites","ar":"أضف إلى المفضلة","ru":"Добавляйте в избранное","uk":"Додавайте до обраного","az":"Seçilmişlərə əlavə et"},"aktif":true},{"ikon":"ti-map-pin","metin":{"tr":"Türkiye’nin her yerinden ilanlar","de":"Anzeigen aus der ganzen Türkei","en":"Listings from all over Türkiye","ar":"إعلانات من جميع أنحاء تركيا","ru":"Объявления со всей Турции","uk":"Оголошення з усієї Туреччини","az":"Türkiyənin hər yerindən elanlar"},"aktif":true}]$j$),
  ('icerik_nasil_calisir', $j$[{"ikon":"ti-user-plus","baslik":{"tr":"Ücretsiz üye olur","de":"Kostenlos registrieren","en":"Sign up for free","ar":"إنشاء حساب مجاني","ru":"Бесплатная регистрация","uk":"Безкоштовна реєстрація","az":"Pulsuz qeydiyyat"},"metin":{"tr":"E-posta, Google veya Apple ile birkaç saniyede hesap açar.","de":"Konto in wenigen Sekunden per E-Mail, Google oder Apple erstellen.","en":"Create an account in seconds with email, Google or Apple.","ar":"إنشاء حساب في ثوانٍ عبر البريد الإلكتروني أو Google أو Apple.","ru":"Аккаунт за несколько секунд через e-mail, Google или Apple.","uk":"Акаунт за кілька секунд через e-mail, Google або Apple.","az":"E-poçt, Google və ya Apple ilə bir neçə saniyədə hesab açılır."}},{"ikon":"ti-tag","baslik":{"tr":"İlanını verir","de":"Anzeige aufgeben","en":"Post a listing","ar":"نشر الإعلان","ru":"Подача объявления","uk":"Подання оголошення","az":"Elan yerləşdirilir"},"metin":{"tr":"Satıcı ilanını yayınlar, Türkiye genelinde alıcılar görür.","de":"Der Verkäufer veröffentlicht seine Anzeige, Käufer in der ganzen Türkei sehen sie.","en":"The seller publishes the listing and buyers across Türkiye see it.","ar":"ينشر البائع إعلانه فيراه المشترون في جميع أنحاء تركيا.","ru":"Продавец публикует объявление, его видят покупатели по всей Турции.","uk":"Продавець публікує оголошення, його бачать покупці по всій Туреччині.","az":"Satıcı elanını dərc edir, Türkiyə üzrə alıcılar görür."}},{"ikon":"ti-message-circle","baslik":{"tr":"Mesajlaşın, teklif verin","de":"Schreiben, Preisangebot machen","en":"Message and make offers","ar":"تراسلوا وقدّموا عروض الأسعار","ru":"Переписка и предложения цены","uk":"Листування та пропозиції ціни","az":"Yazışın, təklif verin"},"metin":{"tr":"Alıcı satıcıya yazar veya teklif verir, fiyatta anlaşırsınız.","de":"Der Käufer schreibt dem Verkäufer oder macht ein Preisangebot – ihr einigt euch auf den Preis.","en":"The buyer messages the seller or makes an offer, and you agree on a price.","ar":"يراسل المشتري البائع أو يقدّم عرض سعر، وتتفقان على السعر.","ru":"Покупатель пишет продавцу или предлагает цену, и вы договариваетесь.","uk":"Покупець пише продавцю або пропонує ціну, і ви домовляєтеся.","az":"Alıcı satıcıya yazır və ya təklif verir, qiymətdə razılaşırsınız."}},{"ikon":"ti-circle-check","baslik":{"tr":"Kendi aranızda anlaşın","de":"Einigt euch untereinander","en":"Agree between yourselves","ar":"اتفقا فيما بينكما","ru":"Договоритесь между собой","uk":"Домовтеся між собою","az":"Öz aranızda razılaşın"},"metin":{"tr":"Ödeme ve teslimatı alıcı ile satıcı belirler. Kap Beni satışa taraf değildir.","de":"Zahlung und Übergabe legen Käufer und Verkäufer selbst fest. Kap Beni ist nicht Partei des Verkaufs.","en":"Payment and delivery are decided by the buyer and seller. Kap Beni is not a party to the sale.","ar":"يحدّد المشتري والبائع الدفع والتسليم. Kap Beni ليست طرفًا في البيع.","ru":"Оплату и передачу товара определяют покупатель и продавец. Kap Beni не является стороной сделки.","uk":"Оплату й передачу товару визначають покупець і продавець. Kap Beni не є стороною угоди.","az":"Ödənişi və təhvili alıcı ilə satıcı müəyyən edir. Kap Beni satışın tərəfi deyil."}}]$j$)
ON CONFLICT (anahtar) DO NOTHING;

GRANT SELECT, INSERT, UPDATE ON duyurular, duyuru_gonderimler TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE duyurular_id_seq, duyuru_gonderimler_id_seq TO sattigitti;
GRANT SELECT, INSERT, UPDATE ON yardim_makaleleri TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE yardim_makaleleri_id_seq TO sattigitti;

COMMIT;
