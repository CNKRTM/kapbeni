// Übersetzungen Fix 23 (13.12.2026: ehrliches Abzeichen für geprüfte Kurumsal-Verkäufer) – Ukrainisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Quellen: components/kb/GuvenRozeti.tsx, components/HizliIlanModal.tsx.
const s: Record<string, string> = {
  "Kimliği doğrulanmış kurumsal satıcı": "Корпоративний продавець із підтвердженою особою",
  "Yetkili kişinin kimlik kartı çipi Kap Beni uygulamasıyla okundu ve yüzü eşleşti. Zorunlu ticari bilgiler eksiksiz girildi; vergi numarası yalnızca kontrol hanesiyle denetlenir, resmî kayıtlarla eşleştirilmez. Kap Beni alım-satımın tarafı değildir.": "Чип посвідчення особи уповноваженої особи було зчитано застосунком Kap Beni, і обличчя збіглося. Обов'язкові дані підприємства заповнено повністю; податковий номер перевіряється лише за контрольною цифрою і не звіряється з офіційними реєстрами. Kap Beni не є стороною угоди.",
  "açıklamaya yazılmaz. Bu tür bilgiler otomatik olarak işaretlenir; iletişim Kap Beni mesajlarıyla olur.": "не вказуються в описі. Такі дані автоматично позначаються; зв'язок відбувається через повідомлення Kap Beni.",
}
export default s
