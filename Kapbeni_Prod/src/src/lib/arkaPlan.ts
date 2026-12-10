// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 8b (K8, 10.12.2026): „Arka planı kaldır“ – nur für Süper İlan.
//
//  Der Nutzer tippt die Objekte an, die bleiben sollen (auch mehrere: Monitor + Tastatur + Rechner),
//  alles andere wird durch einen hellen/weißen Hintergrund ersetzt. Das Freistellen läuft immer auf
//  dem Gerät, ohne fremden Dienst (KVKK):
//   - App (Android): natives Plugin KapBeniArkaPlan = Google ML Kit Subject Segmentation. Das Modul
//     kommt über Google Play Services; fehlt es, stößt das Plugin den Download an und die SPA nimmt
//     solange das Web-Modell (Hinweis im Fenster).
//   - Web (und Rückfall in der App): MediaPipe Interactive Segmenter (Modell MagicTouch, Apache-2.0)
//     mit @mediapipe/tasks-vision 0.10.21 (Apache-2.0; bewusst nicht 1.x, das schickt Nutzungsdaten an
//     odml.pa.googleapis.com). WASM und Modell liegen selbst gehostet unter /vendor/mediapipe/ und
//     /modeller/arka-plan/ und werden erst beim ersten Öffnen des Fensters geladen (lazy).
//  iOS: später Apple Vision (VNGenerateForegroundInstanceMaskRequest, ab iOS 17) im selben Plugin-Namen;
//  bis dahin nimmt die iPhone-App automatisch das Web-Modell.
//
//  Gemeinsame Form: arbeitet auf einem Canvas (längste Seite ≤ ARBEIT_MAX); jedes ausgewählte Objekt ist
//  eine Maske (Uint8, 0–255, Bildgröße). Ergebnis = Bild über Weiß mit der Vereinigung der Masken.
// ════════════════════════════════════════════════════════════════════════════
import { Capacitor, registerPlugin } from '@capacitor/core'
import { IST_APP } from './app'

export const ARBEIT_MAX = 1200
export const HINTERGRUND = '#ffffff'

export interface Maske { w: number; h: number; d: Uint8Array }

interface NativNesne { x: number; y: number; w: number; h: number; maske: string }
interface KapBeniArkaPlanPlugin {
  durum(): Promise<{ modul: boolean; platform: string }>
  modulIndir(): Promise<{ sonuc: string }>
  ayir(o: { base64: string }): Promise<{ genislik: number; yukseklik: number; nesneler: NativNesne[] }>
}
const KapBeniArkaPlan = registerPlugin<KapBeniArkaPlanPlugin>('KapBeniArkaPlan')

export function nativVar(): boolean {
  try { return IST_APP && Capacitor.isPluginAvailable('KapBeniArkaPlan') } catch { return false }
}

/** Ein Motor: liefert zum Tippunkt (Pixel im Arbeits-Canvas) die Maske des Objekts oder null. */
export interface Motor {
  art: 'mlkit' | 'web'
  maskeBei(x: number, y: number): Promise<Maske | null>
  kapat(): void
}

/** Bild (URL oder Datei) laden und auf ARBEIT_MAX verkleinert in ein Canvas zeichnen. */
export async function canvasLaden(quelle: string | Blob): Promise<HTMLCanvasElement> {
  let blob: Blob
  if (typeof quelle === 'string') {
    // credentials: in der App (Origin localhost) trägt das Cookie des Testhosts; die API erlaubt CORS für die App
    const r = await fetch(quelle, { credentials: IST_APP ? 'include' : 'same-origin', cache: 'no-store' })
    if (!r.ok) throw new Error('resim')
    blob = await r.blob()
  } else blob = quelle
  const bmp = await createImageBitmap(blob)
  const k = Math.min(1, ARBEIT_MAX / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k))
  const ctx = c.getContext('2d')!
  ctx.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close?.()
  return c
}

// ── ML Kit (App) ────────────────────────────────────────────────────────────
function b64ZuBytes(b64: string): Uint8Array {
  const s = atob(b64); const a = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i)
  return a
}

/** ML-Kit-Motor; wirft Error('modul_yok'), wenn das Play-Services-Modul (noch) fehlt (Download wird angestoßen). */
async function mlkitMotor(c: HTMLCanvasElement): Promise<Motor> {
  const d = await KapBeniArkaPlan.durum().catch(() => ({ modul: false, platform: '' }))
  if (!d.modul) { void KapBeniArkaPlan.modulIndir().catch(() => {}); throw new Error('modul_yok') }
  const base64 = c.toDataURL('image/jpeg', 0.92).split(',')[1]
  const r = await KapBeniArkaPlan.ayir({ base64 }).catch((e: { code?: string }) => {
    // Modul fehlt trotz durum() (z. B. gerade entfernt) → Download anstoßen, Web-Modell nehmen
    if (e?.code === 'modul_yok') { void KapBeniArkaPlan.modulIndir().catch(() => {}); throw new Error('modul_yok') }
    throw e
  })
  const sx = c.width / r.genislik, sy = c.height / r.yukseklik
  // Masken der Objekte einmal auf Arbeitsgröße bringen
  const masken: Maske[] = r.nesneler.map((n) => {
    const roh = b64ZuBytes(n.maske)
    const d8 = new Uint8Array(c.width * c.height)
    const x0 = Math.floor(n.x * sx), y0 = Math.floor(n.y * sy)
    const x1 = Math.min(c.width, Math.ceil((n.x + n.w) * sx)), y1 = Math.min(c.height, Math.ceil((n.y + n.h) * sy))
    for (let y = Math.max(0, y0); y < y1; y++) {
      const my = Math.min(n.h - 1, Math.floor(y / sy - n.y))
      for (let x = Math.max(0, x0); x < x1; x++) {
        const mx = Math.min(n.w - 1, Math.floor(x / sx - n.x))
        if (mx >= 0 && my >= 0) d8[y * c.width + x] = roh[my * n.w + mx]
      }
    }
    return { w: c.width, h: c.height, d: d8 }
  })
  return {
    art: 'mlkit',
    async maskeBei(x, y) {
      const i = Math.round(y) * c.width + Math.round(x)
      let best: Maske | null = null; let bestW = 127
      for (const m of masken) if (m.d[i] > bestW) { best = m; bestW = m.d[i] }
      return best
    },
    kapat() { /* nichts zu tun */ },
  }
}

// ── MediaPipe (Web) ─────────────────────────────────────────────────────────
const WASM = '/vendor/mediapipe/'
const MODELL = '/modeller/arka-plan/magic_touch.tflite'
function oeffentlich(p: string): string {
  // App-Bau: relative Pfade (Dateien liegen im APK), Web: Wurzelpfad
  return import.meta.env.MODE === 'app' ? `.${p}` : p
}

async function webMotor(c: HTMLCanvasElement): Promise<Motor> {
  const mp = await import('@mediapipe/tasks-vision')
  const seg = await mp.InteractiveSegmenter.createFromOptions(
    { wasmLoaderPath: oeffentlich(`${WASM}vision_wasm_internal.js`), wasmBinaryPath: oeffentlich(`${WASM}vision_wasm_internal.wasm`) },
    { baseOptions: { modelAssetPath: oeffentlich(MODELL), delegate: 'CPU' }, outputCategoryMask: false, outputConfidenceMasks: true },
  )
  return {
    art: 'web',
    async maskeBei(x, y) {
      const r = seg.segment(c, { keypoint: { x: x / c.width, y: y / c.height } })
      try {
        const m = r.confidenceMasks?.[0]
        if (!m) return null
        const f = m.getAsFloat32Array()
        const d8 = new Uint8Array(m.width * m.height)
        let n = 0
        for (let i = 0; i < f.length; i++) { const v = Math.round(f[i] * 255); d8[i] = v; if (v > 127) n++ }
        if (n < 16) return null
        if (m.width === c.width && m.height === c.height) return { w: c.width, h: c.height, d: d8 }
        return skalieren({ w: m.width, h: m.height, d: d8 }, c.width, c.height)
      } finally { r.close() }
    },
    kapat() { try { seg.close() } catch { /* schon zu */ } },
  }
}

function skalieren(m: Maske, w: number, h: number): Maske {
  const d = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const my = Math.min(m.h - 1, Math.floor(y * m.h / h))
    for (let x = 0; x < w; x++) d[y * w + x] = m.d[my * m.w + Math.min(m.w - 1, Math.floor(x * m.w / w))]
  }
  return { w, h, d }
}

/** Motor wählen: App → ML Kit, bei fehlendem Modul/Fehler → Web-Modell (hinweis = Grund für die Anzeige). */
export async function motorHazirla(c: HTMLCanvasElement): Promise<{ motor: Motor; hinweis: '' | 'modul_yok' | 'mlkit_hata' }> {
  if (nativVar()) {
    try { return { motor: await mlkitMotor(c), hinweis: '' } }
    catch (e) { return { motor: await webMotor(c), hinweis: (e as Error)?.message === 'modul_yok' ? 'modul_yok' : 'mlkit_hata' } }
  }
  return { motor: await webMotor(c), hinweis: '' }
}

/** Vereinigung mehrerer Masken (Maximum je Pixel). */
export function vereinigen(masken: Maske[], w: number, h: number): Uint8Array {
  const u = new Uint8Array(w * h)
  for (const m of masken) for (let i = 0; i < u.length; i++) if (m.d[i] > u[i]) u[i] = m.d[i]
  return u
}

/** Ergebnis zeichnen: Original über weißem Hintergrund, nur die Pixel der Auswahl (weiche Kante). */
export function ergebnisZeichnen(quelle: HTMLCanvasElement, maske: Uint8Array, ziel: HTMLCanvasElement): void {
  const w = quelle.width, h = quelle.height
  ziel.width = w; ziel.height = h
  const src = quelle.getContext('2d')!.getImageData(0, 0, w, h)
  const out = new ImageData(w, h)
  const s = src.data, o = out.data
  for (let i = 0, p = 0; i < maske.length; i++, p += 4) {
    // Konfidenz zu Deckkraft: unter 0,35 weg, über 0,65 voll, dazwischen weich
    const v = maske[i] / 255
    const a = v <= 0.35 ? 0 : v >= 0.65 ? 1 : (v - 0.35) / 0.3
    o[p] = Math.round(s[p] * a + 255 * (1 - a))
    o[p + 1] = Math.round(s[p + 1] * a + 255 * (1 - a))
    o[p + 2] = Math.round(s[p + 2] * a + 255 * (1 - a))
    o[p + 3] = 255
  }
  ziel.getContext('2d')!.putImageData(out, 0, 0)
}

/** Auswahl-Overlay (rot getönt) für die Vorschau beim Antippen. */
export function auswahlZeichnen(quelle: HTMLCanvasElement, maske: Uint8Array | null, ziel: HTMLCanvasElement): void {
  const w = quelle.width, h = quelle.height
  ziel.width = w; ziel.height = h
  const ctx = ziel.getContext('2d')!
  ctx.drawImage(quelle, 0, 0)
  if (!maske) return
  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data
  for (let i = 0, p = 0; i < maske.length; i++, p += 4) {
    if (maske[i] > 127) {   // ausgewählt: rot getönt (Token --kb-red #E53935)
      d[p] = Math.round(d[p] * 0.55 + 229 * 0.45); d[p + 1] = Math.round(d[p + 1] * 0.55 + 57 * 0.45); d[p + 2] = Math.round(d[p + 2] * 0.55 + 53 * 0.45)
    } else {                // Rest abgedunkelt
      d[p] = d[p] * 0.6; d[p + 1] = d[p + 1] * 0.6; d[p + 2] = d[p + 2] * 0.6
    }
  }
  ctx.putImageData(img, 0, 0)
}

export function canvasZuBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('blob'))), 'image/jpeg', 0.92))
}
