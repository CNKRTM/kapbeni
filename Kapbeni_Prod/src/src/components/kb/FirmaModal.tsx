// ════════════════════════════════════════════════════════════════════════════
//  Wechsel zum Firmenkonto (Burak 23.12.2026) – Web und App, 7 Sprachen.
//  Schritte: tanitim (Grund + Vorteile + Geschenk) → form (Pflichtangaben, Warnung „kein Zurück“) → tamam.
//  Daneben: inceleme (Widerspruch / Bitte um Prüfung durch einen Menschen).
//  Öffnen: lib/firma.ts firmaOner(). API: /api/firma/durum | gecis | itiraz.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ve } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { t, yerel } from '../../lib/dil'
import { IST_APP } from '../../lib/app'
import { useGeriKapat } from '../../lib/geriTusu'
import { FIRMA_OLAY, firmaAl, type FirmaDetay } from '../../lib/firma'
import { stokMaxSifirla } from '../../lib/stok'
import { vergiNoGecerli, VKN_HATA } from '../../lib/dogrula'
import { isletmeErteleKey } from './IsletmeTamamla'
import { SUPER_DEGISTI } from '../../lib/super'

interface Durum { kurumsal: boolean; aktif: number; aktif_sinir: number; yil: number; yil_sinir: number; adet_sinir: number; ticari: string | null; itiraz_at: string | null
  hediye: { ad: string; birim: number; birim_gun: number; gun: number; fiyat: number; ilan_siniri?: number | null } | null }
type Adim = 'tanitim' | 'form' | 'inceleme' | 'tamam' | 'gonderildi'
const LEER = { isletme_turu: 'sirket', firma_adi: '', vkn: '', vergi_dairesi: '', ticaret_sicil_no: '', oda_adi: '', ticari_adres: '', isletme_telefon: '', isletme_eposta: '', yetkili_kisi: '' }

function grund(d: FirmaDetay, s: Durum | null): string {
  const n = (x?: number) => ({ n: d.sinir ?? x ?? 0 })
  switch (d.kod) {
    case 'ILAN_AKTIF_SINIRI': return t('Bireysel hesapta aynı anda en fazla {n} ilanın yayında olabilir. Bir ilanın satılınca veya silinince yer açılır.', n(s?.aktif_sinir))
    case 'ILAN_YIL_SINIRI': return t('Bireysel hesapta 12 ayda en fazla {n} yeni ilan verebilirsin.', n(s?.yil_sinir))
    case 'STOK_COK': return t('Bireysel hesapta bir ilanda en fazla {n} adet olabilir.', n(s?.adet_sinir))
    case 'TICARI_ENGEL': return t('Hesabın ticari satış yapıyor gibi göründüğü için yeni ilan verme durduruldu. Mevcut ilanların yayında kalır.')
    default: return s?.ticari === 'engelli' ? t('Hesabın ticari satış yapıyor gibi göründüğü için yeni ilan verme durduruldu. Mevcut ilanların yayında kalır.')
      : s?.ticari === 'uyari' ? t('Çok sayıda ürün satıyorsun. Kurumsal hesap sana daha uygun olabilir.')
      : t('Düzenli veya ticari satış yapıyorsan kurumsal hesap sana uygun.')
  }
}

export default function FirmaModal() {
  const { user, refreshUser } = useAuth()
  const [detay, setDetay] = useState<FirmaDetay | null>(null)
  const [adim, setAdim] = useState<Adim>('tanitim')
  const [s, setS] = useState<Durum | null>(null)
  const [f, setF] = useState({ ...LEER })
  const [onay, setOnay] = useState(false)
  const [metin, setMetin] = useState('')
  const [hata, setHata] = useState('')
  const [bad, setBad] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [hediye, setHediye] = useState<{ birim: number; birim_gun: number; bitis: string } | null>(null)
  const kutu = useRef<HTMLDivElement>(null)
  const uid = user?.id
  const kurumsal = (user as any)?.hesap_tipi === 'kurumsal'
  const offen = !!detay && !!uid

  useEffect(() => {
    if (!uid) return
    const ac = () => {
      const d = firmaAl()
      if (!d || kurumsal) return
      setDetay(d); setAdim('tanitim'); setHata(''); setBad(''); setOnay(false); setMetin(''); setS(null)
      const u = user as any
      setF({ ...LEER, yetkili_kisi: [u?.ad, u?.soyad].filter(Boolean).join(' '), isletme_telefon: u?.phone || '', isletme_eposta: u?.email || '' })
      ve.get<Durum>('/firma/durum').then(setS).catch(() => {})
    }
    ac()   // schon vor der Anmeldung gemerkt (Push/Bildirim-Link)
    window.addEventListener(FIRMA_OLAY, ac)
    return () => window.removeEventListener(FIRMA_OLAY, ac)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, kurumsal])
  const bitir = () => {
    setDetay(null)
    if (adim === 'tamam') {
      if (uid) { try { sessionStorage.setItem(isletmeErteleKey(uid), '1') } catch { /* privat */ } }
      stokMaxSifirla()
      refreshUser().catch(() => {})
      window.dispatchEvent(new Event(SUPER_DEGISTI))
    }
  }
  const kapat = useGeriKapat(offen, bitir, { escape: true })
  useEffect(() => { kutu.current?.scrollTo({ top: 0 }) }, [adim])
  if (!offen || !detay) return null

  const esnaf = f.isletme_turu === 'esnaf', sirket = f.isletme_turu === 'sirket'
  const set = (k: string, v: string) => { setF((p) => ({ ...p, [k]: v })); if (bad === k) { setBad(''); setHata('') } }
  const FELDER: { k: keyof typeof LEER; ad: string; ph: string; n?: number; typ?: string }[] = [
    { k: 'firma_adi', ad: sirket ? t('Ticaret unvanı *') : t('Ad soyad / unvan *'), ph: t('Örn: ABC Ticaret Ltd. Şti.') },
    { k: 'vkn', ad: sirket ? t('Vergi Kimlik No (VKN) *') : t('VKN veya T.C. Kimlik No *'), ph: sirket ? t('10 haneli VKN') : t('10 haneli VKN veya 11 haneli T.C. no'), n: sirket ? 10 : 11 },
    { k: 'vergi_dairesi', ad: t('Vergi dairesi *'), ph: t('Örn: Kadıköy Vergi Dairesi') },
    { k: 'ticaret_sicil_no', ad: esnaf ? t('Esnaf sicil no *') : t('Ticaret sicil no *'), ph: t('Sicil numaranız') },
    ...(esnaf ? [{ k: 'oda_adi' as const, ad: t('Kayıtlı olduğu oda *'), ph: t('Örn: İstanbul Ticaret Odası') }] : []),
    { k: 'ticari_adres', ad: t('Açık adres *'), ph: t('Mahalle, cadde/sokak, no, ilçe/il') },
    { k: 'isletme_telefon', ad: t('İşletme telefonu *'), ph: t('0212 123 45 67 veya 0532 123 45 67'), typ: 'tel' },
    { k: 'isletme_eposta', ad: t('İşletme e-postası *'), ph: 'info@firma.com', typ: 'email' },
    { k: 'yetkili_kisi', ad: t('Yetkili kişi (ad soyad) *'), ph: t('Ad Soyad') },
  ]
  const fehler = (k: string, m: string) => {
    setBad(k); setHata(m)
    window.setTimeout(() => { const e = document.getElementById('frm-' + k); e?.scrollIntoView({ behavior: 'smooth', block: 'center' }); (e as HTMLElement | null)?.focus({ preventScroll: true }) }, 0)
  }
  const gec = async () => {
    setHata(''); setBad('')
    const leer = FELDER.find((x) => !f[x.k].trim())
    if (leer) return fehler(leer.k, t('Lütfen zorunlu alanları doldur.'))
    if (!vergiNoGecerli(f.vkn)) return fehler('vkn', t(VKN_HATA))
    if (!onay) return fehler('onay', t('Devam etmek için bireysel hesaba geri dönülemeyeceğini onayla.'))
    setLaeuft(true)
    try {
      const r = await ve.post<{ hediye: typeof hediye }>('/firma/gecis', { ...f, onay: true })
      setHediye(r?.hediye || null); setAdim('tamam')
    } catch (e: any) { if (e?.daten?.alan) fehler(e.daten.alan, e.message); else setHata(e?.message || t('İşlem yapılamadı. Lütfen tekrar deneyin.')) }
    finally { setLaeuft(false) }
  }
  const incele = async () => {
    setHata('')
    if (metin.trim().length < 10) return setHata(t('Lütfen kısaca açıkla (en az 10 karakter).'))
    setLaeuft(true)
    try { await ve.post('/firma/itiraz', { metin: metin.trim() }); setAdim('gonderildi') }
    catch (e: any) { setHata(e?.message || t('İşlem yapılamadı. Lütfen tekrar deneyin.')) }
    finally { setLaeuft(false) }
  }
  const baslik = adim === 'form' ? t('İşletme bilgilerin') : adim === 'inceleme' ? t('İnceleme iste') : adim === 'tamam' ? t('Kurumsal hesabın hazır') : adim === 'gonderildi' ? t('Talebin bize ulaştı') : t('Kurumsal hesaba geç')
  const vorteil = (icon: string, a: string, b: string) => (
    <li><i className={`ti ti-${icon}`} aria-hidden="true" /><span><b>{a}</b><small>{b}</small></span></li>)
  const incelemeZeigen = detay.kod === 'ILAN_YIL_SINIRI' || detay.kod === 'TICARI_ENGEL' || !!s?.ticari

  return createPortal(
    <div className="kb-ov" style={{ zIndex: 120 }} onClick={adim === 'form' || laeuft ? undefined : kapat} data-testid="firma-modal">
      <div className="kb-sheet kb-firma" ref={kutu} role="dialog" aria-modal="true" aria-labelledby="firma-baslik" onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={kapat} disabled={laeuft}><i className="ti ti-x" /></button>
        <h3 id="firma-baslik">{baslik}</h3>
        {adim === 'tanitim' && (<>
          <p className="grund" data-testid="firma-grund">{grund(detay, s)}</p>
          {s?.hediye && (
            <div className="hediye" data-testid="firma-hediye"><i className="ti ti-gift" aria-hidden="true" />
              <span><b>{t('Hediye: 1 ay “Kurumsal Başlangıç”')}</b>
                <small>{t('{n} ilanını {gun} gün boyunca Süper İlan yap. Hakların {sure} gün geçerlidir.', { n: s.hediye.birim, gun: s.hediye.birim_gun, sure: s.hediye.gun })}{!!s.hediye.ilan_siniri && <> {t('Aynı anda {n} ilan', { n: s.hediye.ilan_siniri.toLocaleString(yerel()) })}.</>}
                  {!IST_APP && <> {t('Normal fiyatı {fiyat} TL (KDV dahil).', { fiyat: s.hediye.fiyat.toLocaleString(yerel()) })}</>} {t('Otomatik yenilenmez, vergi numarası başına bir kez verilir.')}</small></span></div>
          )}
          <ul className="vorteile">
            {vorteil('stack-2', t('Daha fazla ilan ve adet'), t('Bireysel hesap sınırları senin için kalkar, aynı üründen çok sayıda adet girebilirsin.'))}
            {vorteil('building-store', t('İşletme adınla sat'), t('Profilinde işletme adın, logon ve satıcı bilgilerin görünür.'))}
            {vorteil('refresh', t('Aynı hesapla devam et'), t('İlanların, mesajların ve değerlendirmelerin olduğu gibi kalır.'))}
          </ul>
          <div className="kn">
            <button type="button" className="kb-btn kb-btn-red" onClick={() => setAdim('form')} data-testid="firma-devam">{t('Kurumsal hesaba geç')}</button>
            <button type="button" className="kb-btn kb-btn-ghost" onClick={kapat}>{t('Şimdi değil')}</button>
          </div>
          {incelemeZeigen && (s?.itiraz_at && s.ticari !== 'serbest'
            ? <p className="kb-f-hint" style={{ textAlign: 'center' }}>{t('İnceleme talebin bize ulaştı. Ekibimiz hesabına bakacak.')}</p>
            : <button type="button" className="kb-lnk incele" onClick={() => { setHata(''); setAdim('inceleme') }} data-testid="firma-inceleme">{t('Ticari satış yapmıyorum, inceleme iste')}</button>)}
        </>)}
        {adim === 'form' && (<>
          <label className="kb-lbl" htmlFor="frm-isletme_turu">{t('İşletme türü')}</label>
          <select id="frm-isletme_turu" className="kb-inp" value={f.isletme_turu} onChange={(e) => set('isletme_turu', e.target.value)}>
            <option value="sirket">{t('Şirket (Ltd., A.Ş. vb.)')}</option>
            <option value="sahis">{t('Şahıs şirketi')}</option>
            <option value="esnaf">{t('Esnaf / sanatkâr')}</option>
          </select>
          {FELDER.map((x) => (
            <div key={x.k} className="feld">
              <label className="kb-lbl" htmlFor={'frm-' + x.k}>{x.ad}</label>
              <input id={'frm-' + x.k} className={`kb-inp${bad === x.k ? ' bad' : ''}`} aria-invalid={bad === x.k || undefined} value={f[x.k]} placeholder={x.ph} type={x.typ || 'text'} dir="auto"
                inputMode={x.n ? 'numeric' : undefined} maxLength={x.n || 600} onChange={(e) => set(x.k, x.n ? e.target.value.replace(/\D/g, '').slice(0, x.n) : e.target.value)} />
              {bad === x.k && hata && <p className="hata" role="alert">{hata}</p>}
            </div>
          ))}
          <p className="kb-f-hint">{t('Bu bilgiler profilinde “Satıcı bilgileri” altında herkese açık görünür. 11 haneli T.C. kimlik numarası gösterilmez.')}</p>
          <div className="uyari" role="note"><i className="ti ti-alert-triangle" aria-hidden="true" />
            <span><b>{t('Bu geçiş geri alınamaz.')}</b> {t('Hesabın bir daha bireysel hesaba dönmez. Aynı kimlikle yeni bir bireysel hesap da açamazsın.')}</span></div>
          <label className="kb-iptal-onay"><input id="frm-onay" type="checkbox" checked={onay} onChange={(e) => { setOnay(e.target.checked); if (bad === 'onay') { setBad(''); setHata('') } }} />
            <span>{t('Anladım: Hesabım kalıcı olarak kurumsal olacak.')}</span></label>
          <p className="kb-f-hint"><a href="/#/kurumsal-uyelik-sozlesmesi" target="_blank" rel="noopener">{t('Kurumsal Üyelik Sözleşmesi')}</a> {t('geçişle birlikte geçerli olur.')}</p>
          {hata && (!bad || bad === 'onay' || !FELDER.some((x) => x.k === bad)) && <p className="hata" role="alert">{hata}</p>}
          <div className="kn">
            <button type="button" className="kb-btn kb-btn-red" disabled={laeuft} aria-busy={laeuft || undefined} onClick={gec} data-testid="firma-gec">{laeuft ? t('Gönderiliyor…') : t('Kalıcı olarak geç')}</button>
            <button type="button" className="kb-btn kb-btn-ghost" disabled={laeuft} onClick={() => { setHata(''); setBad(''); setAdim('tanitim') }}>{t('Geri')}</button>
          </div>
        </>)}
        {adim === 'inceleme' && (<>
          <p className="grund">{t('Kısaca ne sattığını yaz. Hesabına ekibimizden bir kişi bakar ve sonucu sana bildirir.')}</p>
          <textarea className="kb-inp kb-ta" rows={4} maxLength={1000} value={metin} onChange={(e) => setMetin(e.target.value)} dir="auto" aria-label={t('İnceleme iste')}
            placeholder={t('Örn: Taşınıyorum, evdeki eşyalarımı satıyorum.')} />
          {hata && <p className="hata" role="alert">{hata}</p>}
          <div className="kn">
            <button type="button" className="kb-btn kb-btn-red" disabled={laeuft} onClick={incele} data-testid="firma-incele-gonder">{t('Gönder')}</button>
            <button type="button" className="kb-btn kb-btn-ghost" disabled={laeuft} onClick={() => { setHata(''); setAdim('tanitim') }}>{t('Geri')}</button>
          </div>
        </>)}
        {(adim === 'tamam' || adim === 'gonderildi') && (<>
          <div className="kb-det-ok" role="status" data-testid={adim === 'tamam' ? 'firma-tamam' : 'firma-gonderildi'}><span><i className="ti ti-check" /></span>
            <p style={{ margin: '8px 0 0', fontSize: 14, lineHeight: 1.5 }}>{adim === 'gonderildi' ? t('Ekibimiz hesabına bakacak ve sonucu bildirimlerine yazacak.')
              : hediye ? t('Hediyen hesabında: {n} Süper İlan hakkı, son kullanım {tarih}. İlanlarım bölümünden kullanabilirsin.', { n: hediye.birim, tarih: new Date(hediye.bitis).toLocaleDateString(yerel()) })
              : t('İlanların, mesajların ve değerlendirmelerin olduğu gibi kaldı.')}</p></div>
          <div className="kn"><button type="button" className="kb-btn kb-btn-red" onClick={kapat} data-testid="firma-kapat">{t('Tamam')}</button></div>
        </>)}
      </div>
    </div>, document.body)
}
