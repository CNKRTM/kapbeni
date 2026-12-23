// ════════════════════════════════════════════════════════════════════════════
//  Fix 36 (Burak 22.12.2026): Anlass-Streifen ganz oben auf der Startseite – Kalender und Texte.
//  Welcher Anlass erscheint, entscheidet nur das Datum (Zeitzone Türkei, Wechsel um 00:00).
//  Anzeigezeiten: Feiertage ab dem Vortag (vor: 1) bis zum letzten Feiertag; Sevgililer, Anneler, Babalar usw.
//  und Gedenktage nur am Tag selbst; Kış im Dezember. Bei Überschneidung gewinnt die höhere stufe.
//  Würde: an den Atatürk-Tagen und am Öğretmenler Günü kein Kaufknopf (nicht „nachrüsten“).
//  Texte sind türkische Schlüssel für t() (Übersetzungen: i18n/<dil>/fix36.ts).
//  Fotos: public/anlass/<id>-l.webp, <id>-r.webp, ataturk-<id>.webp (Herkunft: BILDQUELLEN.md).
// ════════════════════════════════════════════════════════════════════════════

type MT = [number, number]
type Yil = { quelle: string; ramazan?: MT[]; ramazan2?: MT[]; seker?: MT[]; seker2?: MT[]; kurban?: MT[]; kandil: { ad: string; gun: MT }[] }

// Religiöse Tage: 2027–2035 amtliche Listen des Diyanet (vakithesaplama.diyanet.gov.tr/icerik.php?icerik=<Nr>),
// 2036 berechnet (±1 Tag) – prüfen, sobald Diyanet das Jahr veröffentlicht. Ab 2037 hier ergänzen, sonst erscheinen
// nur die festen Tage. Kandil: der Tag, an dessen Abend die Nacht beginnt.
export const TAKVIM: Record<number, Yil> = {
  2027: {quelle: 'Diyanet icerik=154', ramazan: [[2, 8], [3, 8]], seker: [[3, 9], [3, 11]], kurban: [[5, 16], [5, 19]], kandil: [{ad: 'mirac', gun: [1, 4]}, {ad: 'berat', gun: [1, 22]}, {ad: 'kadir', gun: [3, 5]}, {ad: 'mevlid', gun: [8, 13]}, {ad: 'regaib', gun: [12, 2]}, {ad: 'mirac', gun: [12, 24]}]},
  2028: {quelle: 'Diyanet icerik=185', ramazan: [[1, 28], [2, 25]], seker: [[2, 26], [2, 28]], kurban: [[5, 5], [5, 8]], kandil: [{ad: 'berat', gun: [1, 11]}, {ad: 'kadir', gun: [2, 22]}, {ad: 'mevlid', gun: [8, 2]}, {ad: 'regaib', gun: [11, 23]}, {ad: 'mirac', gun: [12, 13]}, {ad: 'berat', gun: [12, 30]}]},
  2029: {quelle: 'Diyanet icerik=186', ramazan: [[1, 16], [2, 13]], seker: [[2, 14], [2, 16]], kurban: [[4, 24], [4, 27]], kandil: [{ad: 'kadir', gun: [2, 10]}, {ad: 'mevlid', gun: [7, 23]}, {ad: 'regaib', gun: [11, 8]}, {ad: 'mirac', gun: [12, 2]}, {ad: 'berat', gun: [12, 20]}]},
  2030: {quelle: 'Diyanet icerik=187', ramazan: [[1, 5], [2, 3]], ramazan2: [[12, 26], [12, 31]], seker: [[2, 4], [2, 6]], kurban: [[4, 13], [4, 16]], kandil: [{ad: 'kadir', gun: [1, 30]}, {ad: 'mevlid', gun: [7, 12]}, {ad: 'regaib', gun: [10, 31]}, {ad: 'mirac', gun: [11, 22]}, {ad: 'berat', gun: [12, 9]}]},
  2031: {quelle: 'Diyanet icerik=188', ramazan: [[1, 1], [1, 23]], ramazan2: [[12, 15], [12, 31]], seker: [[1, 24], [1, 26]], kurban: [[4, 2], [4, 5]], kandil: [{ad: 'kadir', gun: [1, 20]}, {ad: 'mevlid', gun: [7, 1]}, {ad: 'regaib', gun: [10, 16]}, {ad: 'mirac', gun: [11, 11]}, {ad: 'berat', gun: [11, 29]}]},
  2032: {quelle: 'Diyanet icerik=189', ramazan: [[1, 1], [1, 13]], ramazan2: [[12, 4], [12, 31]], seker: [[1, 14], [1, 16]], kurban: [[3, 22], [3, 25]], kandil: [{ad: 'kadir', gun: [1, 9]}, {ad: 'mevlid', gun: [6, 19]}, {ad: 'regaib', gun: [10, 7]}, {ad: 'mirac', gun: [10, 31]}, {ad: 'berat', gun: [11, 17]}, {ad: 'kadir', gun: [12, 29]}]},
  2033: {quelle: 'Diyanet icerik=190', ramazan: [[1, 1], [1, 1]], ramazan2: [[11, 23], [12, 22]], seker: [[1, 2], [1, 4]], seker2: [[12, 23], [12, 25]], kurban: [[3, 11], [3, 14]], kandil: [{ad: 'mevlid', gun: [6, 9]}, {ad: 'regaib', gun: [9, 29]}, {ad: 'mirac', gun: [10, 20]}, {ad: 'berat', gun: [11, 6]}, {ad: 'kadir', gun: [12, 18]}]},
  2034: {quelle: 'Diyanet icerik=191', ramazan: [[11, 12], [12, 11]], seker: [[12, 12], [12, 14]], kurban: [[3, 1], [3, 4]], kandil: [{ad: 'mevlid', gun: [5, 29]}, {ad: 'regaib', gun: [9, 14]}, {ad: 'mirac', gun: [10, 9]}, {ad: 'berat', gun: [10, 26]}, {ad: 'kadir', gun: [12, 7]}]},
  2035: {quelle: 'Diyanet icerik=192', ramazan: [[11, 1], [11, 30]], seker: [[12, 1], [12, 3]], kurban: [[2, 18], [2, 21]], kandil: [{ad: 'mevlid', gun: [5, 19]}, {ad: 'regaib', gun: [9, 6]}, {ad: 'mirac', gun: [9, 28]}, {ad: 'berat', gun: [10, 16]}, {ad: 'kadir', gun: [11, 26]}]},
  2036: {quelle: 'berechnet', ramazan: [[10, 20], [11, 18]], seker: [[11, 19], [11, 21]], kurban: [[2, 7], [2, 10]], kandil: [{ad: 'mevlid', gun: [5, 7]}, {ad: 'regaib', gun: [8, 28]}, {ad: 'mirac', gun: [9, 17]}, {ad: 'berat', gun: [10, 4]}, {ad: 'kadir', gun: [11, 14]}]},
}

export interface Anlass {
  id: string; stufe: number; saison?: boolean; vor?: number; nach?: number
  /** Vortag */ t?: string; u?: string
  /** Tag selbst bzw. Saison */ t2: string; u2: string
  /** Knopf; ziel: '*' alle İlanlar, '+' İlan ver, sonst Kategorie-Slug */ cta?: string; ziel?: string
  /** Schneeflocken */ kar?: boolean; ata?: boolean; hell?: boolean; ernst?: boolean; bg: string; ak: string; fg?: string
  von: (y: number) => Zeit[]
}
/** [erster Tag, letzter Tag, Name der Kandil-Nacht] als Tageszahl seit 1970 */
type Zeit = [number, number, string?]

export const tagZahl = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 864e5
const wochentag = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
const fest = (m: number, d: number, m2 = m, d2 = d) => (y: number): Zeit[] => [[tagZahl(y, m, d), tagZahl(y, m2, d2)]]
const sonntag = (m: number, n: number) => (y: number): Zeit[] => { const x = tagZahl(y, m, 1 + (7 - wochentag(y, m)) % 7 + (n - 1) * 7); return [[x, x]] }
const dini = (k: 'ramazan' | 'seker' | 'kurban') => (y: number): Zeit[] => {
  const j = TAKVIM[y]
  if (!j) return []
  return [j[k], k === 'kurban' ? undefined : j[`${k}2` as 'ramazan2' | 'seker2']].filter((z): z is MT[] => !!z?.length)
    .map(([a, b]) => { const x = tagZahl(y, ...a); const e = tagZahl(y, ...b); return [x, e < x ? tagZahl(y + 1, ...b) : e] })
}
const VON: Record<string, (y: number) => Zeit[]> = {
  yeniyil: fest(12, 31), kis: fest(12, 1, 12, 30), sevgililer: fest(2, 14), kadinlar: fest(3, 8),
  ramazan: dini('ramazan'), ramazanbayrami: dini('seker'), kurban: dini('kurban'),
  ilkbahar: fest(3, 20, 4, 15), nisan23: fest(4, 23), anneler: sonntag(5, 2), mayis19: fest(5, 19), babalar: sonntag(6, 3),
  yaz: fest(6, 21, 8, 15), agustos30: fest(8, 30), okul: fest(8, 16, 9, 20), sonbahar: fest(9, 21, 10, 21),
  ekim29: fest(10, 29), kasim10: fest(11, 10), ogretmenler: fest(11, 24), canakkale18: fest(3, 18), mayis1: fest(5, 1), temmuz15: fest(7, 15),
  kandil: (y) => (TAKVIM[y]?.kandil || []).map((k): Zeit => { const x = tagZahl(y, ...k.gun); return [x, x, k.ad] }),
  // Tag nach dem vierten Donnerstag im November
  efsanecuma: (y) => { const x = tagZahl(y, 11, 1 + (4 - wochentag(y, 11) + 7) % 7 + 21) + 1; return [[x, x]] },
}

export const KANDIL_AD: Record<string, string> = {
  regaib: 'Regaib Kandiliniz mübarek olsun',
  mirac: 'Miraç Kandiliniz mübarek olsun',
  berat: 'Berat Kandiliniz mübarek olsun',
  mevlid: 'Mevlid Kandiliniz mübarek olsun',
  kadir: 'Kadir Geceniz mübarek olsun',
  genel: 'Kandiliniz mübarek olsun',
}

export const ANLAESSE: Anlass[] = [
  { id: 'yeniyil', kar: true, stufe: 3, nach: 1, t2: 'Mutlu yıllar!', u2: 'Yeni yıla yeni keşiflerle başla', cta: 'Hediyeleri keşfet', ziel: '*', bg: 'linear-gradient(90deg,#4A0A10,#9E1722 50%,#4A0A10)', ak: '#FFE08A', von: VON.yeniyil },
  { id: 'kis', kar: true, stufe: 1, saison: true, t2: 'Kışa sıcacık gir', u2: 'Mont, bot, kayak: sıfır ve ikinci el', cta: 'Kışlıkları gör', ziel: 'giyim-aksesuar', bg: 'linear-gradient(90deg,#1C5C96,#3F97CF 50%,#1C5C96)', ak: '#fff', von: VON.kis },
  { id: 'sevgililer', stufe: 3, t2: 'Sevgililer Günün kutlu olsun', u2: 'Aşk her gün güzel', cta: 'Hediye bul', ziel: '*', bg: 'linear-gradient(90deg,#5E0A18,#A3182F 50%,#5E0A18)', ak: '#FFE3EC', von: VON.sevgililer },
  { id: 'kadinlar', stufe: 3, t2: '8 Mart Dünya Kadınlar Günü', u2: 'Tüm kadınların günü kutlu olsun', cta: 'İlanlara bak', ziel: '*', bg: 'linear-gradient(90deg,#5B2A86,#8E4EC6 50%,#5B2A86)', ak: '#FFE27A', von: VON.kadinlar },
  { id: 'ramazan', stufe: 1.5, saison: true, t2: 'Hayırlı Ramazanlar', u2: 'Sofranı ve evini Ramazan’a hazırla', cta: 'Mutfak & sofra', ziel: 'mutfak-gerecler', bg: 'linear-gradient(90deg,#0B1F4B,#23407F 50%,#0B1F4B)', ak: '#FFD98A', von: VON.ramazan },
  { id: 'ramazanbayrami', stufe: 3.5, vor: 1, t: 'Bayrama hazır mısın?', u: 'Sıfır ve ikinci el bayramlıklar, hediyeler', t2: 'Ramazan Bayramınız kutlu olsun', u2: 'Tatlı yiyelim, tatlı konuşalım', cta: 'Bayramlıkları gör', ziel: 'giyim-aksesuar', bg: 'linear-gradient(90deg,#0B6E75,#17A2A2 50%,#0B6E75)', ak: '#FFE9A8', von: VON.ramazanbayrami },
  { id: 'ilkbahar', stufe: 1, saison: true, t2: 'Bahar temizliği zamanı', u2: 'Kullanmadığını sat, dolabın nefes alsın', cta: 'Ücretsiz ilan ver', ziel: '+', hell: true, bg: 'linear-gradient(90deg,#D7F0C8,#F0FAE3 50%,#D7F0C8)', ak: '#C2185B', fg: '#1F5130', von: VON.ilkbahar },
  { id: 'nisan23', stufe: 4, vor: 1, t: '23 Nisan coşkusu yaklaşıyor', u: 'Ulusal Egemenlik ve Çocuk Bayramı', t2: '23 Nisan kutlu olsun!', u2: 'Ulusal Egemenlik ve Çocuk Bayramı', ata: true, bg: 'linear-gradient(90deg,#1784CF,#3DB2EE 50%,#1784CF)', ak: '#FFE27A', von: VON.nisan23 },
  { id: 'anneler', stufe: 3, t2: 'Anneler Günü kutlu olsun', u2: 'İyi ki varsın anne', cta: 'Hediye bul', ziel: '*', hell: true, bg: 'linear-gradient(90deg,#FBD0DA,#FFEFF2 50%,#FBD0DA)', ak: '#D81B60', fg: '#8A1C40', von: VON.anneler },
  { id: 'kurban', stufe: 3.5, vor: 1, t: 'Kurban Bayramı yaklaşıyor', u: 'Mangaldan yol çantasına bayram hazırlığı', t2: 'Kurban Bayramınız mübarek olsun', u2: 'Sevdiklerinizle nice bayramlara', cta: 'Hazırlığa başla', ziel: '*', bg: 'linear-gradient(90deg,#0F5A3C,#1F8A5B 50%,#0F5A3C)', ak: '#FFE08A', von: VON.kurban },
  { id: 'mayis19', stufe: 4, vor: 1, t: '19 Mayıs yaklaşıyor', u: 'Gençlik ve Spor Bayramı', t2: '19 Mayıs kutlu olsun', u2: 'Atatürk’ü Anma, Gençlik ve Spor Bayramı', ata: true, bg: 'linear-gradient(90deg,#B80D18,#E30A17 50%,#B80D18)', ak: '#FFE08A', von: VON.mayis19 },
  { id: 'babalar', stufe: 3, t2: 'Babalar Günü kutlu olsun', u2: 'İyi ki varsın baba', cta: 'Hediye bul', ziel: '*', bg: 'linear-gradient(90deg,#14304F,#28588A 50%,#14304F)', ak: '#FFD66B', von: VON.babalar },
  { id: 'yaz', stufe: 1, saison: true, t2: 'Yaz geldi, tatil başlasın!', u2: 'Kamp, plaj, bisiklet: yazlık her şey', cta: 'Yaz ilanlarını gör', ziel: 'spor-outdoor', bg: 'linear-gradient(90deg,#0597B8,#2CC5D9 50%,#0597B8)', ak: '#FFF0A8', von: VON.yaz },
  { id: 'agustos30', stufe: 4, vor: 1, t: '30 Ağustos yaklaşıyor', u: 'Zafer Bayramı’na gururla', t2: '30 Ağustos Zafer Bayramı', u2: 'Kutlu olsun!', ata: true, bg: 'linear-gradient(90deg,#8F0A13,#D30F1D 50%,#8F0A13)', ak: '#FFE08A', von: VON.agustos30 },
  { id: 'okul', stufe: 1, saison: true, t2: 'Okula dönüş başladı', u2: 'Kitap, çanta, laptop: bütçene uygun', cta: 'Okul alışverişi', ziel: 'ofis-kirtasiye', hell: true, bg: 'linear-gradient(90deg,#FFC22E,#FFD86B 50%,#FFC22E)', ak: '#C41522', fg: '#3A2A00', von: VON.okul },
  { id: 'sonbahar', stufe: 1, saison: true, t2: 'Sonbahar dolabını yenile', u2: 'Mont, bot, triko: beğen, kap, senin olsun', cta: 'Sonbahar ilanları', ziel: 'giyim-aksesuar', bg: 'linear-gradient(90deg,#8A3B12,#C9641F 50%,#8A3B12)', ak: '#FFE08A', von: VON.sonbahar },
  { id: 'ekim29', stufe: 4, vor: 1, t: 'Cumhuriyet Bayramı yaklaşıyor', u: 'Hep birlikte, gururla', t2: '29 Ekim Cumhuriyet Bayramı', u2: 'Kutlu olsun! Yaşasın Cumhuriyet', ata: true, bg: 'linear-gradient(90deg,#A50B15,#E30A17 50%,#A50B15)', ak: '#FFE08A', von: VON.ekim29 },
  { id: 'kasim10', stufe: 5, t2: 'Saygı, sevgi ve özlemle anıyoruz', u2: 'Mustafa Kemal Atatürk · 1881 – 193∞', ata: true, ernst: true, bg: 'linear-gradient(90deg,#0E0E10,#2B2B2F 50%,#0E0E10)', ak: '#D9D9DC', von: VON.kasim10 },
  { id: 'ogretmenler', stufe: 3.2, t2: 'Öğretmenler Günü kutlu olsun', u2: 'Emeğinize sağlık', bg: 'linear-gradient(90deg,#17503B,#2B7A5B 50%,#17503B)', ak: '#FFE08A', von: VON.ogretmenler },
  { id: 'canakkale18', stufe: 5, t2: '18 Mart Çanakkale Zaferi', u2: 'Şehitlerimizi saygı ve minnetle anıyoruz', ata: true, ernst: true, bg: 'linear-gradient(90deg,#1B2433,#35445C 50%,#1B2433)', ak: '#EADFCB', von: VON.canakkale18 },
  { id: 'mayis1', stufe: 4, vor: 1, t: '1 Mayıs yaklaşıyor', u: 'Emek ve Dayanışma Günü', t2: '1 Mayıs kutlu olsun', u2: 'Emek ve Dayanışma Günü', bg: 'linear-gradient(90deg,#5A0E0C,#A8231C 50%,#5A0E0C)', ak: '#FFE08A', von: VON.mayis1 },
  { id: 'temmuz15', stufe: 5, t2: '15 Temmuz Demokrasi ve Millî Birlik Günü', u2: 'Şehitlerimizi saygıyla anıyoruz', ernst: true, bg: 'linear-gradient(90deg,#16203A,#2A3A60 50%,#16203A)', ak: '#fff', von: VON.temmuz15 },
  { id: 'kandil', stufe: 3.4, t2: 'Kandiliniz mübarek olsun', u2: 'Dualarınız kabul olsun', bg: 'linear-gradient(90deg,#221546,#46307F 50%,#221546)', ak: '#FFD98A', von: VON.kandil },
  { id: 'efsanecuma', stufe: 3, t2: 'Efsane Cuma', u2: 'Beğen, kap, senin olsun!', cta: 'İlanları keşfet', ziel: '*', bg: 'linear-gradient(90deg,#0D0D0F,#2A2A2F 50%,#0D0D0F)', ak: '#FFB020', von: VON.efsanecuma },
]

/** Heutiger Tag in der Türkei als Tageszahl */
export function heuteTR(jetzt = new Date()): number {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(jetzt).split('-').map(Number)
  return tagZahl(y, m, d)
}

/** beginn: erster Tag des Anlasses (für „geschlossen“ merken); vortag: „Yarın“ zeigen */
export interface Aktiv { k: Anlass; beginn: number; vortag: boolean; ad?: string }

/** Anlass, der am Tag x gezeigt wird (höchste Stufe; Vortag zählt 2, also vor Saison und nach echten Tagen) */
export function anlassAm(x: number): Aktiv | null {
  const y0 = new Date(x * 864e5).getUTCFullYear()
  let best: (Aktiv & { r: number }) | null = null
  for (const y of [y0 - 1, y0, y0 + 1]) for (const k of ANLAESSE) for (const [a, b, ad] of k.von(y)) {
    if (x < a - (k.vor || 0) || x > b + (k.nach || 0)) continue
    const vortag = x < a
    const r = vortag ? 2 : k.stufe
    if (!best || r > best.r || (r === best.r && a < best.beginn)) best = { k, beginn: a, vortag, ad, r }
  }
  return best
}
