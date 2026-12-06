// ════════════════════════════════════════════════════════════════════════════
//  „Fotoğraftan doldur“ (App 0.3.6, 06.12.2026): natives Plugin IlanAsistan.
//  Läuft nur auf dem Handy (ML Kit Labeling/OCR/Barcode, optional Gemini Nano).
//  Kein Server, kein Cloud-Dienst: das Foto verlässt das Gerät nicht.
//  Im Web gibt es das Plugin nicht → ilanAsistanVar() = false, der Knopf erscheint nicht.
//  Ergebnis ist immer nur ein Vorschlag (Öneri); Preis wird nie vorgeschlagen.
// ════════════════════════════════════════════════════════════════════════════
import { Capacitor, registerPlugin } from '@capacitor/core'
import { IST_APP } from './app'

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
  kaynak: 'nano' | 'cihaz'
}

// Englische ML-Kit-Labels → SPA-Kategorie-Slugs (GET /api/kategoriler). Nur bei guven ≥ 0,7.
// Bewusst klein: lieber kein Vorschlag als ein falscher.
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
  for (const e of sortiert) {
    if (e.guven < 0.7) break
    const ad = e.ad.toLowerCase()
    const grund = `${e.ad} %${Math.round(e.guven * 100)}`
    if (ALLGEMEIN_ELEKTRONIK.has(ad)) { kategoriSlug = 'elektronik'; kategoriGrund = grund; break }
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
