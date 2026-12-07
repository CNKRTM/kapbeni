// ════════════════════════════════════════════════════════════════════════════
//  P1 Hero-Slider (07.12.2026): hero_slider wird die EINZIGE Quelle der Startseiten-Folien.
//  Einmaliges, wiederholbares Seed-Skript (idempotent über kategori_slug + Merker in aciklama_admin):
//    node api/scripts/seed-vitrin-kategori.js            Trockenlauf (zeigt nur, was passieren würde)
//    node api/scripts/seed-vitrin-kategori.js --uygula   ausführen
//  - Je Hauptkategorie (Reihenfolge kategoriler.sira) eine Folie mit den bisherigen Code-Texten
//    (KbHero KAT_FOLIE) samt der vorhandenen Übersetzungen aus i18n/<dil>/anasayfa.ts (Stand v1.85.0,
//    unten eingebettet) und dem Bundle-Bild public/hero/kat/<slug>.webp als Upload
//    (/uploads/slider/slider_<id>_<zeit>.webp 1680×720 + _sm 800×1000, wie admin/vitrin.js).
//  - Vorhandene Örnek-Folien derselben Kategorie (10 araba, 12 elektronik, 13 ev-yasam, 14 spor-outdoor)
//    werden übernommen: Kategoriebild statt Örnek-Foto, Texte, ornek=false. Die alten Bilddateien
//    bleiben auf der Platte liegen (nichts gelöscht).
//  - Folien 2, 4, 7, 11 werden NUR ausgeschaltet (aktif=false), nicht gelöscht (Löschen nur mit Buraks OK).
//  - Alle übrigen Folien rücken hinter die Kategorie-Folien (Reihenfolge untereinander bleibt).
//  - „Yakında“-Kategorien (Emlak, Kiralama): Knopf 1 „İlan ver“, Knopf 2 „Kategoriye göz at“.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const { Pool } = require('pg');
const { yasakliBul } = require('../src/lib/yasakliIfadeler');

const UYGULA = process.argv.includes('--uygula');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const ORDNER = path.join(process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads', 'slider');
const QUELLE = path.join(__dirname, '..', '..', 'Kapbeni_Prod', 'src', 'public', 'hero', 'kat');
const MERKER = 'P1 07.12.2026: aus KAT_FOLIE + public/hero/kat übernommen';
const AUS = [2, 4, 7, 11];   // nur ausschalten (Burak entscheidet über Löschen)

const KAT = {
  "araba": {"baslik":"Sıfır mı, ikinci el mi?","alt":"Bireysel satıcıdan veya galeriden araç ilanlarına göz at, satıcıyla doğrudan yazış.","ceviri":{"de":{"baslik":"Neu oder gebraucht?","alt_baslik":"Stöbere in Fahrzeuganzeigen von Privatverkäufern oder Autohäusern und schreib dem Verkäufer direkt."},"en":{"baslik":"New or used?","alt_baslik":"Browse vehicle listings from private sellers or dealers and message the seller directly."},"ar":{"baslik":"جديدة أم مستعملة؟","alt_baslik":"تصفّح إعلانات السيارات من البائعين الأفراد أو المعارض وراسل البائع مباشرة."},"ru":{"baslik":"Новый или с пробегом?","alt_baslik":"Смотрите объявления об автомобилях от частных продавцов и автосалонов и пишите продавцу напрямую."},"uk":{"baslik":"Новий чи вживаний?","alt_baslik":"Переглядайте оголошення про авто від приватних продавців і автосалонів та пишіть продавцю напряму."},"az":{"baslik":"Yeni, yoxsa işlənmiş?","alt_baslik":"Fərdi satıcılardan və ya salonlardan avtomobil elanlarına bax, satıcı ilə birbaşa yazış."}}},
  "emlak": {"baslik":"Emlak çok yakında","alt":"Satılık ve kiralık konut, arsa, işyeri: kategori hazırlanıyor. İlk ilanı sen ver.","ceviri":{"de":{"baslik":"Immobilien – demnächst","alt_baslik":"Wohnungen, Grundstücke und Gewerbeflächen zum Kauf oder zur Miete: Die Kategorie wird vorbereitet. Gib du die erste Anzeige auf."},"en":{"baslik":"Real estate – coming soon","alt_baslik":"Homes, land and commercial property for sale or rent: the category is being prepared. Post the first listing yourself."},"ar":{"baslik":"العقارات قريبًا","alt_baslik":"مساكن وأراضٍ ومحلات للبيع والإيجار: الفئة قيد الإعداد. كن أول من يضيف إعلانًا."},"ru":{"baslik":"Недвижимость – скоро","alt_baslik":"Жильё, участки и коммерческие помещения на продажу и в аренду: категория готовится. Подайте первое объявление."},"uk":{"baslik":"Нерухомість – незабаром","alt_baslik":"Житло, ділянки та комерційні приміщення на продаж і в оренду: категорія готується. Подайте перше оголошення."},"az":{"baslik":"Daşınmaz əmlak tezliklə","alt_baslik":"Satılıq və kirayə mənzil, torpaq, iş yeri: kateqoriya hazırlanır. İlk elanı sən yerləşdir."}}},
  "kiralama": {"baslik":"Kiralama çok yakında","alt":"Ev, araç, ekipman: kiralık ilanlar için kategori hazırlanıyor. İlk ilanı sen ver.","ceviri":{"de":{"baslik":"Vermietung – demnächst","alt_baslik":"Wohnungen, Fahrzeuge, Ausrüstung: Die Kategorie für Mietanzeigen wird vorbereitet. Gib du die erste Anzeige auf."},"en":{"baslik":"Rentals – coming soon","alt_baslik":"Homes, vehicles, equipment: the category for rental listings is being prepared. Post the first listing yourself."},"ar":{"baslik":"الإيجار قريبًا","alt_baslik":"منازل وسيارات ومعدات: فئة إعلانات الإيجار قيد الإعداد. كن أول من يضيف إعلانًا."},"ru":{"baslik":"Аренда – скоро","alt_baslik":"Жильё, транспорт, оборудование: категория объявлений об аренде готовится. Подайте первое объявление."},"uk":{"baslik":"Оренда – незабаром","alt_baslik":"Житло, транспорт, обладнання: категорія оголошень про оренду готується. Подайте перше оголошення."},"az":{"baslik":"Kirayə tezliklə","alt_baslik":"Ev, nəqliyyat, avadanlıq: kirayə elanları üçün kateqoriya hazırlanır. İlk elanı sən yerləşdir."}}},
  "telefon": {"baslik":"Yeni telefonun burada","alt":"Akıllı telefon, kılıf, aksesuar: sıfır veya ikinci el, satıcıyla doğrudan yazış.","ceviri":{"de":{"baslik":"Dein neues Handy wartet hier","alt_baslik":"Smartphones, Hüllen, Zubehör: neu oder gebraucht – schreib dem Verkäufer direkt."},"en":{"baslik":"Your new phone is here","alt_baslik":"Smartphones, cases, accessories: new or used – message the seller directly."},"ar":{"baslik":"هاتفك الجديد هنا","alt_baslik":"هواتف ذكية وأغطية وإكسسوارات: جديدة أو مستعملة، راسل البائع مباشرة."},"ru":{"baslik":"Ваш новый телефон здесь","alt_baslik":"Смартфоны, чехлы, аксессуары: новые или б/у – пишите продавцу напрямую."},"uk":{"baslik":"Ваш новий телефон тут","alt_baslik":"Смартфони, чохли, аксесуари: нові або вживані – пишіть продавцю напряму."},"az":{"baslik":"Yeni telefonun buradadır","alt_baslik":"Smartfon, qab, aksesuar: yeni və ya işlənmiş, satıcı ilə birbaşa yazış."}}},
  "elektronik": {"baslik":"Teknolojiyi el değiştir","alt":"Laptop, konsol, kulaklık: sıfır veya ikinci el.","ceviri":{"de":{"baslik":"Technik wechselt den Besitzer","alt_baslik":"Laptops, Konsolen, Kopfhörer: neu oder gebraucht."},"en":{"baslik":"Pass tech on","alt_baslik":"Laptops, consoles, headphones: new or used."},"ar":{"baslik":"تكنولوجيا تنتقل من يد إلى يد","alt_baslik":"حواسيب محمولة وأجهزة ألعاب وسماعات: جديدة أو مستعملة."},"ru":{"baslik":"Техника меняет владельца","alt_baslik":"Ноутбуки, консоли, наушники: новые или б/у."},"uk":{"baslik":"Техніка змінює власника","alt_baslik":"Ноутбуки, консолі, навушники: нові або вживані."},"az":{"baslik":"Texnologiya əl dəyişsin","alt_baslik":"Noutbuk, konsol, qulaqlıq: yeni və ya işlənmiş."}}},
  "ev-yasam": {"baslik":"Evine karakter kat","alt":"Koltuk, berjer, dekorasyon: beğen, kap, senin olsun.","ceviri":{"de":{"baslik":"Gib deinem Zuhause Charakter","alt_baslik":"Sofas, Sessel, Deko: gefällt dir, schnapp’s dir, gehört dir."},"en":{"baslik":"Give your home character","alt_baslik":"Sofas, armchairs, decor: like it, grab it, it’s yours."},"ar":{"baslik":"أضف لمسة مميّزة إلى منزلك","alt_baslik":"أرائك وكراسٍ وديكور: أعجبك؟ خذه، فهو لك."},"ru":{"baslik":"Добавьте дому характера","alt_baslik":"Диваны, кресла, декор: понравилось – забирайте, теперь это ваше."},"uk":{"baslik":"Додайте дому характеру","alt_baslik":"Дивани, крісла, декор: сподобалося – забирайте, тепер це ваше."},"az":{"baslik":"Evinə xarakter qat","alt_baslik":"Divan, kreslo, dekor: bəyən, götür, sənin olsun."}}},
  "motosiklet": {"baslik":"İki tekerle özgürlük","alt":"Motosiklet, scooter, kask ve ekipman: ilanlara göz at, teklif ver.","ceviri":{"de":{"baslik":"Freiheit auf zwei Rädern","alt_baslik":"Motorräder, Roller, Helme und Ausrüstung: Stöbere in den Anzeigen und mach ein Preisangebot."},"en":{"baslik":"Freedom on two wheels","alt_baslik":"Motorcycles, scooters, helmets and gear: browse the listings and make an offer."},"ar":{"baslik":"الحرية على عجلتين","alt_baslik":"دراجات نارية وسكوترات وخوذ ومعدات: تصفّح الإعلانات وقدّم عرض سعر."},"ru":{"baslik":"Свобода на двух колёсах","alt_baslik":"Мотоциклы, скутеры, шлемы и экипировка: смотрите объявления и предлагайте цену."},"uk":{"baslik":"Свобода на двох колесах","alt_baslik":"Мотоцикли, скутери, шоломи та екіпірування: переглядайте оголошення й пропонуйте ціну."},"az":{"baslik":"İki təkərdə azadlıq","alt_baslik":"Motosiklet, skuter, dəbilqə və avadanlıq: elanlara bax, təklif ver."}}},
  "giyim-aksesuar": {"baslik":"Dolabına yeni bir soluk","alt":"Ceket, ayakkabı, çanta, saat: beğen, kap, senin olsun.","ceviri":{"de":{"baslik":"Frischer Wind für deinen Kleiderschrank","alt_baslik":"Jacken, Schuhe, Taschen, Uhren: gefällt dir, schnapp’s dir, gehört dir."},"en":{"baslik":"A breath of fresh air for your wardrobe","alt_baslik":"Jackets, shoes, bags, watches: like it, grab it, it’s yours."},"ar":{"baslik":"نَفَس جديد لخزانتك","alt_baslik":"سترات وأحذية وحقائب وساعات: أعجبك؟ خذه، فهو لك."},"ru":{"baslik":"Обновите гардероб","alt_baslik":"Куртки, обувь, сумки, часы: понравилось – забирайте, теперь это ваше."},"uk":{"baslik":"Оновіть гардероб","alt_baslik":"Куртки, взуття, сумки, годинники: сподобалося – забирайте, тепер це ваше."},"az":{"baslik":"Qarderobuna yeni nəfəs","alt_baslik":"Gödəkçə, ayaqqabı, çanta, saat: bəyən, götür, sənin olsun."}}},
  "kisisel-bakim-kozmetik": {"baslik":"Kendine iyi bak","alt":"Bakım cihazı, parfüm, kozmetik: satıcıyla doğrudan yazış.","ceviri":{"de":{"baslik":"Gönn dir was","alt_baslik":"Pflegegeräte, Parfüm, Kosmetik: Schreib dem Verkäufer direkt."},"en":{"baslik":"Treat yourself","alt_baslik":"Grooming devices, perfume, cosmetics: message the seller directly."},"ar":{"baslik":"اعتنِ بنفسك","alt_baslik":"أجهزة عناية وعطور ومستحضرات تجميل: راسل البائع مباشرة."},"ru":{"baslik":"Позаботьтесь о себе","alt_baslik":"Приборы для ухода, парфюмерия, косметика: пишите продавцу напрямую."},"uk":{"baslik":"Подбайте про себе","alt_baslik":"Прилади для догляду, парфуми, косметика: пишіть продавцю напряму."},"az":{"baslik":"Özünə yaxşı bax","alt_baslik":"Baxım cihazı, ətir, kosmetika: satıcı ilə birbaşa yazış."}}},
  "anne-bebek-oyuncak": {"baslik":"Minikler için her şey","alt":"Bebek arabası, oyuncak, giyim: büyüyenlerden kalanlar yeni yuvasını bulsun.","ceviri":{"de":{"baslik":"Alles für die Kleinen","alt_baslik":"Kinderwagen, Spielzeug, Kleidung: Was zu klein geworden ist, findet ein neues Zuhause."},"en":{"baslik":"Everything for little ones","alt_baslik":"Prams, toys, clothes: let what they’ve outgrown find a new home."},"ar":{"baslik":"كل شيء للصغار","alt_baslik":"عربات أطفال وألعاب وملابس: لتجد الأشياء التي كبر عليها الصغار بيتًا جديدًا."},"ru":{"baslik":"Всё для малышей","alt_baslik":"Коляски, игрушки, одежда: то, из чего дети выросли, найдёт новый дом."},"uk":{"baslik":"Усе для малечі","alt_baslik":"Візочки, іграшки, одяг: те, з чого діти виросли, знайде новий дім."},"az":{"baslik":"Balacalar üçün hər şey","alt_baslik":"Uşaq arabası, oyuncaq, geyim: böyüyənlərdən qalanlar yeni yuvasını tapsın."}}},
  "hobi-kitap-muzik": {"baslik":"Tutkuna yer aç","alt":"Gitar, kitap, plak, koleksiyon: hobini paylaşanlarla buluş.","ceviri":{"de":{"baslik":"Platz für deine Leidenschaft","alt_baslik":"Gitarren, Bücher, Schallplatten, Sammlerstücke: Triff Leute mit deinem Hobby."},"en":{"baslik":"Make room for your passion","alt_baslik":"Guitars, books, records, collectibles: meet people who share your hobby."},"ar":{"baslik":"افسح المجال لشغفك","alt_baslik":"غيتارات وكتب وأسطوانات ومقتنيات: التقِ بمن يشاركونك هوايتك."},"ru":{"baslik":"Место для вашего увлечения","alt_baslik":"Гитары, книги, пластинки, коллекции: найдите единомышленников."},"uk":{"baslik":"Місце для вашого захоплення","alt_baslik":"Гітари, книжки, платівки, колекції: знайдіть однодумців."},"az":{"baslik":"Həvəsinə yer aç","alt_baslik":"Gitara, kitab, val, kolleksiya: hobini bölüşənlərlə tanış ol."}}},
  "ofis-kirtasiye": {"baslik":"Çalışma alanını kur","alt":"Masa, sandalye, yazıcı, kırtasiye: ofisini ya da ev ofisini donat.","ceviri":{"de":{"baslik":"Richte deinen Arbeitsplatz ein","alt_baslik":"Tische, Stühle, Drucker, Bürobedarf: Statte dein Büro oder Homeoffice aus."},"en":{"baslik":"Set up your workspace","alt_baslik":"Desks, chairs, printers, stationery: equip your office or home office."},"ar":{"baslik":"جهّز مساحة عملك","alt_baslik":"مكاتب وكراسٍ وطابعات وقرطاسية: جهّز مكتبك أو مكتبك المنزلي."},"ru":{"baslik":"Обустройте рабочее место","alt_baslik":"Столы, стулья, принтеры, канцтовары: обустройте офис или домашний кабинет."},"uk":{"baslik":"Облаштуйте робоче місце","alt_baslik":"Столи, стільці, принтери, канцтовари: облаштуйте офіс або домашній кабінет."},"az":{"baslik":"İş yerini qur","alt_baslik":"Masa, stul, printer, dəftərxana: ofisini və ya ev ofisini təchiz et."}}},
  "spor-outdoor": {"baslik":"Yola çıkmaya hazır","alt":"Bisikletten fitness ekipmanına, sporun her hali.","ceviri":{"de":{"baslik":"Bereit für unterwegs","alt_baslik":"Vom Fahrrad bis zum Fitnessgerät – Sport in jeder Form."},"en":{"baslik":"Ready to go","alt_baslik":"From bikes to fitness gear, sport in every form."},"ar":{"baslik":"جاهز للانطلاق","alt_baslik":"من الدراجات إلى معدات اللياقة، الرياضة بكل أشكالها."},"ru":{"baslik":"Готовы в путь","alt_baslik":"От велосипедов до тренажёров – спорт во всех видах."},"uk":{"baslik":"Готові в дорогу","alt_baslik":"Від велосипедів до тренажерів – спорт у всіх видах."},"az":{"baslik":"Yola çıxmağa hazır","alt_baslik":"Velosipeddən fitnes avadanlığına qədər, idmanın hər növü."}}},
  "diger-araclar": {"baslik":"Yollar seni bekliyor","alt":"Karavan, minibüs, iş makinesi, tekne: farklı araçlar burada.","ceviri":{"de":{"baslik":"Die Straße wartet auf dich","alt_baslik":"Wohnmobile, Kleinbusse, Baumaschinen, Boote: besondere Fahrzeuge findest du hier."},"en":{"baslik":"The road is waiting","alt_baslik":"Campervans, minibuses, construction machinery, boats: other vehicles are here."},"ar":{"baslik":"الطرق بانتظارك","alt_baslik":"كرفانات وحافلات صغيرة وآليات ثقيلة وقوارب: مركبات مختلفة هنا."},"ru":{"baslik":"Дороги ждут вас","alt_baslik":"Автодома, микроавтобусы, спецтехника, лодки: другой транспорт здесь."},"uk":{"baslik":"Дороги чекають на вас","alt_baslik":"Автобудинки, мікроавтобуси, спецтехніка, човни: інший транспорт тут."},"az":{"baslik":"Yollar səni gözləyir","alt_baslik":"Karvan, mikroavtobus, iş maşını, qayıq: fərqli nəqliyyat vasitələri buradadır."}}},
  "yapi-market-bahce": {"baslik":"Kendin yap, kendin kur","alt":"Alet, hırdavat, bahçe ekipmanı: projen için ne lazımsa.","ceviri":{"de":{"baslik":"Selbst gemacht, selbst gebaut","alt_baslik":"Werkzeug, Eisenwaren, Gartengeräte: alles, was dein Projekt braucht."},"en":{"baslik":"Do it yourself, build it yourself","alt_baslik":"Tools, hardware, garden equipment: whatever your project needs."},"ar":{"baslik":"اصنعها بنفسك، ركّبها بنفسك","alt_baslik":"أدوات وعُدد ومعدات حدائق: كل ما يحتاجه مشروعك."},"ru":{"baslik":"Сделай сам, собери сам","alt_baslik":"Инструменты, хозтовары, садовый инвентарь: всё для вашего проекта."},"uk":{"baslik":"Зроби сам, збери сам","alt_baslik":"Інструменти, господарські товари, садовий інвентар: усе для вашого проєкту."},"az":{"baslik":"Özün et, özün qur","alt_baslik":"Alət, təsərrüfat malları, bağ avadanlığı: layihən üçün nə lazımdırsa."}}},
  "pet-shop": {"baslik":"Patili dostlar için","alt":"Mama kabı, taşıma çantası, kafes, oyuncak: ihtiyacın olanı bul.","ceviri":{"de":{"baslik":"Für Freunde auf vier Pfoten","alt_baslik":"Futternäpfe, Transporttaschen, Käfige, Spielzeug: Finde, was du brauchst."},"en":{"baslik":"For furry friends","alt_baslik":"Food bowls, carriers, cages, toys: find what you need."},"ar":{"baslik":"لأصدقائنا ذوي الكفوف","alt_baslik":"أوعية طعام وحقائب نقل وأقفاص وألعاب: اعثر على ما تحتاجه."},"ru":{"baslik":"Для пушистых друзей","alt_baslik":"Миски, переноски, клетки, игрушки: найдите то, что нужно."},"uk":{"baslik":"Для пухнастих друзів","alt_baslik":"Миски, переноски, клітки, іграшки: знайдіть те, що потрібно."},"az":{"baslik":"Pəncəli dostlar üçün","alt_baslik":"Yem qabı, daşıma çantası, qəfəs, oyuncaq: ehtiyacın olanı tap."}}},
  "antika": {"baslik":"Geçmişten gelen değer","alt":"Antika mobilya, koleksiyon, eski eşya: hikâyesi olan parçalar.","ceviri":{"de":{"baslik":"Werte aus vergangenen Zeiten","alt_baslik":"Antike Möbel, Sammlungen, alte Dinge: Stücke mit Geschichte."},"en":{"baslik":"Value from the past","alt_baslik":"Antique furniture, collections, vintage items: pieces with a story."},"ar":{"baslik":"قيمة من الماضي","alt_baslik":"أثاث عتيق ومقتنيات وأغراض قديمة: قطع لها حكاية."},"ru":{"baslik":"Ценность из прошлого","alt_baslik":"Антикварная мебель, коллекции, старинные вещи: предметы с историей."},"uk":{"baslik":"Цінність із минулого","alt_baslik":"Антикварні меблі, колекції, старовинні речі: предмети з історією."},"az":{"baslik":"Keçmişdən gələn dəyər","alt_baslik":"Antik mebel, kolleksiya, köhnə əşyalar: hekayəsi olan parçalar."}}},
  "fabrika-satisi": {"baslik":"Üreticiden doğrudan","alt":"Fabrika ve üreticilerden toptan veya parti ilanları.","ceviri":{"de":{"baslik":"Direkt vom Hersteller","alt_baslik":"Großhandels- und Postenanzeigen von Fabriken und Herstellern."},"en":{"baslik":"Direct from the manufacturer","alt_baslik":"Wholesale or bulk lot listings from factories and manufacturers."},"ar":{"baslik":"مباشرة من المصنّع","alt_baslik":"إعلانات بيع بالجملة أو بالدفعات من المصانع والمنتجين."},"ru":{"baslik":"Напрямую от производителя","alt_baslik":"Оптовые и партийные объявления от фабрик и производителей."},"uk":{"baslik":"Напряму від виробника","alt_baslik":"Оптові та партійні оголошення від фабрик і виробників."},"az":{"baslik":"İstehsalçıdan birbaşa","alt_baslik":"Fabrik və istehsalçılardan topdan və ya partiya elanları."}}},
};
const KNOPF = {"İlanları gör":{"de":"Anzeigen ansehen","en":"See listings","ar":"عرض الإعلانات","ru":"Смотреть объявления","uk":"Переглянути оголошення","az":"Elanlara bax"},"Kategoriye göz at":{"de":"Kategorie ansehen","en":"Browse category","ar":"تصفّح الفئة","ru":"Открыть категорию","uk":"Відкрити категорію","az":"Kateqoriyaya bax"},"İlan ver":{"de":"Anzeige aufgeben","en":"Post an ad","ar":"أضف إعلانًا","ru":"Подать объявление","uk":"Подати оголошення","az":"Elan yerləşdir"}};

// Übersetzungen einer Folie inkl. Knopftexte
function ceviriFuer(k, yakinda) {
  const c = {};
  for (const [d, v] of Object.entries(k.ceviri)) {
    c[d] = { baslik: v.baslik, alt_baslik: v.alt_baslik,
      cta_text: yakinda ? KNOPF['İlan ver'][d] : KNOPF['İlanları gör'][d],
      cta2_text: yakinda ? KNOPF['Kategoriye göz at'][d] : KNOPF['İlan ver'][d] };
  }
  return c;
}

async function bildHochladen(id, slug) {
  const datei = path.join(QUELLE, slug + '.webp');
  if (!fs.existsSync(datei)) { console.log('  kein Bundle-Bild:', datei); return null; }
  const roh = fs.readFileSync(datei);
  const ad = `slider_${id}_${Date.now()}`;
  const lg = await sharp(roh).rotate().resize(1680, 720, { fit: 'cover', position: 'attention' }).webp({ quality: 78 }).toBuffer();
  const sm = await sharp(roh).rotate().resize(800, 1000, { fit: 'cover', position: 'attention' }).webp({ quality: 74 }).toBuffer();
  fs.writeFileSync(path.join(ORDNER, ad + '.webp'), lg);
  fs.writeFileSync(path.join(ORDNER, ad + '_sm.webp'), sm);
  try { require('../src/lib/medyaDepo').spiegle(`slider/${ad}.webp`, `slider/${ad}_sm.webp`); } catch (e) { console.log('  Spiegel übersprungen:', e.message); }
  return `/uploads/slider/${ad}.webp`;
}

(async () => {
  try {
    fs.mkdirSync(ORDNER, { recursive: true });
    const kats = (await pool.query('SELECT slug, ad, COALESCE(yakinda,false) yakinda FROM kategoriler WHERE ust_id IS NULL ORDER BY sira, ad')).rows;
    const alle = (await pool.query('SELECT * FROM hero_slider ORDER BY sira, id')).rows;
    const genutzt = new Set();
    let sira = 1;
    for (const k of kats) {
      const t = KAT[k.slug];
      if (!t) { console.log('Kategorie ohne Code-Text, übersprungen:', k.slug); continue; }
      if (yasakliBul(t.baslik, t.alt).length) throw new Error('Verbotener Begriff in ' + k.slug);
      // vorhandene Zeile: zuerst eine frühere Seed-Zeile, sonst die Örnek-Folie derselben Kategorie (nicht 11)
      const ziel = alle.find((s) => s.kategori_slug === k.slug && (s.aciklama_admin || '').includes(MERKER))
        || alle.find((s) => s.ornek && !AUS.includes(s.id) && (s.kategori_slug === k.slug || (s.cta_link || '').startsWith('/kategori/' + k.slug)));
      const w = {
        baslik: t.baslik, alt_baslik: t.alt, kategori_slug: k.slug, etiket: null,
        cta_text: k.yakinda ? 'İlan ver' : 'İlanları gör', cta_link: k.yakinda ? '/ilan-ver' : '/kategori/' + k.slug,
        cta2_text: k.yakinda ? 'Kategoriye göz at' : 'İlan ver', cta2_link: k.yakinda ? '/kategori/' + k.slug : '/ilan-ver',
        ceviri: ceviriFuer(t, k.yakinda),
      };
      const istSeed = ziel && (ziel.aciklama_admin || '').includes(MERKER);
      console.log(`${String(sira).padStart(2)} ${k.slug.padEnd(24)} ${ziel ? (istSeed ? 'aktualisieren' : 'übernehmen') + ' #' + ziel.id : 'neu'}`);
      if (ziel) genutzt.add(ziel.id);
      if (!UYGULA) { sira++; continue; }
      let id = ziel?.id;
      if (!id) {
        id = (await pool.query(`INSERT INTO hero_slider(baslik,sira,aktif,ornek,guncellendi_at) VALUES($1,$2,true,false,NOW()) RETURNING id`, [w.baslik, sira])).rows[0].id;
      }
      // Bild nur neu, wenn die Zeile noch kein Seed-Bild hat (Örnek-Foto wird ersetzt)
      let url = istSeed && ziel.gorsel_url ? ziel.gorsel_url : await bildHochladen(id, k.slug);
      await pool.query(`UPDATE hero_slider SET baslik=$1, alt_baslik=$2, cta_text=$3, cta_link=$4, cta2_text=$5, cta2_link=$6,
          kategori_slug=$7, etiket=$8, ceviri=$9, gorsel_url=$10, sira=$11, aktif=true, ornek=false,
          baslangic_tarihi=NULL, bitis_tarihi=NULL, aciklama_admin=$12, guncellendi_at=NOW() WHERE id=$13`,
        [w.baslik, w.alt_baslik, w.cta_text, w.cta_link, w.cta2_text, w.cta2_link, w.kategori_slug, w.etiket, JSON.stringify(w.ceviri),
          url, sira, MERKER + (ziel && !istSeed ? ` (vorher Örnek-Folie, altes Bild ${ziel.gorsel_url || '—'})` : ''), id]);
      sira++;
    }
    // übrige Folien: hinter die Kategorie-Folien; 2, 4, 7, 11 ausschalten
    const rest = alle.filter((s) => !genutzt.has(s.id));
    for (const s of rest) {
      const aus = AUS.includes(s.id) && s.aktif;
      console.log(`${String(sira).padStart(2)} #${s.id} ${s.baslik.slice(0, 40)}${aus ? '  → aus (aktif=false)' : s.aktif ? '' : '  (bleibt aus)'}`);
      if (UYGULA) {
        await pool.query(`UPDATE hero_slider SET sira=$1${aus ? ", aktif=false, aciklama_admin=COALESCE(aciklama_admin||' · ','')||'P1 07.12.2026 ausgeschaltet (Kategorie hat eigene Folie), Löschen nur nach Buraks OK'" : ''} WHERE id=$2`, [sira, s.id]);
      }
      sira++;
    }
    console.log(UYGULA ? 'fertig.' : 'Trockenlauf – nichts geändert. Ausführen mit --uygula');
  } catch (e) { console.error('Fehler:', e.message); process.exitCode = 1; }
  finally { await pool.end(); }
})();
