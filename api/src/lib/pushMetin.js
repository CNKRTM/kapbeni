// ════════════════════════════════════════════════════════════════════════════
//  Push-Texte in der Gerätesprache (Paket D1, Sammelliste 4 P16, 07.12.2026).
//
//  Vereinbart: Push-Inhalte Türkisch. Wo hier ein Text in der Sprache des Geräts
//  (push_cihazlari.dil, kommt bei jeder Token-Registrierung mit) vorliegt, wird er
//  genommen, sonst Türkisch. Nur feste Vorlagen; Nutzerinhalte (Titel des İlan,
//  Nachrichtentext, Namen) werden nie übersetzt, nur eingesetzt.
//  Aufruf: push.gonder(userId, { ..., metin: { anahtar: 'mesaj_satici', p: { ad, ilan } } })
// ════════════════════════════════════════════════════════════════════════════
const M = {
  // Fix-Paket 2 (09.12.2026): Zahlung erhalten / İade (nur Kap-Beni-eigene Leistungen, kein Verkauf)
  odeme_alindi: {
    tr: ['Ödemeniz alındı: {tutar}', '{siparis} numaralı siparişiniz onaylandı.'],
    de: ['Zahlung erhalten: {tutar}', 'Deine Bestellung {siparis} ist bestätigt.'],
    en: ['Payment received: {tutar}', 'Your order {siparis} is confirmed.'],
    ar: ['تم استلام الدفع: {tutar}', 'تم تأكيد طلبك {siparis}.'],
    ru: ['Оплата получена: {tutar}', 'Ваш заказ {siparis} подтверждён.'],
    uk: ['Оплату отримано: {tutar}', 'Ваше замовлення {siparis} підтверджено.'],
    az: ['Ödənişiniz alındı: {tutar}', '{siparis} nömrəli sifarişiniz təsdiqləndi.'],
  },
  odeme_super: {
    tr: ['Ödemeniz alındı: {tutar}', '{siparis} numaralı siparişiniz onaylandı. Süper İlan artık aktif.'],
    de: ['Zahlung erhalten: {tutar}', 'Deine Bestellung {siparis} ist bestätigt. Süper İlan ist jetzt aktiv.'],
    en: ['Payment received: {tutar}', 'Your order {siparis} is confirmed. Süper İlan is now active.'],
    ar: ['تم استلام الدفع: {tutar}', 'تم تأكيد طلبك {siparis}. أصبح Süper İlan نشطًا الآن.'],
    ru: ['Оплата получена: {tutar}', 'Ваш заказ {siparis} подтверждён. Süper İlan теперь активен.'],
    uk: ['Оплату отримано: {tutar}', 'Ваше замовлення {siparis} підтверджено. Süper İlan тепер активний.'],
    az: ['Ödənişiniz alındı: {tutar}', '{siparis} nömrəli sifarişiniz təsdiqləndi. Süper İlan artıq aktivdir.'],
  },
  iade_yapildi: {
    tr: ['İade yapıldı: {tutar}', '{siparis} numaralı siparişinizin tutarı ödeme kuruluşuna iade edildi.'],
    de: ['Erstattung erfolgt: {tutar}', 'Der Betrag deiner Bestellung {siparis} wurde an den Zahlungsdienstleister erstattet.'],
    en: ['Refund issued: {tutar}', 'The amount of your order {siparis} has been refunded via the payment provider.'],
    ar: ['تم الاسترداد: {tutar}', 'تمت إعادة مبلغ طلبك {siparis} عبر مزوّد الدفع.'],
    ru: ['Возврат выполнен: {tutar}', 'Сумма вашего заказа {siparis} возвращена через платёжную систему.'],
    uk: ['Повернення виконано: {tutar}', 'Суму вашого замовлення {siparis} повернено через платіжну систему.'],
    az: ['Geri ödəniş edildi: {tutar}', '{siparis} nömrəli sifarişinizin məbləği ödəniş təşkilatı vasitəsilə geri qaytarıldı.'],
  },
  mesaj_satici: {
    tr: ['{ad} size mesaj gönderdi', '"{ilan}" ilanınız hakkında yeni mesajınız var. Lütfen yanıtlayın.'],
    de: ['{ad} hat dir geschrieben', 'Neue Nachricht zu deiner Anzeige „{ilan}“. Bitte antworte.'],
    en: ['{ad} sent you a message', 'New message about your listing “{ilan}”. Please reply.'],
    ar: ['أرسل لك {ad} رسالة', 'لديك رسالة جديدة بخصوص إعلانك "{ilan}". يرجى الرد.'],
    ru: ['{ad} написал(а) вам', 'Новое сообщение по вашему объявлению «{ilan}». Пожалуйста, ответьте.'],
    uk: ['{ad} написав(-ла) вам', 'Нове повідомлення щодо вашого оголошення «{ilan}». Будь ласка, дайте відповідь.'],
    az: ['{ad} sizə mesaj göndərdi', '"{ilan}" elanınızla bağlı yeni mesajınız var. Zəhmət olmasa cavab verin.'],
  },
  mesaj_alici: {
    tr: ['{ad} size mesaj gönderdi', '"{ilan}" ilanı hakkında yeni mesajınız var.'],
    de: ['{ad} hat dir geschrieben', 'Neue Nachricht zur Anzeige „{ilan}“.'],
    en: ['{ad} sent you a message', 'New message about the listing “{ilan}”.'],
    ar: ['أرسل لك {ad} رسالة', 'لديك رسالة جديدة بخصوص الإعلان "{ilan}".'],
    ru: ['{ad} написал(а) вам', 'Новое сообщение по объявлению «{ilan}».'],
    uk: ['{ad} написав(-ла) вам', 'Нове повідомлення щодо оголошення «{ilan}».'],
    az: ['{ad} sizə mesaj göndərdi', '"{ilan}" elanı ilə bağlı yeni mesajınız var.'],
  },
  teklif_yeni: {
    tr: ['Yeni teklif: {fiyat}', '{ad}, "{ilan}" ilanınıza teklif verdi.'],
    de: ['Neues Angebot: {fiyat}', '{ad} hat ein Angebot für deine Anzeige „{ilan}“ gemacht.'],
    en: ['New offer: {fiyat}', '{ad} made an offer on your listing “{ilan}”.'],
    ar: ['عرض جديد: {fiyat}', 'قدّم {ad} عرضًا على إعلانك "{ilan}".'],
    ru: ['Новое предложение: {fiyat}', '{ad} сделал(а) предложение по вашему объявлению «{ilan}».'],
    uk: ['Нова пропозиція: {fiyat}', '{ad} зробив(-ла) пропозицію щодо вашого оголошення «{ilan}».'],
    az: ['Yeni təklif: {fiyat}', '{ad} "{ilan}" elanınıza təklif verdi.'],
  },
  // 24.12.2026: Firmenpakete, Anzeigen gleichzeitig (lib/firmaPaket.js)
  firma_paket_duyuru: {
    tr: ['Kurumsal hesaplarda ilan sınırı değişiyor', '{tarih} tarihinden itibaren paketsiz aynı anda {n} ilan ücretsiz yayında olabilir. Daha fazlası için bir paket seçebilirsin. Hiçbir ilanın silinmez.'],
    de: ['Die Anzeigengrenze für Firmenkonten ändert sich', 'Ab dem {tarih} können ohne Paket {n} Anzeigen gleichzeitig kostenlos online sein. Für mehr kannst du ein Paket wählen. Keine Anzeige wird gelöscht.'],
    en: ['The listing limit for business accounts is changing', 'From {tarih}, {n} listings can be online at the same time for free without a package. For more, you can choose a package. None of your listings will be deleted.'],
    ar: ['يتغير حد الإعلانات لحسابات الشركات', 'ابتداءً من {tarih} يمكن نشر {n} إعلانًا مجانًا في الوقت نفسه بدون باقة. للمزيد يمكنك اختيار باقة. لن يُحذف أي إعلان.'],
    ru: ['Меняется лимит объявлений для бизнес-аккаунтов', 'С {tarih} без пакета одновременно бесплатно могут быть опубликованы объявления: {n}. Если нужно больше, выберите пакет. Объявления не удаляются.'],
    uk: ['Змінюється ліміт оголошень для бізнес-акаунтів', 'З {tarih} без пакета одночасно безкоштовно можуть бути опубліковані оголошення: {n}. Якщо потрібно більше, оберіть пакет. Оголошення не видаляються.'],
    az: ['Korporativ hesablarda elan limiti dəyişir', '{tarih} tarixindən paketsiz eyni anda {n} elan pulsuz yayımda ola bilər. Daha çoxu üçün paket seçə bilərsən. Heç bir elanın silinmir.'],
  },
  firma_paket_bitiyor: {
    tr: ['Paketin {tarih} tarihinde bitiyor', 'Yayında {n} ilanın var; paketsiz sınır {max}. Paket bittikten sonra {gun} gün içinde yeni paket almazsan en eski ilanların duraklatılır, silinmez.'],
    de: ['Dein Paket endet am {tarih}', 'Du hast {n} Anzeigen online; ohne Paket sind es höchstens {max}. Wählst du nach Paketende nicht innerhalb von {gun} Tagen ein neues Paket, pausieren deine ältesten Anzeigen. Gelöscht wird nichts.'],
    en: ['Your package ends on {tarih}', 'You have {n} listings online; the limit without a package is {max}. If you do not choose a new package within {gun} days after it ends, your oldest listings are paused, not deleted.'],
    ar: ['تنتهي باقتك في {tarih}', 'لديك {n} إعلانًا منشورًا، والحد بدون باقة هو {max}. إذا لم تختر باقة جديدة خلال {gun} يومًا بعد انتهائها، تُوقَف أقدم إعلاناتك مؤقتًا ولا تُحذف.'],
    ru: ['Ваш пакет заканчивается {tarih}', 'Опубликовано объявлений: {n}; лимит без пакета: {max}. Если после окончания пакета в течение {gun} дн. не выбрать новый, самые старые объявления будут приостановлены, но не удалены.'],
    uk: ['Ваш пакет закінчується {tarih}', 'Опубліковано оголошень: {n}; ліміт без пакета: {max}. Якщо після закінчення пакета протягом {gun} дн. не обрати новий, найстаріші оголошення буде призупинено, але не видалено.'],
    az: ['Paketin {tarih} tarixində bitir', 'Yayımda {n} elanın var; paketsiz limit {max}. Paket bitdikdən sonra {gun} gün ərzində yeni paket almasan, ən köhnə elanların dayandırılır, silinmir.'],
  },
  firma_aktion_bitiyor: {
    tr: ['Ücretsiz dönemin {tarih} tarihinde bitiyor', 'Yayında {n} ilanın var; sonraki sınır {max}. Dönem bittikten sonra {gun} gün içinde paket almazsan en eski ilanların duraklatılır, silinmez.'],
    de: ['Dein kostenloser Zeitraum endet am {tarih}', 'Du hast {n} Anzeigen online; danach liegt die Grenze bei {max}. Wählst du nach dem Ende nicht innerhalb von {gun} Tagen ein Paket, pausieren deine ältesten Anzeigen. Gelöscht wird nichts.'],
    en: ['Your free period ends on {tarih}', 'You have {n} listings online; the limit after that is {max}. If you do not choose a package within {gun} days after the period ends, your oldest listings are paused, not deleted.'],
    ar: ['تنتهي فترتك المجانية في {tarih}', 'لديك {n} إعلانًا منشورًا، والحد بعد ذلك هو {max}. إذا لم تختر باقة خلال {gun} يومًا بعد انتهاء الفترة، تُوقَف أقدم إعلاناتك مؤقتًا ولا تُحذف.'],
    ru: ['Ваш бесплатный период заканчивается {tarih}', 'Опубликовано объявлений: {n}; лимит после этого: {max}. Если после окончания периода в течение {gun} дн. не выбрать пакет, самые старые объявления будут приостановлены, но не удалены.'],
    uk: ['Ваш безкоштовний період закінчується {tarih}', 'Опубліковано оголошень: {n}; ліміт після цього: {max}. Якщо після закінчення періоду протягом {gun} дн. не обрати пакет, найстаріші оголошення буде призупинено, але не видалено.'],
    az: ['Pulsuz dövrün {tarih} tarixində bitir', 'Yayımda {n} elanın var; sonrakı limit {max}. Dövr bitdikdən sonra {gun} gün ərzində paket almasan, ən köhnə elanların dayandırılır, silinmir.'],
  },
  firma_paket_asim: {
    tr: ['İlan sınırını aştın: {n} / {max}', '{tarih} tarihine kadar yeni paket almazsan en eski {fark} ilanın duraklatılır. Hiçbiri silinmez.'],
    de: ['Du bist über der Anzeigengrenze: {n} / {max}', 'Wählst du bis zum {tarih} kein neues Paket, pausieren deine ältesten {fark} Anzeigen. Keine wird gelöscht.'],
    en: ['You are over the listing limit: {n} / {max}', 'If you do not choose a new package by {tarih}, your {fark} oldest listings will be paused. None will be deleted.'],
    ar: ['تجاوزت حد الإعلانات: {n} / {max}', 'إذا لم تختر باقة جديدة حتى {tarih}، يُوقَف أقدم {fark} من إعلاناتك مؤقتًا. لن يُحذف أي منها.'],
    ru: ['Превышен лимит объявлений: {n} / {max}', 'Если до {tarih} не выбрать новый пакет, самые старые объявления ({fark}) будут приостановлены. Они не удаляются.'],
    uk: ['Перевищено ліміт оголошень: {n} / {max}', 'Якщо до {tarih} не обрати новий пакет, найстаріші оголошення ({fark}) буде призупинено. Вони не видаляються.'],
    az: ['Elan limitini aşdın: {n} / {max}', '{tarih} tarixinədək yeni paket almasan, ən köhnə {fark} elanın dayandırılır. Heç biri silinmir.'],
  },
  firma_paket_durak: {
    tr: ['{n} ilanın duraklatıldı', 'Sınırın aynı anda {max} ilan. İlanların silinmedi; daha büyük bir paket alınca hemen yayına döner.'],
    de: ['{n} Anzeigen pausiert', 'Deine Grenze liegt bei {max} Anzeigen gleichzeitig. Es wurde nichts gelöscht; mit einem größeren Paket sind sie sofort wieder online.'],
    en: ['{n} listings paused', 'Your limit is {max} listings at the same time. Nothing was deleted; with a larger package they are back online right away.'],
    ar: ['تم إيقاف {n} من إعلاناتك مؤقتًا', 'حدك هو {max} إعلانًا في الوقت نفسه. لم يُحذف شيء، وتعود الإعلانات فورًا عند اختيار باقة أكبر.'],
    ru: ['Приостановлено объявлений: {n}', 'Ваш лимит одновременно: {max}. Ничего не удалено; с большим пакетом объявления сразу вернутся.'],
    uk: ['Призупинено оголошень: {n}', 'Ваш ліміт одночасно: {max}. Нічого не видалено; з більшим пакетом оголошення одразу повернуться.'],
    az: ['{n} elanın dayandırıldı', 'Limitin eyni anda {max} elandır. Elanların silinmədi; daha böyük paket alanda dərhal yayıma qayıdır.'],
  },
  firma_paket_geri: {
    tr: ['{n} ilanın yeniden yayında', 'Paketinle duraklatılan ilanların yayına döndü.'],
    de: ['{n} Anzeigen wieder online', 'Mit deinem Paket sind die pausierten Anzeigen wieder online.'],
    en: ['{n} listings back online', 'With your package, the paused listings are online again.'],
    ar: ['عاد {n} من إعلاناتك إلى النشر', 'بفضل باقتك عادت الإعلانات الموقوفة إلى النشر.'],
    ru: ['Снова опубликовано объявлений: {n}', 'Благодаря пакету приостановленные объявления снова опубликованы.'],
    uk: ['Знову опубліковано оголошень: {n}', 'Завдяки пакету призупинені оголошення знову опубліковано.'],
    az: ['{n} elanın yenidən yayımda', 'Paketinlə dayandırılmış elanların yayıma qayıtdı.'],
  },
  // Sitzung 21: Süper İlan (nur Sichtbarkeit, kein Verkaufsversprechen)
  super_yarin: {
    tr: ['Süper İlan süren yarın bitiyor', '"{ilan}" ilanının Süper İlan süresi yarın sona eriyor. İstersen uzatabilirsin.'],
    de: ['Dein Süper İlan endet morgen', 'Die Süper-İlan-Laufzeit deiner Anzeige „{ilan}“ endet morgen. Du kannst sie verlängern.'],
    en: ['Your Süper İlan ends tomorrow', 'The Süper İlan period of your listing “{ilan}” ends tomorrow. You can extend it.'],
    ar: ['ينتهي Süper İlan غدًا', 'تنتهي مدة Süper İlan لإعلانك "{ilan}" غدًا. يمكنك تمديدها.'],
    ru: ['Süper İlan заканчивается завтра', 'Срок Süper İlan для вашего объявления «{ilan}» заканчивается завтра. Его можно продлить.'],
    uk: ['Süper İlan закінчується завтра', 'Термін Süper İlan для вашого оголошення «{ilan}» закінчується завтра. Його можна продовжити.'],
    az: ['Süper İlan sabah bitir', '"{ilan}" elanınızın Süper İlan müddəti sabah bitir. Uzada bilərsiniz.'],
  },
  super_bitti: {
    tr: ['Süper İlan süren bitti', '"{ilan}" ilanının Süper İlan süresi sona erdi. İlanın normal şekilde yayında kalmaya devam ediyor.'],
    de: ['Dein Süper İlan ist abgelaufen', 'Die Süper-İlan-Laufzeit deiner Anzeige „{ilan}“ ist beendet. Die Anzeige bleibt normal online.'],
    en: ['Your Süper İlan has ended', 'The Süper İlan period of your listing “{ilan}” has ended. The listing stays online as usual.'],
    ar: ['انتهى Süper İlan', 'انتهت مدة Süper İlan لإعلانك "{ilan}". يبقى الإعلان منشورًا كالمعتاد.'],
    ru: ['Süper İlan завершён', 'Срок Süper İlan для вашего объявления «{ilan}» истёк. Объявление остаётся опубликованным как обычно.'],
    uk: ['Süper İlan завершено', 'Термін Süper İlan для вашого оголошення «{ilan}» закінчився. Оголошення залишається опублікованим як зазвичай.'],
    az: ['Süper İlan bitdi', '"{ilan}" elanınızın Süper İlan müddəti bitdi. Elan adi qaydada yayımda qalır.'],
  },
  // Fix 3 (Punkt 12): Süper durch İade/Storno beendet bzw. gekürzt (statt Ablauf-Meldung)
  super_iptal: {
    tr: ['Süper İlan iptal edildi', '"{ilan}" ilanının Süper İlan’ı {siparis} numaralı siparişin iadesi nedeniyle sona erdi. Ücret iadesi: {tutar}.'],
    de: ['Süper İlan storniert', 'Der Süper İlan deiner Anzeige „{ilan}“ wurde wegen der Erstattung der Bestellung {siparis} beendet. Erstattung: {tutar}.'],
    en: ['Süper İlan cancelled', 'The Süper İlan of your listing “{ilan}” ended because order {siparis} was refunded. Refund: {tutar}.'],
    ar: ['تم إلغاء Süper İlan', 'انتهى Süper İlan لإعلانك "{ilan}" بسبب استرداد الطلب {siparis}. المبلغ المسترد: {tutar}.'],
    ru: ['Süper İlan отменён', 'Süper İlan для вашего объявления «{ilan}» завершён из-за возврата заказа {siparis}. Возврат: {tutar}.'],
    uk: ['Süper İlan скасовано', 'Süper İlan для вашого оголошення «{ilan}» завершено через повернення замовлення {siparis}. Повернення: {tutar}.'],
    az: ['Süper İlan ləğv edildi', '"{ilan}" elanınızın Süper İlan-ı {siparis} nömrəli sifarişin geri qaytarılması səbəbilə bitdi. Geri ödəniş: {tutar}.'],
  },
  super_kisaldi: {
    tr: ['Süper İlan süren kısaldı', '"{ilan}" ilanının Süper İlan süresi {siparis} numaralı siparişin iadesi nedeniyle kısaldı. Ücret iadesi: {tutar}.'],
    de: ['Süper-İlan-Laufzeit verkürzt', 'Die Süper-İlan-Laufzeit deiner Anzeige „{ilan}“ wurde wegen der Erstattung der Bestellung {siparis} verkürzt. Erstattung: {tutar}.'],
    en: ['Süper İlan period shortened', 'The Süper İlan period of your listing “{ilan}” was shortened because order {siparis} was refunded. Refund: {tutar}.'],
    ar: ['تم تقصير مدة Süper İlan', 'تم تقصير مدة Süper İlan لإعلانك "{ilan}" بسبب استرداد الطلب {siparis}. المبلغ المسترد: {tutar}.'],
    ru: ['Срок Süper İlan сокращён', 'Срок Süper İlan для вашего объявления «{ilan}» сокращён из-за возврата заказа {siparis}. Возврат: {tutar}.'],
    uk: ['Термін Süper İlan скорочено', 'Термін Süper İlan для вашого оголошення «{ilan}» скорочено через повернення замовлення {siparis}. Повернення: {tutar}.'],
    az: ['Süper İlan müddəti qısaldı', '"{ilan}" elanınızın Süper İlan müddəti {siparis} nömrəli sifarişin geri qaytarılması səbəbilə qısaldı. Geri ödəniş: {tutar}.'],
  },
  deneme: {
    tr: ['Kap Beni deneme bildirimi', 'Bu bildirimi görüyor ve duyuyorsanız her şey hazır.'],
    de: ['Kap Beni Testbenachrichtigung', 'Wenn du diese Benachrichtigung siehst und hörst, ist alles bereit.'],
    en: ['Kap Beni test notification', 'If you can see and hear this notification, everything is ready.'],
    ar: ['إشعار تجريبي من Kap Beni', 'إذا كنت ترى هذا الإشعار وتسمعه فكل شيء جاهز.'],
    ru: ['Тестовое уведомление Kap Beni', 'Если вы видите и слышите это уведомление, всё готово.'],
    uk: ['Тестове сповіщення Kap Beni', 'Якщо ви бачите й чуєте це сповіщення, усе готово.'],
    az: ['Kap Beni sınaq bildirişi', 'Bu bildirişi görürsünüzsə və eşidirsinizsə, hər şey hazırdır.'],
  },
};

// Fix 6 (09.12.2026): „Favorine benzer Süper İlan“ – Titel in der Empfängersprache, Text = Anzeigentitel
// (Nutzerinhalt, nie übersetzt), Preis (Betragsformatierer tlNachSprache) und Stadt (aus der DB, unverändert).
// Vier Varianten je nachdem, ob Preis und Stadt vorhanden sind (_f = mit Preis, _s = mit Stadt).
const BENZER_BASLIK = {
  tr: 'Favorine benzer Süper İlan', de: 'Süper İlan ähnlich wie dein Favorit', en: 'Süper İlan similar to your favourite',
  ar: 'Süper İlan مشابه لمفضلتك', ru: 'Süper İlan, похожее на ваше избранное', uk: 'Süper İlan, схоже на ваше обране',
  az: 'Seçilmişinizə bənzər Süper İlan',
};
const BENZER_TIRNAK = { tr: ['"', '"'], de: ['„', '“'], en: ['“', '”'], ar: ['"', '"'], ru: ['«', '»'], uk: ['«', '»'], az: ['"', '"'] };
// Fix 8b (K9.3): Anlass Suchverlauf → eigener Titel „Aramana benzer Süper İlan“ (Varianten benzer_super_a…)
const BENZER_ARAMA_BASLIK = {
  tr: 'Aramana benzer Süper İlan', de: 'Super-Anzeige passend zu deiner Suche', en: 'Super listing matching your search',
  ar: 'إعلان مميز مشابه لبحثك', ru: 'Супер-объявление по вашему поиску', uk: 'Супер-оголошення за вашим пошуком',
  az: 'Axtarışınıza bənzər Super Elan',
};
for (const [vor, BAS] of [['', BENZER_BASLIK], ['_a', BENZER_ARAMA_BASLIK]]) {
  for (const ek of ['', '_f', '_s', '_f_s']) {
    M['benzer_super' + vor + ek] = Object.fromEntries(Object.keys(BAS).map((d) => [d, [BAS[d],
      BENZER_TIRNAK[d][0] + '{ilan}' + BENZER_TIRNAK[d][1] + (ek.includes('_f') ? ' · {fiyat}' : '') + (ek.includes('_s') ? ' · {sehir}' : '')]]));
  }
}

const DILLER = new Set(['tr', 'de', 'en', 'ar', 'ru', 'uk', 'az']);
const dilNorm = (d) => { const k = String(d || '').toLowerCase().split(/[-_]/)[0]; return DILLER.has(k) ? k : 'tr'; };
const doldur = (s, p) => { let t = s; for (const k of Object.keys(p || {})) t = t.split('{' + k + '}').join(String(p[k] ?? '')); return t; };

/** Liefert { baslik, icerik } in der Gerätesprache oder null (unbekannte Vorlage). */
// Fix 3 (Punkt 9): Beträge („40,80 TL“, „1.500 TL“) nach Gerätesprache formatieren, Zeichen „₺“.
// Mit Kuruş immer 2 Nachkommastellen, ohne ganze Zahl (wie lib/bildirimMetin.ts in der SPA).
const YEREL = { tr: 'tr-TR', de: 'de-DE', en: 'en-GB', ar: 'ar', ru: 'ru-RU', uk: 'uk-UA', az: 'az-Latn-AZ' };
const TL_RE = /(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?\s?(?:TL|₺)(?![\p{L}\d])/gu;
function tlNachSprache(text, dil) {
  return String(text).replace(TL_RE, (g, ganz, kurus) => {
    const n = Number(ganz.replace(/\./g, '') + (kurus ? '.' + kurus : ''));
    if (!Number.isFinite(n)) return g;
    const st = kurus ? 2 : 0;
    // Fix 4: Betrag und ₺ mit geschütztem Leerzeichen (bricht nie um), in AR zusätzlich als LTR isoliert
    try { return ltrIsole(new Intl.NumberFormat(YEREL[dilNorm(dil)] || 'tr-TR', { minimumFractionDigits: st, maximumFractionDigits: st }).format(n) + '\u00a0₺', dil); } catch { return g; }
  });
}

// Fix 4 (AR/RTL): lateinische Kennungen (KB-000406, İlan No, Datum, Beträge) in RTL-Texten isolieren (LRI … PDI),
// sonst dreht der Bidi-Algorithmus „KB-000406“ zu „000406-KB“. Gleiche Regel wie Kapbeni_Prod lib/bidi.ts.
const LRI = '\u2066', PDI = '\u2069';
const ltrIsole = (s, dil) => (dilNorm(dil) === 'ar' && s && !String(s).startsWith(LRI) ? LRI + s + PDI : s);
// Token aus Buchstaben/Ziffern, verbunden durch - . / : , (z. B. KB-000406, 09.12.2026, 28.56), optional mit „ ₺“; nur mit Ziffer
const KENNUNG_RE = /#?[0-9A-Za-zÇĞİÖŞÜçğıöşü]+(?:[./:,\-][0-9A-Za-zÇĞİÖŞÜçğıöşü]+)*(?:[ \u00a0]?₺)?/g;
function kennungenIsolieren(text, dil) {
  if (dilNorm(dil) !== 'ar' || !text) return text;
  // schon isolierte Abschnitte unverändert lassen
  return String(text).split(/(\u2066[^\u2069]*\u2069)/).map((teil) => (teil.startsWith(LRI) ? teil
    : teil.replace(KENNUNG_RE, (m) => (/\d/.test(m) ? LRI + m.replace(' ₺', '\u00a0₺') + PDI : m)))).join('');
}

function metin(anahtar, p, dil) {
  const v = M[anahtar]; if (!v) return null;
  const [b, i] = v[dilNorm(dil)] || v.tr;
  const q = {};
  for (const [k, w] of Object.entries(p || {})) {
    q[k] = ['tutar', 'fiyat', 'karsi'].includes(k) && typeof w === 'string' ? tlNachSprache(w, dil)
      : k === 'siparis' && typeof w === 'string' ? ltrIsole(w, dil)
      // Nachtrag Handy-Test: Titel/Name in AR als eigene Einheit (FSI … PDI), Anführungszeichen bleiben außen
      : ['ilan', 'ad', 'sehir'].includes(k) && typeof w === 'string' && dilNorm(dil) === 'ar' && w ? '\u2068' + w + PDI : w;
  }
  return { baslik: doldur(b, q), icerik: doldur(i, q) };
}

module.exports = { metin, dilNorm, DILLER, tlNachSprache, ltrIsole, kennungenIsolieren };
