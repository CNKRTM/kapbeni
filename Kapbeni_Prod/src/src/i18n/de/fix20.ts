// Übersetzungen Fix 20 (12.12.2026: Bereiche Araç/Emlak/Kiralama ausgeblendet) – Deutsch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Server-Meldung aus api/src/routes/ilanlar.js (kod bereich_kapali)
// und Kurumsal-Text in AuthModal ohne „galeri, emlak ofisi“.
const s: Record<string, string> = {
  "Bu kategoride şu anda ilan verilemiyor.": "In dieser Kategorie können derzeit keine Anzeigen aufgegeben werden.",
  "Mağaza, üretici: ticari ilanlar için. Firma bilgileri profilinde gösterilir.": "Geschäft, Hersteller: für gewerbliche Anzeigen. Die Firmendaten werden in deinem Profil angezeigt.",
}
export default s
