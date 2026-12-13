// Übersetzungen Fix 23 (13.12.2026: ehrliches Abzeichen für geprüfte Kurumsal-Verkäufer) – Russisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Quellen: components/kb/GuvenRozeti.tsx, components/HizliIlanModal.tsx.
const s: Record<string, string> = {
  "Kimliği doğrulanmış kurumsal satıcı": "Корпоративный продавец с подтверждённой личностью",
  "Yetkili kişinin kimlik kartı çipi Kap Beni uygulamasıyla okundu ve yüzü eşleşti. Zorunlu ticari bilgiler eksiksiz girildi; vergi numarası yalnızca kontrol hanesiyle denetlenir, resmî kayıtlarla eşleştirilmez. Kap Beni alım-satımın tarafı değildir.": "Чип удостоверения личности уполномоченного лица был считан приложением Kap Beni, и лицо совпало. Обязательные данные компании заполнены полностью; налоговый номер проверяется только по контрольной цифре и не сверяется с официальными реестрами. Kap Beni не является стороной сделки.",
  "açıklamaya yazılmaz. Bu tür bilgiler otomatik olarak işaretlenir; iletişim Kap Beni mesajlarıyla olur.": "не указываются в описании. Такие данные автоматически помечаются; связь идёт через сообщения Kap Beni.",
}
export default s
