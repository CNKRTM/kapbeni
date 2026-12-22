// Übersetzungen Fix 24 (13.12.2026: Cayma hakkı / İade talebi für Pakete) – Arabisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Quellen: components/CaymaOnay.tsx, components/IadeTalepSheet.tsx,
// pages/Dashboard.tsx, components/SuperKasse.tsx, Servermeldungen api/src/lib/caymaHakki.js und routes/odeme.js.
const s: Record<string, string> = {
  "Hizmetin hemen başlamasını onaylıyorum; başladıktan sonra cayma hakkımın olmadığını biliyorum.": "أوافق على بدء الخدمة فورًا؛ وأعلم أنه لا يحق لي العدول بعد بدئها.",
  "İade ve Cayma Koşulları": "شروط الاسترداد والعدول",
  "Satın alma için hizmetin hemen başlamasını onaylamalısın.": "للشراء يجب أن توافق على بدء الخدمة فورًا.",
  "İade talep et": "طلب استرداد",
  "İade talebin alındı": "تم استلام طلب الاسترداد",
  "Talebin işleme alınır. Durumu Siparişlerim bölümünde görebilirsin; onaylanırsa {tutar} ödemede kullandığın karta iade edilir.": "تتم معالجة طلبك. يمكنك متابعة حالته في قسم طلباتي؛ وإذا تمت الموافقة عليه فسيُعاد مبلغ {tutar} إلى البطاقة التي دفعت بها.",
  "Bu paket henüz başlamadığı için ödediğin tutarın tamamı iade edilir. Kesinti yapılmaz.": "بما أن هذه الباقة لم تبدأ بعد، يُعاد المبلغ الذي دفعته كاملًا. لا يُخصم أي شيء.",
  "İade yapıldığında paket hakların kullanım dışı kalır.": "عند إتمام الاسترداد تُلغى أرصدة الباقة.",
  "Bu sipariş için iade talep ediyorum.": "أطلب استرداد مبلغ هذا الطلب.",
  "İade talebi gönderilemedi": "تعذّر إرسال طلب الاسترداد",
  "Talebi gönder": "إرسال الطلب",
  "İade talebi alındı": "تم استلام طلب الاسترداد",
  "İade talebi onaylandı": "تمت الموافقة على طلب الاسترداد",
  "İade talebi reddedildi": "تم رفض طلب الاسترداد",
  "İade talebi için onay gerekli": "يلزم التأكيد لطلب الاسترداد",
  "Bu sipariş için zaten bir iade talebin var.": "لديك بالفعل طلب استرداد لهذا الطلب.",
  "Bu sipariş zaten iade edildi veya iade işlemi sürüyor.": "تم استرداد هذا الطلب بالفعل أو أن الاسترداد قيد التنفيذ.",
  "Yalnız ödenmiş siparişler için iade talep edilebilir.": "لا يمكن طلب الاسترداد إلا للطلبات المدفوعة.",
  "Bu sipariş için iade edilecek tutar yok.": "لا يوجد مبلغ للاسترداد في هذا الطلب.",
  "İade talebi süresi (14 gün) doldu.": "انتهت مهلة طلب الاسترداد (14 يومًا).",
  "Hizmet başladığı için bu sipariş iade edilemez.": "لا يمكن استرداد هذا الطلب لأن الخدمة قد بدأت.",
  "İade talep edilemiyor": "لا يمكن طلب الاسترداد",
}
export default s
