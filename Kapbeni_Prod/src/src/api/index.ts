import { firmaOner } from '../lib/firma'
import { t, tk, yerel, aktifDil } from '../lib/dil'
import { smsOtomatikHazirla } from '../lib/smsOtomatik'
import { IST_APP, mutlakUrl } from '../lib/app'
import { dosyaPaylas } from '../lib/cihaz'   // Fix 26: Export in der App nativ teilen

const BASE = '/api'
/** Fix 31: Text bei 429 (TR = Schlüssel, Übersetzungen in i18n/<dil>/fix31.ts) */
export const COK_FAZLA_ISTEK = 'Çok fazla istek, birazdan tekrar dene.'
/** Fix 31: Fehler durch das Anfragelimit? */
export const cokIstekMi = (e: unknown) => (e as { status?: number } | null)?.status === 429

type RequestOptions = {
  method?: string
  body?: unknown
  headers?: Record<string, string>
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const isFormData = opts.body instanceof FormData
  const token = localStorage.getItem('sg_token')
  const headers: Record<string, string> = {
    ...(!isFormData ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    // Oberflächensprache für Mails (z. B. „İlanınız yayında“), API speichert sie in users.dil
    'X-Kb-Dil': aktifDil(),
    ...opts.headers,
  }
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method || 'GET',
    headers,
    credentials: 'include',
    body: isFormData
      ? (opts.body as FormData)
      : opts.body
      ? JSON.stringify(opts.body)
      : undefined,
  })
  if (res.status === 401) {
    // E2E 1: Bei Anmelde-Aufrufen (oder ohne Token) die Servermeldung zeigen – vorher stand bei falschem
    // Passwort „Unauthorized“ in der Maske. Mit Token bleibt 'Unauthorized' das Signal „Sitzung abgelaufen“.
    if (!token || /^\/auth\/(giris|kayit|kurumsal-kayit|sifre-unuttum|sifre-yenile)/.test(path)) {
      const e401 = (await res.json().catch(() => ({}))) as { hata?: string }
      if (e401.hata) throw new Error(e401.hata)
    }
    throw new Error('Unauthorized')
  }
  // Fix 31 (Punkt 1): Anfragelimit (429) des allgemeinen Limits → eigene Meldung „Çok fazla istek, birazdan
  // tekrar dene.“ und Hinweis mit Tekrar-dene-Knopf (components/kb/CokIstekUyari), nie „İlan bulunamadı“
  // oder „Hata oluştu“. Eigene Texte der engen Grenzen (Giriş, OTP, Şifre …) bleiben erhalten.
  if (res.status === 429) {
    const e429 = (await res.json().catch(() => ({}))) as { hata?: string; kod?: string }
    const allgemein = !e429.hata || e429.kod === 'COK_FAZLA_ISTEK'
    const fehler: Error & { kod?: string; status?: number; daten?: unknown } =
      new Error(allgemein ? t(COK_FAZLA_ISTEK) : hataMetni(e429))
    fehler.kod = 'COK_FAZLA_ISTEK'
    fehler.status = 429
    fehler.daten = e429
    if (allgemein) window.dispatchEvent(new CustomEvent('kb-cok-istek'))
    throw fehler
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    // Die API antwortet mit dem Feld `hata` (tuerkisch), einzelne aeltere
    // Routen mit `message` oder `error`. Vorher wurde nur `message` gelesen —
    // deshalb kam beim Nutzer IMMER der nichtssagende Text "Hata oluştu" an,
    // auch wenn der Server genau geschrieben hatte, was fehlt.
    const e = err as { hata?: string; message?: string; error?: string }
    // Moderasyon (07.12.2026): Servertext über t() übersetzen (TR = Schlüssel, Rückfall TR) und den
    // Fehlercode (z. B. 'kufur', 'yasakli_urun') mitgeben, damit Masken gezielt reagieren können.
    const fehler: Error & { kod?: string } = new Error(e.hata ? hataMetni(e) : (e.message || e.error || t('Hata oluştu')))
    fehler.kod = (err as { kod?: string }).kod
    // Paket 26-K: Kimlik-Sperre des Servers → Hinweis mit Knopf „Kimliğini doğrula“ (components/kb/KimlikGerekliModal)
    if (res.status === 403 && fehler.kod === 'KIMLIK_GEREKLI') {
      window.dispatchEvent(new CustomEvent('kb-kimlik-gerekli', { detail: { mesaj: (err as { mesaj?: string }).mesaj } }))
    }
    // 23.12.2026: Privatkonto an einer Grenze → Hinweisfenster zum Firmenkonto (components/kb/FirmaModal)
    if ((err as { firma_oneri?: boolean }).firma_oneri) firmaOner({ kod: fehler.kod, sinir: (err as { sinir?: number; max?: number }).sinir ?? (err as { max?: number }).max })
    // Kupon (08.12.2026): ganze Antwort mitgeben (kupon_hata + Parameter für die Übersetzung)
    ;(fehler as Error & { daten?: unknown; status?: number }).daten = err
    ;(fehler as Error & { status?: number }).status = res.status
    throw fehler
  }
  if (res.status === 204) return undefined as T
  return res.json()
}

/** Fix 35: Servertexte mit Zahl (Grenzen aus Sistem Ayarları) – Vorlage statt Fertigtext übersetzen */
const SAYILI_HATA: Record<string, string> = {
  ILAN_SAAT_SINIRI: 'Saatte en fazla {n} ilan verebilirsin. Lütfen biraz sonra tekrar dene.',
  ILAN_GUN_SINIRI: 'Günde en fazla {n} ilan verebilirsin. Lütfen yarın tekrar dene.',
  ILAN_AKTIF_SINIRI: 'Aynı anda en fazla {n} ücretsiz ilanın yayında olabilir. Aynı üründen birden fazla varsa ilanda adet gir.',
  ILAN_YIL_SINIRI: 'Son 12 ayda {n} ilan verdin. Daha fazlası için kurumsal hesaba geçebilir veya inceleme isteyebilirsin.',
  STOK_COK: 'En fazla {n} adet girebilirsin.',
}
function hataMetni(e: { hata?: string; kod?: string; sinir?: number; max?: number; firma?: boolean }): string {
  const v = e.firma && e.kod === 'ILAN_AKTIF_SINIRI' ? 'Aynı anda en fazla {n} ilanın yayında olabilir. Daha fazlası için bir paket seçebilirsin.' : e.kod ? SAYILI_HATA[e.kod] : undefined
  const n = e.sinir ?? e.max
  return v && n != null ? t(v, { n }) : t(e.hata as string)
}

export const ve = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  del: <T>(path: string, body?: unknown) => request<T>(path, { method: 'DELETE', body }),
  postForm: <T>(path: string, body: FormData) => request<T>(path, { method: 'POST', body }),
  putForm: <T>(path: string, body: FormData) => request<T>(path, { method: 'PUT', body }),
}

// ---- Auth ----
export const authApi = {
  // turnstile: Token aus components/Turnstile.tsx (null, wenn Turnstile aus ist)
  login: (email: string, password: string, turnstile?: string | null) =>
    ve.post<{ token: string; user: User; bilgi?: string | null }>('/auth/giris', { email, password, turnstile }),
  register: (ad: string, email: string, phone: string, password: string, turnstile?: string | null) =>
    ve.post<{ token: string; user: User }>('/auth/kayit', { ad, email, phone, password, turnstile }),
  me: () => ve.get<User>('/auth/ben'),
  logoutAll: () => ve.post('/auth/cikis-tumcihaz'),
}

// ---- İlanlar ----
export const ilanlarApi = {
  getAll: (params?: Record<string, string>) => {
    const qs = params
      ? '?' + new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined)))
      : ''
    return ve.get<any>(`/ilanlar${qs}`)
  },
  getMine: () => ve.get<any>('/ilanlar/benim'),
  /** Vollstaendiger Datensatz samt Fotoliste — Quelle fuer die Bearbeiten-Maske.
   *  Die Liste aus getMine() reicht dafuer nicht: ihr fehlen kategori_slug,
   *  der Zustandscode und die Fotos. */
  getOne: (id: string) => ve.get<any>(`/ilanlar/${id}`),
  create: (form: FormData) => ve.postForm<Listing>('/ilanlar', form),
  update: (id: string, form: FormData) => ve.putForm<any>(`/ilanlar/${id}`, form),
  delete: (id: string) => ve.del(`/ilanlar/${id}`),
}

// ---- Mesajlar ----
export const mesajlarApi = {
  getChats: () => ve.get<any[]>('/mesajlar/konusmalar'),
  getChat: (id: string) => ve.get<any[]>(`/mesajlar/konusma/${id}`),
  // Route der API: POST /mesajlar/konusma/:id/mesaj (seit v1.0 stand hier der Pfad ohne
  // "/mesaj" — jede Nachricht von der Website lief in 404, E2E-Test v1.33.1)
  sendMessage: (id: string, text: string) =>
    ve.post(`/mesajlar/konusma/${id}/mesaj`, { metin: text }),
  // Sammelliste 3, Punkt 2: Kargo-Nummer teilen (nur Verkäufer) und Firmenliste (lib/kargo.js der API)
  kargoFirmalari: () => ve.get<KargoFirma[]>('/mesajlar/kargo-firmalari'),
  kargoPaylas: (id: string, firma: string, takip_no: string) =>
    ve.post(`/mesajlar/konusma/${id}/kargo`, { firma, takip_no }),
  // Paket B: Bankdaten-Karte (Verkäufer), „Bu ürünü aldım“ (Käufer) + Bestätigung (Verkäufer), neue Konversation zu einem İlan
  bankaGonder: (id: string | number) => ve.post<any>(`/mesajlar/konusma/${id}/banka`),
  aldim: (id: string | number, teslim_sekli: 'elden' | 'kargo') => ve.post<any>(`/mesajlar/konusma/${id}/aldim`, { teslim_sekli }),
  aldimOnay: (id: string | number, onay: boolean, teslim_sekli?: 'elden' | 'kargo') => ve.post<any>(`/mesajlar/konusma/${id}/aldim/onay`, { onay, teslim_sekli }),
  konusmaBaslat: (ilan_uuid: string) => ve.post<any>('/mesajlar/konusma', { ilan_uuid }),
}

// ---- Banka bilgilerim (Paket B, P5) ----
export interface BankaBilgi { uygun: boolean; kayitli: boolean; iban: string; aciklama: string; hesap_sahibi: string; kurumsal: boolean; guncelleme?: string | null }
export const bankaApi = {
  oku: () => ve.get<BankaBilgi>('/banka'),
  kaydet: (iban: string, aciklama: string) => ve.put<any>('/banka', { iban, aciklama }),
  sil: () => ve.del<any>('/banka'),
}

// ---- Teklifler (Paket B, P6) ----
export const teklifApi = {
  durum: (id: number | string, status: 'kabul' | 'reddedildi' | 'karsi' | 'karsi_kabul' | 'karsi_red', karsi_fiyat?: number) =>
    ve.put<any>(`/teklifler/${id}`, { status, karsi_fiyat }),
  ver: (ilan_uuid: string, teklif_fiyat: number, mesaj?: string) => ve.post<any>('/teklifler', { ilan_uuid, teklif_fiyat, mesaj }),
  konusma: (id: number | string) => ve.post<{ konusma_id: number }>(`/teklifler/${id}/konusma`),
}

// ---- Geri bildirim (Paket B, P13) ----
export const geriBildirimApi = {
  gonder: (d: { kategori: string; konu?: string; metin: string; email?: string; ilan_uuid?: string; konusma_id?: number | string }) => ve.post<any>('/geri-bildirim', d),
  oneriler: () => ve.get<{ oneriler: { ilan_uuid: string; konusma_id: number; konu: string }[] }>('/geri-bildirim/oneriler'),
}
/** Kargo-Firma: `takip` = offizielle Takip-Seite; `derin` = Muster mit {no}, falls die Seite die Nummer in der Adresse annimmt. */
export interface KargoFirma { kod: string; ad: string; takip: string; derin?: string | null }
export const kargoLink = (f: KargoFirma | undefined, no: string) =>
  !f ? '' : f.derin ? f.derin.split('{no}').join(encodeURIComponent(no)) : f.takip

// ---- Engelle + Şikayet aus dem Chat (Stufe G3) ----
export const engelApi = {
  liste: () => ve.get<{ engellenenler: { id: string; ad: string; created_at: string }[] }>('/engel'),
  engelle: (kullaniciId: string) => ve.post('/engel', { kullanici_id: kullaniciId }),
  kaldir: (kullaniciId: string) => ve.del(`/engel/${kullaniciId}`),
  sohbetSikayet: (konusmaId: string | number, sikayet_tipi: string, aciklama?: string) =>
    ve.post('/sikayet', { konusma_id: Number(konusmaId), sikayet_tipi, aciklama }),
}

// ---- Bildirimler (v1.35) ----
export interface Bildirim {
  id: number
  tip: string
  baslik: string
  icerik: string | null
  link: string | null
  okundu: boolean
  olusturma_tarihi: string
  /** Fix 7: Vorschaubild des İlan (nur Typen mit Produktvorschau und nur, solange das İlan öffentlich ist) */
  resim?: string | null
  /** Fix 7: İlan nicht mehr öffentlich → Klick zeigt eine Meldung statt eines toten Links */
  ilan_kapali?: boolean
}
export interface BildirimOzet { bildirim: number; mesaj: number }
export const bildirimlerApi = {
  liste: () => ve.get<{ bildirimler: Bildirim[]; okunmamis: number; mesaj_okunmamis: number }>('/bildirimler'),
  ozet: () => ve.get<BildirimOzet>('/bildirimler/ozet'),
  oku: (id: number) => ve.put(`/bildirimler/${id}/oku`, {}),
  tumunuOku: () => ve.put('/bildirimler/tumu-oku', {}),
}

// ---- Favoriler ----
export const favorilerApi = {
  /**
   * Die Route antwortet mit `{ ilanlar: [...] }`, nicht mit einem Array — die
   * frühere Typzusage `Listing[]` war schlicht falsch. Das Dashboard setzte
   * das Objekt direkt als Liste: `length` war undefined, der Leerzustand griff
   * nicht, und `.map(...)` warf beim Rendern. Ergebnis war eine weisse Seite.
   * Hier wird ausgepackt UND abgebildet, damit Aufrufer echte Listings
   * bekommen — die Rohzeilen tragen baslik/fiyat, nicht title/price.
   */
  getAll: async (): Promise<Listing[]> => {
    const d = await ve.get<any>('/favoriler')
    const roh = Array.isArray(d) ? d : (d && Array.isArray(d.ilanlar) ? d.ilanlar : [])
    return roh.map(ilanZuListing)
  },
  add: (id: string) => ve.post(`/favoriler/${id}`),
  remove: (id: string) => ve.del(`/favoriler/${id}`),
}

// ---- Ayarlar ----
export const ayarlarApi = {
  get: () => ve.get<any>('/ayarlar'),
  update: (data: any) => {
    const token = localStorage.getItem('sg_token')
    return fetch(`${BASE}/ayarlar`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      credentials: 'include',
      body: JSON.stringify(data),
    }).then((r) => {
      if (!r.ok) return r.json().then((e) => { throw new Error(e.message || 'Hata') })
      return r.status === 204 ? undefined : r.json()
    })
  },
}

// ---- KYC ---- (Stufe D2: Selfie-KYC entfernt, /api/kyc antwortet 410)

// ---- GSM ----
export const gsmApi = {
  // smsOtomatikHazirla: Autoerkennung lauscht schon, bevor die SMS kommt (App 0.7.1)
  gonder: (phone?: string) => { smsOtomatikHazirla(); return ve.post<any>('/gsm/gonder', phone ? { phone } : undefined) },
  // Die API liest `kod` (vorher sendete das Frontend `code` → immer „Kod hatalı“)
  dogrula: (code: string) => ve.post<any>('/gsm/dogrula', { kod: code }),
}

// ---- Profile ----
export const profileApi = {
  uploadAvatar: (blob: Blob) => {
    const form = new FormData()
    form.append('avatar', blob, 'avatar.webp')
    return ve.postForm<any>('/users/avatar', form)
  },
  updateProfile: (data: any) => ve.put<any>('/users/profil', data),
}

// ---- Adresler ----
export const adreslerApi = {
  getAll: () => ve.get<any[]>('/adresler'),
  create: (data: any) => ve.post<any>('/adresler', data),
  update: (id: string | number, data: any) => ve.put<any>(`/adresler/${id}`, data),
  delete: (id: string | number) => ve.del(`/adresler/${id}`),
}

// ---- Değerlendirmeler ----
export const degerlendirmeApi = {
  getStats: () => ve.get<any>('/degerlendirme/istatistik'),
  // G1: Käufer <-> Verkäufer
  kullanici: (id: string, rol?: 'satici' | 'alici') => ve.get<any>(`/degerlendirme/kullanici/${encodeURIComponent(id)}${rol ? `?rol=${rol}` : ''}`),
  benim: (tur: 'aldiklarim' | 'verdiklerim') => ve.get<any>(`/degerlendirme/benim?tur=${tur}`),
  bekleyen: () => ve.get<any>('/degerlendirme/bekleyen'),
  yaz: (d: { ilan_uuid: string; degerlendirilen_id: string; puan: number; yorum?: string; urun_puan?: number; iletisim_puan?: number;
    guvenilirlik_puan?: number; teslimat_puan?: number; teslim_sekli?: 'elden' | 'kargo'; ad_gosterim?: 'adimla' | 'kisaltilmis' | 'anonim' }) => ve.post<any>('/degerlendirme', d),
  portalDavet: (d: { ilan_uuid: string; karsi_id: string; kabul: boolean; dil: string }) => ve.post<any>('/degerlendirme/portal-davet', d),
  cevap: (id: number, cevap: string) => ve.post<any>(`/degerlendirme/${id}/cevap`, { cevap }),
  sikayet: (id: number, neden: string, aciklama?: string) => ve.post<any>(`/degerlendirme/${id}/sikayet`, { neden, aciklama }),
}

// ---- Destek ----
export const destekApi = {
  sendBot: (mesaj: string, konuId?: string) =>
    ve.post<any>('/destek/bot', { mesaj, konu_id: konuId }),
  sendTicket: (data: any) => ve.post<any>('/destek/ticket', data),
  sendOneri: (data: any) => ve.post<any>('/destek/oneri', data),
  getWhatsapp: () => ve.get<any>('/whatsapp-ayar'),
}

// ---- Abonelik ----
export const abonelikApi = {
  getPaketler: () => ve.get<any>('/abonelik/paketler'),
}

// ---- Ödeme (Etappe 1 Zahlung, 07.12.2026): Paketkauf über iyzico Checkout Form ----
// baslat nutzt ein eigenes fetch, damit die Feldliste bei 400 (alanlar) beim Formular ankommt.
// ---- Fix 22: „İlanlarımı indir“ (kostenloser Export der eigenen İlanlar als ZIP) ----
export interface DisaAktarimDurum {
  id: number; durum: 'hazirlaniyor' | 'hazir' | 'hata' | 'silindi'; url?: string; hata?: string
  son_gecerlilik?: string; ilan_sayisi?: number; foto_sayisi?: number; boyut?: number
}
export const disaAktarimApi = {
  /** Auftrag anlegen (3 je 24 h). url = kurzlebiger Download-Link mit Zufalls-Token. */
  baslat: () => ve.post<DisaAktarimDurum>('/ilan-disa-aktarim', { dil: aktifDil() }),
  durum: (id: number) => ve.get<DisaAktarimDurum>(`/ilan-disa-aktarim/${id}`),
  /** Datei holen. Web: direkter Link (Browser lädt herunter, auch große Dateien).
   *  App-WebView kann weder Blob- noch Anhang-Links speichern.
   *  Fix 26 (Handy-Test 0.27: App öffnete Chrome und legte die ZIP in Downloads ab): ab App 0.28.0 lädt die App
   *  die ZIP nativ in ihren Speicher und öffnet den Android-Teilen-Dialog (KapBeniCihaz.dosyaPaylas).
   *  Ältere Apps: Web-Share mit Datei, sonst Link im System-Browser (wie bisher). */
  indir: async (url: string) => {
    const ad = `kapbeni-ilanlarim-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.zip`
    if (IST_APP) {
      try {
        if (await dosyaPaylas(mutlakUrl(url), ad, 'application/zip', t('İlanlarımı indir'))) return
      } catch { throw new Error(t('İndirme başlatılamadı.')) }
      const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean }
      if (typeof File !== 'undefined' && nav.canShare) {
        const r = await fetch(url)
        if (!r.ok) throw new Error(t('İndirme başlatılamadı.'))
        const datei = new File([await r.blob()], ad, { type: 'application/zip' })
        if (nav.canShare({ files: [datei] })) { await nav.share({ files: [datei], title: ad }).catch(() => {}); return }
      }
      window.open(mutlakUrl(url), '_system')
      return
    }
    const a = document.createElement('a'); a.href = url; a.download = ad; a.rel = 'noopener'
    document.body.appendChild(a); a.click(); a.remove()
  },
}

export const odemeApi = {
  config: () => ve.get<any>('/odeme/config'),
  faturaBilgisi: () => ve.get<any>('/odeme/fatura-bilgisi'),
  onizleme: (paketId: number, kupon?: string) =>
    ve.get<any>(`/odeme/paket/onizleme?paket_id=${encodeURIComponent(String(paketId))}${kupon ? `&kupon_kodu=${encodeURIComponent(kupon)}` : ''}`),
  baslat: async (data: any) => {
    const token = localStorage.getItem('sg_token')
    const r = await fetch('/api/odeme/paket/baslat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(data),
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) { const e: any = new Error(d.hata ? t(d.hata) : t('Ödeme başlatılamadı.')); e.daten = d; throw e }
    return d
  },
  siparis: (no: string) => ve.get<any>(`/odeme/siparis/${encodeURIComponent(no)}`),
  siparislerim: () => ve.get<any[]>('/odeme/siparislerim'),
  /** Fix-Paket 2 (Punkt 17): bezahlte Bestellung selbst stornieren (Betrag/Abzug kommen aus siparislerim[].iptal) */
  iptal: (no: string, body: { sebep: string; not?: string; onay: true }) => ve.post<any>(`/odeme/siparis/${encodeURIComponent(no)}/iptal`, body),
  /** Fix 24: İade talebi für ein noch nicht gestartetes Paket (14 Tage, volle Erstattung, Admin bearbeitet) */
  iadeTalebi: (no: string, body: { not?: string; onay: true }) => ve.post<any>(`/odeme/siparis/${encodeURIComponent(no)}/iade-talebi`, body),
  /** Fix-Paket 2 (Punkt 11): Rechnungs-PDF des eigenen Auftrags (Bearer, nur Eigentümer) als Datei.
   *  Web: Download über Blob-Link. App-WebView kann Blob-Links nicht speichern → Teilen-Dialog, wenn möglich. */
  faturaIndir: async (no: string) => {
    const token = localStorage.getItem('sg_token')
    const r = await fetch(`/api/odeme/siparis/${encodeURIComponent(no)}/fatura`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
    if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.hata ? t(d.hata) : t('Fatura indirilemedi.')) }
    const blob = await r.blob()
    const ad = `fatura-${no}.pdf`
    const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean }
    if (IST_APP && typeof File !== 'undefined' && nav.canShare) {
      const datei = new File([blob], ad, { type: 'application/pdf' })
      if (nav.canShare({ files: [datei] })) { await nav.share({ files: [datei], title: ad }).catch(() => {}); return }
    }
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = ad; a.rel = 'noopener'
    document.body.appendChild(a); a.click(); a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 30000)
  },
}

// ---- Types ----
export interface User {
  id: string
  ad?: string
  soyad?: string
  email?: string
  phone?: string
  telefon?: string
  avatar_url?: string
  hesap_tipi?: 'bireysel' | 'kurumsal'
  kvkk_onay?: boolean
  gsm_onay?: boolean
  phone_verified?: boolean
  kyc_durum?: string
  kyc_durumu?: string
  takma_ad?: string
  takma_ad_aktif?: boolean
  sehir?: string
  ilce?: string
  hakkinda?: string
  firma_adi?: string
  vkn?: string
  vergi_dairesi?: string
  mersis_no?: string
  /** Kundennummer KP-JJJJ-NNNNNNN (Auftragssammlung L). */
  musteri_no?: string
  created_at?: string
  durum?: string
  silinme_istegi?: string | null
  test_verisi?: boolean
  ticari_adres?: string
  yetkili_kisi?: string
  sektor?: string
}

export interface Listing {
  id: string
  title: string
  price: number
  category: string        // Anzeigename, z.B. "Araba"
  categorySlug?: string   // DB-Slug, z.B. "araba" — hiergegen filtert die UI
  location: string
  date: string
  image: string
  description: string
  sellerName: string
  sellerPhone: string
  isFavorite: boolean
  condition: string
  /** Zustandscode (sifir | yeni_gibi | …) — für Filter wie „Sıfır“ (UI A Stufe 1) */
  durumKod?: string
  /** Anlagezeit als ISO-Text — Sortierung „Taze ilanlar“ (UI A Stufe 1) */
  createdAt?: string
  /** Kategorie-Merkmale alan_adi → Wert aus GET /ilanlar (Fachfilter der Ergebnisseite, UI A Stufe 2) */
  ozellik?: Record<string, string>
  /** İlan hat ein Video (Filter „Videolu“) */
  hasVideo?: boolean
  /** „Pazarlık payı var“ (true) oder „Sabit fiyat“ (false); fehlt bei Quellen ohne das Feld (z. B. Suche) — dann kein Etikett (Stufe A) */
  pazarlik?: boolean
  /** Muster-/Test-İlan (ilanlar.test_verisi, Stufe D3) oder Örnek-Vitrin (Fix 29) — Etikett „Örnek“ auf Karte und Detail */
  ornek?: boolean
  /** Fix 29: Örnek-Vitrin (ilanlar.ornek_vitrin) – Mesaj/Teklif/Kauf/Takip gesperrt, Hinweis „Sen de ilan ver!“ */
  ornekVitrin?: boolean
  /** G1: Verkäuferschnitt (nur „satıcı olarak“, nur sichtbare Bewertungen) + Anzahl; fehlt = keine Bewertung */
  saticiPuan?: number
  saticiPuanSay?: number
  /** Süper İlan (Sitzung 21): nur echte, laufende Hervorhebung (API-Feld `super` bzw. boost_type='super' + boost_bitis) */
  super?: boolean
  /** Ende der Süper-Laufzeit (ISO), falls die Quelle es liefert – Restlaufzeit sieht nur der Besitzer */
  boostBitis?: string | null
  /** Fix-Paket 2: false = nicht (mehr) öffentlich (nur Favoritenliste liefert das Feld); ilanDurum für das Etikett */
  yayinda?: boolean
  ilanDurum?: string
  /** Fix 35: verfügbare bzw. als verkauft gemeldete Stückzahl (nur wenn die Quelle sie liefert) */
  stok?: number
  satilan?: number
  /** Fix 9 (G2): İlan eines Gewerbekontos (API-Feld satici_tipi='kurumsal') → Abzeichen „Kurumsal satıcı“ auf der Karte */
  kurumsal?: boolean
}

/** Etikett Fiyat türü (Stufe A, Punkt 8). Teklif gibt es nur bei „Pazarlık payı var“. */
export function fiyatTuru(pazarlik?: boolean): string {
  return pazarlik === undefined ? '' : pazarlik ? t('Pazarlık payı var') : t('Sabit fiyat')
}

/** Anlagezeit aus der API (ISO-Text oder Millisekunden aus Meilisearch) → ISO-Text. */
function zeitIso(v: unknown): string | undefined {
  if (v == null || v === '') return undefined
  const d = new Date(typeof v === 'number' || /^\d+$/.test(String(v)) ? Number(v) : String(v))
  return isNaN(d.getTime()) ? undefined : d.toISOString()
}

/** Relative Zeit auf Türkisch: „Bugün“, „Dün“, „3 gün önce“, „2 hafta önce“, sonst Datum. */
export function zamanOnce(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const gun = Math.floor((Date.now() - d.getTime()) / 86400000)
  if (gun <= 0) return t('Bugün')
  if (gun === 1) return t('Dün')
  if (gun < 7) return t('{gun} gün önce', { gun })
  if (gun < 30) return t('{n} hafta önce', { n: Math.floor(gun / 7) })
  return d.toLocaleDateString(yerel(), { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * Einheitlicher Zustand fuer alle Kategorien (Auftragssammlung M), 4 Stufen.
 * Dieselben Codes prueft die API (api/src/lib/ozellik.js) und die DB
 * (CHECK ilanlar_durum_check). 'ikinci_el' ist seit v1.12 auf 'kullanilmis'
 * umgeschluesselt und steht hier nur noch, damit alte Zwischenstaende lesbar bleiben.
 */
export const DURUM_SECENEKLERI: { kod: string; etiket: string; aciklama: string }[] = [
  { kod: 'sifir', etiket: 'Sıfır', aciklama: 'Hiç kullanılmamış, kutusu açılmamış' },
  { kod: 'yeni_gibi', etiket: 'Yeni gibi', aciklama: 'Çok az kullanılmış, iz yok' },
  { kod: 'az_kullanilmis', etiket: 'Az kullanılmış', aciklama: 'Hafif kullanım izleri olabilir' },
  { kod: 'kullanilmis', etiket: 'Kullanılmış', aciklama: 'Belirgin kullanım izleri var' },
]
export const DURUM_ETIKET: Record<string, string> = {
  sifir: 'Sıfır', yeni_gibi: 'Yeni gibi', az_kullanilmis: 'Az kullanılmış', kullanilmis: 'Kullanılmış',
  ikinci_el: 'Kullanılmış',
}
/** Kurzform fuer enge Karten. */
export const DURUM_KISA: Record<string, string> = {
  sifir: 'Sıfır', yeni_gibi: 'Yeni gibi', az_kullanilmis: 'Az kull.', kullanilmis: 'Kullanılmış',
  ikinci_el: 'Kullanılmış',
}

/**
 * Eine Inseratszeile der API in die Listing-Form bringen.
 *
 * Liegt hier und nicht in App.tsx, weil inzwischen mehrere Stellen aus
 * API-Antworten Karten bauen (Detail-Direktaufruf, "Benzer Ilanlar"). Zwei
 * Kopien waeren zwei Orte, an denen ein neues Feld vergessen werden kann.
 */
/** Preis-Einheit aus den Merkmalen: Kiralama `fiyat_birimi` (Günlük/Haftalık/Aylık → /gün, /hafta, /ay),
 *  Fabrika Satışı `satis_birimi` (Adet/Koli/… → / adet). Leer, wenn nichts gesetzt ist (UI A Stufe 2). */
export function fiyatBirimiEk(oz?: Record<string, string> | null): string {
  if (!oz) return ''
  const b = String(oz.fiyat_birimi || '').trim()
  const M: Record<string, string> = { 'Günlük': '/gün', 'Haftalık': '/hafta', 'Aylık': '/ay' }
  if (b) return (M[b] ? t(M[b]) : '') || '/ ' + b.toLocaleLowerCase('tr-TR')
  const s = String(oz.satis_birimi || '').trim()
  if (s) return '/ ' + s.toLocaleLowerCase('tr-TR')
  // Emlak (Stufe A): Kiralık = Monatsmiete, Günlük Kiralık = Tagespreis — wie die Beschriftung in İlan ver
  const tip = String(oz.ilan_tipi || '').trim()
  return tip === 'Kiralık' ? t('/ay') : tip === 'Günlük Kiralık' ? t('/gün') : ''
}

export const ilanZuListing = (d: any): Listing => {
  const createdAt = zeitIso(d.created_at)
  return {
  id: String(d.uuid || d.id),
  title: d.baslik || '',
  price: Number(d.fiyat) || 0,
  category: d.kategori_ad ? tk(d.kategori_ad) : '', // Anzeigename übersetzt (katalog.ts)
  categorySlug: d.kategori_slug || '',
  location: [d.ilce, d.sehir].filter(Boolean).join(', '),
  date: zamanOnce(createdAt),
  image: d.ana_foto || d.foto_url || (d.fotograflar && d.fotograflar[0]?.url) || '',
  description: d.aciklama || '',
  sellerName: [d.ad, d.soyad].filter(Boolean).join(' ') || t('Satıcı'),
  sellerPhone: d.satici_telefon || '', // Sammelliste 2: nur wenn der Verkäufer es freigibt
  isFavorite: false,
  condition: DURUM_ETIKET[d.durum] || '',
  durumKod: d.durum || '',
  createdAt,
  ozellik: d.ozellik_degerleri && typeof d.ozellik_degerleri === 'object' ? d.ozellik_degerleri : undefined,
  hasVideo: !!d.has_video,
  pazarlik: typeof d.pazarlik === 'boolean' ? d.pazarlik : undefined,
  // Fix 31 (Punkt 5): Schild „Örnek“ nur für Örnek-Vitrin (ornek_vitrin) – dieselbe Regel wie die Sperre von
  // Mesaj/Teklif/Takip (Server lib/ornekVitrin.js). Testkonto-İlanlar (test_verisi) sind normale İlanlar ohne Schild.
  ornek: d.ornek_vitrin === true,
  ornekVitrin: d.ornek_vitrin === true || undefined,
  saticiPuan: Number(d.satici_puan_say) > 0 ? Number(d.satici_puan_ort) : undefined,
  saticiPuanSay: Number(d.satici_puan_say) || 0,
  // Süper: Feld `super` hat Vorrang; sonst boost_type='super' mit Ende in der Zukunft (keine Altfelder vitamin_tier/one_cikarildi)
  super: d.super === true || (d.super !== false && d.boost_type === 'super' && !!d.boost_bitis && new Date(d.boost_bitis).getTime() > Date.now()),
  boostBitis: d.boost_bitis || null,
  yayinda: typeof d.yayinda === 'boolean' ? d.yayinda : undefined,
  ilanDurum: d.ilan_durum || undefined,
  stok: d.stok_adet != null ? Number(d.stok_adet) : undefined,
  satilan: d.satilan_adet != null ? Number(d.satilan_adet) : undefined,
  kurumsal: d.satici_tipi === 'kurumsal' || d.hesap_tipi === 'kurumsal' || undefined,
  }
}

export interface Chat {
  id: string
  listingId?: string
  baslik?: string
  alici_id?: string
  alici_ad?: string
  satici_ad?: string
  son_mesaj?: string
  unread?: boolean
}

export interface Message {
  id: string
  sender?: string
  text?: string
  metin?: string
  timestamp?: string
  gonderen_id?: string
}

// ---- Satıcı (öffentliches Verkäuferprofil) ----
export const saticiApi = {
  getProfil: (id: string) => ve.get<any>(`/satici/${id}/profil`),
  getIlanlar: (id: string) => ve.get<any>(`/satici/${id}/ilanlar`),
}

// ---- Kayıtlı Aramalar (gespeicherte Suchen) ----
export const kayitliAramaApi = {
  getAll: () => ve.get<any[]>('/kayitli-aramalar'),
  save: (data: { arama_terimi?: string | null; kategori_id?: string | null; fiyat_min?: number | null; fiyat_max?: number | null }) =>
    ve.post<any>('/kayitli-aramalar', data),
  delete: (id: string | number) => ve.del(`/kayitli-aramalar/${id}`),
  toggleBildirim: (id: string | number) => ve.put<any>(`/kayitli-aramalar/${id}/bildirim`, {}),
}

/** Sammelliste 2, Punkt 9: CSS-Klasse des Zustandsabzeichens (jede Stufe eigene Farbe, siehe kb.css .kb-badge.*) */
export function durumSinifi(kod?: string | null): string {
  return ({ sifir: ' new', yeni_gibi: ' yg', az_kullanilmis: ' azk', kullanilmis: ' kul', ikinci_el: ' kul' } as Record<string, string>)[kod || ''] || ''
}
