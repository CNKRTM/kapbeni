// ════════════════════════════════════════════════════════════════════════════
//  „Mobil uygulamada kimlik kontrolü“ (Sitzung 17, 04.12.2026) – Block in der Kimlik-Karte.
//  Die App hat keinen eigenen Login: Die Website erzeugt einen 6-stelligen Code (10 Min, einmal),
//  die App koppelt damit (POST /api/kimlik/app/baslat), liest den Chip und schickt das Ergebnis.
//  Solange ein Code offen ist, fragt diese Ansicht alle 5 s GET /api/kimlik/app/durum ab.
//  Biometrie verlässt das Handy nie; der Server speichert nur Ergebnis, Zeit und Verfahren.
//  In der Android-App selbst (IST_APP, App-Vertrag 2): kein Code zum Abtippen, sondern Knopf
//  „Kimliğimi doğrula“ → POST /kimlik/app/kod → natives Plugin KapBeniKimlik.baslat → Nutzer neu laden.
// ════════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useRef, useState } from 'react'
import { ve } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { IST_APP, API_BASE, KapBeniKimlik, iptalMi, type KimlikSonuc } from '../../lib/app'
import { t, yerel } from '../../lib/dil'
import { kimlikKodAl } from '../../lib/kimlikAkis'
import { telefonDogrulaIste } from '../../lib/telefonDogrula'

interface Kontrol { ad: string; ok: boolean | null; aciklama: string }
interface Durum {
  tc_dogrulama_durumu: string
  kimlik_kontrol: { yontem: 'nfc' | 'nfc_yuz'; zaman: string; rozet: string } | null
  kod: { durum: 'acik' | 'baslatildi'; son: string; olusturma: string } | null
  son_deneme: { durum: 'dogrulandi' | 'hatali'; rozet: string | null; zaman: string; kontroller: Kontrol[] } | null
  /** NetGSM OTP Stufe 2: Handynummer per SMS-Code bestätigt (Pflicht vor dem Kod) */
  telefon_dogrulandi?: boolean
  telefon_dogrulama_zamani?: string | null
}

const tarih = (z?: string | null) => {
  if (!z) return ''
  const d = new Date(z)
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString(yerel(), { day: 'numeric', month: 'long', year: 'numeric' })
}
const kalan = (son: string, simdi: number) => {
  const s = Math.max(0, Math.floor((new Date(son).getTime() - simdi) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export default function KimlikMobil() {
  const { refreshUser } = useAuth()
  const [durum, setDurum] = useState<Durum | null>(null)
  const [kod, setKod] = useState<{ kod: string; son: string; zaman: number } | null>(null)
  const [hata, setHata] = useState<string | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  const [simdi, setSimdi] = useState(Date.now())
  const kontrolZaman = useRef<string | null>(null)
  // Ergebnis des nativen Ablaufs (nur App)
  const [appSonuc, setAppSonuc] = useState<KimlikSonuc | null>(null)
  // Widerruf der Açık Rıza (Sammelliste 2, Punkt 8)
  const [geriAlSor, setGeriAlSor] = useState(false)
  const [geriAlindi, setGeriAlindi] = useState(false)

  const yukle = useCallback(async () => {
    try {
      const d = await ve.get<Durum>('/kimlik/app/durum')
      setDurum(d)
      // neues erfolgreiches Ergebnis → Nutzerdaten (Status „doğrulandı“) neu laden, Code schließen
      const z = d.kimlik_kontrol?.zaman || null
      if (z && kontrolZaman.current !== null && z !== kontrolZaman.current) {
        setKod(null)
        refreshUser().catch(() => {})
      }
      kontrolZaman.current = z || ''
      return d
    } catch { return null }
  }, [refreshUser])

  useEffect(() => { yukle() }, [yukle])

  // Polling alle 5 s, solange ein Code bzw. eine Oturum offen ist; Sekundenzähler für die Restzeit
  const offen = !!kod && new Date(kod.son).getTime() > simdi
  const oturumAcik = !!durum?.kod
  useEffect(() => {
    if (!offen && !oturumAcik) return
    const iv = setInterval(() => { yukle() }, 5000)
    return () => clearInterval(iv)
  }, [offen, oturumAcik, yukle])
  useEffect(() => {
    if (!kod) return
    const iv = setInterval(() => setSimdi(Date.now()), 1000)
    return () => clearInterval(iv)
  }, [kod])

  const olustur = async () => {
    setHata(null); setLaeuft(true)
    try {
      const r = await kimlikKodAl()
      setKod({ ...r, zaman: Date.now() }); setSimdi(Date.now())
      await yukle()
    } catch (e: any) {
      if (!iptalMi(e)) setHata(e?.message || t('Kod oluşturulamadı. Lütfen tekrar deneyin.'))
    } finally { setLaeuft(false); yukle() }
  }

  // App: Code holen und direkt an das native Plugin geben (kein Abtippen)
  const appDogrula = async () => {
    setHata(null); setAppSonuc(null); setLaeuft(true)
    try {
      const r = await kimlikKodAl()
      const s = await KapBeniKimlik.baslat({ kod: r.kod, apiBase: API_BASE })
      setAppSonuc(s)
    } catch (e: any) {
      if (!iptalMi(e)) setHata(e?.message || t('Kimlik kontrolü başlatılamadı. Lütfen tekrar deneyin.'))
    } finally {
      setLaeuft(false)
      refreshUser().catch(() => {})
      yukle()
    }
  }

  // Schritt 1: Handynummer per SMS-Code bestätigen (öffnet das GSM-Fenster aus App.tsx)
  const telefonDogrula = async () => {
    setHata(null)
    await telefonDogrulaIste()
    await yukle()
  }

  const geriAl = async () => {
    setHata(null); setLaeuft(true)
    try {
      await ve.post('/kimlik/app/geri-al')
      setGeriAlSor(false); setGeriAlindi(true); setAppSonuc(null); setKod(null)
      kontrolZaman.current = ''
      await refreshUser().catch(() => {})
      window.dispatchEvent(new Event('kb-kimlik-degisti'))
      await yukle()
    } catch (e: any) {
      setHata(e?.message || t('Onay geri alınamadı. Lütfen tekrar deneyin.'))
    } finally { setLaeuft(false) }
  }

  const kk = durum?.kimlik_kontrol
  // letzter Versuch nach dem aktuellen Code (nur dann anzeigen, sonst alte Ergebnisse)
  const deneme = durum?.son_deneme && kod && new Date(durum.son_deneme.zaman).getTime() >= kod.zaman - 1000 ? durum.son_deneme : null
  const baglandi = durum?.kod?.durum === 'baslatildi'

  return (
    <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--line)' }} data-testid="kimlik-mobil">
      {/* NetGSM OTP Stufe 2: zusätzliche Doğrulama der Handynummer vor der Kimlik-Prüfung */}
      {durum && !kk && (
        <div className="kb-hs-row" style={{ borderTop: 0, paddingTop: 0, marginBottom: 10 }} data-testid="kimlik-telefon">
          <span className="ic"><i className="ti ti-device-mobile-message" /></span>
          <div className="tx">
            {/* E2E 26 F2: „zorunlu“ in der kleinen Zeile, damit es am Handy nicht mit der Überschrift abgeschnitten wird */}
            <b>{t('Cep telefonu doğrulaması')}</b>
            <small><span style={{ fontWeight: 700 }}>{t('Zorunlu')}</span> · {durum.telefon_dogrulandi
              ? t('SMS koduyla doğrulandı · {tarih}', { tarih: tarih(durum.telefon_dogrulama_zamani) })
              : t('Kimlik kontrolünden önce numarana SMS ile 6 haneli bir kod gönderilir.')}</small>
          </div>
          {durum.telefon_dogrulandi
            ? <span className="kb-hs-tag ok"><i className="ti ti-check" /> {t('Doğrulandı')}</span>
            : <button className="kb-btn kb-btn-red kb-btn-sm" onClick={telefonDogrula} disabled={laeuft} data-testid="telefon-dogrula">{t('Telefonu doğrula')}</button>}
        </div>
      )}
      <div className="kb-hs-row" style={{ borderTop: 0, paddingTop: 0 }}>
        <span className="ic"><i className="ti ti-nfc" /></span>
        <div className="tx">
          <b>{t('Mobil uygulamada kimlik kontrolü')}</b>
          <small>{kk ? `${kk.rozet} · ${tarih(kk.zaman)}` : IST_APP ? t('Kimlik kartının çipi bu telefonla okunur') : t('Kimlik kartının çipi Kap Beni uygulamasıyla okunur')}</small>
        </div>
        {kk
          ? <span className="kb-hs-tag ok"><i className="ti ti-check" /> {t('Doğrulandı')}</span>
          : IST_APP
          ? <button className="kb-btn kb-btn-red kb-btn-sm" onClick={appDogrula} disabled={laeuft}>{laeuft ? t('Başlatılıyor…') : t('Kimliğimi doğrula')}</button>
          : !offen && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={olustur} disabled={laeuft}>{laeuft ? t('Oluşturuluyor…') : t('Kod oluştur')}</button>}
      </div>

      {offen && kod && (
        <div style={{ marginTop: 8, padding: 16, borderRadius: 16, background: 'var(--bg)', textAlign: 'center' }}>
          <div aria-label={t('Eşleştirme kodu')} style={{ fontSize: 38, fontWeight: 800, letterSpacing: '0.18em', color: 'var(--ink)', fontVariantNumeric: 'tabular-nums' }}>
            {kod.kod.slice(0, 3)} {kod.kod.slice(3)}
          </div>
          <div style={{ fontSize: 13, color: 'var(--mute)', marginTop: 4 }}>
            {baglandi ? t('Uygulama bağlandı · kimlik okunuyor…') : t('Kalan süre {s}', { s: kalan(kod.son, simdi) })}
          </div>
          <p className="kb-hs-not" style={{ marginTop: 10 }}>{t('Kap Beni uygulamasını aç, ‚Kimliğimi doğrula‘ de ve bu kodu gir.')}</p>
        </div>
      )}
      {kod && !offen && !kk && !deneme && <p className="kb-hs-not" style={{ marginTop: 8 }}>{t('Kodun süresi doldu. Yeni kod oluşturabilirsiniz.')}</p>}

      {deneme && deneme.durum === 'hatali' && (
        <div style={{ marginTop: 10 }} role="status">
          <div className="kb-hs-hata">{t('Onaylanmadı. Olmayan kontroller:')}</div>
          <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0', fontSize: 13 }}>
            {deneme.kontroller.filter((k) => k.ok === false).map((k) => (
              <li key={k.ad} style={{ display: 'flex', gap: 8, padding: '4px 0', color: 'var(--ink2)' }}>
                <i className={`ti ${k.ok === true ? 'ti-circle-check' : k.ok === false ? 'ti-circle-x' : 'ti-circle-minus'}`}
                  style={{ color: k.ok === true ? 'var(--green)' : k.ok === false ? 'var(--red)' : 'var(--mute)', marginTop: 2 }} aria-hidden="true" />
                <span><b>{t(k.ad)}</b>{k.aciklama ? ` – ${t(k.aciklama)}` : ''}</span>
              </li>
            ))}
          </ul>
          {!offen && !oturumAcik && <button className="kb-btn kb-btn-ghost kb-btn-sm" style={{ marginTop: 8 }} onClick={olustur} disabled={laeuft}>{t('Yeni kod oluştur')}</button>}
        </div>
      )}
      {deneme && deneme.durum === 'dogrulandi' && (
        <p className="kb-hs-not" style={{ marginTop: 8 }} role="status"><i className="ti ti-check" style={{ color: 'var(--green)' }} /> {t('“{rozet}” işaretin profilinde ve ilanlarında görünüyor.', { rozet: deneme.rozet ?? '' })}</p>
      )}
      {IST_APP && appSonuc && appSonuc.durum === 'hatali' && (
        <div style={{ marginTop: 10 }} role="status">
          <div className="kb-hs-hata">{t('Onaylanmadı. Olmayan kontroller:')}</div>
          <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0', fontSize: 13 }}>
            {(appSonuc.kontroller || []).filter((k) => k.ok === false).map((k) => (
              <li key={k.ad} style={{ display: 'flex', gap: 8, padding: '4px 0', color: 'var(--ink2)' }}>
                <i className={`ti ${k.ok === true ? 'ti-circle-check' : k.ok === false ? 'ti-circle-x' : 'ti-circle-minus'}`}
                  style={{ color: k.ok === true ? 'var(--green)' : k.ok === false ? 'var(--red)' : 'var(--mute)', marginTop: 2 }} aria-hidden="true" />
                <span><b>{t(k.ad)}</b>{k.aciklama ? ` – ${t(k.aciklama)}` : ''}</span>
              </li>
            ))}
          </ul>
          <button className="kb-btn kb-btn-ghost kb-btn-sm" style={{ marginTop: 8 }} onClick={appDogrula} disabled={laeuft}>{t('Tekrar dene')}</button>
        </div>
      )}
      {IST_APP && appSonuc && appSonuc.durum === 'dogrulandi' && (
        <p className="kb-hs-not" style={{ marginTop: 8 }} role="status"><i className="ti ti-check" style={{ color: 'var(--green)' }} /> {t('“{rozet}” işaretin profilinde ve ilanlarında görünüyor.', { rozet: appSonuc.rozet ?? '' })}</p>
      )}
      {kk && !offen && !geriAlSor && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
          <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={IST_APP ? appDogrula : olustur} disabled={laeuft}>{t('Yeniden kontrol et')}</button>
          <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => setGeriAlSor(true)} disabled={laeuft} data-testid="kimlik-geri-al">{t('Onayımı geri al')}</button>
        </div>
      )}
      {kk && geriAlSor && (
        <div className="kb-geri-al" role="alertdialog" aria-label={t('Onayı geri al')}>
          <b>{t('Onayını geri almak istiyor musun?')}</b>
          <p>{t('Onayını geri alırsan “Kimliği Doğrulanmış Satıcı” işaretin kaldırılır ve kontrol sonucun silinir. Tekrar istersen kimlik doğrulamayı baştan yapman gerekir.')}</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="kb-btn kb-btn-red kb-btn-sm" onClick={geriAl} disabled={laeuft}>{laeuft ? t('Geri alınıyor…') : t('Evet, geri al')}</button>
            <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => setGeriAlSor(false)} disabled={laeuft}>{t('Vazgeç')}</button>
          </div>
        </div>
      )}
      {geriAlindi && !kk && (
        <p className="kb-hs-not" style={{ marginTop: 8 }} role="status"><i className="ti ti-info-circle" /> {t('Onayın geri alındı, işaret kaldırıldı. İstediğin zaman kimliğini yeniden doğrulayabilirsin.')}</p>
      )}
      {hata && <div className="kb-hs-hata" role="alert" style={{ marginTop: 8 }}>{hata}</div>}

      <p className="kb-hs-not" style={{ marginTop: 10 }}>
        {t('Uygulama kimlik kartınızın çipini telefonda okur; yüz karşılaştırması da telefonda yapılır ve fotoğraflar telefondan çıkmaz. Kap Beni yalnızca sonucu, tarihi ve yöntemi saklar. Onayını istediğin zaman buradan geri alabilirsin.')}
      </p>
    </div>
  )
}
