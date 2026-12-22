// Übersetzungen Fix 24 (13.12.2026: Cayma hakkı / İade talebi für Pakete) – Russisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Quellen: components/CaymaOnay.tsx, components/IadeTalepSheet.tsx,
// pages/Dashboard.tsx, components/SuperKasse.tsx, Servermeldungen api/src/lib/caymaHakki.js und routes/odeme.js.
const s: Record<string, string> = {
  "Hizmetin hemen başlamasını onaylıyorum; başladıktan sonra cayma hakkımın olmadığını biliyorum.": "Я согласен, что услуга начнётся сразу; я знаю, что после её начала у меня нет права на отказ.",
  "İade ve Cayma Koşulları": "Условия возврата и отказа",
  "Satın alma için hizmetin hemen başlamasını onaylamalısın.": "Для покупки нужно согласиться с немедленным началом услуги.",
  "İade talep et": "Запросить возврат",
  "İade talebin alındı": "Запрос на возврат получен",
  "Talebin işleme alınır. Durumu Siparişlerim bölümünde görebilirsin; onaylanırsa {tutar} ödemede kullandığın karta iade edilir.": "Запрос обрабатывается. Статус виден в разделе «Мои заказы»; при одобрении {tutar} вернутся на карту, которой вы оплатили.",
  "Bu paket henüz başlamadığı için ödediğin tutarın tamamı iade edilir. Kesinti yapılmaz.": "Так как пакет ещё не начался, оплаченная сумма возвращается полностью. Ничего не удерживается.",
  "İade yapıldığında paket hakların kullanım dışı kalır.": "После возврата единицы пакета деактивируются.",
  "Bu sipariş için iade talep ediyorum.": "Я запрашиваю возврат по этому заказу.",
  "İade talebi gönderilemedi": "Не удалось отправить запрос на возврат",
  "Talebi gönder": "Отправить запрос",
  "İade talebi alındı": "Запрос на возврат получен",
  "İade talebi onaylandı": "Запрос на возврат одобрен",
  "İade talebi reddedildi": "Запрос на возврат отклонён",
  "İade talebi için onay gerekli": "Для запроса на возврат нужно подтверждение",
  "Bu sipariş için zaten bir iade talebin var.": "По этому заказу уже есть запрос на возврат.",
  "Bu sipariş zaten iade edildi veya iade işlemi sürüyor.": "По этому заказу уже сделан возврат или он выполняется.",
  "Yalnız ödenmiş siparişler için iade talep edilebilir.": "Возврат можно запросить только по оплаченным заказам.",
  "Bu sipariş için iade edilecek tutar yok.": "По этому заказу нет суммы для возврата.",
  "İade talebi süresi (14 gün) doldu.": "Срок для запроса на возврат (14 дней) истёк.",
  "Hizmet başladığı için bu sipariş iade edilemez.": "Этот заказ нельзя вернуть, так как услуга уже началась.",
  "İade talep edilemiyor": "Запросить возврат нельзя",
}
export default s
