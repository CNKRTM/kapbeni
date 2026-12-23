import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import {
  User, MapPin, Lock, Bell, Mail, ShieldCheck,
  AlertTriangle, ChevronRight, ArrowLeft, Check, PenLine, Trash2,
  Building2, Info, LogOut, Plus,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import KimlikKart from '../components/kb/KimlikKart'
import IlanDisaAktar from '../components/kb/IlanDisaAktar'
import BildirimAyarlari from '../components/kb/BildirimAyarlari'
import { ve, engelApi } from '../api'
import IlIlceAlanlari from '../components/IlIlceAlanlari'
import TelefonInput from '../components/TelefonInput'
import { useGeriKapat } from '../lib/geriTusu'
import AuthModal from '../components/AuthModal'
import { IST_APP } from '../lib/app'
import { firmaOner } from '../lib/firma'
import { telefonNormalize, vergiNoGecerli, TELEFON_HATA, VKN_HATA } from '../lib/dogrula'
import { t, yerel } from '../lib/dil'
import OnayModal from '../components/OnayModal'

interface Props {
  onBack?: () => void
  /** optional: GSM-Bestätigung (nie Pflicht) */
  onOpenGsm?: () => void
  /** Startbereich, z. B. 'kimlik' */
  initialSection?: string | null
  /** P6: nicht angemeldet → Anmeldung öffnen (ohne Prop öffnet Settings das Anmeldefenster selbst) */
  onGiris?: () => void
}

// UI A Stufe 4: Felder im Stil von Entwurf A (styles/kb.css .kb-inp)
const INPUT_CLS = 'kb-inp'
const LABEL_CLS = 'block text-[13px] font-extrabold text-[var(--ink)] mb-1.5'

/** Adressen speichern noch die alte Schreibweise; fuer das Profil gilt E.164. */
function normalizePhone(n: string) {
  let s = (n || '').replace(/\D/g, '')
  if (s.startsWith('90') && s.length >= 12) s = s.slice(2)
  if (s.length === 10 && s.startsWith('5')) s = '0' + s
  if (s.length > 11) s = s.slice(0, 11)
  return s
}

// Ueber den zentralen Client: der wirft mit dem tuerkischen Text aus `hata`,
// statt wie vorher nur "patch failed", das dann still verschluckt wurde.
async function saveSettings(data: Record<string, any>) {
  return ve.patch<any>('/ayarlar', data)
}

function Toggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onToggle}
      className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 ${on ? 'bg-primary' : 'bg-gray-300'}`}
    >
      <span
        className={`absolute top-1 start-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${on ? 'translate-x-5 rtl:-translate-x-5' : ''}`}
      />
    </button>
  )
}

const DEFAULT_PROFILE = {
  ad: '', soyad: '', phone: '', hakkinda: '', sehir: '', ilce: '',
  hesap_tipi: 'bireysel', firma_adi: '', vkn: '', vergi_dairesi: '', mersis_no: '',
  ticari_adres: '', yetkili_kisi: '', sektor: '', takma_ad: '',
  isletme_turu: 'sirket', ticaret_sicil_no: '', oda_adi: '', isletme_telefon: '', isletme_eposta: '', kep_adresi: '',
  takma_ad_aktif: false,
  telefon_aranabilir: false,
}

const DEFAULT_NOTIFS = {
  bildirim_mesaj: true, bildirim_teklif: true, bildirim_ilan: true,
  bildirim_email: true, bildirim_sms: false,
  // P6: Werbe-E-Mails (ticari ileti, İYS) – eigener Schlüssel, Standard aus (nur mit ausdrücklicher Zustimmung)
  bildirim_promosyon: false,
}

export default function Settings({ onBack, onOpenGsm, initialSection, onGiris }: Props) {
  const { user, refreshUser, logout, loginWithToken, oturumYukleniyor } = useAuth()
  // E2E 1: Şifre değiştir (PUT /auth/sifre). Neuer Token kommt zurück, andere Sitzungen enden.
  const [sfOffen, setSfOffen] = useState(false)
  const [sfEski, setSfEski] = useState('')
  const [sfYeni, setSfYeni] = useState('')
  const [sfYeni2, setSfYeni2] = useState('')
  const [sfMeldung, setSfMeldung] = useState<{ ok: boolean; text: string } | null>(null)
  const [sfLaeuft, setSfLaeuft] = useState(false)
  const sifreDegistir = async (e: React.FormEvent) => {
    e.preventDefault()
    setSfMeldung(null)
    if (sfYeni.length < 8) { setSfMeldung({ ok: false, text: t('Yeni şifre en az 8 karakter olmalı.') }); return }
    if (sfYeni !== sfYeni2) { setSfMeldung({ ok: false, text: t('Yeni şifreler aynı değil.') }); return }
    setSfLaeuft(true)
    try {
      const d = await ve.put<{ token: string; mesaj: string }>('/auth/sifre', { eski: sfEski, yeni: sfYeni })
      if (d?.token && user) loginWithToken(d.token, user as any)
      setSfMeldung({ ok: true, text: d?.mesaj || t('Şifren değiştirildi.') })
      setSfEski(''); setSfYeni(''); setSfYeni2('')
    } catch (err: any) { setSfMeldung({ ok: false, text: err?.message || t('Şifre değiştirilemedi.') }) }
    finally { setSfLaeuft(false) }
  }
  const [section, setSection] = useState<string | null>(initialSection ?? null)
  // P6: eigenes Anmeldefenster, wenn #/ayarlar ohne Anmeldung geöffnet wird
  const [girisAcik, setGirisAcik] = useState(false)
  const [profile, setProfile] = useState({ ...DEFAULT_PROFILE })
  const [notifs, setNotifs] = useState({ ...DEFAULT_NOTIFS })
  const [addresses, setAddresses] = useState<any[]>([])
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [phoneError, setPhoneError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [silmeHata, setSilmeHata] = useState('')
  // G2: fehlende Pflichtangaben für „Kayıtlı satıcı“ + Änderungsverlauf
  const [kurEksik, setKurEksik] = useState<{ alan: string; etiket: string }[] | null>(null)
  const [kayitliSatici, setKayitliSatici] = useState(false)
  const [gecmis, setGecmis] = useState<any[] | null>(null)
  // G3: eigene Blockliste
  const [engeller, setEngeller] = useState<{ id: string; ad: string; created_at: string }[] | null>(null)
  const [silmeSonuc, setSilmeSonuc] = useState('')
  const [silmeLaeuft, setSilmeLaeuft] = useState(false)
  // v1.64: „Hemen sil“ (KVKK) statt 30 Tage Frist; Bestätigung durch Eintippen von SİL
  const [silmeHemen, setSilmeHemen] = useState(false)
  const [silmeOnay, setSilmeOnay] = useState('')
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [showLogoutDialog, setShowLogoutDialog] = useState(false)
  // Android-App: Zurück-Taste schließt die Dialoge (Web unverändert)
  useGeriKapat(IST_APP && showDeleteDialog, () => setShowDeleteDialog(false))
  useGeriKapat(IST_APP && showLogoutDialog, () => setShowLogoutDialog(false))
  const [editAddress, setEditAddress] = useState<any>(null)
  const [savingAddress, setSavingAddress] = useState(false)
  // Fix 8a (E6): Adresse erst nach Rückfrage löschen (OnayModal)
  const [adresSil, setAdresSil] = useState<any>(null)
  const [adresSilLaeuft, setAdresSilLaeuft] = useState(false)

  const applyUser = (u: any) => {
    if (!u) return
    setProfile({
      ad: u.ad || '',
      soyad: u.soyad || '',
      phone: u.phone || '',
      telefon_aranabilir: u.telefon_aranabilir === true,
      hakkinda: u.hakkinda || '',
      sehir: u.sehir || '',
      ilce: u.ilce || '',
      hesap_tipi: u.hesap_tipi || 'bireysel',
      firma_adi: u.firma_adi || '',
      vkn: u.vkn || '',
      vergi_dairesi: u.vergi_dairesi || '',
      mersis_no: u.mersis_no || '',
      ticari_adres: u.ticari_adres || '',
      yetkili_kisi: u.yetkili_kisi || '',
      sektor: u.sektor || '',
      isletme_turu: u.isletme_turu || 'sirket',
      ticaret_sicil_no: u.ticaret_sicil_no || '',
      oda_adi: u.oda_adi || '',
      isletme_telefon: u.isletme_telefon || '',
      isletme_eposta: u.isletme_eposta || '',
      kep_adresi: u.kep_adresi || '',
      takma_ad: u.takma_ad || '',
      takma_ad_aktif: u.takma_ad_aktif === true,
    })
    if (Array.isArray(u.kurumsal_eksikler)) setKurEksik(u.kurumsal_eksikler)
    setKayitliSatici(u.kayitli_satici === true)
    setNotifs({
      bildirim_mesaj: u.bildirim_mesaj ?? true,
      bildirim_teklif: u.bildirim_teklif ?? true,
      bildirim_ilan: u.bildirim_ilan ?? true,
      bildirim_email: u.bildirim_email ?? true,
      bildirim_sms: u.bildirim_sms ?? false,
      bildirim_promosyon: u.bildirim_promosyon === true,
    })
  }

  // Ohne Anmeldung nichts laden (vorher 401 bei #/ayarlar ohne Token)
  useEffect(() => {
    if (!user) return
    applyUser(user)
    ;(async () => {
      try {
        const data = await ve.get('/ayarlar')
        if (data) applyUser(data)
      } catch {}
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!user, (user as any)?.hesap_tipi])

  useEffect(() => {
    if (section === 'adresler') loadAddresses()
    if (section === 'gizlilik') engelApi.liste().then((d) => setEngeller(d?.engellenenler || [])).catch(() => setEngeller([]))
  }, [section])

  const loadAddresses = async () => {
    try {
      const data: any = await ve.get('/adresler')
      setAddresses(Array.isArray(data) ? data : data?.adresler || [])
    } catch {}
  }

  const validatePhone = (val: string) => {
    if (!val.trim()) { setPhoneError(''); return true }
    if (telefonNormalize(val)) { setPhoneError(''); return true }
    setPhoneError(TELEFON_HATA); return false
  }

  const handleSaveProfile = async () => {
    setSaveError('')
    if (profile.phone && !validatePhone(profile.phone)) return
    if (profile.hesap_tipi === 'kurumsal' && profile.isletme_turu === 'sirket' && profile.vkn.trim() && profile.vkn.replace(/\D/g, '').length !== 10) {
      setSaveError(t('Şirketler için 10 haneli Vergi Kimlik No girin.')); return
    }
    if (profile.hesap_tipi === 'kurumsal' && profile.vkn.trim() && !vergiNoGecerli(profile.vkn)) {
      setSaveError(t(VKN_HATA)); return
    }
    if (profile.hesap_tipi === 'kurumsal' && profile.mersis_no.trim() && profile.mersis_no.replace(/\D/g, '').length !== 16) {
      setSaveError(t('MERSİS No 16 haneli olmalıdır.')); return
    }
    setSaving(true)
    try {
      const data: Record<string, any> = {
        ad: profile.ad.trim(),
        soyad: profile.soyad.trim(),
        phone: telefonNormalize(profile.phone) || '',
        telefon_aranabilir: profile.telefon_aranabilir,
        hakkinda: profile.hakkinda.trim(),
        sehir: profile.sehir,
        ilce: profile.ilce,
        takma_ad: profile.takma_ad.trim(),
        takma_ad_aktif: profile.takma_ad_aktif,
      }
      if (profile.hesap_tipi === 'kurumsal') {
        data.firma_adi = profile.firma_adi.trim()
        data.vkn = profile.vkn.replace(/\D/g, '')
        data.vergi_dairesi = profile.vergi_dairesi.trim()
        data.mersis_no = profile.mersis_no.replace(/\D/g, '')
        data.ticari_adres = profile.ticari_adres.trim()
        data.yetkili_kisi = profile.yetkili_kisi.trim()
        data.sektor = profile.sektor.trim()
        data.isletme_turu = profile.isletme_turu
        data.ticaret_sicil_no = profile.ticaret_sicil_no.trim()
        data.oda_adi = profile.oda_adi.trim()
        data.isletme_telefon = profile.isletme_telefon.trim()
        data.isletme_eposta = profile.isletme_eposta.trim()
        data.kep_adresi = profile.kep_adresi.trim()
      }
      await saveSettings(data)
      await refreshUser()
      // Pflichtangaben/Abzeichen neu laden (berechnet die API)
      ve.get<any>('/ayarlar').then((u) => { if (u) { setKurEksik(Array.isArray(u.kurumsal_eksikler) ? u.kurumsal_eksikler : []); setKayitliSatici(u.kayitli_satici === true) } }).catch(() => {})
      if (gecmis) ve.get<any>('/ayarlar/kurumsal-gecmis').then((d) => setGecmis(d?.gecmis || [])).catch(() => {})
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err: any) {
      // Grund sichtbar machen statt verschlucken (Auftragssammlung H/F).
      setSaveError(err?.message === 'Unauthorized' ? t('Oturumunuz sona ermiş. Lütfen tekrar giriş yapın.') : (err?.message || t('Kaydedilemedi.')))
    } finally {
      setSaving(false)
    }
  }

  const handleToggleNotif = async (updated: typeof notifs) => {
    setNotifs(updated)
    try {
      await saveSettings(updated)
      await refreshUser()
    } catch {}
  }

  const handleSaveAddress = async () => {
    if (!editAddress) return
    setSavingAddress(true)
    try {
      const payload = {
        baslik: editAddress.baslik || '',
        ad_soyad: editAddress.ad_soyad || '',
        telefon: normalizePhone(editAddress.telefon || ''),
        il: editAddress.il || '',
        ilce: editAddress.ilce || '',
        adres_satiri: editAddress.adres_satiri || '',
        tip: editAddress.tip || 'teslimat',
      }
      if (editAddress.id != null) {
        await ve.put(`/adresler/${editAddress.id}`, payload)
      } else {
        await ve.post('/adresler', payload)
      }
      setEditAddress(null)
      await loadAddresses()
    } catch {
    } finally {
      setSavingAddress(false)
    }
  }

  const handleDeleteAddress = async (id: any) => {
    setAdresSilLaeuft(true)
    try {
      await ve.del(`/adresler/${id}`)
      await loadAddresses()
    } catch {} finally {
      setAdresSilLaeuft(false)
      setAdresSil(null)
    }
  }

  // Fehler sichtbar machen statt verschlucken: vorher wurde der Nutzer auch
  // dann abgemeldet, wenn der Antrag gar nicht angekommen war (Auftragssammlung H).
  const handleDeleteAccount = async () => {
    setSilmeHata(''); setSilmeLaeuft(true)
    try {
      const d = await ve.del<{ mesaj?: string }>('/hesap/sil', silmeHemen ? { hemen: true, onay: silmeOnay } : undefined)
      setSilmeSonuc(d?.mesaj || t('Hesap silme talebiniz alındı.'))
    } catch (err: any) {
      setSilmeHata(err?.message === 'Unauthorized' ? t('Oturumunuz sona ermiş. Lütfen tekrar giriş yapın.') : (err?.message || t('Hesap silme talebi gönderilemedi.')))
    } finally { setSilmeLaeuft(false) }
  }

  const handleLogoutAll = async () => {
    try { await ve.post('/auth/cikis-tumcihaz') } catch {}
    setShowLogoutDialog(false)
    logout()
  }

  const patchProfile = (patch: Partial<typeof profile>) =>
    setProfile((p) => ({ ...p, ...patch }))

  const NAV_ITEMS = [
    { key: 'profil', icon: User, label: t('Profil Ayarları'), desc: t('Ad, soyad, GSM, bio') },
    { key: 'adresler', icon: MapPin, label: t('Adreslerim'), desc: t('Kayıtlı adresleriniz') },   // Fix 8a (E6): ohne „Teslimat“
    { key: 'kimlik', icon: ShieldCheck, label: t('Kimlik'), desc: t('Kimlik doğrulama, ad görünürlüğü, telefon onayı (isteğe bağlı)') },
    { key: 'gizlilik', icon: Lock, label: t('Gizlilik'), desc: t('Şifre, profil görünürlüğü') },
    { key: 'bildirimler', icon: Bell, label: t('Bildirimler'), desc: t('Mesaj, teklif, ilan bildirimleri') },
    { key: 'iletisim', icon: Mail, label: t('İletişim Tercihleri'), desc: t('E-posta, SMS tercihleri') },
    { key: 'ipuclari', icon: Info, label: t('Alışveriş İpuçları'), desc: t('Buluşma ve ödeme önerileri') },
    { key: 'hesap', icon: AlertTriangle, label: t('Hesap İşlemleri'), desc: t('Çıkış, hesap silme') },
  ]

  const currentLabel = section
    ? NAV_ITEMS.find((n) => n.key === section)?.label
    : t('Ayarlar')

  const renderSection = () => {
    switch (section) {
      case 'profil':
        return (
          <div className="space-y-5">
            {/* Hesap türü */}
            <div>
              <label className={LABEL_CLS}>{t('Hesap Türü')}</label>
              <div className="flex rounded-xl overflow-hidden border border-gray-200">
                {/* 23.12.2026: Wechsel nur über das Fenster mit Warnung (FirmaModal); vom Firmenkonto gibt es kein Zurück */}
                <span className="flex-1 py-2.5 px-3.5 text-sm font-bold bg-white text-gray-800" data-testid="hesap-turu">{profile.hesap_tipi === 'kurumsal' ? t('Kurumsal') : t('Bireysel')}</span>
                {profile.hesap_tipi !== 'kurumsal' && (
                  <button type="button" onClick={() => firmaOner({ kod: 'AYAR' })} data-testid="firma-gec-ayar"
                    className="py-2.5 px-3.5 text-sm font-bold bg-primary text-white">{t('Kurumsal hesaba geç')}</button>
                )}
              </div>
              {profile.hesap_tipi === 'kurumsal' && <p className="text-xs text-gray-500 mt-1.5">{t('Kurumsal hesap bireysel hesaba geri çevrilemez.')}</p>}
            </div>

            {/* Ad / Soyad */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLS}>{t('Ad')}</label>
                <input value={profile.ad} onChange={(e) => patchProfile({ ad: e.target.value })} maxLength={100} className={INPUT_CLS} placeholder={t('Adınız')} />
              </div>
              <div>
                <label className={LABEL_CLS}>{t('Soyad')}</label>
                <input value={profile.soyad} onChange={(e) => patchProfile({ soyad: e.target.value })} maxLength={100} className={INPUT_CLS} placeholder={t('Soyadınız')} />
              </div>
            </div>

            {/* İl / İlçe */}
            <div className="grid grid-cols-2 gap-3">
              <IlIlceAlanlari
                il={profile.sehir}
                ilce={profile.ilce}
                onIl={(v) => patchProfile({ sehir: v })}
                onIlce={(v) => patchProfile({ ilce: v })}
                inputCls={INPUT_CLS}
                labelCls={LABEL_CLS}
              />
            </div>

            {/* GSM */}
            <div>
              <label className={LABEL_CLS}>{t('GSM Numarası')}</label>
              <TelefonInput
                value={profile.phone}
                onChange={(v) => { patchProfile({ phone: v }); if (phoneError) validatePhone(v) }}
                onGecerlilik={(ok) => setPhoneError(ok ? '' : TELEFON_HATA)}
                hataGoster={false}
                className={INPUT_CLS + (phoneError ? ' border-red-300 focus:border-red-400 focus:ring-red-200' : '')}
              />
              {phoneError
                ? <p className="text-red-500 text-xs mt-1">{t(phoneError)}</p>
                : <p className="text-[11px] text-gray-400 mt-1">{t('0532…, 532… veya +90 532… yazabilirsiniz; her durumda {x} olarak kaydedilir.').split('{x}')[0]}<strong>+90 5XX XXX XX XX</strong>{t('0532…, 532… veya +90 532… yazabilirsiniz; her durumda {x} olarak kaydedilir.').split('{x}')[1]}</p>
              }
            </div>

            {/* Sammelliste 2, Punkt 10: Verkäufer entscheidet, ob seine Nummer in Inseraten steht */}
            <label className="flex items-start gap-2.5 cursor-pointer -mt-1" data-testid="telefon-aranabilir">
              <input type="checkbox" className="mt-1 w-4 h-4 accent-[#E53935]" checked={!!profile.telefon_aranabilir}
                onChange={(e) => patchProfile({ telefon_aranabilir: e.target.checked })} />
              <span className="text-sm">
                <b>{t('Telefonla aranmak istiyorum')}</b>
                <span className="block text-[12px] text-gray-500 mt-0.5">{t('İşaretlersen numaran ilanlarında görünür ve alıcılar seni tek dokunuşla arayabilir. İşaretlemezsen numaran kimseye gösterilmez.')}</span>
              </span>
            </label>

            {/* Hakkında */}
            <div>
              <label className={LABEL_CLS}>{t('Hakkında')} <span className="text-gray-400 font-normal">{t('(opsiyonel)')}</span></label>
              <textarea
                rows={3}
                value={profile.hakkinda}
                onChange={(e) => patchProfile({ hakkinda: e.target.value.slice(0, 200) })}
                maxLength={200}
                className={'kb-inp kb-ta'}
                placeholder={t('Kendinizden kısaca bahsedin...')}
              />
              <p className="text-[11px] text-gray-400 mt-1 text-right">{profile.hakkinda.length}/200</p>
            </div>

            {/* Takma ad */}
            <div>
              <label className={LABEL_CLS}>{t('Takma Ad (Nickname)')}</label>
              <input value={profile.takma_ad} onChange={(e) => patchProfile({ takma_ad: e.target.value })} maxLength={60} className={INPUT_CLS} placeholder={t('Örn: burako_34')} />
              <label className="flex items-start gap-2 mt-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={profile.takma_ad_aktif}
                  onChange={(e) => patchProfile({ takma_ad_aktif: e.target.checked })}
                  className="mt-0.5 accent-[var(--color-primary)] w-4 h-4"
                />
                <span className="text-xs text-gray-600">
                  <span className="font-semibold text-gray-800">{t('Takma adım herkese görünsün')}</span>
                  {' '}— {t('İlanlarınızda ve profilinizde gerçek ad-soyad yerine takma adınız gösterilir.')}
                </span>
              </label>
            </div>

            {/* Kurumsal fields */}
            {profile.hesap_tipi === 'kurumsal' && (
              <div className="space-y-4 pt-4 border-t border-gray-100">
                <p className="text-xs font-bold text-gray-500 uppercase tracking-wide flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-primary" /> {t('Firma Bilgileri')}
                </p>
                {kurEksik && (kayitliSatici
                  ? <div className="kb-kur-ok"><i className="ti ti-circle-check-filled" /> {t('Profilinde “Kayıtlı satıcı” rozeti görünüyor.')}</div>
                  : <div className="kb-kur-eksik"><b>{t('“Kayıtlı satıcı” rozeti için eksik:')}</b> {kurEksik.map((x) => x.etiket).join(', ') || '—'}.<br />
                      {t('Bilgiler yalnızca biçim olarak kontrol edilir (kontrol haneleri, uzunluk). Kap Beni ilanlarını ön incelemeden geçirmez.')}</div>)}
                {/* v1.60: Adres aus der Liste, Belgen, Logo — eigenes Fenster (components/kb/IsletmeTamamla) */}
                <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => window.dispatchEvent(new Event('kapbeni:isletme-ac'))}>
                  <i className="ti ti-building-store" /> {t('Adres, belgeler ve logo')}
                </button>
                <div>
                  <label className={LABEL_CLS}>{t('İşletme türü')}</label>
                  <select value={profile.isletme_turu} onChange={(e) => patchProfile({ isletme_turu: e.target.value })} className={INPUT_CLS}>
                    <option value="sirket">{t('Şirket (Ltd., A.Ş. vb.)')}</option>
                    <option value="sahis">{t('Şahıs şirketi')}</option>
                    <option value="esnaf">{t('Esnaf / sanatkâr')}</option>
                  </select>
                </div>
                {[
                  { key: 'firma_adi', label: profile.isletme_turu === 'sirket' ? t('Ticaret unvanı *') : t('Ad soyad / unvan *'), placeholder: t('Örn: ABC Ticaret Ltd. Şti.') },
                  { key: 'vkn', label: profile.isletme_turu === 'sirket' ? t('Vergi Kimlik No (VKN) *') : t('VKN veya T.C. Kimlik No *'), placeholder: profile.isletme_turu === 'sirket' ? t('10 haneli VKN') : t('10 haneli VKN veya 11 haneli T.C. no'), sayi: profile.isletme_turu === 'sirket' ? 10 : 11 },
                  { key: 'vergi_dairesi', label: t('Vergi dairesi *'), placeholder: t('Örn: Kadıköy Vergi Dairesi') },
                  { key: 'ticaret_sicil_no', label: profile.isletme_turu === 'esnaf' ? t('Esnaf sicil no *') : t('Ticaret sicil no *'), placeholder: t('Sicil numaranız') },
                  { key: 'oda_adi', label: profile.isletme_turu === 'esnaf' ? t('Kayıtlı olduğu oda *') : t('Kayıtlı olduğu oda (varsa)'), placeholder: t('Örn: İstanbul Ticaret Odası') },
                  { key: 'mersis_no', label: t('MERSİS No (varsa)'), placeholder: t('16 haneli MERSİS numaranız'), sayi: 16 },
                  { key: 'ticari_adres', label: t('Açık adres *'), placeholder: t('Mahalle, cadde/sokak, no, ilçe/il') },
                  { key: 'isletme_telefon', label: t('İşletme telefonu *'), placeholder: t('0212 123 45 67 veya 0532 123 45 67') },
                  { key: 'isletme_eposta', label: t('İşletme e-postası *'), placeholder: 'info@firma.com' },
                  { key: 'kep_adresi', label: t('KEP adresi (varsa)'), placeholder: 'firma@hs01.kep.tr' },
                  { key: 'yetkili_kisi', label: t('Yetkili kişi (ad soyad) *'), placeholder: t('Ad Soyad') },
                  { key: 'sektor', label: t('Sektör'), placeholder: t('Örn: Elektronik, Tekstil...') },
                ].map((field) => {
                  const wert = String((profile as any)[field.key] || '')
                  // Pruefziffer sofort zeigen, sobald die Laenge erreicht ist.
                  const vknFalsch = field.key === 'vkn' && wert.length >= 10 && !vergiNoGecerli(wert)
                  return (
                    <div key={field.key}>
                      <label className={LABEL_CLS}>{field.label}</label>
                      <input
                        value={wert}
                        inputMode={field.sayi ? 'numeric' : undefined}
                        maxLength={field.sayi || undefined}
                        onChange={(e) => patchProfile({ [field.key]: field.sayi ? e.target.value.replace(/\D/g, '').slice(0, field.sayi) : e.target.value })}
                        placeholder={field.placeholder}
                        className={INPUT_CLS + (vknFalsch ? ' border-red-300 focus:border-red-400 focus:ring-red-200' : '')}
                      />
                      {vknFalsch && <p className="text-red-500 text-xs mt-1">{t(VKN_HATA)}</p>}
                    </div>
                  )
                })}
                <p className="text-xs text-gray-500">{t('* “Kayıtlı satıcı” rozeti için zorunlu. Yetkili kişinin kimliği de doğrulanmalıdır (Kimlik bölümü). Ticaret unvanı, vergi dairesi, vergi no (11 haneli T.C. no gösterilmez), sicil, oda, adres, işletme telefonu ve e-postası, KEP ve yetkili adı profilinde “Satıcı bilgileri” altında herkese açık gösterilir.')}</p>
                <div>
                  <button type="button" className="kb-lnk" style={{ fontSize: 13 }}
                    onClick={() => { if (gecmis) { setGecmis(null); return } ve.get<any>('/ayarlar/kurumsal-gecmis').then((d) => setGecmis(d?.gecmis || [])).catch(() => setGecmis([])) }}>
                    <i className="ti ti-history" /> {gecmis ? t('Değişiklik geçmişini gizle') : t('Değişiklik geçmişi')}
                  </button>
                  {gecmis && (gecmis.length === 0 ? <p className="text-xs text-gray-500 mt-2">{t('Kayıt yok.')}</p> : (
                    <ul className="mt-2 space-y-1 text-xs text-gray-600" style={{ maxHeight: 220, overflow: 'auto' }}>
                      {gecmis.map((g, i) => (
                        <li key={i}><b>{new Date(g.created_at).toLocaleString(yerel())}</b> · {g.etiket}: {g.alan === 'kayitli_satici' ? (g.yeni === 'true' ? t('rozet verildi') : t('rozet kaldırıldı')) : `${g.eski || '—'} → ${g.yeni || '—'}`} <span className="text-gray-400">({g.degistiren})</span></li>
                      ))}
                    </ul>
                  ))}
                </div>
              </div>
            )}

            {saveError && (
              <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-sm text-red-600">{saveError}</div>
            )}
            <button
              onClick={handleSaveProfile}
              disabled={saving}
              className="w-full bg-primary hover:bg-primary/95 text-white rounded-full min-h-[44px] py-3 text-sm font-bold disabled:opacity-50 active:scale-95 transition-all flex items-center justify-center gap-1.5"
            >
              {saved ? (
                <><Check className="w-4 h-4" /> {t('Kaydedildi')}</>
              ) : saving ? t('Kaydediliyor...') : t('Değişiklikleri Kaydet')}
            </button>
          </div>
        )

      case 'adresler':
        return (
          <div className="space-y-3">
            {/* Fix 8a (E6): Kap Beni liefert nicht – Adressen sind nur für Paketrechnungen und eigene Unterlagen */}
            <p className="kb-hs-not" style={{ marginTop: 0 }}><Info className="w-4 h-4 inline-block align-[-3px] mr-1" />{t('Adreslerin yalnızca Kap Beni paket faturaların ve kendi kayıtların içindir. Kap Beni teslimat yapmaz.')}</p>
            {addresses.length === 0 && !editAddress && (
              <p className="text-sm text-gray-500 text-center py-6">{t('Henüz kayıtlı adresiniz yok.')}</p>
            )}

            {!editAddress && addresses.map((addr, idx) => (
              <div key={addr.id ?? idx} className="bg-gray-50 border border-gray-100 rounded-2xl p-4 flex gap-3">
                <MapPin className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-bold text-sm text-gray-900 truncate">{addr.baslik || t('Adres')}</p>
                    {addr.tip && (
                      <span className="text-[10px] font-bold uppercase text-primary bg-primary/10 rounded-full px-2 py-0.5">
                        {addr.tip === 'fatura' ? t('Fatura adresi') : t('İletişim adresi')}
                      </span>
                    )}
                  </div>
                  {/* Fix 11 (N12): Firmenadresse aus den Satıcı bilgileri (nur lesen, Änderung dort) */}
                  {addr.kaynak === 'kurumsal' && <p className="text-[11px] text-gray-500 mt-0.5">{t('Profil Ayarları’ndaki işletme adresin; orada değiştirebilirsin.')}</p>}
                  {addr.ad_soyad && (
                    <p className="text-xs text-gray-600 mt-0.5">
                      {addr.ad_soyad}{addr.telefon ? ` · ${addr.telefon}` : ''}
                    </p>
                  )}
                  <p className="text-xs text-gray-500 mt-0.5 truncate">
                    {[addr.adres_satiri, addr.ilce, addr.il].filter(Boolean).join(', ')}
                  </p>
                </div>
                {!addr.salt_okunur && <div className="flex flex-col gap-1 flex-shrink-0">
                  <button onClick={() => setEditAddress(addr)} className="text-gray-400 hover:text-primary p-1" aria-label={t('Düzenle')}>
                    <PenLine className="w-4 h-4" />
                  </button>
                  {addr.id != null && (
                    <button onClick={() => setAdresSil(addr)} className="text-gray-400 hover:text-red-600 p-1" aria-label={t('Sil')}>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>}
              </div>
            ))}

            {editAddress && (
              <div className="space-y-3 border border-gray-100 rounded-2xl p-4 bg-white">
                <p className="text-sm font-bold text-gray-800">
                  {editAddress.id != null ? t('Adresi Düzenle') : t('Yeni Adres')}
                </p>
                <div>
                  <label className={LABEL_CLS}>{t('Adres Başlığı')}</label>
                  <input value={editAddress.baslik || ''} onChange={(e) => setEditAddress({ ...editAddress, baslik: e.target.value })} className={INPUT_CLS} placeholder={t('Örn: Ev, İş')} />
                </div>
                <div>
                  <label className={LABEL_CLS}>{t('Ad Soyad')}</label>
                  <input value={editAddress.ad_soyad || ''} onChange={(e) => setEditAddress({ ...editAddress, ad_soyad: e.target.value })} className={INPUT_CLS} placeholder={t('Alıcı ad soyad')} />
                </div>
                <div>
                  <label className={LABEL_CLS}>{t('Telefon')}</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={editAddress.telefon || ''}
                    onChange={(e) => setEditAddress({ ...editAddress, telefon: e.target.value.replace(/\D/g, '').slice(0, 11) })}
                    maxLength={11}
                    className={INPUT_CLS}
                    placeholder="05XX XXX XX XX"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <IlIlceAlanlari
                    il={editAddress.il || ''}
                    ilce={editAddress.ilce || ''}
                    onIl={(v) => setEditAddress((a: any) => ({ ...a, il: v }))}
                    onIlce={(v) => setEditAddress((a: any) => ({ ...a, ilce: v }))}
                    inputCls={INPUT_CLS}
                    labelCls={LABEL_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>{t('Açık Adres')}</label>
                  <textarea
                    rows={2}
                    value={editAddress.adres_satiri || ''}
                    onChange={(e) => setEditAddress({ ...editAddress, adres_satiri: e.target.value })}
                    className={'kb-inp kb-ta'}
                    placeholder={t('Mahalle, sokak, no, daire')}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>{t('Adres Türü')}</label>
                  <div className="flex rounded-xl overflow-hidden border border-gray-200">
                    {(['teslimat', 'fatura'] as const).map((at) => (
                      <button
                        key={at}
                        type="button"
                        onClick={() => setEditAddress({ ...editAddress, tip: at })}
                        className={`flex-1 py-2 text-sm font-bold transition-colors ${(editAddress.tip || 'teslimat') === at ? 'bg-primary text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                      >
                        {/* DB-/API-Wert bleibt 'teslimat', angezeigt wird „İletişim adresi“ */}
                        {at === 'teslimat' ? t('İletişim adresi') : t('Fatura adresi')}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex gap-3 pt-1">
                  <button onClick={() => setEditAddress(null)} className="w-1/3 bg-gray-100 hover:bg-gray-200 text-gray-700 py-2.5 rounded-xl font-bold text-sm">
                    {t('Vazgeç')}
                  </button>
                  <button
                    onClick={handleSaveAddress}
                    disabled={savingAddress}
                    className="flex-1 bg-primary hover:bg-primary/95 text-white py-2.5 rounded-full font-bold text-sm disabled:opacity-50 active:scale-95 transition-all"
                  >
                    {savingAddress ? t('Kaydediliyor...') : t('Kaydet')}
                  </button>
                </div>
              </div>
            )}

            {!editAddress && (
              <button
                onClick={() => setEditAddress({ tip: 'teslimat' })}
                className="w-full border-2 border-dashed border-gray-200 rounded-2xl py-3 flex items-center justify-center gap-2 text-sm font-bold text-gray-500 hover:border-primary hover:text-primary transition-colors"
              >
                <Plus className="w-4 h-4" /> {t('Yeni Adres Ekle')}
              </button>
            )}
          </div>
        )

      case 'kimlik':
        return <KimlikKart kompakt onGsm={onOpenGsm} />

      case 'gizlilik':
        return (
          <div className="space-y-4">
            {/* Paket A (P3): Hinweis auf die Namensanzeige unter Kimlik */}
            <p className="kb-hs-not">{t('Adının diğer kullanıcılara nasıl görüneceğini (tam veya kısaltılmış, ör. B*** Ö***) “Kimlik” bölümünden seçebilirsin.')}</p>
            {/* E2E 1: Şifre değiştir mit dem aktuellen Passwort */}
            {!sfOffen ? (
              <button type="button" className="kb-btn kb-btn-ghost w-full" onClick={() => { setSfOffen(true); setSfMeldung(null) }}>
                <Lock className="w-4 h-4" /> {t('Şifre değiştir')}
              </button>
            ) : (
              <form className="kb-hs-kart space-y-3" onSubmit={sifreDegistir} noValidate data-testid="sifre-degistir">
                <b className="block text-sm">{t('Şifre değiştir')}</b>
                {([['sf_eski', 'Mevcut şifre', sfEski, setSfEski, 'current-password'], ['sf_yeni', 'Yeni şifre (en az 8 karakter)', sfYeni, setSfYeni, 'new-password'],
                  ['sf_yeni2', 'Yeni şifre (tekrar)', sfYeni2, setSfYeni2, 'new-password']] as const).map(([id, label, wert, setze, ac]) => (
                  <div key={id} className="kb-f">
                    <label htmlFor={id}>{t(label)}</label>
                    <div className="kb-in"><input id={id} type="password" autoComplete={ac} value={wert} onChange={(e) => (setze as (v: string) => void)(e.target.value)} /></div>
                  </div>
                ))}
                {sfMeldung && <div className={sfMeldung.ok ? 'kb-au-bilgi' : 'kb-au-hata'} role={sfMeldung.ok ? 'status' : 'alert'}>{sfMeldung.text}</div>}
                <div className="flex gap-2">
                  <button type="button" className="kb-btn kb-btn-ghost flex-1" onClick={() => { setSfOffen(false); setSfEski(''); setSfYeni(''); setSfYeni2('') }}>{t('Vazgeç')}</button>
                  <button type="submit" className="kb-btn kb-btn-red kb-ileri flex-1" disabled={sfLaeuft}>{sfLaeuft ? t('Kaydediliyor…') : t('Kaydet')}</button>
                </div>
                <p className="text-[11px] text-gray-500">{t('Şifreni unuttuysan çıkış yapıp giriş penceresindeki “Şifremi unuttum” bağlantısını kullan.')}</p>
              </form>
            )}
            <div className="flex items-start gap-2 bg-blue-50 border border-blue-100 rounded-2xl px-4 py-3">
              <Info className="h-4 w-4 text-blue-500 flex-shrink-0 mt-0.5" />
              <p className="text-[11px] text-blue-700 leading-relaxed">
                {t('Profil görünürlüğünüzü Takma Ad ayarından yönetebilirsiniz. Kişisel verileriniz KVKK kapsamında korunur.')}
              </p>
            </div>
            {/* G3: engellenen kullanıcılar */}
            <div className="kb-hs-kart">
              <b style={{ fontSize: 14 }}>{t('Engellenen kullanıcılar')}</b>
              <p className="kb-hs-not" style={{ margin: '4px 0 8px' }}>{t('Engellediğin kişiler sana mesaj gönderemez ve ilanlarına teklif veremez. Engellemek için Mesajlar’da konuşmanın menüsünü kullan.')}</p>
              {engeller == null ? <p className="text-xs text-gray-500">{t('Yükleniyor…')}</p> : engeller.length === 0 ? <p className="text-xs text-gray-500">{t('Engellediğin kullanıcı yok.')}</p> : (
                <ul className="space-y-2">
                  {engeller.map((e) => (
                    <li key={e.id} className="flex items-center justify-between gap-2 text-sm">
                      <span><bdi dir="auto">{e.ad}</bdi> <span className="text-xs text-gray-400">· {new Date(e.created_at).toLocaleDateString(yerel())}</span></span>
                      <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => engelApi.kaldir(e.id).then(() => setEngeller((l) => (l || []).filter((x) => x.id !== e.id))).catch(() => {})}>{t('Engeli kaldır')}</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )

      case 'bildirimler':
        return (
          <div className="space-y-3">
            {[
              { key: 'bildirim_mesaj', label: t('Yeni mesaj bildirimleri') },
              { key: 'bildirim_teklif', label: t('Teklif bildirimleri') },
              { key: 'bildirim_ilan', label: t('İlan durumu değişiklikleri') },
              { key: 'bildirim_email', label: t('E-posta bildirimleri') },
              { key: 'bildirim_sms', label: t('SMS bildirimleri') },
            ].map((item) => (
              <div key={item.key} className="flex items-center justify-between p-4 bg-gray-50 border border-gray-100 rounded-2xl">
                <span className="text-sm font-semibold text-gray-700">{item.label}</span>
                <Toggle
                  on={(notifs as any)[item.key]}
                  onToggle={() => handleToggleNotif({ ...notifs, [item.key]: !(notifs as any)[item.key] })}
                />
              </div>
            ))}
            {/* Paket D1: Anlık (Push) bildirimler, Ton, Deneme, Telefon kurulumu */}
            <div className="pt-2"><BildirimAyarlari /></div>
          </div>
        )

      case 'iletisim':
        return (
          <div className="space-y-3">
            {[
              // P6 (İYS): Promosyon = eigener Schlüssel bildirim_promosyon (Standard aus). Reine Info-Mails laufen
              // weiter über bildirim_email (Bildirimler › E-posta bildirimleri).
              { key: 'bildirim_promosyon', label: t('Promosyon e-postaları'), desc: t('Kampanya ve indirim haberleri') },
              { key: 'bildirim_sms', label: t('SMS bildirimleri'), desc: t("Kritik işlem SMS'leri") },
            ].map((item) => (
              <div key={item.key} className="flex items-center justify-between p-4 bg-gray-50 border border-gray-100 rounded-2xl" data-testid={`iletisim-${item.key}`}>
                <div>
                  <p className="text-sm font-semibold text-gray-700">{item.label}</p>
                  <p className="text-xs text-gray-400">{item.desc}</p>
                </div>
                <Toggle
                  on={(notifs as any)[item.key]}
                  onToggle={() => handleToggleNotif({ ...notifs, [item.key]: !(notifs as any)[item.key] })}
                />
              </div>
            ))}
            <p className="text-xs text-gray-500 px-1">{t('Promosyon e-postalarını açarsan sana kampanya, indirim ve ilanını öne çıkarma önerileri içeren ticari e-postalar gönderebiliriz. Onayını istediğin zaman buradan geri alabilirsin. İlanınla ilgili bilgi e-postaları bu ayardan etkilenmez; onları Bildirimler › E-posta bildirimleri ile yönetirsin.')}</p>
          </div>
        )

      case 'ipuclari':
        return (
          <div className="space-y-3">
            {[
              {
                title: t('Halka açık yerde buluşun'),
                body: t('Tanımadığınız kişilerle buluşurken AVM, kafe gibi kalabalık ve aydınlık yerleri tercih edin.'),
              },
              {
                title: t('Ürünü teslim almadan ödeme yapmayın'),
                body: t('Ürünü incelemeden ve teslim almadan kesinlikle ödeme yapmayın.'),
              },
              {
                title: t('Şüpheli durumları bildirin'),
                body: t('"Şikayet Et" butonunu kullanarak şüpheli ilan ve kullanıcıları ekibimize bildirin.'),
              },
              {
                title: t('Kapora ve ön ödeme göndermeyin'),
                body: t('Ürünü görmeden kapora, IBAN ile ön ödeme veya "rezervasyon bedeli" istenirse dikkatli olun. Kap Beni ödeme veya kargo hizmeti sunmaz; ödeme ve teslimatı kendi aranızda kararlaştırırsınız.'),
              },
            ].map((tip, idx) => (
              <div key={idx} className="bg-gray-50 border border-gray-100 rounded-2xl p-4">
                <p className="font-bold text-gray-900 text-sm mb-1 flex items-center gap-1.5">
                  <Info className="w-4 h-4 text-primary flex-shrink-0" /> {tip.title}
                </p>
                <p className="text-xs text-gray-600 leading-relaxed">{tip.body}</p>
              </div>
            ))}
          </div>
        )

      case 'hesap':
        return (
          <div className="space-y-4">
            <button
              onClick={() => setShowLogoutDialog(true)}
              className="w-full flex items-center gap-3 p-4 border border-gray-200 rounded-2xl text-gray-700 hover:bg-gray-50 text-sm"
            >
              <LogOut className="w-5 h-5 text-gray-500 flex-shrink-0" />
              <div className="text-left flex-1">
                <p className="font-bold">{t('Tüm Cihazlardan Çıkış Yap')}</p>
                <p className="text-xs text-gray-400">{t('Tüm oturumlarınızı sonlandırır')}</p>
              </div>
            </button>

            {/* Fix 22: Export der eigenen İlanlar, auch vor einer Kontolöschung nützlich */}
            <div className="p-4 border border-gray-200 rounded-2xl"><IlanDisaAktar kompakt /></div>

            <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
              <p className="text-xs font-bold text-red-600 uppercase tracking-wide flex items-center gap-1.5 mb-3">
                <AlertTriangle className="w-4 h-4" /> {t('Tehlikeli Bölge')}
              </p>
              <button
                onClick={() => setShowDeleteDialog(true)}
                className="w-full flex items-center gap-3 p-3 rounded-xl text-red-600 hover:bg-red-100 text-sm border border-red-200 bg-white"
              >
                <Trash2 className="w-5 h-5 flex-shrink-0" />
                <div className="text-left flex-1">
                  <p className="font-bold">{t('Hesabımı Sil ve Beni Unut')}</p>
                  <p className="text-xs text-red-400">{t('Bu işlem 30 gün sonra geri alınamaz')}</p>
                </div>
              </button>
            </div>
          </div>
        )

      default:
        return null
    }
  }

  if (!user && oturumYukleniyor) return <div className="kb-bos" style={{ marginBlock: 24, padding: 36 }}>{t('Yükleniyor…')}</div>
  if (!user) return (
    <div className="kb-bos" style={{ marginBlock: 24, padding: 36 }}>
      <i className="ti ti-settings" style={{ fontSize: 40, display: 'block', marginBottom: 8, color: 'var(--red)' }} />
      <p>{t('Ayarlarınızı görmek için giriş yapın.')}</p>
      <button type="button" className="kb-btn kb-btn-red kb-btn-sm" data-testid="ayarlar-giris" onClick={() => (onGiris ? onGiris() : setGirisAcik(true))}>{t('Giriş yap')}</button>
      {!onGiris && <AuthModal isOpen={girisAcik} onClose={() => setGirisAcik(false)} />}
    </div>
  )

  return (
    <div className="pb-[env(safe-area-inset-bottom)]">
      {/* Kopf (UI A Stufe 4) */}
      <div>
        <div className="max-w-5xl mx-auto pt-5 pb-1 flex items-center gap-3">
          <button
            onClick={() => {
              if (section) { setSection(null); setEditAddress(null) }
              else onBack?.()
            }}
            className="kb-iconbtn"
            aria-label={t('Geri')}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-[clamp(21px,4vw,28px)] font-extrabold tracking-tight text-[var(--ink)] m-0">{currentLabel}</h1>
        </div>
      </div>

      {/* Body */}
      <div className="max-w-5xl mx-auto py-4">
        <div className="flex gap-6">
          {/* Sidebar */}
          <div className={`w-full md:w-72 flex-shrink-0 ${section ? 'hidden md:block' : 'block'}`}>
            <div className="kb-hs-kart" style={{ padding: '6px 0' }}>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon
                const active = section === item.key
                return (
                  <button
                    key={item.key}
                    onClick={() => { setSection(item.key); setEditAddress(null) }}
                    className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors ${active ? 'bg-[var(--redsoft)]' : 'hover:bg-[var(--bg)]'}`}
                  >
                    <div className="kb-ki" style={{ width: 36, height: 36 }}>
                      <Icon className={`w-[18px] h-[18px] ${active ? 'text-[var(--red)]' : 'text-[var(--ink)]'}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      {/* Fix 8a (E6): Titel umbrechen statt abschneiden */}
                      <p className={`text-sm font-bold leading-snug break-words ${active ? 'text-[var(--red)]' : 'text-[var(--ink)]'}`}>{item.label}</p>
                      <p className="text-xs text-gray-400 truncate">{item.desc}</p>
                    </div>
                    <ChevronRight className={`w-4 h-4 flex-shrink-0 ${active ? 'text-primary' : 'text-gray-300'}`} />
                  </button>
                )
              })}
            </div>
          </div>

          {/* Content */}
          <div className={`flex-1 min-w-0 ${section ? 'block' : 'hidden md:block'}`}>
            {section ? (
              <div className="kb-hs-kart">
                {renderSection()}
              </div>
            ) : (
              <div className="kb-bos" style={{ padding: 40 }}>
                <p className="text-sm">{t('Soldaki menüden bir bölüm seçin')}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Delete account dialog */}
      {showDeleteDialog && createPortal(
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center z-[80] p-4"
          onClick={() => setShowDeleteDialog(false)}
        >
          <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-red-100 rounded-full flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-600" />
              </div>
              <h3 className="font-bold text-gray-900">{t('Hesabımı Sil ve Beni Unut')}</h3>
            </div>
            {silmeSonuc ? (
              <>
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-gray-700 mb-5">{silmeSonuc}</div>
                <button onClick={() => { setShowDeleteDialog(false); setSilmeSonuc(''); logout() }}
                  className="w-full bg-primary hover:bg-primary/95 text-white rounded-full min-h-[44px] py-2.5 text-sm font-bold">
                  {t('Tamam')}
                </button>
              </>
            ) : (
              <>
                {/* Text beschreibt den tatsaechlichen Ablauf (lib/hesapSilme.js). */}
                <p className="text-sm text-gray-600 mb-2">
                  {t('Onayladığınızda aktif ilanlarınız hemen yayından kaldırılır ve oturumunuz kapanır. {x} içinde tekrar giriş yaparsanız talep iptal edilir ve ilanlarınız geri gelir.').split('{x}')[0]}<strong>{t('30 gün')}</strong>{t('Onayladığınızda aktif ilanlarınız hemen yayından kaldırılır ve oturumunuz kapanır. {x} içinde tekrar giriş yaparsanız talep iptal edilir ve ilanlarınız geri gelir.').split('{x}')[1]}
                </p>
                <p className="text-sm text-gray-600 mb-4">
                  {t('30 gün sonunda adınız, e-posta adresiniz, telefonunuz ve kimlik bilgileriniz anonimleştirilir, ilanlarınız kalıcı olarak kapatılır. Yasal saklama süresi olan ödeme ve fatura kayıtları süre sonuna kadar saklanır.')}
                </p>
                <div className="space-y-2 mb-4" role="radiogroup" aria-label={t('Silme şekli')}>
                  <label className={`flex gap-3 items-start rounded-xl border p-3 cursor-pointer ${!silmeHemen ? 'border-primary bg-primary/5' : 'border-gray-200'}`}>
                    <input type="radio" name="silme-sekli" className="mt-1" checked={!silmeHemen} onChange={() => setSilmeHemen(false)} />
                    <span className="text-sm"><b className="block text-gray-900">{t('30 gün sonra sil')}</b><span className="text-gray-600">{t('Fikrinizi değiştirirseniz giriş yaparak iptal edebilirsiniz.')}</span></span>
                  </label>
                  <label className={`flex gap-3 items-start rounded-xl border p-3 cursor-pointer ${silmeHemen ? 'border-red-500 bg-red-50' : 'border-gray-200'}`}>
                    <input type="radio" name="silme-sekli" className="mt-1" checked={silmeHemen} onChange={() => setSilmeHemen(true)} />
                    <span className="text-sm"><b className="block text-gray-900">{t('Hemen sil')}</b><span className="text-gray-600">{t('Bilgileriniz şimdi anonimleştirilir, ilan görselleriniz ve profil fotoğrafınız hemen silinir. Geri alınamaz.')}</span></span>
                  </label>
                </div>
                {silmeHemen && (
                  <label className="block text-sm text-gray-700 mb-4">
                    {t('Onaylamak için {x} yazın').split('{x}')[0]}<b>SİL</b>{t('Onaylamak için {x} yazın').split('{x}')[1]}
                    <input value={silmeOnay} onChange={(e) => setSilmeOnay(e.target.value)} autoComplete="off"
                      className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2.5 text-sm focus:border-red-500 focus:outline-none" />
                  </label>
                )}
                {silmeHata && (
                  <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-sm text-red-600 mb-4">{silmeHata}</div>
                )}
                <div className="flex gap-3">
                  <button onClick={() => setShowDeleteDialog(false)} disabled={silmeLaeuft} className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-full py-2.5 text-sm font-bold disabled:opacity-50">
                    {t('Vazgeç')}
                  </button>
                  <button onClick={handleDeleteAccount} disabled={silmeLaeuft || (silmeHemen && silmeOnay.trim().toLocaleUpperCase('tr-TR') !== 'SİL')} className="flex-1 bg-red-600 hover:bg-red-700 text-white rounded-full py-2.5 text-sm font-bold active:scale-95 transition-all disabled:opacity-50">
                    {silmeLaeuft ? t('İşleniyor…') : (silmeHemen ? t('Hemen Sil') : t('Hesabı Sil'))}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Logout all devices dialog */}
      {showLogoutDialog && createPortal(
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center z-[80] p-4"
          onClick={() => setShowLogoutDialog(false)}
        >
          <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-primary/10 rounded-full flex items-center justify-center flex-shrink-0">
                <LogOut className="w-5 h-5 text-primary" />
              </div>
              <h3 className="font-bold text-gray-900">{t('Tüm Cihazlardan Çıkış')}</h3>
            </div>
            <p className="text-sm text-gray-600 mb-5">
              {t('Telefon ve bilgisayar dahil tüm cihazlardaki oturumlarınız kapatılacaktır.')}
            </p>
            <div className="flex gap-3">
              <button onClick={() => setShowLogoutDialog(false)} className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-full py-2.5 text-sm font-bold">
                {t('İptal')}
              </button>
              <button onClick={handleLogoutAll} className="flex-1 bg-primary hover:bg-primary/95 text-white rounded-full min-h-[44px] py-2.5 text-sm font-bold active:scale-95 transition-all">
                {t('Çıkış Yap')}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Fix 8a (E6): Adresse löschen nur nach Rückfrage */}
      <OnayModal
        offen={adresSil != null}
        titel={t('Adresi sil')}
        text={t('“{ad}” adresi silinsin mi? Bu işlem geri alınamaz.', { ad: adresSil?.baslik || t('Adres') })}
        bestaetigen={t('Sil')}
        gefaehrlich
        icon="trash"
        laeuft={adresSilLaeuft}
        onBestaetigen={() => { if (adresSil?.id != null) handleDeleteAddress(adresSil.id) }}
        onAbbrechen={() => { if (!adresSilLaeuft) setAdresSil(null) }}
      />
    </div>
  )
}
