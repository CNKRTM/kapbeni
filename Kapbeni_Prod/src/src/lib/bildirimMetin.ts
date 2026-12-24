// ════════════════════════════════════════════════════════════════════════════
//  Benachrichtigungen in der Sprache der Oberfläche (Fix-Paket 2, 09.12.2026, Punkt 5)
//
//  Das Backend speichert Titel/Text der Bildirimler türkisch (auch alle Altbestände). Statt einer
//  Migration erkennt diese Datei die festen Vorlagen wieder und übersetzt sie beim Anzeigen über
//  t(vorlage, werte) – neue und alte Meldungen gleich. Werte (Name, İlan-Titel, Preis) bleiben
//  original; nur die festen Platzhalterwörter des Backends (z. B. „Bir kullanıcı“) werden übersetzt.
//  Freitexte (Chat-Nachricht, Admin-Text) passen auf keine Vorlage und bleiben unverändert.
//  Neue Backend-Texte: Vorlage hier UND in i18n/<dil>/bildirim.ts ergänzen (Test api/tests/bildirim_metin.test.js).
// ════════════════════════════════════════════════════════════════════════════
import { t, aktifDil, yerel, rtl } from './dil'
import { mitWaehrung, ltrIsole, kennungenIsolieren, anfuehrungNormal, wertIsole } from './bidi'

export const VORLAGEN: string[] = [
  "Yayınlanan veya güncellenen: {ok}. Tamamlanamayan: {nok}.",
  // Firmenpakete (api/src/lib/firmaPaket.js)
  "Kurumsal hesaplarda ilan sınırı değişiyor",
  "{tarih} tarihinden itibaren paketsiz aynı anda {n} ilan ücretsiz yayında olabilir. Daha fazlası için bir paket seçebilirsin. Hiçbir ilanın silinmez.",
  "Ücretsiz dönemin {tarih} tarihinde bitiyor",
  "Yayında {n} ilanın var; sonraki sınır {max}. Dönem bittikten sonra {gun} gün içinde paket almazsan en eski ilanların duraklatılır, silinmez.",
  "Paketin {tarih} tarihinde bitiyor",
  "Yayında {n} ilanın var; paketsiz sınır {max}. Paket bittikten sonra {gun} gün içinde yeni paket almazsan en eski ilanların duraklatılır, silinmez.",
  "İlan sınırını aştın: {n} / {max}",
  "{tarih} tarihine kadar yeni paket almazsan en eski {fark} ilanın duraklatılır. Hiçbiri silinmez.",
  "{n} ilanın duraklatıldı",
  "Sınırın aynı anda {max} ilan. İlanların silinmedi; daha büyük bir paket alınca hemen yayına döner.",
  "{n} ilanın yeniden yayında",
  "Paketinle duraklatılan ilanların yayına döndü.",
  "{kim} size mesaj gönderdi",
  "{ilan}: Yeni mesaj (dikkat: şüpheli içerik)",
  "{kim}, kargonuzu {firma} ile gönderdi",
  "Takip numarası: {no}. Gönderi takibini {firma} yapar; Kap Beni gönderi takibi yapmaz.",
  "Takip numarası: {no}",
  "{kim} banka bilgilerini paylaştı",
  "\"{ilan}\": Ödemeyi kendi bankandan yaparsın. Kap Beni bu ödemeye aracılık etmez.",
  "Alıcı ürünü aldığını bildirdi",
  "\"{ilan}\": Onaylarsan iki taraf da birbirini değerlendirebilir.",
  "Satıcı satışı onaylamadı",
  "Satış onaylandı",
  "\"{ilan}\": Satıcıyı değerlendirebilirsin.",
  "Yeni teklif: {fiyat}",
  "{kim}, \"{ilan}\" ilanınıza teklif verdi.",
  "Karşı teklifin kabul edildi: {fiyat}",
  "Karşı teklifin reddedildi",
  "{kim}, \"{ilan}\" için {fiyat} karşı teklifini kabul etti. Teslimatı mesajlaşarak ayarlayın.",
  "{kim}, \"{ilan}\" için {fiyat} karşı teklifini kabul etmedi. Yeni bir teklif gelebilir.",
  "Karşı teklif: {fiyat}",
  "Satıcı \"{ilan}\" için {fiyat} teklifine {karsi} karşı teklif verdi. Kabul edebilir veya yeni teklif verebilirsin.",
  "Teklifiniz kabul edildi: {fiyat}",
  "Teklifiniz reddedildi",
  "\"{ilan}\" için teklifiniz kabul edildi. Teslimatı satıcıyla mesajlaşarak ayarlayın.",
  "\"{ilan}\" için {fiyat} teklifiniz reddedildi. Daha yüksek yeni bir teklif verebilirsiniz.",
  "Değerlendirmeler yayında",
  "Alışveriş ortağın seni değerlendirdi",
  "\"{ilan}\" için iki taraf da değerlendirdi; değerlendirmeler artık görünür.",
  "\"{ilan}\" için değerlendirildin. Sen de değerlendirdiğinde veya 14 gün sonra görünür.",
  "Değerlendirmenize yanıt verildi",
  "Hakkındaki değerlendirme yayında",
  "Değerlendirmeyi panelinde görebilir ve bir kez yanıtlayabilirsin.",
  "\"{ilan}\" alışverişini değerlendir",
  "Hatırlatma: \"{ilan}\" için değerlendirmen bekleniyor",
  "Alışveriş nasıl geçti? {kim} 1–5 yıldızla değerlendirebilirsin. Değerlendirmeler iki taraf da değerlendirince veya 14 gün sonra görünür.",
  "Kayıtlı aramanda yeni ilan: {ad}",
  "Kayıtlı aramanda {n} yeni ilan: {ad}",
  "Süper İlan süren yarın bitiyor",
  "\"{ilan}\" ilanının Süper İlan süresi yarın sona eriyor. İstersen uzatabilirsin.",
  "Süper İlan süren bitti",
  "\"{ilan}\" ilanının Süper İlan süresi sona erdi. İlanın normal şekilde yayında kalmaya devam ediyor.",
  "İlanın yayında",
  "{n} ilanın yayında",
  "Kimliğin doğrulandı. \"{ilan}\" artık yayında.",
  "Kimliğin doğrulandı. Bekleyen ilanların artık yayında.",
  "Bekleyen ilanların silindi",
  "Kimliğin {gun} gün içinde doğrulanmadığı için yayınlanmamış {n} ilanın silindi. Hesabın açık kalır; yeniden ilan vermek için kimliğini Kap Beni uygulamasında doğrula.",
  "İlanların silinecek: kimliğini doğrula",
  "{n} ilanın kimlik doğrulaması bekliyor. {kalan} gün içinde kimliğini doğrulamazsan bu ilanlar silinir.",
  "İlanın kimlik doğrulaması bekliyor",
  "{n} ilanın yayına hazır. Yayınlanması için kimliğini Kap Beni uygulamasında doğrula.",
  "Bekleyen ilanların 2 gün içinde silinecek",
  "{n} ilanın kimlik doğrulaması bekliyor. 2 gün içinde kimliğini doğrulamazsan bu ilanlar silinir; hesabın kalır.",
  "Satıcıyı değerlendirebilirsin",
  "\"{ilan}\" satıldı olarak işaretlendi ve alıcı olarak seçildin.",
  "Video işlenemedi",
  "\"{ilan}\" ilanınızın videosu işlenemedi. {sebep}",
  "Hesabınız yeniden etkin",
  "Hesabınızdaki kısıtlama kaldırıldı. Kap Beni’yi yeniden kullanabilirsiniz.",
  "Hesabınız askıya alındı",
  "Kap Beni ekibinden bilgilendirme",
  "Ödemeniz alındı: {tutar}",
  "{siparis} numaralı siparişiniz onaylandı. Süper İlan artık aktif.",
  "{siparis} numaralı siparişiniz onaylandı. Süper İlan hakları hesabınıza tanımlandı.",
  "{siparis} numaralı siparişiniz onaylandı. Krediniz hesabınıza eklendi.",
  "{siparis} numaralı siparişiniz onaylandı. Paketiniz hesabınıza tanımlandı.",
  "İade yapıldı: {tutar}",
  "{siparis} numaralı siparişinizin tutarı ödeme kuruluşuna iade edildi. Kartınıza yansıma süresi bankanıza bağlıdır.",
  // Fix 3 (Punkt 12): Süper durch İade/Storno beendet bzw. gekürzt (api/src/lib/iade.js superIptalBildirimi)
  "Süper İlan iptal edildi",
  "Süper İlan süren kısaldı",
  "\"{ilan}\" ilanının Süper İlan’ı {siparis} numaralı siparişin iadesi nedeniyle sona erdi. Ücret iadesi: {tutar}. İlanın normal şekilde yayında kalmaya devam ediyor.",
  "\"{ilan}\" ilanının Süper İlan süresi {siparis} numaralı siparişin iadesi nedeniyle kısaldı. Ücret iadesi: {tutar}.",
  // Fix 6: Favorilere benzer Süper İlan (api/src/lib/benzerSuper.js metinler)
  "Favorine benzer Süper İlan",
  // Fix 8b (K9.3): Anlass Suchverlauf
  "Aramana benzer Süper İlan",
  "\"{ilan}\" · {fiyat} · {sehir}",
  "\"{ilan}\" · {fiyat}",
  "\"{ilan}\" · {sehir}",
  // Fix 29: "Ürününü sattın mı? / Ürünü aldın mı?" (api/src/lib/satildiSoru.js METIN)
  "Ürününü sattın mı?",
  "\"{ilan}\" hâlâ satışta mı? Sattıysan ilanını tek dokunuşla Satıldı olarak işaretleyebilirsin.",
  "Ürünü aldın mı?",
  "\"{ilan}\" ürününü satıcıdan aldıysan tek dokunuşla bildirebilirsin.",
  "Hatırlatma: Ürününü sattın mı?",
  "Hatırlatma: Ürünü aldın mı?",
  "\"{ilan}\" 48 saat içinde Satıldı olarak işaretlenecek. Ürün hâlâ satıştaysa \"Hâlâ satışta\" seç.",
  "İlanın Satıldı olarak işaretlendi",
  "\"{ilan}\": Alıcı ürünü aldığını bildirdi ve 48 saat içinde itiraz gelmedi.",
  // 23.12.2026: Satıldı nur noch durch den Verkäufer (die 48-Std.-Texte oben bleiben für alte Meldungen), Firmenkonto
  "\"{ilan}\" için cevabını bekliyoruz: Sattın mı, hâlâ satışta mı, yoksa alıcı vazgeçti mi? Sen cevap verene kadar ilanın yayında kalır.",
  "Satıcı satışı geri aldı",
  "\"{ilan}\": Satıcı, bu alışverişin gerçekleşmediğini bildirdi. Ürünü aldıysan Mesajlar bölümünden bildirebilirsin.",
  "Yeni ilan verme durduruldu",
  "Hesabın ticari satış yapıyor gibi görünüyor. Kurumsal hesaba geçebilir veya inceleme isteyebilirsin. Mevcut ilanların yayında kalır.",
  "Sana kurumsal hesap uygun olabilir",
  "Çok sayıda ürün satıyorsun. Kurumsal hesaba aynı hesabınla geçebilirsin; ilanların, mesajların ve değerlendirmelerin kalır.",
  "Hesabın incelendi",
  "Bireysel hesabınla ilan vermeye devam edebilirsin.",
  "Yeni ilan vermek için kurumsal hesaba geçmen gerekiyor. Mevcut ilanların yayında kalır.",
]

/** Feste Wörter, die das Backend als Wert einsetzt (übersetzbar). */
const PARAM_WOERTER = new Set<string>(["Bir kullanıcı", "Satıcı", "Alıcı", "satıcıyı", "alıcıyı", "Filtre araması"])

interface Muster { vorlage: string; re: RegExp; namen: string[] }
let muster: Muster[] | null = null

/** Vorlage → verankerter Ausdruck; {name} wird zu einer Gruppe. Exportiert für den Test. */
export function vorlageMuster(vorlage: string): Muster {
  const namen: string[] = []
  const quelle = vorlage.split(/(\{\w+\})/).map((x) => {
    const m = /^\{(\w+)\}$/.exec(x)
    if (m) { namen.push(m[1]); return '([\\s\\S]+?)' }
    return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }).join('')
  return { vorlage, re: new RegExp('^' + quelle + '$'), namen }
}

function derle(): Muster[] {
  // Längere (spezifischere) Vorlagen zuerst, damit „Takip numarası: {no}“ die lange Variante nicht schluckt
  if (!muster) muster = [...VORLAGEN].sort((a, b) => b.length - a.length).map(vorlageMuster)
  return muster
}

// Fix 3 (Punkt 9): Beträge, die das Backend türkisch einsetzt („40,80 TL“, „1.500 TL“), nach Sprache formatieren.
// Mit Kuruş → immer 2 Nachkommastellen, ohne → ganze Zahl; Zeichen einheitlich „₺“.
const TL_RE = /(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?\s?(?:TL|₺)(?![\p{L}\d])/gu
export function tlNachSprache(text: string): string {
  return text.replace(TL_RE, (_g, ganz: string, kurus?: string) => {
    const n = Number(ganz.replace(/\./g, '') + (kurus ? '.' + kurus : ''))
    if (!Number.isFinite(n)) return _g
    const st = kurus ? 2 : 0
    try { return ltrIsole(mitWaehrung(new Intl.NumberFormat(yerel(), { minimumFractionDigits: st, maximumFractionDigits: st }).format(n)), rtl()) } catch { return _g }
  })
}

/** Türkischen Bildirim-Text in die aktive Sprache bringen (ohne Treffer: unverändert). */
// Fix 4: Altbestand mit „…“ wird zuerst auf "…" gebracht (passt dann auf die neuen Vorlagen); in AR werden
// Bestellnummer, İlan No, Datum und Beträge im fertigen Text als LTR isoliert.
export function bildirimCevir(s: string | null | undefined): string {
  const text = anfuehrungNormal(String(s ?? ''))
  if (!text) return text
  if (aktifDil() === 'tr') return tlNachSprache(text)
  for (const m of derle()) {
    const r = m.re.exec(text)
    if (!r) continue
    const p: Record<string, string> = {}
    // Nachtrag Handy-Test: Werte in RTL isolieren (Titel, Name) – Anführungszeichen der Vorlage bleiben außen
    m.namen.forEach((n, i) => { const w = r[i + 1]; p[n] = PARAM_WOERTER.has(w) ? t(w) : wertIsole(tlNachSprache(w), rtl()) })
    return kennungenIsolieren(t(m.vorlage, p), rtl())
  }
  return kennungenIsolieren(tlNachSprache(text), rtl())
}
