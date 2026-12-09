// ════════════════════════════════════════════════════════════════════════════
//  Paketler (UI A Stufe 4, Optik „Entwurf A Pazar“) — seit Etappe 1 Zahlung (07.12.2026) mit Kauf.
//
//  Ablauf: Paket wählen → „Devam et“ → Zusammenfassung (Beträge rechnet der Server aus der DB:
//  GET /odeme/paket/onizleme), Rechnungsangaben (vorbelegt aus GET /odeme/fatura-bilgisi),
//  Haken Mesafeli Satış + Ön Bilgilendirme → POST /odeme/paket/baslat → Weiterleitung auf die
//  iyzico-Zahlungsseite. Das Ergebnis zeigt #/odeme/sonuc (OdemeSonuc).
//  Kap Beni verkauft hier nur eigene Leistungen (İlan-Pakete). Keine Wirkungs- oder Garantieversprechen.
//  In der nativen App wird nicht verkauft (App-Store-Regeln für digitale Güter): nur Hinweis.
//  Kupon (08.12.2026): Eingabe im Schritt „Sipariş özeti“ (KuponAlani), Prüfung über die Vorschau mit Paket
//  (Produktbindung, Limits, Rate-Limit auf dem Server). Rabatt netto (KDV hariç), Beträge immer vom Server.
// ════════════════════════════════════════════════════════════════════════════
import { createPortal } from 'react-dom'
import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext'
import { ve, odemeApi } from '../api'
import { IST_APP } from '../lib/app'
import { para } from '../lib/super'
import { t } from '../lib/dil'
import { paketAdi } from '../lib/paket'
import KuponAlani from '../components/KuponAlani'
import { kuponHataMetni } from '../lib/kupon'
import FaturaTcknAlani, { tcknNoetig } from '../components/FaturaTcknAlani'

interface Props {
  onClose: () => void
}

const tl = (n: number) => para(Number(n))   // Fix 3: zentrale Geldformatierung
const ALAN_AD: Record<string, string> = { unvan: 'Unvan', vkn: 'Vergi no', vergi_dairesi: 'Vergi dairesi', ad_soyad: 'Ad soyad', adres: 'Adres', il: 'İl', tckn: 'T.C. kimlik no / YKN' }

export default function PackagesModal({ onClose }: Props) {
  const { isLoggedIn, user } = useAuth()
  const [packages, setPackages] = useState<any[]>([])
  const [yukleniyor, setYukleniyor] = useState(false)
  const [kuponKod, setKuponKod] = useState<string | null>(null)
  const [selected, setSelected] = useState<any>(null)
  // Kauf
  const [adim, setAdim] = useState<'liste' | 'odeme'>('liste')
  const [odemeAktif, setOdemeAktif] = useState<boolean | null>(null)
  const [hesapTipi, setHesapTipi] = useState<'bireysel' | 'kurumsal' | null>(null)
  const [ozet, setOzet] = useState<any>(null)
  const [fatura, setFatura] = useState<any>({})
  const [onayMs, setOnayMs] = useState(false)
  const [onayOb, setOnayOb] = useState(false)
  const [hata, setHata] = useState<string | null>(null)
  const [hataAlan, setHataAlan] = useState<string[]>([])
  const [gonderiliyor, setGonderiliyor] = useState(false)
  // K4: TCKN-Grenze aus /odeme/config, Eingabe nur im State (wird nicht gespeichert)
  const [tcknGrenze, setTcknGrenze] = useState<number | null>(null)
  const [tckn, setTckn] = useState('')

  useEffect(() => {
    if (isLoggedIn) {
      setYukleniyor(true)
      ve.get('/abonelik/paketler')
        .then((d: any) => setPackages(Array.isArray(d) ? d : []))
        .catch(() => {})
        .finally(() => setYukleniyor(false))
      if (!IST_APP) {
        odemeApi.config().then((c: any) => { setOdemeAktif(!!c?.aktif); setTcknGrenze(Number(c?.tckn_grenze) || null) }).catch(() => setOdemeAktif(false))
        odemeApi.faturaBilgisi().then((f: any) => { setFatura(f || {}); setHesapTipi(f?.hesap_tipi || null) }).catch(() => {})
      }
    }
  }, [isLoggedIn])

  const calcPrice = (pkg: any) => pkg.fiyat

  // Kupon im Özet: Vorschau mit Code (wirft bei ungültigem Kupon → Meldung in KuponAlani)
  const kuponUygula = async (k: string) => {
    if (!selected) return
    const o = await odemeApi.onizleme(selected.id, k)
    setOzet(o); setKuponKod(k)
  }
  const kuponKaldir = async () => {
    setKuponKod(null)
    if (selected) { try { setOzet(await odemeApi.onizleme(selected.id)) } catch (e: any) { setHata(e?.message || t('Özet alınamadı.')) } }
  }

  // E2E 26 F8: angemeldete Konten sehen nur die Pakete ihres Kontotyps (App kennt fatura/hesap_tipi nicht → aus /auth/ben)
  const kontoTip: 'bireysel' | 'kurumsal' | null = hesapTipi
    || (isLoggedIn ? ((user as any)?.hesap_tipi === 'kurumsal' ? 'kurumsal' : 'bireysel') : null)
  const bireysel = packages.filter((p) => p.hesap_tipi === 'bireysel' && kontoTip !== 'kurumsal')
  const kurumsal = packages.filter((p) => p.hesap_tipi === 'kurumsal' && kontoTip !== 'bireysel')
  const satinAlinabilir = (p: any) => !!p && Number(p.fiyat) > 0 && (!hesapTipi || p.hesap_tipi === hesapTipi)

  const devam = async () => {
    if (!selected) return
    setHata(null); setHataAlan([])
    try {
      const o = await odemeApi.onizleme(selected.id)
      setOzet(o); setKuponKod(null); setAdim('odeme')
    } catch (e: any) { setHata(e?.message || t('Özet alınamadı.')) }
  }

  const odemeyeGec = async () => {
    setHata(null); setHataAlan([])
    if (!onayMs || !onayOb) { setHata(t('Devam etmek için iki metni de onaylamalısın.')); return }
    setGonderiliyor(true)
    try {
      const r: any = await odemeApi.baslat({
        paket_id: selected.id,
        kupon_kodu: kuponKod || undefined,
        fatura: tcknNoetig(hesapTipi === 'kurumsal', Number(ozet?.toplam || 0), tcknGrenze) ? { ...fatura, tckn } : fatura,
        onaylar: { mesafeli_satis: true, on_bilgilendirme: true },
      })
      if (r?.odeme_url) { window.location.href = r.odeme_url; return }
      setHata(t('Ödeme sayfası açılamadı.'))
    } catch (e: any) {
      const km = kuponHataMetni(e, tl)
      if (km) { await kuponKaldir(); setHata(km); return }
      setHata(e?.message || t('Ödeme başlatılamadı.'))
      if (Array.isArray(e?.daten?.alanlar)) setHataAlan(e.daten.alanlar)
    } finally { setGonderiliyor(false) }
  }

  const feld = (k: string, label: string, opt = false, ph = '') => (
    <div className={`kb-f${hataAlan.includes(k) ? ' bad' : ''}`}>
      <label htmlFor={`ft-${k}`}>{label}{opt ? <>{' '}<span className="opt">{t('isteğe bağlı')}</span></> : <span className="req">*</span>}</label>
      <input id={`ft-${k}`} className="kb-inp" style={hataAlan.includes(k) ? { borderColor: 'var(--red)' } : undefined}
        value={fatura[k] || ''} placeholder={ph} onChange={(e) => setFatura({ ...fatura, [k]: e.target.value })} />
    </div>
  )

  const PackageCard = (pkg: any) => {
    const isSelected = selected?.id === pkg.id
    return (
      <button
        key={pkg.id}
        type="button"
        onClick={() => setSelected(pkg)}
        aria-pressed={isSelected}
        className="text-left p-4 rounded-[var(--r)] bg-white transition-shadow min-w-0"
        style={{ boxShadow: isSelected ? 'inset 0 0 0 2px var(--red)' : 'inset 0 0 0 1.5px var(--line)' }}
      >
        <div className="flex items-start justify-between gap-2 mb-1">
          <p className="font-extrabold text-[var(--ink)] m-0 min-w-0 break-words">{paketAdi(pkg)}</p>
          {isSelected && <i className="ti ti-circle-check-filled text-xl text-[var(--red)] flex-none" />}
        </div>
        <p className="font-extrabold text-lg text-[var(--ink)] m-0">
          {tl(calcPrice(pkg))}
        </p>
        <p className="text-xs text-[var(--ink2)] mt-1 mb-0">
          {t('{n} ilan hakkı', { n: pkg.ilan_hakki })} · {t('{n} gün', { n: pkg.sure_gun })}
        </p>
      </button>
    )
  }

  const kauflBereich = () => {
    // App (Google Play, 07.12.2026): kein Kauf und kein Hinweis auf einen anderen Zahlungsweg
    if (IST_APP) return null
    const uygun = satinAlinabilir(selected)
    return (
      <div className="mt-5 pt-4 border-t border-[var(--line)]">
        <button type="button" onClick={devam} disabled={!uygun || odemeAktif === false}
          className="kb-btn kb-btn-red w-full disabled:opacity-60 disabled:cursor-not-allowed">
          {selected ? `${tl(calcPrice(selected))} · ${t('Devam et')}` : t('Paket seç')}
        </button>
        {odemeAktif === false && <p className="kb-f-hint text-center" style={{ fontSize: 12.5 }}>{t('Ödeme şu an kullanılamıyor.')}</p>}
        {selected && !uygun && Number(selected.fiyat) > 0 && <p className="kb-f-hint text-center" style={{ fontSize: 12.5 }}>
          {selected.hesap_tipi === 'kurumsal' ? t('Kurumsal paketler yalnız kurumsal hesaplar içindir.') : t('Bu paket bireysel hesaplar içindir.')}</p>}
        {selected && Number(selected.fiyat) === 0 && <p className="kb-f-hint text-center" style={{ fontSize: 12.5 }}>{t('Bu paket ücretsizdir.')}</p>}
        {hata && <p className="kb-f-err text-center" role="alert">{hata}</p>}
      </div>
    )
  }

  const odemeAdimi = () => {
    const kur = hesapTipi === 'kurumsal'
    return (
      <>
        <button type="button" className="kb-lnk mt-3" style={{ fontSize: 13 }} onClick={() => { setAdim('liste'); setHata(null) }}>
          <i className="ti ti-arrow-left" /> {t('Paketlere dön')}
        </button>
        <div className="mt-3 p-4 rounded-[var(--r)]" style={{ background: 'var(--bg)' }}>
          <p className="font-extrabold text-[var(--ink)] m-0">{ozet?.urun_adi}</p>
          <p className="text-xs text-[var(--ink2)] mt-1 mb-2">{t('{n} ilan hakkı', { n: selected?.ilan_hakki })} · {t('{n} gün', { n: selected?.sure_gun })} · {t('tek seferlik ödeme')}</p>
          <table className="w-full text-sm"><tbody>
            <tr><td className="text-[var(--ink2)]">{t('Ara toplam (KDV hariç)')}</td><td className="text-right">{tl(ozet?.netto_toplam ?? ozet?.ara_toplam)}</td></tr>
            {ozet?.indirim_netto > 0 && <tr><td className="text-[var(--ink2)]">{t('Kupon indirimi ({kod})', { kod: ozet.kupon_kodu })}</td><td className="text-right"><bdi dir="ltr">−{tl(ozet.indirim_netto)}</bdi></td></tr>}
            <tr><td className="text-[var(--ink2)]">{t('KDV (%{oran})', { oran: ozet?.kdv_orani })}</td><td className="text-right">{tl(ozet?.kdv_tutari)}</td></tr>
            <tr><td className="font-extrabold text-[var(--ink)] pt-1">{t('Toplam')}</td><td className="text-right font-extrabold text-[var(--ink)] pt-1">{tl(ozet?.toplam)}</td></tr>
          </tbody></table>
        </div>

        <KuponAlani id="paket-kupon" aktif={kuponKod ? ozet?.kupon || null : null} onUygula={kuponUygula} onKaldir={kuponKaldir} para={tl} />
        {ozet?.indirim_netto > 0 && <p className="kb-f-hint mt-1 mb-0">{t('Kupon indirimi KDV hariç tutardan düşülür; KDV indirimli tutar üzerinden hesaplanır.')}</p>}

        <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--mute)] mt-4 mb-0">{t('Fatura bilgileri')} · {kur ? t('Kurumsal') : t('Bireysel')}</p>
        {kur ? (<>
          {feld('unvan', t('Unvan'))}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">{feld('vkn', t('Vergi no (VKN)'))}{feld('vergi_dairesi', t('Vergi dairesi'))}</div>
        </>) : feld('ad_soyad', t('Ad soyad'))}
        {feld('adres', t('Adres'))}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-3">{feld('il', t('İl'))}{feld('ilce', t('İlçe'), true)}{feld('posta_kodu', t('Posta kodu'), true)}</div>
        {tcknNoetig(kur, Number(ozet?.toplam || 0), tcknGrenze) && (
          <FaturaTcknAlani wert={tckn} onChange={setTckn} grenze={tcknGrenze} maske={fatura.tckn_maske} fehler={hataAlan.includes('tckn')} para={tl} />
        )}
        <p className="kb-f-hint">{fatura.eposta ? <>{t('Fatura şu adrese gönderilir:')} <b>{fatura.eposta}</b></> : t('Fatura e-posta adresine gönderilir.')}</p>

        <label className="kb-chk">
          <input type="checkbox" checked={onayMs} onChange={(e) => setOnayMs(e.target.checked)} />
          <span><a href="#/mesafeli-satis" target="_blank" rel="noopener">{t('Mesafeli Satış Sözleşmesi')}</a>{t('’ni okudum ve kabul ediyorum.')}<span className="req">*</span></span>
        </label>
        <label className="kb-chk">
          <input type="checkbox" checked={onayOb} onChange={(e) => setOnayOb(e.target.checked)} />
          <span><a href="#/on-bilgilendirme" target="_blank" rel="noopener">{t('Ön Bilgilendirme Formu')}</a>{t('’nu okudum.')}<span className="req">*</span></span>
        </label>

        <div className="mt-5 pt-4 border-t border-[var(--line)]">
          <button type="button" onClick={odemeyeGec} disabled={gonderiliyor || !onayMs || !onayOb}
            className="kb-btn kb-btn-red w-full disabled:opacity-60 disabled:cursor-not-allowed">
            {gonderiliyor ? t('Yönlendiriliyor…') : `${tl(ozet?.toplam)} · ${t('Ödemeye geç')}`}
          </button>
          <p className="kb-f-hint text-center" style={{ fontSize: 12.5 }}>{t('Kart bilgilerini iyzico’nun ödeme sayfasında girersin; Kap Beni kart bilgisi görmez ve saklamaz.')}</p>
          {hata && <p className="kb-f-err text-center" role="alert">{hata}{hataAlan.length ? `: ${hataAlan.map((a) => (ALAN_AD[a] ? t(ALAN_AD[a]) : a)).join(', ')}` : ''}</p>}
        </div>
      </>
    )
  }

  return createPortal(
    <div className="kb-ov" onClick={onClose}>
      <div
        className="kb-sheet"
        style={{ maxWidth: 640 }}
        role="dialog"
        aria-modal="true"
        aria-label={t('Paketler')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={onClose}><i className="ti ti-x" /></button>
        <h3 className="pr-11">{adim === 'odeme' ? t('Sipariş özeti') : t('Paketler')}</h3>
        {adim === 'liste' && <p className="text-sm text-[var(--ink2)] mt-1 mb-0">{t('İlan hakkı ve süresi pakete göre değişir.')}</p>}

        {!isLoggedIn ? (
          <div className="kb-bos mt-4" style={{ boxShadow: 'none', background: 'var(--bg)' }}>
            <span className="kb-bos-ic"><i className="ti ti-login-2" /></span>
            <p className="font-extrabold text-[var(--ink)] mt-3 mb-1">{t('Giriş yapın')}</p>
            <p className="m-0">{t('Paketleri görmek için lütfen önce giriş yapın.')}</p>
          </div>
        ) : adim === 'odeme' ? odemeAdimi() : (
          <>
            {yukleniyor && <p className="text-sm text-[var(--mute)] mt-4">{t('Paketler yükleniyor…')}</p>}
            {!yukleniyor && packages.length === 0 && (
              <div className="kb-bos mt-4" style={{ boxShadow: 'none', background: 'var(--bg)' }}>
                {t('Şu anda gösterilecek paket yok.')}
              </div>
            )}

            {bireysel.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--mute)] mb-2">{t('Bireysel')}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {bireysel.map(PackageCard)}
                </div>
              </div>
            )}

            {kurumsal.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--mute)] mb-2">{t('Kurumsal')}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {kurumsal.map(PackageCard)}
                </div>
              </div>
            )}

            {packages.length > 0 && kauflBereich()}
          </>
        )}
      </div>
    </div>,
    document.body
  )
}
