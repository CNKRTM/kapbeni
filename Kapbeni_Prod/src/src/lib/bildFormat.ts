// ════════════════════════════════════════════════════════════════════════════
//  Gewählte Fotos prüfen und lesbar machen (YZ-Test Y3/Y4, 07.12.2026).
//  - Format über die ersten Bytes (Android liefert bei der Systemauswahl teils keinen/falschen MIME-Typ).
//  - Öffnet der Browser/die WebView das Bild selbst (JPEG, PNG, WebP, meist auch AVIF), bleibt alles im Gerät.
//  - Sonst (HEIC in der Android-WebView, AVIF in alten WebViews) wandelt der Kap-Beni-Server es in JPEG um
//    (POST /api/yz/donustur, nichts wird gespeichert).
//  - Jeder Fehler wird als FotoHatasi mit Code geworfen, damit die Maske eine Meldung zeigt statt still zu bleiben.
// ════════════════════════════════════════════════════════════════════════════

export type FotoFormat = 'jpeg' | 'png' | 'webp' | 'gif' | 'avif' | 'heic'
export type FotoHataKod = 'bos' | 'format' | 'donusum' | 'okunamadi' | 'giris'

export class FotoHatasi extends Error {
  kod: FotoHataKod
  constructor(kod: FotoHataKod, mesaj?: string) { super(mesaj || kod); this.kod = kod }
}

const MIME: Record<FotoFormat, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', heic: 'image/heic' }
const HEIC_MARKEN = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'])
const AVIF_MARKEN = new Set(['avif', 'avis'])

/** Format aus den ersten Bytes (gleiche Regeln wie api/src/lib/bildFormat.js). */
export async function formatErkennen(f: Blob): Promise<FotoFormat | null> {
  const b = new Uint8Array(await f.slice(0, 64).arrayBuffer())
  if (b.length < 12) return null
  const asc = (a: number, z: number) => String.fromCharCode(...b.slice(a, z))
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b[0] === 0x89 && asc(1, 4) === 'PNG') return 'png'
  if (asc(0, 4) === 'RIFF' && asc(8, 12) === 'WEBP') return 'webp'
  if (asc(0, 4) === 'GIF8') return 'gif'
  if (asc(4, 8) === 'ftyp') {
    const len = Math.min((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3], b.length)
    const marken = [asc(8, 12)]
    for (let i = 16; i + 4 <= len; i += 4) marken.push(asc(i, i + 4))
    if (marken.some((m) => AVIF_MARKEN.has(m))) return 'avif'
    if (marken.some((m) => HEIC_MARKEN.has(m))) return 'heic'
  }
  return null
}

/** Kann der Browser das Bild dekodieren? Mit Zeitgrenze (eine hängende Dekodierung zählt als „nein“). */
export async function tarayiciOkur(f: Blob, ms = 8000): Promise<boolean> {
  const versuch = (async () => {
    if ('createImageBitmap' in window) {
      try { const bmp = await createImageBitmap(f); const ok = bmp.width > 0 && bmp.height > 0; bmp.close(); return ok } catch { /* Fallback */ }
    }
    const url = URL.createObjectURL(f)
    try { const img = new Image(); img.src = url; await img.decode(); return img.naturalWidth > 0 } catch { return false } finally { URL.revokeObjectURL(url) }
  })()
  const zeit = new Promise<boolean>((ok) => setTimeout(() => ok(false), ms))
  return Promise.race([versuch, zeit])
}

/** Bild über den Server in JPEG umwandeln (nur wenn das Gerät es nicht öffnen kann). */
async function sunucudaDonustur(f: Blob): Promise<Blob> {
  const token = localStorage.getItem('sg_token')
  let res: Response
  try {
    res = await fetch('/api/yz/donustur', {
      method: 'POST', body: f, credentials: 'include',
      headers: { 'Content-Type': 'application/octet-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    })
  } catch { throw new FotoHatasi('donusum') }
  if (res.status === 401) throw new FotoHatasi('giris')
  if (res.status === 415) throw new FotoHatasi('format')
  if (!res.ok) throw new FotoHatasi('donusum')
  return res.blob()
}

const basisName = (f: File) => (f.name || 'foto').replace(/\.[^.]+$/, '') || 'foto'

/**
 * Datei so zurückgeben, dass Browser (Vorschau, Zuschnitt, Canvas) und Server sie lesen können.
 * `onDonusum` wird aufgerufen, bevor der Server um Hilfe gebeten wird (für einen Hinweis in der Maske).
 */
export async function okunurFoto(f: File, opt: { onDonusum?: (format: FotoFormat) => void } = {}): Promise<File> {
  if (!f || !f.size) throw new FotoHatasi('bos')
  const format = await formatErkennen(f)
  if (!format) throw new FotoHatasi('format')
  // Typ richtigstellen (leer oder falsch gemeldet), sonst fallen spätere Prüfungen auf image/* durch
  const datei = f.type === MIME[format] ? f : new File([f], f.name || `foto.${format}`, { type: MIME[format], lastModified: f.lastModified || Date.now() })
  if (await tarayiciOkur(datei)) return datei
  opt.onDonusum?.(format)
  const jpeg = await sunucudaDonustur(datei)
  const neu = new File([jpeg], basisName(f) + '.jpg', { type: 'image/jpeg', lastModified: Date.now() })
  if (!(await tarayiciOkur(neu))) throw new FotoHatasi('okunamadi')
  return neu
}
