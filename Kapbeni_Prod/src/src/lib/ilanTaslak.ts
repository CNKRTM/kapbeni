// ════════════════════════════════════════════════════════════════════════════
//  Fix 3 (Punkt 8): Entwurf des İlan-Assistenten lokal sichern (Web und App).
//  Vorher schloss Zurück/Esc den Assistenten ohne Rückfrage, alle Eingaben waren weg.
//  - Textfelder (Kategorie, Titel, Beschreibung, Preis, Ort, Merkmale, Schritt) → localStorage
//  - neu gewählte Fotos (File-Objekte) → IndexedDB (Fotos verlassen das Gerät nicht)
//  Je Konto ein Entwurf; nur für neue İlanlar, nicht im Bearbeiten-Modus. Nach 30 Tagen verworfen.
// ════════════════════════════════════════════════════════════════════════════

export interface IlanTaslak {
  v: 1
  zeit: number
  schritt: number
  hauptId: string
  slug: string
  title: string
  price: string
  pazarlik: boolean
  eldenTeslim: boolean
  kargoVar: boolean
  stok?: number   // Fix 35 (ältere Entwürfe ohne Feld = 1)
  city: string
  district: string
  condition: string
  ozellikDeger: Record<string, string>
  description: string
  fotoSayisi: number
}

const MAX_ALTER = 30 * 24 * 3600 * 1000
const anahtar = (konto: string) => `kb_ilan_taslak_${konto || 'gast'}`

export function taslakOku(konto: string): IlanTaslak | null {
  try {
    const roh = localStorage.getItem(anahtar(konto))
    if (!roh) return null
    const d = JSON.parse(roh) as IlanTaslak
    if (!d || d.v !== 1 || Date.now() - d.zeit > MAX_ALTER) { taslakSil(konto); return null }
    return d
  } catch { return null }
}

export function taslakYaz(konto: string, d: Omit<IlanTaslak, 'v' | 'zeit'>): void {
  try { localStorage.setItem(anahtar(konto), JSON.stringify({ ...d, v: 1, zeit: Date.now() })) } catch { /* voll/privat */ }
}

export function taslakSil(konto: string): void {
  try { localStorage.removeItem(anahtar(konto)) } catch { /* privat */ }
  void fotolarYaz(konto, [])
}

/** Hat der Entwurf echte Eingaben (sonst lohnt weder Sichern noch Rückfrage)? */
export function taslakDolu(d: Pick<IlanTaslak, 'slug' | 'title' | 'description' | 'price' | 'fotoSayisi' | 'ozellikDeger'>): boolean {
  return !!(d.slug || d.title.trim() || d.description.trim() || d.price || d.fotoSayisi > 0 || Object.keys(d.ozellikDeger || {}).length)
}

// ── Fotos in IndexedDB ──────────────────────────────────────────────────────
const DB = 'kb-ilan-taslak'
const STORE = 'fotolar'

function dbAc(): Promise<IDBDatabase | null> {
  return new Promise((res) => {
    try {
      if (typeof indexedDB === 'undefined') return res(null)
      const r = indexedDB.open(DB, 1)
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE) }
      r.onsuccess = () => res(r.result)
      r.onerror = () => res(null)
    } catch { res(null) }
  })
}

export async function fotolarYaz(konto: string, dateien: File[]): Promise<void> {
  const db = await dbAc()
  if (!db) return
  await new Promise<void>((res) => {
    try {
      const tx = db.transaction(STORE, 'readwrite')
      const st = tx.objectStore(STORE)
      if (dateien.length) st.put(dateien, anahtar(konto)); else st.delete(anahtar(konto))
      tx.oncomplete = () => res(); tx.onerror = () => res(); tx.onabort = () => res()
    } catch { res() }
  })
  db.close()
}

export async function fotolarOku(konto: string): Promise<File[]> {
  const db = await dbAc()
  if (!db) return []
  const d = await new Promise<File[]>((res) => {
    try {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(anahtar(konto))
      r.onsuccess = () => res(Array.isArray(r.result) ? (r.result as File[]).filter((f) => f instanceof Blob) : [])
      r.onerror = () => res([])
    } catch { res([]) }
  })
  db.close()
  return d
}
