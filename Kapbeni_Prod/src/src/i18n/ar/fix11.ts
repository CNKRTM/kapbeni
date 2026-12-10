// Übersetzungen Fix-Paket 11 (10.12.2026: N1 Kimlik im İşletme-Fenster, N3 Sicil Pflicht, N12 Firmenadresse, N13 Kabul-Rückfrage, G6) – Arabisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Zwei Einträge sind Servermeldungen (api/src/routes/auth.js, kurumsal-kayit).
const s: Record<string, string> = {
  "Esnaf sicil numarasını gir.": "أدخل رقم سجل الحرفيين.",
  "Ticaret sicil numarasını gir.": "أدخل رقم السجل التجاري.",
  "Kayıtlı olduğun odayı gir.": "أدخل الغرفة المسجّل فيها.",
  "MERSİS, KEP": "MERSİS، KEP",
  "Ticaret / esnaf sicil no zorunludur.": "رقم السجل التجاري / سجل الحرفيين مطلوب.",
  "Kayıtlı olduğu oda zorunludur.": "الغرفة المسجّل فيها مطلوبة.",
  "Zorunlu ticari bilgiler tamamlanıp yetkili kişinin kimliği doğrulandığında profilinde “Kayıtlı satıcı” rozeti görünür. Bilgiler yalnızca biçim olarak kontrol edilir.": "عند استكمال جميع البيانات التجارية الإلزامية والتحقق من هوية الشخص المفوَّض، تظهر شارة «بائع مسجّل» في ملفك. يتم التحقق من صيغة البيانات فقط.",
  "Önce kimliğini doğrula": "تحقّق من هويتك أولاً",
  "Belge ve logo yüklemek için yetkili kişinin kimlik doğrulaması gereklidir. Adres ve sicil bilgilerini şimdiden kaydedebilirsin.": "يتطلب رفع المستندات والشعار التحقق من هوية الشخص المفوَّض. يمكنك حفظ العنوان وبيانات السجل من الآن.",
  "Kimlik doğrulamasından sonra yükleyebilirsin.": "يمكنك الرفع بعد التحقق من الهوية.",
  "Bilgileri kaydet": "حفظ البيانات",
  "Profil Ayarları’ndaki işletme adresin; orada değiştirebilirsin.": "عنوان نشاطك التجاري من إعدادات الملف الشخصي؛ يمكنك تغييره هناك.",
  "Teklifi kabul et": "قبول العرض",
  "{fiyat} tutarındaki teklifi kabul ediyorsun. Karşı tarafa bildirim gider.": "أنت تقبل العرض بمبلغ {fiyat}. سيتم إشعار الطرف الآخر.",
  "Mağazamı gör": "عرض متجري",
  "Profilimi gör": "عرض ملفي",
}
export default s
