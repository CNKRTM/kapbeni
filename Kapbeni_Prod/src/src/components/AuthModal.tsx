// AuthModal.tsx — Giriş / Kayıt im Stil „Entwurf A Pazar“ (UI A Stufe 2, Vorlage docs/ui_entwurf/entwurf-a-giris.html)
// Reiter: Giriş | Bireysel | Kurumsal. Gegen /api/auth/* (giris, kayit, kurumsal-kayit), Turnstile bleibt.
// Regel Burak: einzige Prüfung ist die Kimlik des Verkäufers (bei Kurumsal die des Yetkili). Telefon freiwillig,
// keine SMS-/Firmenprüfung, kein „ayrıca incelenir“. Paket A (P14, 06.12.2026): Die Kayıt hat KEIN T.C.-Feld
// mehr (auch kein Doğum yılı). Die Kimlik wird erst zum Verkaufen in der App per Chip geprüft.
// Login-Effekte nach Santral (v1.36) bleiben: Glaskarte, Lichtstreifen, Schütteln, Einklappen beim Login.
import { useEffect, useRef, useState } from 'react'
import { KbMehrHinweis } from './kb/KbScrollHint'
import { useAuth } from '../context/AuthContext'
import { ve } from '../api'
import TelefonInput from './TelefonInput'
import { telefonNormalize, vergiNoGecerli, vknGecerli, TELEFON_HATA, VKN_HATA, TCKN_HATA,
  isletmeTelefonNormalize, isletmeTelefonMaske, ISLETME_TEL_HATA, unvanHata, adresHata, vergiDairesiHata } from '../lib/dogrula'
import Turnstile, { useAuthYapilandirma } from './Turnstile'
import { IST_APP, KapBeniGiris, iptalMi } from '../lib/app'
import { useGeriKapat } from '../lib/geriTusu'
import { t } from '../lib/dil'
import { useKategoriAgac } from '../data/kategoriAgac'
import { gbHinweis } from '../lib/girisBaglantisi'
import OtpGiris from './kb/OtpGiris'
import { smsOtomatikHazirla } from '../lib/smsOtomatik'
import AcKapat from './kb/AcKapat'

// Offizielles Google-„G“ (Pfade/Farben unverändert aus Googles Sign-in-Branding, GSI). Nicht umfärben,
// nicht verzerren, immer auf weißem Grund (Google Sign-In Branding Guidelines).
const GoogleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    <path fill="none" d="M0 0h48v48H0z" />
  </svg>
)

// Apple-Logo (Sign in with Apple, HIG): weißes Logo auf schwarzem Grund, nicht umfärben/verzerren.
// Für die endgültige Fassung kann die Datei aus Apples „Sign in with Apple“-Ressourcen eingesetzt werden.
const AppleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path fill="#fff" d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
  </svg>
)

// 'sifre' = Şifremi unuttum, 'yeni' = neues Passwort über den Link aus der Mail (E2E 1)
type Tab = 'giris' | 'kayit' | 'kurumsal' | 'sifre' | 'yeni'

interface Props {
  isOpen: boolean
  onClose: () => void
  initialTab?: Tab
  /** Token aus #/yeni-sifre?t=… (App entfernt ihn sofort aus der Adresse) */
  sifirlamaToken?: string | null
  /** Fehlertext nach Rückkehr vom Google-Login (App liest #/?giris_hata=…) */
  startHata?: string | null
}

const EPOSTA_OK = (v: string) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v.trim())

/** Grobe Stärke für die Anzeige (0–4), keine Pflicht außer min. 8 Zeichen. */
function sifreGuc(s: string) {
  let n = 0
  if (s.length >= 8) n++
  if (/\d/.test(s)) n++
  if (/[A-ZÇĞİÖŞÜ]/.test(s) && /[a-zçğıöşü]/.test(s)) n++
  if (s.length >= 12 || /[^\wçğıöşüÇĞİÖŞÜ]/.test(s)) n++
  return n
}

export default function AuthModal({ isOpen, onClose: onCloseProp, initialTab, sifirlamaToken, startHata }: Props) {
  // Browser-Zurück schließt das Fenster; X/Escape gehen per history.back() (K, v1.30)
  const onClose = useGeriKapat(isOpen, onCloseProp, { escape: true })
  const bodyRef = useRef<HTMLDivElement>(null)
  const { login, loginWithToken, refreshUser } = useAuth()
  // Fix 20: Araç/Emlak ausgeblendet (Admin-Schalter) → Kurumsal-Text ohne „galeri, emlak ofisi“
  const { kategoriler } = useKategoriAgac()
  const aracEmlakSichtbar = kategoriler.some((k) => k.id === 'araba' || k.id === 'emlak')
  const [tab, setTab] = useState<Tab>(initialTab || 'giris')
  // Banner der Startseite öffnet direkt „Kurumsal“; nach dem Schließen startet das Fenster wieder mit Giriş
  useEffect(() => {
    if (!isOpen || initialTab !== 'kurumsal') return
    setTab('kurumsal')
    return () => setTab('giris')
  }, [isOpen, initialTab])
  const [showPass, setShowPass] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(startHata || '')
  const [notice, setNotice] = useState('')
  // Turnstile (Admin → Entegrasyonlar): Token je Ansicht, nach Fehlschlag neu holen
  const [tsToken, setTsToken] = useState<string | null>(null)
  const [tsSifirla, setTsSifirla] = useState(0)
  const tsYenile = () => setTsSifirla((n) => n + 1)
  // Google-Login: sichtbar, aber erst aktiv, wenn Entegrasyonlar es freigibt (v1.21)
  const authCfg = useAuthYapilandirma()
  const googleAktif = !!authCfg?.google?.aktif
  // Apple-Login (v1.60): sichtbar, aktiv sobald Entegrasyonlar → apple_musteri live und vollständig ist
  const appleAktif = !!authCfg?.apple?.aktif

  // Giriş
  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')

  // Gemeinsame Kayıt-Felder (Bireysel und Kurumsal teilen E-posta, Telefon, Şifre)
  const [ad, setAd] = useState('')
  const [soyad, setSoyad] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [sozlesme, setSozlesme] = useState(false)
  // Kurumsal
  const [firmaAdi, setFirmaAdi] = useState('')
  const [vkn, setVkn] = useState('')
  const [vergiDairesi, setVergiDairesi] = useState('')
  const [yetkili, setYetkili] = useState('')
  // G2: weitere Pflicht-/Kann-Angaben für „Kayıtlı satıcı“ (Rest im Hesabım nachtragbar)
  const [isletmeTuru, setIsletmeTuru] = useState<'sirket' | 'sahis' | 'esnaf'>('sirket')
  const [adres, setAdres] = useState('')
  const [isTel, setIsTel] = useState('')
  const [sicil, setSicil] = useState('')
  const [oda, setOda] = useState('')
  const [mersis, setMersis] = useState('')
  const [kep, setKep] = useState('')
  const [bad, setBad] = useState<string[]>([])
  // Fehlertext je Feld (Kurumsal, v1.60): erscheint beim Verlassen des Feldes direkt darunter
  const [fh, setFh] = useState<Record<string, string>>({})
  // Şifremi unuttum / Yeni şifre
  const [sifreMail, setSifreMail] = useState('')
  const [yeniSifre, setYeniSifre] = useState('')
  const [yeniSifre2, setYeniSifre2] = useState('')
  const [yeniBitti, setYeniBitti] = useState(false)
  // NetGSM OTP Stufe 2: Şifremi unuttum per SMS-Code (Eingabe E-Mail oder Handynummer)
  const [kodAdim, setKodAdim] = useState<{ maske: string | null; sure: number; giris: string } | null>(null)
  const [kodAnahtar, setKodAnahtar] = useState(0)
  const [kodToken, setKodToken] = useState<string | null>(null)
  const resetToken = sifirlamaToken || kodToken

  if (!isOpen) return null

  const switchTab = (x: Tab) => { setTab(x); setError(''); setNotice(''); setTsToken(null); setBad([]); setFh({}); if (x === 'sifre') setKodAdim(null) }

  /** Şifremi unuttum: E-Mail oder TR-Handynummer. Antwort hängt nur von der Eingabe ab (keine Konto-Erkundung). */
  const sifreIste = async (giris: string, kanal?: 'eposta') => {
    if (kanal !== 'eposta') smsOtomatikHazirla()
    const d = await ve.post<{ mesaj: string; adim: 'kod' | 'eposta'; maske?: string | null; sure?: number }>('/auth/sifre-unuttum',
      { email: giris, turnstile: tsToken, ...(kanal ? { kanal } : {}) })
    tsYenile()
    return d
  }
  const handleSifreUnuttum = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(''); setNotice('')
    const giris = sifreMail.trim()
    const tel = giris.includes('@') ? null : telefonNormalize(giris)
    if (!pruefe([['s_mail', EPOSTA_OK(giris) || !!tel, t('Geçerli bir e-posta adresi veya cep telefonu numarası gir.')]])) return
    setLoading(true)
    try {
      const d = await sifreIste(tel || giris)
      if (d?.adim === 'kod') { setKodAdim({ maske: d.maske || null, sure: d.sure || 180, giris: tel || giris }); setKodAnahtar((n) => n + 1) }
      else setNotice(t(d?.mesaj || 'Bu e-posta adresi kayıtlıysa şifre yenileme bağlantısı gönderildi.'))
    } catch (err: any) { setError(err.message || t('İstek gönderilemedi.')); tsYenile() }
    finally { setLoading(false) }
  }
  const sifreKodDogrula = async (kod: string) => {
    if (!kodAdim) return
    const d = await ve.post<{ t: string }>('/auth/sifre-kod-dogrula', { email: kodAdim.giris, kod })
    setKodToken(d.t); setKodAdim(null); setYeniBitti(false)
    setTab('yeni'); setError(''); setNotice(t('Kod doğrulandı. Şimdi yeni şifreni belirle.'))
  }
  const sifreKodTekrar = async () => {
    if (!kodAdim) return
    const d = await sifreIste(kodAdim.giris)
    setKodAdim({ ...kodAdim, maske: d.maske ?? kodAdim.maske, sure: d.sure || 180 }); setKodAnahtar((n) => n + 1)
  }
  const sifreEpostaIle = async () => {
    if (!kodAdim) return
    setError(''); setLoading(true)
    try {
      const d = await sifreIste(kodAdim.giris, 'eposta')
      setKodAdim(null); setNotice(t(d?.mesaj || 'Bu e-posta adresi kayıtlıysa şifre yenileme bağlantısı gönderildi. Bağlantı 30 dakika geçerlidir.'))
    } catch (err: any) { setError(err.message || t('İstek gönderilemedi.')) }
    finally { setLoading(false) }
  }

  const handleYeniSifre = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!pruefe([
      ['y_sifre', yeniSifre.length >= 8, t('Şifre en az 8 karakter olmalı.')],
      ['y_sifre2', yeniSifre === yeniSifre2, t('Şifreler aynı değil.')],
    ])) return
    setLoading(true)
    try {
      const d = await ve.post<{ mesaj: string }>('/auth/sifre-yenile', { t: resetToken, password: yeniSifre })
      setYeniBitti(true); setNotice(d?.mesaj ? t(d.mesaj) : t('Şifren yenilendi.'))
      setYeniSifre(''); setYeniSifre2('')
    } catch (err: any) { setError(err.message || t('Şifre yenilenemedi.')) }
    finally { setLoading(false) }
  }

  /** Pflichtfelder prüfen: markiert sie rot und meldet den ersten Fehler. */
  const pruefe = (liste: [string, boolean, string][]) => {
    const falsch = liste.filter(([, ok]) => !ok)
    setBad(falsch.map(([k]) => k))
    setFh(Object.fromEntries(falsch.map(([k, , m]) => [k, m])))
    if (falsch.length) { setError(falsch[0][2]); return false }
    return true
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!pruefe([
      ['l_mail', EPOSTA_OK(loginEmail), t('Geçerli bir e-posta adresi gir.')],
      ['l_sifre', !!loginPassword, t('Şifreni gir.')],
    ])) return
    setLoading(true)
    try {
      const bilgi = await login(loginEmail.trim(), loginPassword, tsToken)
      // Anmeldung hat einen Löschantrag widerrufen (Auftragssammlung H): Hinweis zeigen, dann schließen.
      if (bilgi) { setNotice(bilgi); setTimeout(onClose, 4000); return }
      // Fix 8a (E10): Fokus aus dem Fenster nehmen, bevor es schließt (kein Fokus/Tastatur-Rest auf einem
      // gleich entfernten Element; der nächste Klick im Header landet sicher beim Knopf)
      try { (document.activeElement as HTMLElement | null)?.blur?.() } catch { /* alt */ }
      onClose()
    } catch (err: any) {
      setError(err.message || t('Giriş yapılamadı. Bilgilerini kontrol et.'))
      tsYenile()
    } finally { setLoading(false) }
  }

  // Gemeinsame Prüfungen für beide Kayıt-Arten
  const ortakKontrol = (): [string, boolean, string][] => [
    ['mail', EPOSTA_OK(email), t('Geçerli bir e-posta adresi gir.')],
    ['tel', !phone.trim() || !!telefonNormalize(phone), t(TELEFON_HATA)],
    ['sifre', password.length >= 8, t('Şifre en az 8 karakter olmalı.')],
    ['sozlesme', sozlesme, t('Devam etmek için sözleşmeleri onayla.')],
  ]

  const nachKayit = (d: { token: string; user: any } | null) => {
    // Die Routen liefern einen Token — direkt angemeldet weitermachen.
    if (d?.token) { loginWithToken(d.token, d.user); refreshUser().catch(() => {}) }
    onClose()
  }

  const handleBireysel = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!pruefe([
      ['ad', !!ad.trim(), t('Adını gir.')],
      ['soyad', !!soyad.trim(), t('Soyadını gir.')],
      ...ortakKontrol(),
    ])) return
    setLoading(true)
    try {
      const d = await ve.post<{ token: string; user: any }>('/auth/kayit', {
        ad: ad.trim(), soyad: soyad.trim(), email: email.trim(), phone: telefonNormalize(phone) || '',
        password, turnstile: tsToken,
      })
      nachKayit(d)
    } catch (err: any) {
      setError(err.message || t('Kayıt olunamadı. Lütfen tekrar dene.'))
      tsYenile()
    } finally { setLoading(false) }
  }

  /** VKN je İşletme türü: Şirket genau 10 Ziffern mit GİB-Prüfziffer, sonst VKN (10) oder T.C. (11). */
  const vknHata = (v: string): string | null => {
    const d = v.replace(/\D/g, '')
    if (isletmeTuru === 'sirket') {
      if (d.length !== 10) return t('Vergi kimlik no 10 haneli olmalıdır ({n}/10).', { n: d.length })
      return vknGecerli(d) ? null : t('Vergi kimlik no geçersiz: kontrol hanesi tutmuyor.')
    }
    if (d.length !== 10 && d.length !== 11) return t(VKN_HATA)
    return vergiNoGecerli(d) ? null : (d.length === 10 ? t('Vergi kimlik no geçersiz: kontrol hanesi tutmuyor.') : t(TCKN_HATA))
  }
  /** Beim Verlassen eines Feldes prüfen (nur wenn schon etwas eingetragen ist). */
  const blurPruefe = (k: string, wert: string, hata: string | null) => {
    if (!wert.trim()) return
    setFh((alt) => ({ ...alt, [k]: hata || '' }))
    if (hata && !bad.includes(k)) setBad([...bad, k])
  }

  const handleKurumsal = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!pruefe([
      ['firma', !unvanHata(firmaAdi, isletmeTuru), unvanHata(firmaAdi, isletmeTuru) || ''],
      ['vkn', !vknHata(vkn), vknHata(vkn) || ''],
      ['vd', !vergiDairesiHata(vergiDairesi), vergiDairesiHata(vergiDairesi) || ''],
      ['adres', !adresHata(adres), adresHata(adres) || ''],
      ['istel', !!isletmeTelefonNormalize(isTel), t(ISLETME_TEL_HATA)],
      ['mersis', !mersis || mersis.length === 16, t('MERSİS No 16 haneli olmalıdır.')],
      ['kep', !kep.trim() || /^[^\s@]+@[^\s@]+\.kep\.tr$/i.test(kep.trim()), t('KEP adresi “.kep.tr” ile bitmelidir.')],
      ['yetkili', yetkili.trim().split(/\s+/).length >= 2, t('Yetkili kişinin adını ve soyadını gir.')],
      // Fix 11 (N3): Sicil (und bei Esnaf die Oda) sind Pflicht für „Kayıtlı satıcı“ – Server prüft dasselbe
      ['sicil', !!sicil.trim(), isletmeTuru === 'esnaf' ? t('Esnaf sicil numarasını gir.') : t('Ticaret sicil numarasını gir.')],
      ['oda', isletmeTuru !== 'esnaf' || !!oda.trim(), t('Kayıtlı olduğun odayı gir.')],
      ...ortakKontrol(),
    ])) return
    setLoading(true)
    try {
      const d = await ve.post<{ token: string; user: any }>('/auth/kurumsal-kayit', {
        firma_adi: firmaAdi.trim(), vkn, vergi_dairesi: vergiDairesi.trim(), yetkili_kisi: yetkili.trim(),
        isletme_turu: isletmeTuru, ticari_adres: adres.trim(), isletme_telefon: isletmeTelefonNormalize(isTel) || '', ticaret_sicil_no: sicil.trim(),
        oda_adi: oda.trim(), mersis_no: mersis, kep_adresi: kep.trim(),
        email: email.trim(), phone: telefonNormalize(isletmeTelefonNormalize(isTel)) || '', password,
        hesap_tipi: 'kurumsal', turnstile: tsToken,
      })
      nachKayit(d)
    } catch (err: any) {
      setError(err.message || t('Kurumsal kayıt olunamadı. Lütfen tekrar dene.'))
      tsYenile()
    } finally { setLoading(false) }
  }

  // Android-App (App-Vertrag 2): natives Plugin statt Weiterleitung. Es öffnet Google/Apple im Custom Tab,
  // tauscht den Einmalcode (POST /auth/app/tek-kod) und liefert dieselbe Antwort wie /auth/giris.
  const appOauth = async (saglayici: 'google' | 'apple') => {
    setError(''); setNotice(''); setLoading(true)
    try {
      const d = await KapBeniGiris.oauth({ saglayici })
      if (!d?.token) throw new Error('')
      loginWithToken(d.token, d.user as any)
      await refreshUser().catch(() => {})
      if (d.bilgi) { setNotice(d.bilgi); setTimeout(onClose, 4000); return }
      onClose()
    } catch (err: any) {
      if (!iptalMi(err)) setError(t('{saglayici} ile giriş yapılamadı. Lütfen tekrar dene.', { saglayici: saglayici === 'google' ? 'Google' : 'Apple' }))
    } finally { setLoading(false) }
  }
  const handleGoogle = () => {
    if (!googleAktif) return
    if (IST_APP) { appOauth('google'); return }
    window.location.href = '/api/auth/google/baslat'
  }
  const handleApple = () => {
    if (!appleAktif) return
    if (IST_APP) { appOauth('apple'); return }
    window.location.href = '/api/auth/apple/baslat'
  }

  // ── Bausteine (als Funktionen, nicht als Komponenten — sonst verlöre jedes Feld beim Tippen den Fokus) ──
  const feld = (k: string, label: string, pflicht: boolean, inhalt: React.ReactNode, hinweis?: string) => (
    <div className={`kb-f${bad.includes(k) ? ' bad' : ''}`}>
      <label htmlFor={`au_${k}`}>{label}{pflicht ? <span className="req">*</span> : <>{' '}<span className="opt">{t('isteğe bağlı')}</span></>}</label>
      {inhalt}
      {bad.includes(k) && fh[k] ? <div className="kb-f-err" role="alert">{fh[k]}</div> : hinweis && <div className="kb-f-hint">{hinweis}</div>}
    </div>
  )
  const eingabe = (k: string, wert: string, setze: (v: string) => void, o: { type?: string; ph?: string; ac?: string; im?: 'numeric' | 'email' | 'text'; max?: number; nurZiffern?: boolean; blur?: (v: string) => string | null } = {}) => (
    <div className="kb-in">
      <input id={`au_${k}`} type={o.type || 'text'} value={wert} placeholder={o.ph} autoComplete={o.ac || 'off'} inputMode={o.im} maxLength={o.max}
        aria-invalid={bad.includes(k) || undefined}
        onBlur={o.blur ? (e) => blurPruefe(k, e.target.value, o.blur!(e.target.value)) : undefined}
        onChange={(e) => { setze(o.nurZiffern ? e.target.value.replace(/\D/g, '') : e.target.value); if (bad.includes(k)) setBad(bad.filter((x) => x !== k)) }} />
    </div>
  )
  // İşletme telefonu: festes Präfix +90, Maske „XXX XXX XX XX“ (Festnetz/Mobil) bzw. „444 XX XX“
  const isTelFeld = (
    <div className="kb-in">
      <span className="kb-in-pre" aria-hidden="true">+90</span>
      <input id="au_istel" type="tel" inputMode="numeric" autoComplete="tel-national" value={isTel} placeholder="212 123 45 67" maxLength={13}
        aria-invalid={bad.includes('istel') || undefined}
        onBlur={(e) => blurPruefe('istel', e.target.value, isletmeTelefonNormalize(e.target.value) ? null : t(ISLETME_TEL_HATA))}
        onChange={(e) => { setIsTel(isletmeTelefonMaske(e.target.value)); if (bad.includes('istel')) setBad(bad.filter((x) => x !== 'istel')) }} />
    </div>
  )
  const sifreFeld = (k: string, wert: string, setze: (v: string) => void, ac: string, staerke: boolean) => (
    <>
      <div className="kb-in">
        <input id={`au_${k}`} type={showPass ? 'text' : 'password'} value={wert} autoComplete={ac}
          onChange={(e) => { setze(e.target.value); if (bad.includes(k)) setBad(bad.filter((x) => x !== k)) }} />
        <button type="button" className="eye" onClick={() => setShowPass(!showPass)} aria-label={showPass ? t('Şifreyi gizle') : t('Şifreyi göster')}>
          {showPass ? t('Gizle') : t('Göster')}
        </button>
      </div>
      {staerke && (
        <>
          <div className="kb-pw" aria-hidden="true">{[0, 1, 2, 3].map((n) => <i key={n} className={n < sifreGuc(wert) ? `on g${sifreGuc(wert)}` : ''} />)}</div>
          <div className="kb-f-hint">{t('En az 8 karakter; bir rakam ve bir büyük harf önerilir.')}</div>
        </>
      )}
    </>
  )
  const telefonFeld = (
    <div className="kb-in">
      <TelefonInput id="au_tel" value={phone} onChange={(v) => { setPhone(v); if (bad.includes('tel')) setBad(bad.filter((x) => x !== 'tel')) }}
        hataGoster={false} placeholder="+90 5XX XXX XX XX" className="kb-in-tel" />
    </div>
  )
  const sozlesmeBlock = (kurumsal: boolean) => (
    <>
      <label className={`kb-chk${bad.includes('sozlesme') ? ' bad' : ''}`}>
        <input type="checkbox" checked={sozlesme} onChange={(e) => { setSozlesme(e.target.checked); setBad(bad.filter((x) => x !== 'sozlesme')) }} />
        {/* Rechtstexte im neuen Tab: das Fenster bleibt samt Eingaben stehen (Backlog K) */}
        <span>
          {kurumsal && <><a href="/#/kurumsal-uyelik-sozlesmesi" target="_blank" rel="noopener noreferrer">{t('Kurumsal Üyelik Sözleşmesi')}</a>, </>}
          <a href="/#/uyelik-sozlesmesi" target="_blank" rel="noopener noreferrer">{t('Üyelik Sözleşmesi')}</a> {t('ve')}{' '}
          <a href="/#/kullanim-kosullari" target="_blank" rel="noopener noreferrer">{t('Kullanım Koşulları')}</a>{t('’nı okudum, kabul ediyorum.')}
          {' '}{t('Kişisel verilerim')} <a href="/#/kvkk" target="_blank" rel="noopener noreferrer">{t('KVKK Aydınlatma Metni')}</a> {t('kapsamında işlenir.')}<span className="req">*</span>
        </span>
      </label>
      {/* Açık rıza ist freiwillig und deshalb nur verlinkt, nicht „mit angenommen“ */}
      <p className="kb-au-not">{t('İsteğe bağlı izinler:')} <a href="/#/acik-riza" target="_blank" rel="noopener noreferrer">{t('Açık Rıza Metni')}</a>.</p>
    </>
  )
  // Google-Knopf nach den Branding-Richtlinien (weiß, grauer Rand, Logo links, Text „Google ile …“).
  // Darunter (Giriş und Kayıt, da „devam et“ auch ein Konto anlegt): Hinweis auf Sözleşme/KVKK und darauf, dass die T.C. erst beim İlan vermek kommt.
  // oben=true (App, Burak 04.12.2026): Google/Apple zuerst, darunter „veya e-posta ile“
  const googleKnopf = (text: string, hinweis = false, oben = false) => (
    <>
      {!oben && <div className="kb-or">{t('veya')}</div>}
      <button type="button" className="kb-soc kb-soc-g" onClick={handleGoogle} disabled={!googleAktif} title={googleAktif ? undefined : t('Yakında')}>
        <GoogleIcon /> <span>{t('Google ile {text}', { text: t(text) })}</span>
        {!googleAktif && <span className="kb-yakinda">{t('Yakında')}</span>}
      </button>
      {/* Apple nach HIG: schwarz, weißes Logo, gleiche Höhe/Breite/Form wie der Google-Knopf */}
      <button type="button" className="kb-soc kb-soc-a" onClick={handleApple} disabled={!appleAktif} title={appleAktif ? undefined : t('Yakında')}>
        <AppleIcon /> <span>{t('Apple ile {text}', { text: t(text) })}</span>
        {!appleAktif && <span className="kb-yakinda">{t('Yakında')}</span>}
      </button>
      {hinweis && (googleAktif || appleAktif) && (
        <p className="kb-au-not">
          {t('{saglayici} ile devam ederek', { saglayici: googleAktif && appleAktif ? t('Google veya Apple') : googleAktif ? 'Google' : 'Apple' })} <a href="/#/uyelik-sozlesmesi" target="_blank" rel="noopener noreferrer">{t('Üyelik Sözleşmesi')}</a> {t('ve')}{' '}
          <a href="/#/kullanim-kosullari" target="_blank" rel="noopener noreferrer">{t('Kullanım Koşulları')}</a>{t('’nı kabul etmiş olursun; kişisel verilerin')}{' '}
          <a href="/#/kvkk" target="_blank" rel="noopener noreferrer">{t('KVKK Aydınlatma Metni')}</a> {t('kapsamında işlenir.')}
        </p>
      )}
      {oben && <div className="kb-or">{t('veya e-posta ile')}</div>}
    </>
  )

  const istGiris = tab === 'giris'

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={istGiris ? t('Giriş yap') : t('Kayıt ol')}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div data-testid={istGiris ? 'giris-karte' : 'kayit-karte'}
        className={`kb-au kb-au-split relative z-10 bg-white shadow-2xl w-full ${istGiris ? 'sm:max-w-md' : 'sm:max-w-lg'} sm:rounded-[20px] rounded-t-[20px] overflow-hidden max-h-[92vh] flex flex-col`}>
        {/* Desktop (ab 1024 px, Entwurf A „giris“): geteilte Karte, links Foto mit zwei Zeilen, rechts das Formular.
            Darunter unsichtbar (display:none, Bild lädt dank loading=lazy nicht) — am Handy bleibt alles wie bisher. */}
        <aside className="kb-au-foto" aria-hidden="true">
          <img src="/giris/giris.webp" alt="" loading="lazy" />
          <div>
            <span className="kb-eyebrow" style={{ color: '#fff' }}>Kap Beni</span>
            <p className="kb-au-foto-t">{t('Beğen, kap,')}<br />{t('senin olsun.')}</p>
            <ul>
              <li><i className="ti ti-check" />{t('Satıcıyla doğrudan mesajlaş')}</li>
              <li><i className="ti ti-check" />{t('Teklif ver, fiyatta anlaşın')}</li>
            </ul>
          </div>
        </aside>
        <div className="kb-au-sag flex flex-col min-h-0 flex-1">
          <div className="kb-au-kopf">
            <div className="kb-au-tb" role="tablist" aria-label={t('Giriş veya kayıt')}>
              <button type="button" role="tab" aria-selected={tab === 'giris' || tab === 'sifre' || tab === 'yeni'} className={tab === 'giris' || tab === 'sifre' || tab === 'yeni' ? 'on' : ''} onClick={() => switchTab('giris')}><span>{t('Giriş')}</span><small>{t('Üye girişi')}</small></button>
              <button type="button" role="tab" aria-selected={tab === 'kayit'} className={tab === 'kayit' ? 'on' : ''} onClick={() => switchTab('kayit')}><span>{t('Bireysel')}</span><small>{t('Kayıt')}</small></button>
              <button type="button" role="tab" aria-selected={tab === 'kurumsal'} className={tab === 'kurumsal' ? 'on' : ''} onClick={() => switchTab('kurumsal')}><span>{t('Kurumsal')}</span><small>{t('Kayıt')}</small></button>
            </div>
            <button type="button" className="kb-x" onClick={onClose} aria-label={t('Kapat')}><i className="ti ti-x" /></button>
          </div>

          <div ref={bodyRef} className="kb-au-body">
            {istGiris && <><h2 className="kb-au-t">{t('Tekrar hoş geldin')}</h2><p className="kb-au-sub">{IST_APP ? t('Google veya Apple ile tek dokunuşla devam et ya da e-postanla giriş yap.') : t('E-posta adresin ve şifrenle giriş yap.')}</p></>}
            {tab === 'kayit' && <><h2 className="kb-au-t">{t('Bireysel hesap')}</h2><p className="kb-au-sub">{t('Evdeki fazlalığı sat, sıfır veya ikinci el al. Ücretsiz.')}</p></>}
            {tab === 'sifre' && <><h2 className="kb-au-t">{kodAdim ? t('Doğrulama kodu') : t('Şifremi unuttum')}</h2><p className="kb-au-sub">{kodAdim ? t('Şifreni yenilemek için SMS ile gelen kodu gir.') : t('E-posta adresini veya cep telefonu numaranı gir. Türkiye cep numarası kayıtlıysa SMS ile kod, değilse e-postayla bağlantı gönderiyoruz.')}</p></>}
            {tab === 'yeni' && <><h2 className="kb-au-t">{t('Yeni şifre belirle')}</h2><p className="kb-au-sub">{kodToken && !sifirlamaToken ? t('10 dakika içinde yeni şifreni kaydet.') : t('Bağlantı 30 dakika geçerlidir ve bir kez kullanılabilir.')}</p></>}
            {tab === 'kurumsal' && <><h2 className="kb-au-t">{t('Kurumsal hesap')}</h2><p className="kb-au-sub">{aracEmlakSichtbar
              ? t('Mağaza, galeri, emlak ofisi, üretici: ticari ilanlar için. Firma bilgileri profilinde gösterilir.')
              : t('Mağaza, üretici: ticari ilanlar için. Firma bilgileri profilinde gösterilir.')}</p></>}

            {error && <div className="kb-au-hata" role="alert">{error}</div>}
            {notice && <div className="kb-au-bilgi" role="status">{notice}</div>}
            {/* Süper-Sammelkasse: Login-Link aus der Mail abgelaufen/benutzt → freundlicher Hinweis, nach der Anmeldung geht es zu İlanlarım */}
            {istGiris && !notice && !error && gbHinweis() && <div className="kb-au-bilgi" role="status">{t(gbHinweis() as string)}</div>}

            {istGiris && (
              <form onSubmit={handleLogin} noValidate>
                {IST_APP && googleKnopf('devam et', true, true)}
                {feld('l_mail', t('E-posta'), true, eingabe('l_mail', loginEmail, setLoginEmail, { type: 'email', im: 'email', ac: 'username', ph: 'ornek@mail.com' }))}
                {feld('l_sifre', t('Şifre'), true, sifreFeld('l_sifre', loginPassword, setLoginPassword, 'current-password', false))}
                <div className="kb-au-zeile">
                  {/* E2E 1: Kunden-Reset über /auth/sifre-unuttum (Mail über Entegrasyonlar, sonst nur Protokoll) */}
                  <button type="button" className="kb-lnk" onClick={() => { setSifreMail(loginEmail); switchTab('sifre') }}>{t('Şifremi unuttum')}</button>
                </div>
                <Turnstile key={tab} onToken={setTsToken} sifirla={tsSifirla} />
                <button type="submit" disabled={loading} className="kb-btn kb-btn-red kb-ileri kb-au-go">{loading ? t('Giriş yapılıyor…') : t('Giriş yap')}</button>
                {!IST_APP && googleKnopf('devam et', true)}
                <p className="kb-au-not">{t('Hesabın yok mu?')} <button type="button" className="kb-lnk" onClick={() => switchTab('kayit')}>{t('Bireysel')}</button> {t('veya')} <button type="button" className="kb-lnk" onClick={() => switchTab('kurumsal')}>{t('Kurumsal')}</button> {t('kayıt ol.')}</p>
              </form>
            )}

            {tab === 'sifre' && kodAdim && (
              <div>
                <OtpGiris maske={kodAdim.maske} sure={kodAdim.sure} anahtar={kodAnahtar}
                  aciklama={t('Hesabına kayıtlı Türkiye cep telefonu varsa 6 haneli kodu SMS ile gönderdik. Cep telefonu kayıtlı değilse şifre yenileme bağlantısı e-postana gönderildi.')}
                  onDogrula={sifreKodDogrula} onTekrar={sifreKodTekrar}
                  alt={<p className="kb-au-not" style={{ textAlign: 'center' }}>{t('Kod gelmedi mi?')} <button type="button" className="kb-lnk" disabled={loading} onClick={sifreEpostaIle}>{t('Bağlantıyı e-postayla gönder')}</button></p>} />
                {/* Turnstile-Token für „Tekrar Gönder“ und den Mail-Rückfall */}
                <Turnstile key={'kod' + kodAnahtar} onToken={setTsToken} sifirla={tsSifirla} />
                <p className="kb-au-not"><button type="button" className="kb-lnk" onClick={() => switchTab('sifre')}>‹ {t('Farklı e-posta veya numara gir')}</button></p>
              </div>
            )}
            {tab === 'sifre' && !kodAdim && (
              <form onSubmit={handleSifreUnuttum} noValidate>
                {feld('s_mail', t('E-posta veya cep telefonu'), true, eingabe('s_mail', sifreMail, setSifreMail, { type: 'text', im: 'email', ac: 'username', ph: t('ornek@mail.com veya 05XX XXX XX XX') }))}
                <Turnstile key={tab} onToken={setTsToken} sifirla={tsSifirla} />
                <button type="submit" disabled={loading} className="kb-btn kb-btn-red kb-ileri kb-au-go">{loading ? t('Gönderiliyor…') : t('Devam et')}</button>
                <p className="kb-au-not"><button type="button" className="kb-lnk" onClick={() => switchTab('giris')}>‹ {t('Girişe dön')}</button></p>
              </form>
            )}

            {tab === 'yeni' && (
              yeniBitti || !resetToken ? (
                <div>
                  {!resetToken && !yeniBitti && <div className="kb-au-hata" role="alert">{t('Bağlantı eksik. Lütfen yeni bağlantı iste.')}</div>}
                  <button type="button" className="kb-btn kb-btn-red kb-ileri kb-au-go" onClick={() => switchTab(yeniBitti ? 'giris' : 'sifre')}>{yeniBitti ? t('Giriş yap') : t('Yeni bağlantı iste')}</button>
                </div>
              ) : (
                <form onSubmit={handleYeniSifre} noValidate>
                  {feld('y_sifre', t('Yeni şifre'), true, sifreFeld('y_sifre', yeniSifre, setYeniSifre, 'new-password', true))}
                  {feld('y_sifre2', t('Yeni şifre (tekrar)'), true, sifreFeld('y_sifre2', yeniSifre2, setYeniSifre2, 'new-password', false))}
                  <button type="submit" disabled={loading} className="kb-btn kb-btn-red kb-ileri kb-au-go">{loading ? t('Kaydediliyor…') : t('Şifreyi kaydet')}</button>
                  <p className="kb-au-not"><button type="button" className="kb-lnk" onClick={() => switchTab('sifre')}>{t('Bağlantı çalışmıyor mu? Yeni bağlantı iste')}</button></p>
                </form>
              )
            )}

            {tab === 'kayit' && (
              <form onSubmit={handleBireysel} noValidate>
                {IST_APP && googleKnopf('kayıt ol', true, true)}
                <div className="kb-row2">
                  {feld('ad', t('Ad'), true, eingabe('ad', ad, setAd, { ac: 'given-name' }))}
                  {feld('soyad', t('Soyad'), true, eingabe('soyad', soyad, setSoyad, { ac: 'family-name' }))}
                </div>
                {feld('mail', t('E-posta'), true, eingabe('mail', email, setEmail, { type: 'email', im: 'email', ac: 'email', ph: 'ornek@mail.com' }))}
                {feld('tel', t('Cep telefonu'), false, telefonFeld)}
                {feld('sifre', t('Şifre'), true, sifreFeld('sifre', password, setPassword, 'new-password', true))}
                {sozlesmeBlock(false)}
                <Turnstile key={tab} onToken={setTsToken} sifirla={tsSifirla} />
                <button type="submit" disabled={loading} className="kb-btn kb-btn-red kb-ileri kb-au-go">{loading ? t('Hesap oluşturuluyor…') : t('Hesap oluştur')}</button>
                {!IST_APP && googleKnopf('kayıt ol', true)}
                <p className="kb-au-not">{t('Zaten hesabın var mı?')} <button type="button" className="kb-lnk" onClick={() => switchTab('giris')}>{t('Giriş yap')}</button></p>
              </form>
            )}

            {tab === 'kurumsal' && (
              <form onSubmit={handleKurumsal} noValidate>
                {feld('tur', t('İşletme türü'), true, (
                  <div className="kb-in">
                    <select id="au_tur" value={isletmeTuru} onChange={(e) => setIsletmeTuru(e.target.value as any)}>
                      <option value="sirket">{t('Şirket (Ltd., A.Ş. vb.)')}</option>
                      <option value="sahis">{t('Şahıs şirketi')}</option>
                      <option value="esnaf">{t('Esnaf / sanatkâr')}</option>
                    </select>
                  </div>
                ))}
                {feld('firma', isletmeTuru === 'sirket' ? t('Ticaret unvanı') : t('Ad soyad / unvan'), true, eingabe('firma', firmaAdi, setFirmaAdi, { ac: 'organization', max: 255, ph: isletmeTuru === 'sirket' ? t('ör. Örnek Ticaret Ltd. Şti.') : t('ör. Ahmet Yılmaz – Yılmaz Elektrik'), blur: (v) => unvanHata(v, isletmeTuru) }), isletmeTuru === 'sirket' ? t('Vergi levhasındaki unvan; şirket türü (Ltd. Şti., A.Ş. …) dahil.') : undefined)}
                <div className="kb-row2">
                  {feld('vkn', isletmeTuru === 'sirket' ? t('Vergi kimlik no') : t('VKN veya T.C. no'), true, eingabe('vkn', vkn, setVkn, { im: 'numeric', max: isletmeTuru === 'sirket' ? 10 : 11, ph: isletmeTuru === 'sirket' ? t('10 hane') : t('10 veya 11 hane'), nurZiffern: true, blur: vknHata }),
                    vkn ? (vknHata(vkn) ? t('{n}/{max} hane', { n: vkn.length, max: isletmeTuru === 'sirket' ? 10 : '10–11' }) : t('✓ Kontrol hanesi doğru')) : undefined)}
                  {feld('vd', t('Vergi dairesi'), true, eingabe('vd', vergiDairesi, setVergiDairesi, { ph: t('ör. Kadıköy'), max: 120, blur: vergiDairesiHata }))}
                </div>
                {feld('adres', t('Açık adres'), true, eingabe('adres', adres, setAdres, { ac: 'street-address', ph: t('Mahalle, cadde/sokak, no, ilçe/il'), max: 600, blur: adresHata }), t('Kapı numarası, ilçe ve il dahil.'))}
                {feld('istel', t('İşletme telefonu'), true, isTelFeld, t('Sabit hat veya cep: alan koduyla 10 hane (başında 0 olmadan), ya da 444 XX XX.'))}
                {feld('yetkili', t('Yetkili kişi (ad soyad)'), true, eingabe('yetkili', yetkili, setYetkili, { ac: 'name', max: 255, blur: (v) => (v.trim().split(/\s+/).length >= 2 ? null : t('Yetkili kişinin adını ve soyadını girin.')) }))}
                {feld('mail', t('E-posta'), true, eingabe('mail', email, setEmail, { type: 'email', im: 'email', ac: 'email', ph: 'info@firma.com' }), t('Hesap e-postası; profilde işletme e-postası olarak gösterilir (Hesabım’dan değiştirilebilir).'))}
                {/* Fix 11 (N3): Sicil ist Pflicht (Kayıtlı satıcı), Oda Pflicht bei Esnaf – nicht mehr im Bereich „şimdi veya sonra“ */}
                <div className="kb-row2">
                  {feld('sicil', isletmeTuru === 'esnaf' ? t('Esnaf sicil no') : t('Ticaret sicil no'), true, eingabe('sicil', sicil, setSicil, { max: 40, ph: t('Sicil numaranız') }))}
                  {feld('oda', t('Kayıtlı olduğu oda'), isletmeTuru === 'esnaf', eingabe('oda', oda, setOda, { ph: isletmeTuru === 'esnaf' ? t('ör. Elektrikçiler Odası') : t('ör. İstanbul Ticaret Odası'), max: 160 }))}
                </div>
                <details className="kb-au-ek">
                  <summary>{t('MERSİS, KEP')} <span className="opt">{t('şimdi veya sonra')}</span><AcKapat /></summary>
                  <div className="kb-row2">
                    {feld('mersis', t('MERSİS no'), false, eingabe('mersis', mersis, setMersis, { im: 'numeric', max: 16, ph: t('16 hane (varsa)'), nurZiffern: true }))}
                    {feld('kep', t('KEP adresi'), false, eingabe('kep', kep, setKep, { type: 'email', im: 'email', ph: t('firma@hs01.kep.tr (varsa)'), max: 160 }))}
                  </div>
                </details>
                <p className="kb-au-not" style={{ textAlign: 'left' }}><i className="ti ti-circle-check" /> {t('Zorunlu ticari bilgiler tamamlanıp yetkili kişinin kimliği doğrulandığında profilinde “Kayıtlı satıcı” rozeti görünür. Bilgiler yalnızca biçim olarak kontrol edilir.')}</p>
                {feld('sifre', t('Şifre'), true, sifreFeld('sifre', password, setPassword, 'new-password', true))}
                {sozlesmeBlock(true)}
                <Turnstile key={tab} onToken={setTsToken} sifirla={tsSifirla} />
                <button type="submit" disabled={loading} className="kb-btn kb-btn-red kb-ileri kb-au-go">{loading ? t('Hesap oluşturuluyor…') : t('Kurumsal hesap oluştur')}</button>
                <p className="kb-au-not">{t('Zaten hesabın var mı?')} <button type="button" className="kb-lnk" onClick={() => switchTab('giris')}>{t('Giriş yap')}</button></p>
              </form>
            )}
            {/* E2E-2 G1: Hinweis erst ab 160 px verborgenem Rest – sonst lag er halb auf „Giriş yap“ */}
            <KbMehrHinweis ziel={bodyRef} abh={[tab]} minRest={160} frei="[data-turnstile]" />
          </div>
        </div>
      </div>
    </div>
  )
}
