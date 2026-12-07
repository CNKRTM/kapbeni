-- P2 (07.12.2026): Destek-Verlauf + neue FAQ (Yardım) in 7 Sprachen, Güvence-Altinhalte raus.
-- Vorher Sicherung: /usr/local/sbin/kapbeni-freeze.sh (löscht die 6 alten Yardım-Artikel).
BEGIN;

-- 1) Ticket-Verlauf: vorhandene Tabelle "ticket_yanıtlar" (ticket_id, gonderen_id, gonderen_tip, metin).
--    Admin-Antworten kommen weiter über support_tickets.admin_cevap (Admin-Panel, admin/server.js).
--    Ein Trigger schreibt jede neue Admin-Antwort zusätzlich in den Verlauf, damit frühere Antworten
--    beim Überschreiben von admin_cevap nicht verloren gehen.
CREATE INDEX IF NOT EXISTS idx_ticket_yanitlar_ticket ON "ticket_yanıtlar"(ticket_id);

CREATE OR REPLACE FUNCTION destek_admin_cevap_verlauf() RETURNS trigger AS $f$
BEGIN
  IF NEW.admin_cevap IS NOT NULL AND btrim(NEW.admin_cevap) <> ''
     AND NEW.admin_cevap IS DISTINCT FROM OLD.admin_cevap THEN
    INSERT INTO "ticket_yanıtlar" (ticket_id, gonderen_id, gonderen_tip, metin)
    VALUES (NEW.id, NEW.atanan_admin, 'admin', NEW.admin_cevap);
  END IF;
  RETURN NEW;
END $f$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_destek_admin_cevap ON support_tickets;
CREATE TRIGGER trg_destek_admin_cevap AFTER UPDATE OF admin_cevap ON support_tickets
  FOR EACH ROW EXECUTE FUNCTION destek_admin_cevap_verlauf();

-- Altbestand: vorhandene Admin-Antworten einmalig in den Verlauf übernehmen
INSERT INTO "ticket_yanıtlar" (ticket_id, gonderen_tip, metin, created_at)
SELECT t.id, 'admin', t.admin_cevap, COALESCE(t.updated_at, t.created_at) FROM support_tickets t
 WHERE t.admin_cevap IS NOT NULL AND btrim(t.admin_cevap) <> ''
   AND NOT EXISTS (SELECT 1 FROM "ticket_yanıtlar" y WHERE y.ticket_id=t.id AND y.gonderen_tip='admin');

-- 2) Yardım/FAQ: je Sprache eine Zeile (slug + dil eindeutig), Reihenfolge über sira.
--    Admin-Pflege folgt in P10 und schreibt in diese Tabelle.
ALTER TABLE yardim_makaleleri ADD COLUMN IF NOT EXISTS dil varchar(5) NOT NULL DEFAULT 'tr';
ALTER TABLE yardim_makaleleri ADD COLUMN IF NOT EXISTS sira integer NOT NULL DEFAULT 0;
ALTER TABLE yardim_makaleleri ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE yardim_makaleleri DROP CONSTRAINT IF EXISTS yardim_makaleleri_slug_key;
ALTER TABLE yardim_makaleleri DROP CONSTRAINT IF EXISTS yardim_makaleleri_slug_dil_key;
ALTER TABLE yardim_makaleleri ADD CONSTRAINT yardim_makaleleri_slug_dil_key UNIQUE (slug, dil);

-- Altinhalte (u. a. „Cüzdanım Güvende“, „Ödeme nasıl yapılır?“, SattimGitti) löschen
DELETE FROM yardim_makaleleri;

INSERT INTO yardim_makaleleri (slug, dil, sira, kategori, baslik, icerik) VALUES
-- ── Türkçe ──
('kap-beni-nedir','tr',10,'Genel','Kap Beni nedir?',$t$Kap Beni, alıcı ile satıcıyı buluşturan bir ilan platformudur. Kap Beni yalnızca ilanların yayınlandığı ortamı sağlar; satışa, ödemeye ve teslimata taraf değildir. Ürünün durumu, fiyatı ve teslimi alıcı ile satıcı arasında kararlaştırılır.$t$),
('tek-kontrol','tr',20,'Genel','Kap Beni hangi kontrolü yapıyor?',$t$Tek kontrol, ilan verenin T.C. kimlik numarasıdır (kurumsal hesaplarda yetkili kişinin). Numara kayıt sırasında veya hesap ayarlarınızdan girilir ve kontrol haneleriyle denetlenir. Kap Beni bunun dışında ürünleri, ilan içeriklerini veya alıcı ile satıcı arasındaki anlaşmayı kontrol etmez ve bunlar için sorumluluk üstlenmez.$t$),
('ilan-nasil-verilir','tr',30,'İlanlar','İlan nasıl verilir?',$t$„İlan ver“ düğmesine dokunun, kategoriyi seçin, fotoğraf ekleyin, başlık, açıklama ve fiyatı girin ve ilanı yayınlayın. İlan vermek için giriş yapmış olmanız ve T.C. kimlik numaranızı girmiş olmanız gerekir.$t$),
('satici-iletisim','tr',40,'İlanlar','Satıcıyla nasıl iletişime geçerim?',$t$İlan sayfasındaki „Mesaj gönder“ düğmesiyle satıcıya Kap Beni üzerinden yazabilirsiniz. Sohbetlerinize „Mesajlar“ bölümünden ulaşırsınız.$t$),
('ilan-bildir','tr',50,'İlanlar','Sorunlu bir ilanı nasıl bildiririm?',$t$İlan sayfasındaki „İlanı şikayet et“ seçeneğini kullanın ve bir sebep seçin. Şikayetleri Kap Beni ekibinden bir çalışan değerlendirir; bir ilanın yayından kaldırılmasına her zaman bir çalışan karar verir.$t$),
('odeme-teslimat','tr',60,'Alışveriş','Ödeme ve teslimat nasıl yapılır?',$t$Ödeme ve teslimat şeklini alıcı ile satıcı kendi aralarında kararlaştırır. Kap Beni alışverişin ödemesini almaz, aracılık etmez ve teslimatı organize etmez.$t$),
('alisveris-ipuclari','tr',70,'Alışveriş','Alışverişte nelere dikkat etmeliyim?',$t$• Ürünü görmeden ve kontrol etmeden ödeme yapmayın.
• Elden teslimde kalabalık ve herkese açık yerlerde buluşun.
• Şifre, kart bilgisi veya doğrulama kodu gibi bilgileri kimseyle paylaşmayın.
• Şüpheli bir ilan veya mesaj görürseniz bildirin.$t$),
('sifremi-unuttum','tr',80,'Hesap','Şifremi unuttum, ne yapmalıyım?',$t$Giriş ekranındaki „Şifremi unuttum“ bağlantısına dokunun ve e-posta adresinizi girin. Adres kayıtlıysa şifre yenileme bağlantısı gönderilir. Gelen kutunuzda bulamazsanız istenmeyen (spam) klasörüne de bakın.$t$),
('hesap-silme','tr',90,'Hesap','Hesabımı nasıl silerim?',$t$„Ayarlar“ bölümündeki „Hesabımı Sil ve Beni Unut“ seçeneğini kullanın.$t$),
('destek-ulasim','tr',100,'Destek','Destek ekibine nasıl ulaşırım?',$t$Destek Merkezi'nde „Yeni talep“ ile bir talep oluşturun veya destek@kapbeni.com adresine yazın. Giriş yaptıysanız taleplerinizi ve yanıtlarımızı „Taleplerim“ bölümünde görür, oradan yanıt yazabilirsiniz.$t$),

-- ── Deutsch ──
('kap-beni-nedir','de',10,'Allgemein','Was ist Kap Beni?',$t$Kap Beni ist eine Kleinanzeigen-Plattform, die Käufer und Verkäufer zusammenbringt. Kap Beni stellt nur den Ort bereit, an dem Anzeigen erscheinen, und ist an Verkauf, Zahlung und Übergabe nicht beteiligt. Zustand, Preis und Übergabe der Ware vereinbaren Käufer und Verkäufer untereinander.$t$),
('tek-kontrol','de',20,'Allgemein','Was prüft Kap Beni?',$t$Die einzige Prüfung ist die türkische Identitätsnummer (T.C. kimlik no) der Person, die die Anzeige aufgibt (bei Firmenkonten der vertretungsberechtigten Person). Die Nummer wird bei der Registrierung oder in den Kontoeinstellungen eingetragen und anhand ihrer Prüfziffern kontrolliert. Darüber hinaus prüft Kap Beni weder Waren noch Anzeigeninhalte noch Absprachen zwischen Käufer und Verkäufer und übernimmt dafür keine Verantwortung.$t$),
('ilan-nasil-verilir','de',30,'Anzeigen','Wie gebe ich eine Anzeige auf?',$t$Tippe auf „Anzeige aufgeben“, wähle die Kategorie, füge Fotos hinzu, gib Titel, Beschreibung und Preis ein und veröffentliche die Anzeige. Dafür musst du angemeldet sein und deine türkische Identitätsnummer (T.C. kimlik no) eingetragen haben.$t$),
('satici-iletisim','de',40,'Anzeigen','Wie erreiche ich den Verkäufer?',$t$Über „Nachricht senden“ auf der Anzeigenseite schreibst du dem Verkäufer über Kap Beni. Deine Unterhaltungen findest du unter „Nachrichten“.$t$),
('ilan-bildir','de',50,'Anzeigen','Wie melde ich eine problematische Anzeige?',$t$Nutze auf der Anzeigenseite „Anzeige melden“ und wähle einen Grund. Meldungen bewertet ein Mitarbeiter des Kap-Beni-Teams; über das Entfernen einer Anzeige entscheidet immer ein Mitarbeiter.$t$),
('odeme-teslimat','de',60,'Kaufen und Verkaufen','Wie laufen Zahlung und Übergabe ab?',$t$Zahlung und Übergabe vereinbaren Käufer und Verkäufer untereinander. Kap Beni nimmt die Zahlung für den Kauf nicht entgegen, vermittelt sie nicht und organisiert keine Übergabe oder Lieferung.$t$),
('alisveris-ipuclari','de',70,'Kaufen und Verkaufen','Worauf sollte ich beim Kaufen achten?',$t$• Zahle nicht, bevor du die Ware gesehen und geprüft hast.
• Triff dich zur Übergabe an belebten, öffentlichen Orten.
• Gib niemandem Passwörter, Kartendaten oder Bestätigungscodes weiter.
• Melde verdächtige Anzeigen oder Nachrichten.$t$),
('sifremi-unuttum','de',80,'Konto','Ich habe mein Passwort vergessen – was tun?',$t$Tippe im Anmeldefenster auf „Passwort vergessen“ und gib deine E-Mail-Adresse ein. Ist die Adresse registriert, erhältst du einen Link zum Zurücksetzen des Passworts. Findest du die Mail nicht im Posteingang, sieh auch im Spam-Ordner nach.$t$),
('hesap-silme','de',90,'Konto','Wie lösche ich mein Konto?',$t$Nutze unter „Einstellungen“ die Option „Konto löschen und mich vergessen“.$t$),
('destek-ulasim','de',100,'Support','Wie erreiche ich das Support-Team?',$t$Erstelle im Support-Center über „Neue Anfrage“ eine Anfrage oder schreibe an destek@kapbeni.com. Wenn du angemeldet bist, siehst du deine Anfragen und unsere Antworten unter „Meine Anfragen“ und kannst dort antworten.$t$),

-- ── English ──
('kap-beni-nedir','en',10,'General','What is Kap Beni?',$t$Kap Beni is a classifieds platform that brings buyers and sellers together. Kap Beni only provides the place where listings are published; it is not a party to the sale, the payment or the handover. The condition of the item, the price and the handover are agreed between buyer and seller.$t$),
('tek-kontrol','en',20,'General','What does Kap Beni check?',$t$The only check is the Turkish ID number (T.C. kimlik no) of the person posting the listing (for business accounts, of the authorised person). The number is entered during registration or in your account settings and is validated using its check digits. Beyond that, Kap Beni does not check items, listing contents or agreements between buyer and seller and assumes no responsibility for them.$t$),
('ilan-nasil-verilir','en',30,'Listings','How do I post a listing?',$t$Tap “Post an ad”, choose a category, add photos, enter a title, description and price, and publish the listing. To post a listing you must be logged in and have entered your Turkish ID number (T.C. kimlik no).$t$),
('satici-iletisim','en',40,'Listings','How do I contact the seller?',$t$Use “Send message” on the listing page to write to the seller via Kap Beni. You can find your conversations under “Messages”.$t$),
('ilan-bildir','en',50,'Listings','How do I report a problematic listing?',$t$Use “Report listing” on the listing page and choose a reason. Reports are assessed by a member of the Kap Beni team; a listing is only ever removed by a decision of a team member.$t$),
('odeme-teslimat','en',60,'Buying and selling','How do payment and handover work?',$t$Buyer and seller agree on payment and handover between themselves. Kap Beni does not receive the payment for the purchase, does not act as an intermediary and does not organise handover or delivery.$t$),
('alisveris-ipuclari','en',70,'Buying and selling','What should I watch out for when buying?',$t$• Do not pay before you have seen and checked the item.
• Meet in busy, public places for the handover.
• Never share passwords, card details or verification codes with anyone.
• Report suspicious listings or messages.$t$),
('sifremi-unuttum','en',80,'Account','I forgot my password – what should I do?',$t$Tap “Forgot password” on the login screen and enter your email address. If the address is registered, you will receive a link to reset your password. If you cannot find it in your inbox, check your spam folder too.$t$),
('hesap-silme','en',90,'Account','How do I delete my account?',$t$Use the option “Delete my account and forget me” under “Settings”.$t$),
('destek-ulasim','en',100,'Support','How do I reach the support team?',$t$Create a request with “New request” in the Support Centre or write to destek@kapbeni.com. If you are logged in, you can see your requests and our replies under “My requests” and reply there.$t$),

-- ── العربية ──
('kap-beni-nedir','ar',10,'عام','ما هو Kap Beni؟',$t$Kap Beni منصة إعلانات مبوّبة تجمع بين المشتري والبائع. يوفّر Kap Beni فقط المكان الذي تُنشر فيه الإعلانات، وليس طرفًا في البيع أو الدفع أو التسليم. يتّفق المشتري والبائع فيما بينهما على حالة السلعة وسعرها وطريقة تسليمها.$t$),
('tek-kontrol','ar',20,'عام','ما الذي يتحقّق منه Kap Beni؟',$t$التحقّق الوحيد هو رقم الهوية التركي (T.C. kimlik no) للشخص الذي ينشر الإعلان (وفي حسابات الشركات للشخص المفوَّض). يُدخَل الرقم عند التسجيل أو من إعدادات الحساب ويُفحَص بواسطة خانات التحقّق. وفيما عدا ذلك لا يتحقّق Kap Beni من السلع أو محتوى الإعلانات أو الاتفاقات بين المشتري والبائع، ولا يتحمّل مسؤوليتها.$t$),
('ilan-nasil-verilir','ar',30,'الإعلانات','كيف أنشر إعلانًا؟',$t$اضغط على «أضف إعلانًا»، واختر الفئة، وأضف الصور، وأدخل العنوان والوصف والسعر، ثم انشر الإعلان. يجب أن تكون قد سجّلت الدخول وأدخلت رقم الهوية التركي (T.C. kimlik no).$t$),
('satici-iletisim','ar',40,'الإعلانات','كيف أتواصل مع البائع؟',$t$استخدم «إرسال رسالة» في صفحة الإعلان لمراسلة البائع عبر Kap Beni. تجد محادثاتك في قسم «الرسائل».$t$),
('ilan-bildir','ar',50,'الإعلانات','كيف أبلّغ عن إعلان فيه مشكلة؟',$t$استخدم «الإبلاغ عن الإعلان» في صفحة الإعلان واختر سببًا. يقيّم البلاغاتِ أحدُ موظفي فريق Kap Beni، وقرار إزالة أي إعلان يتّخذه دائمًا موظف.$t$),
('odeme-teslimat','ar',60,'البيع والشراء','كيف يتم الدفع والتسليم؟',$t$يتّفق المشتري والبائع فيما بينهما على طريقة الدفع والتسليم. لا يستلم Kap Beni ثمن الشراء، ولا يتوسّط فيه، ولا ينظّم التسليم أو الشحن.$t$),
('alisveris-ipuclari','ar',70,'البيع والشراء','ما الذي يجب أن أنتبه إليه عند الشراء؟',$t$• لا تدفع قبل أن ترى السلعة وتفحصها.
• التقِ في أماكن عامة ومزدحمة عند التسليم.
• لا تشارك كلمات المرور أو بيانات البطاقة أو رموز التحقّق مع أي أحد.
• أبلِغ عن الإعلانات أو الرسائل المشبوهة.$t$),
('sifremi-unuttum','ar',80,'الحساب','نسيت كلمة المرور، ماذا أفعل؟',$t$اضغط على «نسيت كلمة المرور» في شاشة تسجيل الدخول وأدخل بريدك الإلكتروني. إذا كان العنوان مسجّلًا فستصلك رسالة برابط لإعادة تعيين كلمة المرور. إن لم تجدها في البريد الوارد فتحقّق من مجلد الرسائل غير المرغوب فيها.$t$),
('hesap-silme','ar',90,'الحساب','كيف أحذف حسابي؟',$t$استخدم خيار «احذف حسابي وانسَني» في «الإعدادات».$t$),
('destek-ulasim','ar',100,'الدعم','كيف أتواصل مع فريق الدعم؟',$t$أنشئ طلبًا عبر «طلب جديد» في مركز الدعم أو راسلنا على destek@kapbeni.com. إذا سجّلت الدخول فسترى طلباتك وردودنا في «طلباتي» ويمكنك الرد من هناك.$t$),

-- ── Русский ──
('kap-beni-nedir','ru',10,'Общее','Что такое Kap Beni?',$t$Kap Beni — это площадка объявлений, которая сводит покупателей и продавцов. Kap Beni предоставляет только место для публикации объявлений и не является стороной продажи, оплаты или передачи товара. Состояние товара, цену и передачу покупатель и продавец согласуют между собой.$t$),
('tek-kontrol','ru',20,'Общее','Что проверяет Kap Beni?',$t$Единственная проверка — турецкий идентификационный номер (T.C. kimlik no) того, кто подаёт объявление (для бизнес-аккаунтов — уполномоченного лица). Номер вводится при регистрации или в настройках аккаунта и проверяется по контрольным цифрам. Помимо этого Kap Beni не проверяет товары, содержание объявлений и договорённости между покупателем и продавцом и не несёт за них ответственности.$t$),
('ilan-nasil-verilir','ru',30,'Объявления','Как подать объявление?',$t$Нажмите «Подать объявление», выберите категорию, добавьте фото, укажите заголовок, описание и цену и опубликуйте объявление. Для этого нужно войти в аккаунт и указать турецкий идентификационный номер (T.C. kimlik no).$t$),
('satici-iletisim','ru',40,'Объявления','Как связаться с продавцом?',$t$Нажмите «Написать сообщение» на странице объявления, чтобы написать продавцу через Kap Beni. Ваши переписки находятся в разделе «Сообщения».$t$),
('ilan-bildir','ru',50,'Объявления','Как пожаловаться на проблемное объявление?',$t$Выберите «Пожаловаться на объявление» на странице объявления и укажите причину. Жалобы рассматривает сотрудник команды Kap Beni; решение об удалении объявления всегда принимает сотрудник.$t$),
('odeme-teslimat','ru',60,'Покупка и продажа','Как происходят оплата и передача товара?',$t$Покупатель и продавец сами договариваются об оплате и передаче. Kap Beni не принимает оплату за покупку, не выступает посредником и не организует передачу или доставку.$t$),
('alisveris-ipuclari','ru',70,'Покупка и продажа','На что обратить внимание при покупке?',$t$• Не платите, пока не увидели и не проверили товар.
• Встречайтесь для передачи в людных общественных местах.
• Никому не сообщайте пароли, данные карты или коды подтверждения.
• Сообщайте о подозрительных объявлениях и сообщениях.$t$),
('sifremi-unuttum','ru',80,'Аккаунт','Я забыл пароль — что делать?',$t$Нажмите «Забыли пароль» на экране входа и введите адрес электронной почты. Если адрес зарегистрирован, вы получите ссылку для сброса пароля. Если письма нет во входящих, проверьте папку «Спам».$t$),
('hesap-silme','ru',90,'Аккаунт','Как удалить аккаунт?',$t$Воспользуйтесь пунктом «Удалить аккаунт и забыть меня» в разделе «Настройки».$t$),
('destek-ulasim','ru',100,'Поддержка','Как связаться со службой поддержки?',$t$Создайте обращение через «Новое обращение» в центре поддержки или напишите на destek@kapbeni.com. Если вы вошли в аккаунт, ваши обращения и наши ответы видны в разделе «Мои обращения», там же можно ответить.$t$),

-- ── Українська ──
('kap-beni-nedir','uk',10,'Загальне','Що таке Kap Beni?',$t$Kap Beni — це майданчик оголошень, який поєднує покупців і продавців. Kap Beni надає лише місце для публікації оголошень і не є стороною продажу, оплати чи передачі товару. Стан товару, ціну та передачу покупець і продавець узгоджують між собою.$t$),
('tek-kontrol','uk',20,'Загальне','Що перевіряє Kap Beni?',$t$Єдина перевірка — турецький ідентифікаційний номер (T.C. kimlik no) особи, яка подає оголошення (для бізнес-акаунтів — уповноваженої особи). Номер вводиться під час реєстрації або в налаштуваннях акаунта і перевіряється за контрольними цифрами. Окрім цього Kap Beni не перевіряє товари, зміст оголошень і домовленості між покупцем і продавцем та не несе за них відповідальності.$t$),
('ilan-nasil-verilir','uk',30,'Оголошення','Як подати оголошення?',$t$Натисніть «Подати оголошення», виберіть категорію, додайте фото, вкажіть заголовок, опис і ціну та опублікуйте оголошення. Для цього потрібно увійти в акаунт і вказати турецький ідентифікаційний номер (T.C. kimlik no).$t$),
('satici-iletisim','uk',40,'Оголошення','Як зв’язатися з продавцем?',$t$Натисніть «Написати повідомлення» на сторінці оголошення, щоб написати продавцю через Kap Beni. Ваші розмови знаходяться в розділі «Повідомлення».$t$),
('ilan-bildir','uk',50,'Оголошення','Як поскаржитися на проблемне оголошення?',$t$Виберіть «Поскаржитися на оголошення» на сторінці оголошення та вкажіть причину. Скарги розглядає співробітник команди Kap Beni; рішення про видалення оголошення завжди ухвалює співробітник.$t$),
('odeme-teslimat','uk',60,'Купівля та продаж','Як відбуваються оплата і передача товару?',$t$Покупець і продавець самі домовляються про оплату і передачу. Kap Beni не приймає оплату за покупку, не є посередником і не організовує передачу чи доставку.$t$),
('alisveris-ipuclari','uk',70,'Купівля та продаж','На що звернути увагу під час купівлі?',$t$• Не платіть, доки не побачили й не перевірили товар.
• Зустрічайтеся для передачі в людних громадських місцях.
• Нікому не повідомляйте паролі, дані картки чи коди підтвердження.
• Повідомляйте про підозрілі оголошення та повідомлення.$t$),
('sifremi-unuttum','uk',80,'Обліковий запис','Я забув пароль — що робити?',$t$Натисніть «Забули пароль» на екрані входу та введіть адресу електронної пошти. Якщо адресу зареєстровано, ви отримаєте посилання для скидання пароля. Якщо листа немає у вхідних, перевірте папку «Спам».$t$),
('hesap-silme','uk',90,'Обліковий запис','Як видалити акаунт?',$t$Скористайтеся пунктом «Видалити акаунт і забути мене» в розділі «Налаштування».$t$),
('destek-ulasim','uk',100,'Підтримка','Як зв’язатися зі службою підтримки?',$t$Створіть звернення через «Нове звернення» в центрі підтримки або напишіть на destek@kapbeni.com. Якщо ви увійшли в акаунт, ваші звернення та наші відповіді видно в розділі «Мої звернення», там само можна відповісти.$t$),

-- ── Azərbaycanca ──
('kap-beni-nedir','az',10,'Ümumi','Kap Beni nədir?',$t$Kap Beni alıcı ilə satıcını bir araya gətirən elan platformasıdır. Kap Beni yalnız elanların dərc olunduğu məkanı təmin edir; satışın, ödənişin və təhvilin tərəfi deyil. Malın vəziyyəti, qiyməti və təhvili alıcı ilə satıcı arasında razılaşdırılır.$t$),
('tek-kontrol','az',20,'Ümumi','Kap Beni nəyi yoxlayır?',$t$Yeganə yoxlama elanı yerləşdirən şəxsin Türkiyə şəxsiyyət nömrəsidir (T.C. kimlik no; korporativ hesablarda səlahiyyətli şəxsin). Nömrə qeydiyyat zamanı və ya hesab ayarlarından daxil edilir və nəzarət rəqəmləri ilə yoxlanılır. Bundan başqa Kap Beni malları, elanların məzmununu və ya alıcı ilə satıcı arasındakı razılaşmanı yoxlamır və onlara görə məsuliyyət daşımır.$t$),
('ilan-nasil-verilir','az',30,'Elanlar','Elanı necə yerləşdirim?',$t$«Elan yerləşdir» düyməsinə toxunun, kateqoriyanı seçin, foto əlavə edin, başlıq, təsvir və qiyməti daxil edin və elanı dərc edin. Bunun üçün hesabınıza daxil olmalı və Türkiyə şəxsiyyət nömrənizi (T.C. kimlik no) daxil etməlisiniz.$t$),
('satici-iletisim','az',40,'Elanlar','Satıcı ilə necə əlaqə saxlayım?',$t$Elan səhifəsindəki «Mesaj göndər» düyməsi ilə satıcıya Kap Beni vasitəsilə yaza bilərsiniz. Söhbətlərinizi «Mesajlar» bölməsində tapa bilərsiniz.$t$),
('ilan-bildir','az',50,'Elanlar','Problemli elan barədə necə xəbər verim?',$t$Elan səhifəsində «Elandan şikayət et» seçimindən istifadə edin və səbəb seçin. Şikayətləri Kap Beni komandasının əməkdaşı qiymətləndirir; elanın yayımdan çıxarılmasına həmişə əməkdaş qərar verir.$t$),
('odeme-teslimat','az',60,'Alış-veriş','Ödəniş və təhvil necə olur?',$t$Ödəniş və təhvil qaydasını alıcı ilə satıcı öz aralarında razılaşdırır. Kap Beni alış-verişin ödənişini qəbul etmir, vasitəçilik etmir və təhvili və ya çatdırılmanı təşkil etmir.$t$),
('alisveris-ipuclari','az',70,'Alış-veriş','Alış-verişdə nəyə diqqət etməliyəm?',$t$• Malı görmədən və yoxlamadan ödəniş etməyin.
• Təhvil üçün izdihamlı, ictimai yerlərdə görüşün.
• Şifrə, kart məlumatı və ya təsdiq kodunu heç kimlə paylaşmayın.
• Şübhəli elan və ya mesaj görsəniz, xəbər verin.$t$),
('sifremi-unuttum','az',80,'Hesab','Şifrəmi unutdum, nə etməliyəm?',$t$Giriş ekranında «Şifrəmi unutdum» keçidinə toxunun və e-poçt ünvanınızı daxil edin. Ünvan qeydiyyatdadırsa, şifrəni yeniləmək üçün keçid göndəriləcək. Gələnlər qutusunda tapmasanız, spam qovluğunu da yoxlayın.$t$),
('hesap-silme','az',90,'Hesab','Hesabımı necə silim?',$t$«Ayarlar» bölməsində «Hesabımı sil və məni unut» seçimindən istifadə edin.$t$),
('destek-ulasim','az',100,'Dəstək','Dəstək komandası ilə necə əlaqə saxlayım?',$t$Dəstək Mərkəzində «Yeni müraciət» ilə müraciət yaradın və ya destek@kapbeni.com ünvanına yazın. Hesabınıza daxil olmusunuzsa, müraciətlərinizi və cavablarımızı «Müraciətlərim» bölməsində görə və oradan cavab yaza bilərsiniz.$t$);

-- 3) Startseite (/api/homepage, /api/slider): Trend-Kachel „Cüzdanım Güvende“ abschalten
UPDATE trend_kategoriler SET aktif=false
 WHERE link ILIKE '%cuzdan_guvende%' OR baslik ILIKE '%güvende%' OR baslik ILIKE '%güvence%';

-- Rechte für den App-Benutzer (Tabellen gehören sattigitti; schadet nicht, falls doppelt)
GRANT SELECT, INSERT, UPDATE, DELETE ON yardim_makaleleri, "ticket_yanıtlar", support_tickets TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE yardim_makaleleri_id_seq, "ticket_yanıtlar_id_seq" TO sattigitti;

COMMIT;
