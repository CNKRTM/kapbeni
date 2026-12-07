// ════════════════════════════════════════════════════════════════════════════
//  Grundliste der automatischen Sperren (Burak 07.12.2026): Flüche/Beleidigungen
//  in der Kommunikation zwischen Kunden und Sexartikel in İlanlar.
//  Diese Datei ist NUR der Startbestand: die Migration 20261207_moderasyon.sql
//  schreibt dieselben Einträge in die Tabelle moderasyon_kelimeler, ab dann pflegt
//  der Admin („Moderasyon“) die Liste. lib/moderasyon.js nimmt diese Datei nur als
//  Rückfall, wenn die DB nicht erreichbar ist.
//
//  Schreibweise eines Eintrags (wird wie der Text normalisiert, siehe moderasyon.js):
//    kelime        ganzes Wort        („bok“ trifft „bok“, nicht „bokser“)
//    kok*          Wortanfang         („orospu*“ trifft „orospular“)
//    *parca*       irgendwo im Wort   (nur für eindeutige Stämme, z. B. kyrill. „*пизд*“)
//    =wort         streng: ç ş ğ ı ö ü bleiben unterschieden („=göt“ trifft nicht „got“)
//    zwei wörter   Wortfolge          („mal misin“, letzter Teil darf auf * enden)
//  Typ: kufur (Fluch/Beleidigung) | cinsel (Sexartikel/Erotik) | izinli (Ausnahme,
//  hebt Treffer in diesen Wörtern auf, z. B. „şikayet“, „sikke“, „beton vibratörü“).
//  Kontext: mesaj (nur Nachrichten/Teklif/Bewertung) | ilan (nur İlan-Text) | ikisi.
// ════════════════════════════════════════════════════════════════════════════

const L = [];
const ekle = (tip, baglam, dil, liste) => liste.forEach((kelime) => L.push({ kelime, tip, baglam, dil }));

// ── Türkisch: Flüche und Beleidigungen (Nachrichten UND İlan-Text) ─────────
ekle('kufur', 'ikisi', 'tr', [
  'amk', 'amq', 'aq', 'amcik*', 'amck', 'amina', 'aminakoy*', 'aminako*', 'amina koy*', 'aminiza', 'aminizi', 'amini',
  'minakoy*', 'mina koy*', 'amini sik*', 'amk cocugu',
  'sik', 'sik*', 'sktir*', 'siktir*', 'hassiktir', 'hasiktir', 'siktirgit', 's2m', 's2k', 'sikem',
  'yarak*', 'yarrak*', 'yaragi*', 'yaragim*', 'dalyarak*', 'dalyarrak*', 'yarram',
  'orospu*', 'orspu*', 'orosbu*', 'orusbu*', '=oç', 'kahpe*', 'pezevenk*', 'pezo', 'puşt', 'pust', 'gavat*',
  'kaltak*', 'surtuk*', 'fahise*', 'kevase*', 'yavsak*', 'ibne*', 'ipne*', 'top ibne',
  'bok', 'boku', 'boka', 'boklu', 'boktan', 'bokunu', 'bokum', 'bokumu', 'boklar', 'bok gibi', 'bok yedin', 'bok ye',
  '=göt', '=götün', '=götünü', '=göte', '=götüne', 'gotveren*', 'gotlek*', 'gotos*', 'gotunu sik*', 'got veren',
  'tasak*', 'tassak*', 'dassak*', '=çük',
  'serefsiz*', 'namussuz*', 'haysiyetsiz*', 'gerizekali*', 'geri zekali*', 'salak*', 'aptal', 'aptalsin', 'aptallar',
  'dangalak*', 'dallama*', 'andaval*', 'embesil*', 'mankafa*', 'denyo', 'hoduk', 'lavuk*', 'keriz*', 'enayi*', 'beyinsiz*',
  'manyak*', 'godos*', 'kodumun*', 'kodugumun*', 'it oglu*', 'kopek oglu*', '=piç', 'pic kurusu', 'picin', 'pici', 'piclik*',
  'anani', 'ananizi', 'ananin ami', 'anasini sik*', 'bacini', 'avradini', 'anani sik*',
]);
// ── Türkisch: nur in Nachrichten (im İlan sind es normale Wörter: Tierverkauf, Gurke, „mal“ = Ware) ──
ekle('kufur', 'mesaj', 'tr', [
  'esek*', 'hiyar', 'hiyarlar', 'hiyarsin', 'hiyar herif', 'hiyaragasi', 'kancik*',
  'mal misin', 'malmisin', 'malsin', 'sen malsin', 'mal herif', 'mal oglu*', 'seni mal', 'sen mal', 'mal mal',
  'hayvan herif', 'hayvan oglu*', 'ayi herif', 'odun herif', 'adi herif', 'hirsiz herif',
]);
// ── Englisch ──────────────────────────────────────────────────────────────
ekle('kufur', 'ikisi', 'en', [
  'fuck*', 'fck', 'fcking', 'fuk', 'fucker*', 'motherfuck*', 'stfu', 'shit', 'shitty', 'bullshit', 'shithead*',
  'bitch*', 'asshole*', 'arsehole*', 'bastard*', 'cunt*', 'dickhead*', 'whore*', 'slut*', 'faggot*', 'fag', 'retard*',
  'wanker*', 'twat*', 'nigger*', 'nigga*', 'son of a bitch', 'piss off', 'pussy', 'jackass',
]);
ekle('kufur', 'mesaj', 'en', ['dick', 'cock', 'idiot', 'moron', 'dumbass']);
// ── Deutsch ───────────────────────────────────────────────────────────────
ekle('kufur', 'ikisi', 'de', [
  'scheisse', 'scheiss*', 'arschloch*', 'arsch', 'fotze*', 'hurensohn*', 'hure', 'huren', 'wichser*', 'schlampe*',
  'missgeburt*', 'fick*', 'spast*', 'vollidiot*', 'drecksau*', 'schwuchtel*', 'kanake*', 'mistkerl*', 'penner',
]);
ekle('kufur', 'mesaj', 'de', ['idioten', 'blode kuh', 'dumme sau']);
// ── Arabisch (lateinisch / Arabizi) ───────────────────────────────────────
ekle('kufur', 'ikisi', 'ar', [
  'sharmouta*', 'sharmuta*', 'charmouta*', 'sharmoota*', 'kos omak', 'kos ommak', 'kus ummak', 'kosomak', 'kusummak', 'koss omak',
  'ayre', 'ayreh', 'ayri fik', 'zebi', 'zebbi', 'metnak', 'mitnak', 'manyouk', 'manyuk', 'ibn el kalb', 'ibn al kalb',
  'yel3an', 'yil3an', 'kalb ibn kalb', 'ya kalb', 'ya hmar', 'ya hmara', 'khara alek', 'kahba', 'qahba', 'gahba',
]);
// ── Arabisch (arabische Schrift; Normalisierung: Tashkeel weg, أإآ→ا, ة→ه, ى→ي, Artikel „ال“ optional) ──
ekle('kufur', 'ikisi', 'ar', [
  'شرموطه', 'شرموط*', 'كس امك', 'كسمك', 'كس اختك', 'عرص', 'معرص', 'منيوك*', 'ابن الكلب', 'يا كلب', 'يلعن*', 'زب', 'زبي',
  'قحبه', 'قحاب', 'خرا', 'متناك*', 'نيك', 'انيك*', 'منيك', 'لوطي', 'خول', 'يا حمار', 'حمار',
]);
// ── Russisch / Ukrainisch (kyrillisch; ё→е, і/ї/є bleiben) ─────────────────
ekle('kufur', 'ikisi', 'ru', [
  'хуй*', 'хуе*', 'хуи', 'хуя*', 'нахуй', 'похуй*', 'нихуя', 'охуе*', 'ахуе*', '*пизд*', 'ебат*', 'ебан*', 'ебал*', 'ебу', 'ебет*',
  'выеб*', 'заеб*', 'уеб*', 'наеб*', 'отъеб*', 'долбоеб*', 'еблан*', 'бля', 'бляд*', 'блять', 'сука', 'суки', 'сучк*', 'сучар*',
  'мудак*', 'мудил*', 'пидор*', 'пидар*', 'педик*', 'гандон*', 'шлюх*', 'залуп*', 'нахер', 'похер', 'хер', 'мразь', 'мразот*', 'тварь',
  'ублюдок*', 'ублюдк*', 'дебил*', 'урод', 'уроды', 'курва', 'курви',
]);
ekle('kufur', 'ikisi', 'uk', ['хуйло', 'підор*', 'їбан*', 'йобан*', 'пизда', 'сраний', 'срана', 'мудило', 'курво']);
// ── Russisch / Ukrainisch (Transliteration) ───────────────────────────────
ekle('kufur', 'ikisi', 'ru', [
  'suka', 'blyat*', 'blyad*', 'bljat*', 'blat', 'pizda*', 'pizdec', 'pizdets', 'hui', 'huy', 'khuy*', 'nahui', 'nahuy', 'pohuy',
  'pidor*', 'pidar*', 'mudak*', 'yebat*', 'ebat*', 'eblan*', 'gandon*', 'shluha', 'shlyuha', 'kurwa', 'kurva', 'zaebal*', 'debil*',
]);
// ── Aserbaidschanisch (ə→e, folded) ───────────────────────────────────────
ekle('kufur', 'ikisi', 'az', [
  'qehbe*', 'qahba*', 'peyser*', 'dalbayov*', 'dalbayob*', 'gijdillaq*', 'gicdillaq*', 'amciq*', 'amcig*', 'ogras*', 'eclaf*',
  'alcaq', 'qanciq*', 'axmaq', 'gotun', 'sikim', 'sikdir*', 'onu sikim', 'ananı sikim',
]);

// ── Sexartikel / Erotik (İlan-Text) ───────────────────────────────────────
ekle('cinsel', 'ilan', 'tr', [
  'dildo*', 'vibrator*', 'titresimli yumurta', 'titresimli kulot', 'titresimli halka', 'vajina', 'yapay vajina', 'suni vajina', 'vajina pompasi',
  'penis', 'penisi', 'penis pompasi', 'penis buyut*', 'penis halkasi', 'penis kilifi', 'penis kafesi', 'protez penis', 'realistik penis',
  'seks', 'seks oyuncag*', 'seks makinesi', 'seks bebeg*', 'seks shop', 'sex shop', 'sexshop', 'seksshop',
  'sisme bebek', 'sisme kadin', 'sisme manken', 'yetiskin oyuncag*', 'cinsel oyuncak*', 'cinsel urun*', 'cinsel guc*', 'cinsel uyarici*',
  'cinsel istek*', 'geciktirici sprey', 'geciktirici krem', 'afrodizyak*', 'masturbat*', 'masturbas*', 'anal tikac*', 'anal boncuk*',
  'anal oyuncak*', 'anal plug', 'strapon*', 'strap on', 'kayganlastirici jel*', 'kayganlastirici krem',
  'prezervatif*', 'kondom*', 'durex', 'viagra*', 'cialis*', 'levitra', 'kamagra*', 'meme kiskaci', 'fantezi ic giyim', 'fantezi kostum erotik',
  'fetis*', 'eskort*', 'escort bayan', 'escort kiz', 'onahol*', 'kegel topu', 'vajina topu',
]);
ekle('cinsel', 'ikisi', 'tr', ['porno*', 'porn*', 'erotik*', 'escort bayan', 'eskort*']);
ekle('cinsel', 'ilan', 'en', [
  'sex', 'sex toy*', 'sextoy*', 'adult toy*', 'fleshlight*', 'butt plug*', 'buttplug*', 'cock ring*', 'cockring*', 'penis ring*', 'sex doll*',
  'love doll*', 'realdoll*', 'masturbator*', 'condom*', 'personal lubricant', 'lube gel', 'nipple clamp*', 'bondage', 'bdsm', 'fetish*',
  'penis pump*', 'penis enlarg*', 'vagina', 'pocket pussy', 'chastity cage', 'sex machine', 'escort girl', 'erotic*',
]);
ekle('cinsel', 'ilan', 'de', [
  'sexspielzeug*', 'liebeskugel*', 'penispumpe*', 'gleitgel*', 'sexpuppe*', 'liebespuppe*', 'erotisch*', 'sexshop', 'vibrator*',
]);
ekle('cinsel', 'ilan', 'ru', [
  'секс*', 'фаллоимитатор*', 'вибратор*', 'дилдо', 'интим*', 'порно*', 'эротик*', 'эротич*', 'презерватив*', 'вагин*', 'мастурбат*',
]);
ekle('cinsel', 'ilan', 'uk', ['фалоімітатор*', 'вібратор*', 'еротич*', 'інтим*']);
ekle('cinsel', 'ilan', 'ar', [
  'ديلدو', 'قضيب صناعي', 'واقي ذكري', 'كوندوم', 'اباحي*', 'سكس', 'بورنو', 'مهبل صناعي', 'العاب جنسيه', 'دميه جنسيه', 'جنسيه للكبار',
]);
ekle('cinsel', 'ilan', 'az', ['prezervativ*', 'seks oyuncaq*']);

// ── Ausnahmen (heben Treffer in diesen Wörtern/Wortfolgen auf) ─────────────
ekle('izinli', 'ikisi', 'tr', [
  'sikayet*', 'sikke*', 'siklet*', 'sikinti*', 'sikil*', 'sikis tir*', 'sikist*', 'sikma*', 'sikca', 'sikici*', 'sikilastir*', 'sikiyonetim*',
  'sikilgan*', 'sikki*',
  'beton vibrator*', 'vibrator motor*', 'vibrasyon motor*', 'vibratorlu kalip*', 'kalip vibrator*',
  'yarak cekmek', 'tasakkur*', 'gotur*', 'bokser*', 'boks*', 'penisilin*', 'malzeme*', 'hiyar tohum*', 'esek arisi*', 'esek sutu*',
  'manyaklik', 'seksen*', 'seksi*', 'sekse', 'amin', 'amine', 'amina hanim', 'konsept eskort',
]);
ekle('izinli', 'ikisi', 'en', [
  'concrete vibrator*', 'vibrator motor*', 'scunthorpe', 'cocktail*', 'cockpit*', 'peacock*', 'hancock', 'dickens', 'shiitake', 'assassin*',
  'sussex', 'essex', 'middlesex', 'analysis',
]);
ekle('izinli', 'ikisi', 'de', ['betonvibrator*', 'arschbombe']);
ekle('izinli', 'ikisi', 'ru', ['застрахуй*', 'страхуй*', 'секция*', 'сексолог*', 'вибратор для бетона', 'глубинный вибратор*']);

module.exports = { LISTE: L };
