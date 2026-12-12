// Übersetzungen Fix 20 (12.12.2026: Bereiche Araç/Emlak/Kiralama ausgeblendet) – Arabisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Server-Meldung aus api/src/routes/ilanlar.js (kod bereich_kapali)
// und Kurumsal-Text in AuthModal ohne „galeri, emlak ofisi“.
const s: Record<string, string> = {
  "Bu kategoride şu anda ilan verilemiyor.": "لا يمكن نشر إعلانات في هذه الفئة حاليًا.",
  "Mağaza, üretici: ticari ilanlar için. Firma bilgileri profilinde gösterilir.": "متجر، مُصنِّع: للإعلانات التجارية. تظهر بيانات الشركة في ملفك الشخصي.",
}
export default s
