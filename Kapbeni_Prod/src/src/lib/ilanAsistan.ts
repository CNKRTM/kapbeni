// ════════════════════════════════════════════════════════════════════════════
//  „Fotoğraftan doldur“ (App 0.3.6, 06.12.2026): natives Plugin IlanAsistan.
//  Läuft nur auf dem Handy (ML Kit Labeling/OCR/Barcode, optional Gemini Nano).
//  Das Foto verlässt das Gerät nicht; ab Paket E (07.12.2026) gehen nur die erkannten Wörter
//  (Labels, Fototext, Marke/Modell) an /api/yz/eslestir. Optionale Cloud-Stufe /api/yz/tani nur nach Einwilligung.
//  Im Web gibt es das Plugin nicht → ilanAsistanVar() = false, der Knopf erscheint nicht.
//  Ergebnis ist immer nur ein Vorschlag (Öneri); Preis wird nie vorgeschlagen.
// ════════════════════════════════════════════════════════════════════════════
import { Capacitor, registerPlugin } from '@capacitor/core'
import { IST_APP } from './app'
import { ve } from '../api'

export type NanoDurum = 'available' | 'downloadable' | 'downloading' | 'unavailable'
export interface Etiket { ad: string; guven: number }
export interface NanoOneri {
  baslik?: string
  aciklama?: string
  kategoriIpucu?: string
  marka?: string; markaMetindeVar?: boolean
  model?: string; modelMetindeVar?: boolean
  renk?: string
  durumIpucu?: string
}
export interface AnalizSonuc {
  etiketler: Etiket[]
  metin: string
  barkod?: string
  barkodTuru?: string
  oneri?: NanoOneri
  nano: NanoDurum
  nanoHata?: string
  sure: { mlkitMs: number; nanoMs?: number; toplamMs: number }
}
interface IlanAsistanPlugin {
  analiz(o: { bildPfad?: string; base64?: string; nano?: boolean }): Promise<AnalizSonuc>
}
export const IlanAsistan = registerPlugin<IlanAsistanPlugin>('IlanAsistan')

/** Nur in der nativen App mit registriertem Plugin (ab App 0.3.5). */
export function ilanAsistanVar(): boolean {
  try { return IST_APP && Capacitor.isPluginAvailable('IlanAsistan') } catch { return false }
}

/** Was die SPA aus der Analyse vorschlägt (alles optional). */
export interface FotoOneri {
  baslik?: string
  aciklama?: string        // nur mit Nano
  marka?: string
  model?: string
  kategoriSlug?: string    // Haupt- oder Ebene-2-Slug
  kategoriGrund?: string   // z. B. „Chair %96“ oder „telefon modeli“
  barkod?: string
  metin?: string           // OCR-Zeilen (gekürzt), nur zur Ansicht
  durum?: string           // Zustandscode (sifir|yeni_gibi|az_kullanilmis|kullanilmis), nur aus dem Nano-Hinweis
  kaynak: 'nano' | 'cihaz'
}

/** Nano-Zustandshinweis (freier Text, TR oder EN) → Zustandscode der Maske. Unklar → nichts. */
function durumKodu(h?: string): string | undefined {
  if (!h) return undefined
  const x = h.toLocaleLowerCase('tr')
  if (/yeni gibi|like new|as new|mint/.test(x)) return 'yeni_gibi'
  if (/az kullan|lightly|slightly|barely/.test(x)) return 'az_kullanilmis'
  if (/sıfır|sifir|kutusunda|brand new|unused|^new\b|^yeni\b/.test(x)) return 'sifir'
  if (/kullanılmış|kullanilmis|ikinci el|used|worn/.test(x)) return 'kullanilmis'
  return undefined
}

// Englische ML-Kit-Labels → SPA-Kategorie-Slugs (GET /api/kategoriler). Nur bei guven ≥ 0,7.
// Bewusst klein: lieber kein Vorschlag als ein falscher.
// E2E3: Formbegriffe, die nur zusammen mit einem Fahrzeug-Begriff auf Fahrzeugteile deuten
const FORM_ETIKET = new Set(['wheel', 'tire'])
const FAHRZEUG_ETIKET = new Set(['car', 'vehicle', 'motor vehicle', 'land vehicle', 'motorcycle', 'bicycle', 'truck',
  'automotive tire', 'automotive wheel system', 'alloy wheel', 'rim', 'spoke', 'tread', 'synthetic rubber'])
const ETIKET_KATEGORI: Record<string, string> = {
  'mobile phone': 'telefon', 'cell phone': 'telefon', 'smartphone': 'telefon',
  'computer': 'bilgisayar', 'laptop': 'bilgisayar', 'computer keyboard': 'bilgisayar', 'monitor': 'bilgisayar',
  'television': 'tv-goruntu-ses', 'headphones': 'tv-goruntu-ses', 'loudspeaker': 'tv-goruntu-ses',
  'camera': 'fotograf-kamera', 'tablet computer': 'tablet', 'watch': 'giyilebilir-teknoloji',
  'chair': 'mobilya', 'couch': 'mobilya', 'sofa': 'mobilya', 'table': 'mobilya', 'desk': 'mobilya',
  'bed': 'mobilya', 'shelf': 'mobilya', 'cabinetry': 'mobilya', 'furniture': 'mobilya',
  'lamp': 'aydinlatma', 'curtain': 'ev-tekstili', 'cushion': 'ev-tekstili', 'tableware': 'mutfak-gerecler',
  'cutlery': 'mutfak-gerecler', 'cookware': 'mutfak-gerecler', 'vase': 'ev-dekorasyonu',
  'shoe': 'giyim-aksesuar', 'sneakers': 'giyim-aksesuar', 'jacket': 'giyim-aksesuar', 'jeans': 'giyim-aksesuar',
  'dress': 'giyim-aksesuar', 'handbag': 'giyim-aksesuar', 'bag': 'giyim-aksesuar', 'sunglasses': 'giyim-aksesuar',
  'car': 'araba', 'wheel': 'jant-lastik', 'tire': 'jant-lastik', 'motorcycle': 'motosiklet', 'helmet': 'kask',
  'bicycle': 'bisiklet', 'skateboard': 'paten-kaykay', 'tent': 'doga-sporlari',
  'book': 'kitap', 'guitar': 'muzik-aletleri', 'piano': 'muzik-aletleri',   // nicht 'Musical instrument': ML Kit hält Tastaturen dafür
  'toy': 'oyuncak', 'stuffed toy': 'oyuncak', 'baby': 'anne-bebek-oyuncak',
  'dog': 'kopek-urunleri', 'cat': 'kedi-urunleri', 'aquarium': 'balik-urunleri',
  'flower': 'cicek-bakimi', 'plant': 'cicek-bakimi', 'flowerpot': 'cicek-bakimi',
  'cosmetics': 'kisisel-bakim-kozmetik', 'perfume': 'parfum',
}

// Sammelliste 4 (P9): Ein Multimeter wurde als „Telefon (%82)“ vorgeschlagen. ML Kit hält viele Geräte mit
// Display/Tasten für „Mobile phone“. Regel jetzt allgemein:
//  - SPEZIFISCH: diese Zuordnungen gelten nur bei hoher Sicherheit (≥ 0,9) und wenn kein anderes Etikett
//    der Liste etwas anderes nahelegt; sonst wird auf die Elternkategorie abgebildet (ELTERN).
//  - Allgemeine Elektronik-Etiketten führen auf „Elektronik“ statt auf eine Unterkategorie.
const SPEZIFISCH_SCHWELLE = 0.9
const ELTERN: Record<string, string> = {
  telefon: 'elektronik', tablet: 'elektronik', bilgisayar: 'elektronik', 'giyilebilir-teknoloji': 'elektronik',
}
const ALLGEMEIN_ELEKTRONIK = new Set(['gadget', 'electronics', 'electronic device', 'electronic instrument',
  'measuring instrument', 'multimeter', 'remote control', 'calculator', 'electrical supply', 'cable', 'circuit'])

// Zeilen, die eher Aufdruck als Marke sind
const KEINE_MARKE = /^(MADE IN|MODEL|TYPE|TİP|TIP|SERIAL|S\/N|SN|INPUT|OUTPUT|POWER|BARCODE|LOT|REF|CE|ROHS|NEW|YENİ|YENI)\b/
const EINHEIT = /^\d+([.,]\d+)?(W|V|L|KG|G|MM|CM|M|GB|TB|MB|MAH|HZ|KHZ|MHZ|A|MA|ML|LT|CC|"|INCH)$/i
const MODELL = /\b(?=[A-Za-z0-9-]*\d)(?=[A-Za-z0-9-]*[A-Za-z])[A-Za-z0-9][A-Za-z0-9-]{2,15}\b/g

function markeHuebsch(m: string): string {
  // „PHILIPS“ → „Philips“; kurze Marken (LG, HP, JBL) bleiben groß. Kein tr-Locale (sonst „Phılıps“).
  return m.length > 3 && /^[A-Z0-9 &.-]+$/.test(m)
    ? m.split(' ').map((w) => w.charAt(0) + w.slice(1).toLowerCase()).join(' ')
    : m
}

/** Marke/Modell/Titel aus OCR + Labels ableiten (ohne Nano). Liefert nur, was im Bild steht. */
function ausGeraet(s: AnalizSonuc): FotoOneri {
  const zeilen = (s.metin || '').split('\n').map((z) => z.trim()).filter((z) => z.length >= 2)
  let marka: string | undefined
  for (const z of zeilen.slice(0, 8)) {
    if (!/^[A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜ0-9&.\- ]{1,24}$/.test(z)) continue
    if ((z.match(/[A-ZÇĞİÖŞÜ]/g) || []).length < 2 || z.split(' ').length > 3 || KEINE_MARKE.test(z)) continue
    marka = z; break
  }
  let model: string | undefined
  let modelZeile: string | undefined
  for (const z of zeilen) {
    const t = (z.match(MODELL) || []).find((w) => !EINHEIT.test(w) && !/^\d+$/.test(w) && w !== marka)
    if (t) { model = t; modelZeile = z; break }
  }
  let baslik: string | undefined
  const markaH = marka ? markeHuebsch(marka) : undefined
  if (modelZeile && modelZeile.length <= 60 && modelZeile !== marka) {
    baslik = markaH && !modelZeile.toLowerCase().includes(marka!.toLowerCase()) ? `${markaH} ${modelZeile}` : modelZeile
  } else if (markaH && model) baslik = `${markaH} ${model}`
  else if (markaH) {
    const zweite = zeilen.find((z) => z !== marka && /[a-zçğıöşü]{3,}/i.test(z) && z.split(' ').length >= 2 && z.length <= 60)
    if (zweite) baslik = `${markaH} ${zweite}`
  }
  let kategoriSlug: string | undefined
  let kategoriGrund: string | undefined
  const sortiert = [...(s.etiketler || [])].sort((a, b) => b.guven - a.guven)
  const allgemeinDa = sortiert.some((e) => e.guven >= 0.5 && ALLGEMEIN_ELEKTRONIK.has(e.ad.toLowerCase()))
  const fahrzeugDa = sortiert.some((e) => e.guven >= 0.5 && FAHRZEUG_ETIKET.has(e.ad.toLowerCase()))
  for (const e of sortiert) {
    if (e.guven < 0.7) break
    const ad = e.ad.toLowerCase()
    const grund = `${e.ad} %${Math.round(e.guven * 100)}`
    if (ALLGEMEIN_ELEKTRONIK.has(ad)) { kategoriSlug = 'elektronik'; kategoriGrund = grund; break }
    // E2E3 (10.12.2026): „Wheel“/„Tire“ kommen bei jedem runden Gegenstand (Saugroboter, Zylinder-Lautsprecher) –
    // ohne Fahrzeug-Begriff daneben und unter 95 % keine Kategorie „Jant & Lastik“
    if (FORM_ETIKET.has(ad) && !fahrzeugDa && e.guven < 0.95) continue
    const k = ETIKET_KATEGORI[ad]
    if (!k) continue
    // Unterkategorie nur bei hoher Sicherheit ohne Gegenhinweis, sonst die allgemeinere Kategorie
    if (ELTERN[k] && (e.guven < SPEZIFISCH_SCHWELLE || allgemeinDa)) { kategoriSlug = ELTERN[k]; kategoriGrund = grund; break }
    kategoriSlug = k; kategoriGrund = grund; break
  }
  return {
    baslik: baslik?.slice(0, 70), marka: markaH, model, kategoriSlug, kategoriGrund,
    barkod: s.barkod, metin: zeilen.slice(0, 6).join(' · ') || undefined, kaynak: 'cihaz',
  }
}

/** Analyse-Ergebnis → Vorschlag. Mit Nano: dessen Felder, sonst Geräte-Heuristik. */
export function oneriCikar(s: AnalizSonuc): FotoOneri {
  const g = ausGeraet(s)
  const n = s.oneri
  if (!n) return g
  return {
    ...g,
    baslik: n.baslik || g.baslik,
    aciklama: n.aciklama,
    marka: n.marka || g.marka,
    model: n.model || g.model,
    kategoriSlug: n.kategoriIpucu || g.kategoriSlug,
    kategoriGrund: n.kategoriIpucu ? 'telefondaki model' : g.kategoriGrund,
    durum: durumKodu(n.durumIpucu),
    kaynak: 'nano',
  }
}

/** Datei/Blob → base64 (ohne data:-Präfix). */
export function base64Oku(b: Blob): Promise<string> {
  return new Promise((ok, hata) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => hata(r.error)
    r.readAsDataURL(b)
  })
}

// ════════════════════════════════════════════════════════════════════════════
//  Paket E (07.12.2026): Zuordnung auf dem Server + optionale Cloud-Stufe
// ════════════════════════════════════════════════════════════════════════════
export interface YzKategori { id: number; slug: string; ad: string; level: number; ust_slug?: string | null; yol?: string; guven?: number }
export interface YzEslesme {
  kategori: YzKategori | null
  guven?: number
  grund?: string
  kaynak?: string
  yeni_kategori?: boolean
  yasakli?: boolean
  yasakli_grup?: string
  ana_oneri?: string
  // Fix 8b K5: zweistufige Erkennung (Cloud-Foto oder Text): erkanntes Produkt, 2–3 Vorschläge bei Unsicherheit
  urun?: string
  urun_ceviri?: Partial<Record<string, string>>
  urun_guven?: number
  oneriler?: YzKategori[]
  yeni_ana?: boolean
  kategori_sebep?: string
  // nur Cloud-Stufe
  baslik?: string; marka?: string; model?: string
  ozellikler?: { alan: string; deger: string }[]
  kalan?: number
}
export interface YzDurum { bulut: boolean; sebep: string | null; gunluk_limit: number; onay_surum: string; kalan?: number; onay?: boolean
  metin?: boolean; metin_kalan?: number }

/** Fix 8b K5: Text-Erkennung ohne Foto (Titel, Beschreibung, Fototext/Bildbegriffe des Geräts) → Produkt → Kategorie.
 *  Kann eine fehlende Kategorie anlegen (Server prüft Dubletten). Null bei Fehler/Zeitüberschreitung. */
export async function yzMetinTani(g: { baslik?: string; aciklama?: string; marka?: string; model?: string; metin?: string; etiketler?: { ad: string; guven: number }[] }, ms = 50000): Promise<YzEslesme | null> {
  // E2E5: Mit Neuanlage laufen bis zu drei Modellaufrufe (Erkennung, Teilbaum, Urteil, je max. 15 s). Bei 20 s legte der
  // Server die Kategorie an, die App hatte aber schon aufgegeben und zeigte „Kategori bulunamadı“.
  const zeit = new Promise<null>((ok) => setTimeout(() => ok(null), ms))
  return Promise.race([ve.post<YzEslesme>('/yz/tanimla', g).catch(() => null), zeit])
}

/** Gerät-Ergebnis → Live-Kategorie über die Referenz-Taxonomie (Server). Null bei Fehler/Zeitüberschreitung (dann lokale Heuristik). */
export async function yzEslestir(s: AnalizSonuc, o: FotoOneri, ms = 6000): Promise<YzEslesme | null> {
  const zeit = new Promise<null>((ok) => setTimeout(() => ok(null), ms))
  const anfrage = ve.post<YzEslesme>('/yz/eslestir', {
    etiketler: (s.etiketler || []).slice(0, 15),
    metin: (s.metin || '').slice(0, 2000),
    baslik: o.baslik || '', marka: o.marka || '', model: o.model || '',
  }).catch(() => null)
  return Promise.race([anfrage, zeit])
}

/** Nach dem Veröffentlichen: bestätigte Kategorie zu Marke/Modell lernen (Stufe 2). Fehler egal. */
export function yzOgren(kategoriId: number, marka?: string, model?: string): void {
  if (!kategoriId || !marka) return
  ve.post('/yz/ogren', { kategori_id: kategoriId, marka, model: model || '' }).catch(() => {})
}

/** Zustand der Cloud-Stufe (mit Kontingent/Einwilligung, wenn angemeldet). */
export async function yzDurum(): Promise<YzDurum | null> {
  try { return await ve.get<YzDurum>('/yz/durum') } catch { return null }
}

export function yzOnayVer(surum: string): Promise<unknown> {
  return ve.post('/yz/onay', { surum })
}

/** Cloud-Stufe: ein Foto (verkleinert, JPEG) an den Server, der es an Claude gibt und nicht speichert. */
export async function yzBulutTani(foto: Blob, s?: AnalizSonuc | null, o?: FotoOneri | null): Promise<YzEslesme> {
  const klein = await fotoVerkleinern(foto, 1280)
  return ve.post<YzEslesme>('/yz/tani', {
    foto: await base64Oku(klein), media_type: 'image/jpeg',
    ipuclari: s ? { etiketler: (s.etiketler || []).slice(0, 10), metin: (s.metin || '').slice(0, 800), marka: o?.marka || '', model: o?.model || '', barkod: s.barkod || '' } : undefined,
  })
}

// Längste Kante auf max. px, JPEG q0.82 (spart Datenvolumen; Server nimmt höchstens ~2 MB)
async function fotoVerkleinern(b: Blob, max: number): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(b)
    const f = Math.min(1, max / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    return await new Promise<Blob>((ok) => c.toBlob((x) => ok(x || b), 'image/jpeg', 0.82))
  } catch { return b }
}
