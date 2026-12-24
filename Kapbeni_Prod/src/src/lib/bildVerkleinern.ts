// Bilder schon im Browser verkleinern, bevor sie hochgeladen werden (v1.64).
// Ein Handyfoto hat oft 4000×3000 px und 5–12 MB; hochgeladen werden höchstens
// 1920 px (24.12.2026, vorher 2560) an der langen Kante als WebP (Fallback JPEG, wenn der Browser kein
// WebP kodiert, z. B. ältere Safari). Das spart Datenvolumen beim Kunden und
// Platz auf dem Server; der Server verkleinert danach trotzdem noch einmal.
// EXIF-Drehung wird beim Dekodieren übernommen, die Metadaten (GPS!) fallen weg.

const OHNE = /^image\/(gif|svg\+xml)$/   // Animation/Vektor nicht anfassen

async function dekodieren(f: File): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(f, { imageOrientation: 'from-image' }) } catch { /* Fallback unten */ }
  }
  const url = URL.createObjectURL(f)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    return img
  } finally { URL.revokeObjectURL(url) }
}

function alsBlob(c: HTMLCanvasElement, typ: string, q: number): Promise<Blob | null> {
  return new Promise((ok) => c.toBlob(ok, typ, q))
}

export async function bildVerkleinern(f: File, { kante = 1920, qualitaet = 0.85, abBytes = 400 * 1024 } = {}): Promise<File> {
  if (!f.type.startsWith('image/') || OHNE.test(f.type)) return f
  let bild: ImageBitmap | HTMLImageElement
  try { bild = await dekodieren(f) } catch { return f }   // nicht lesbar → Server entscheidet (400)
  const w = 'naturalWidth' in bild ? bild.naturalWidth : bild.width
  const h = 'naturalHeight' in bild ? bild.naturalHeight : bild.height
  if (!w || !h) return f
  const faktor = Math.min(1, kante / Math.max(w, h))
  // Schon klein und WebP → so lassen
  if (faktor === 1 && f.size <= abBytes && f.type === 'image/webp') return f
  const c = document.createElement('canvas')
  c.width = Math.round(w * faktor); c.height = Math.round(h * faktor)
  const ctx = c.getContext('2d')
  if (!ctx) return f
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bild, 0, 0, c.width, c.height)
  if ('close' in bild) bild.close()
  let blob = await alsBlob(c, 'image/webp', qualitaet)
  if (!blob || blob.type !== 'image/webp') blob = await alsBlob(c, 'image/jpeg', qualitaet)
  if (!blob) return f
  // Nicht vergrößern: war das Original schon kleiner und nicht verkleinert, Original behalten
  if (blob.size >= f.size && faktor === 1) return f
  const endung = blob.type === 'image/webp' ? '.webp' : '.jpg'
  const name = (f.name.replace(/\.[^.]+$/, '') || 'foto') + endung
  return new File([blob], name, { type: blob.type, lastModified: Date.now() })
}

export async function bilderVerkleinern(liste: File[], opt?: Parameters<typeof bildVerkleinern>[1]): Promise<File[]> {
  const aus: File[] = []
  for (const f of liste) aus.push(await bildVerkleinern(f, opt))   // nacheinander: schont den Speicher am Handy
  return aus
}
