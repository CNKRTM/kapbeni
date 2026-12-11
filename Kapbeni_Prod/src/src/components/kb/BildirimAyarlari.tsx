// ════════════════════════════════════════════════════════════════════════════
//  Hesabım › Bildirimler (Paket D1, Sammelliste 4 P16/P25, 07.12.2026).
//  Aufklappbare Abschnitte:
//   1. Telefon-Zustand (Erlaubnis, Kanäle, Akku) + „Telefon ayarlarını aç“ + Erlaubnis anfragen
//   2. Push je Art (alle an als Standard) – PUT /bildirimler/push-tercih
//   3. Bildirim sesi: Kap Beni / Telefonun sesi / Sessiz
//   4. Deneme bildirimi gönder – POST /bildirimler/push-deneme
//   5. Telefon kurulumu je Marke (Xiaomi, Samsung, Oppo/realme, Tecno/Infinix, vivo)
//  Native Teile (Plugin KapBeniCihaz, PushNotifications) baut Paket D2; ohne sie nur Hinweise.
//  Ohne FCM-Schlüssel auf dem Server meldet die Seite sauber „noch nicht eingerichtet“.
//  Fix 6 (09.12.2026): Abschnitt „Öneriler“ mit dem Schalter „Favorilerime benzer Süper İlanlar“ (seit Fix 8b
//  „Favorilerime ve son aramalarıma benzer Süper İlanlar“, Suchverlauf nur mit dieser Zustimmung) –
//  Standard AUS, nur ein Klick des Nutzers schaltet an (Zustimmung/Widerruf mit Zeitstempel auf dem Server).
// ════════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useState } from 'react'
import { ve } from '../../api'
import { t, aktifDil, yerel } from '../../lib/dil'
import { IST_APP, APP_INDIR_URL } from '../../lib/app'
import { ayarAc, cihazBilgi, type CihazBilgi, type AyarHedef } from '../../lib/cihaz'
import { izinDurumu, izinIste, pushKayitHatasi, pushYenidenKaydet, type PushIzin } from '../../lib/push'
import { sesCal, sesTercihiYaz } from './UygulamaIciBildirim'
import AcKapat from './AcKapat'
import { webPushDurum, webPushAc, webPushKapat, WEBPUSH_DEGISTI, type WebPushDurum } from '../../lib/webPush'

type Tur = 'mesajlar' | 'teklifler' | 'fiyat' | 'hesap' | 'degerlendirme'
type Ses = 'kapbeni' | 'telefon' | 'sessiz'
interface Tercih { turler: Record<Tur, boolean>; ses: Ses; cihaz: number; sunucu: 'hazir' | 'kapali' | 'yapilandirilmamis'; benzer_super?: { acik: boolean; zaman: string | null; gunluk_max?: number; sessiz_bas?: number; sessiz_bit?: number } }

const TURLER: { key: Tur; label: string; desc: string; icon: string }[] = [
  { key: 'mesajlar', label: 'Mesajlar', desc: 'Yeni mesaj geldiğinde', icon: 'ti-message-circle' },
  { key: 'teklifler', label: 'Teklifler', desc: 'Teklif, karşı teklif, kabul ve ret', icon: 'ti-tag' },
  { key: 'fiyat', label: 'Fiyat düşüşü', desc: 'Takip ettiğin ilanlarda fiyat düştüğünde', icon: 'ti-trending-down' },
  { key: 'hesap', label: 'Hesap ve kimlik', desc: 'Kimlik doğrulama, ilan durumu, hesap', icon: 'ti-user-shield' },
  { key: 'degerlendirme', label: 'Değerlendirme', desc: 'Değerlendirme ve hatırlatmalar', icon: 'ti-star' },
]
const SESLER: { key: Ses; label: string; icon: string }[] = [
  { key: 'kapbeni', label: 'Kap Beni', icon: 'ti-bell-ringing' },
  { key: 'telefon', label: 'Telefonun sesi', icon: 'ti-device-mobile' },
  { key: 'sessiz', label: 'Sessiz', icon: 'ti-bell-off' },
]

/** Hersteller-Gruppen für „Telefon kurulumu“ (Erkennung über Marke/Hersteller aus KapBeniCihaz). */
type Marka = 'xiaomi' | 'samsung' | 'oppo' | 'tecno' | 'vivo' | 'diger'
const MARKALAR: { key: Marka; ad: string; muster: RegExp; adimlar: string[]; hedefler: AyarHedef[] }[] = [
  { key: 'xiaomi', ad: 'Xiaomi / Redmi / POCO', muster: /xiaomi|redmi|poco/i,
    adimlar: ['Otomatik başlatmayı aç (Ayarlar › Uygulamalar › Kap Beni › Otomatik başlat).', 'Pil tasarrufunu “Kısıtlama yok” yap.', 'Bildirimlerde “Kilit ekranı” ve “Kayan bildirim” izinlerini aç.'],
    hedefler: ['autostart', 'pil', 'bildirim'] },
  { key: 'samsung', ad: 'Samsung', muster: /samsung/i,
    adimlar: ['Pil kullanımını “Kısıtlanmamış” yap (Ayarlar › Uygulamalar › Kap Beni › Pil).', 'Kap Beni’yi “Uyuyan uygulamalar” ve “Derin uyku” listelerinden çıkar.', 'Bildirim kategorilerinde “Mesajlar” açık kalsın.'],
    hedefler: ['pil', 'bildirim'] },
  { key: 'oppo', ad: 'Oppo / realme / OnePlus', muster: /oppo|realme|oneplus/i,
    adimlar: ['Otomatik başlatmaya izin ver.', 'Pil › “Arka planda etkinliğe izin ver” seçeneğini aç.', 'Son uygulamalar ekranında Kap Beni’yi kilitle (asma kilit).'],
    hedefler: ['autostart', 'pil', 'bildirim'] },
  { key: 'tecno', ad: 'Tecno / Infinix / itel', muster: /tecno|infinix|itel|transsion/i,
    adimlar: ['Phone Master veya “Uygulama başlatma yönetimi”nde Kap Beni için otomatik başlatmayı aç.', 'Pil tasarrufunda Kap Beni’yi “Kısıtlama yok” yap.', 'Bildirimlerde kilit ekranı iznini aç.'],
    hedefler: ['autostart', 'pil', 'bildirim'] },
  { key: 'vivo', ad: 'vivo / iQOO', muster: /vivo|iqoo/i,
    adimlar: ['“Arka planda yüksek güç tüketimi”ne izin ver (Ayarlar › Pil).', 'Otomatik başlatmayı aç.', 'Bildirimlerde “Kilit ekranı” ve “Afiş” izinlerini aç.'],
    hedefler: ['pil', 'autostart', 'bildirim'] },
  { key: 'diger', ad: 'Diğer telefonlar', muster: /.^/,
    adimlar: ['Pil optimizasyonunu Kap Beni için kapat.', 'Bildirim iznini ve “Mesajlar” kanalını açık tut.'],
    hedefler: ['pil', 'bildirim'] },
]
const HEDEF_ETIKET: Record<AyarHedef, string> = { bildirim: 'Bildirim ayarları', kanal: 'Kanal ayarları', autostart: 'Otomatik başlatma', pil: 'Pil ayarları', uygulama: 'Uygulama bilgileri' }
export const markaBul = (c: CihazBilgi): Marka => {
  const s = `${c.marka || ''} ${c.uretici || ''}`
  return (MARKALAR.find((m) => m.muster.test(s))?.key) || 'diger'
}

function Sw({ on, onClick, label, disabled }: { on: boolean; onClick: () => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`kb-sw${on ? ' on' : ''}`} onClick={onClick}><span /></button>
}

export default function BildirimAyarlari({ telefonAcik }: { telefonAcik?: boolean }) {
  // Erklärschirm → „Telefon kurulumu“ öffnet diesen Abschnitt direkt (sessionStorage kb_kurulum_ac)
  const [kurulumAcik] = useState(() => { try { const v = !!sessionStorage.getItem('kb_kurulum_ac'); sessionStorage.removeItem('kb_kurulum_ac'); return v } catch { return false } })
  const [tercih, setTercih] = useState<Tercih | null>(null)
  const [hata, setHata] = useState('')
  const [izin, setIzin] = useState<PushIzin>('web')
  const [cihaz, setCihaz] = useState<CihazBilgi>({})
  const [deneme, setDeneme] = useState<{ yuk: boolean; mesaj?: string; ok?: boolean }>({ yuk: false })
  const [marka, setMarka] = useState<Marka>('diger')
  const [ayarNot, setAyarNot] = useState('')
  // Fix 16: Web-Push (nur Website)
  const [web, setWeb] = useState<WebPushDurum>('desteklenmiyor')
  const [webYuk, setWebYuk] = useState(false)
  const [webNot, setWebNot] = useState<{ ok: boolean; t: string } | null>(null)
  useEffect(() => {
    if (IST_APP) return
    const f = () => { webPushDurum().then(setWeb).catch(() => {}) }
    f(); window.addEventListener(WEBPUSH_DEGISTI, f)
    return () => window.removeEventListener(WEBPUSH_DEGISTI, f)
  }, [])
  const webAc = async () => {
    setWebYuk(true); setWebNot(null)
    try {
      const z = await webPushAc(); setWeb(z)
      if (z === 'engellendi') setWebNot({ ok: false, t: t('Bildirimler bu tarayıcıda engellenmiş. Adres çubuğundaki kilit simgesinden izin verebilirsin.') })
      else if (z === 'acik') setWebNot({ ok: true, t: t('Tarayıcı bildirimleri açıldı.') })
    } catch (e) { setWebNot({ ok: false, t: (e as Error)?.message ? t((e as Error).message) : t('Tarayıcı bildirimleri açılamadı.') }) }
    finally { setWebYuk(false) }
  }
  const webKapat = async () => { setWebYuk(true); setWebNot(null); try { setWeb(await webPushKapat()) } finally { setWebYuk(false) } }
  const webDeneme = async () => {
    setWebYuk(true); setWebNot(null)
    try {
      const r = await ve.post<{ web?: { gonderildi: number } | null }>('/bildirimler/push-deneme', {})
      setWebNot(r.web && r.web.gonderildi > 0 ? { ok: true, t: t('Deneme bildirimi bu tarayıcıya gönderildi.') } : { ok: false, t: t('Gönderilemedi.') })
    } catch (e) { setWebNot({ ok: false, t: (e as Error)?.message || t('Gönderilemedi.') }) }
    finally { setWebYuk(false) }
  }

  const yukle = useCallback(async () => {
    try { const r = await ve.get<Tercih>('/bildirimler/push-tercih'); setTercih(r); sesTercihiYaz(r.ses); setHata('') } catch (e) { setHata((e as Error)?.message || t('Ayarlar yüklenemedi.')) }
    const [i, c] = await Promise.all([izinDurumu(), cihazBilgi()])
    setIzin(i); setCihaz(c); setMarka(markaBul(c))
  }, [])
  useEffect(() => { yukle() }, [yukle])
  // Rückkehr aus den Telefoneinstellungen → Zustand neu lesen
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'visible') yukle() }
    document.addEventListener('visibilitychange', f)
    let abo: { remove: () => void } | null = null, aktiv = true
    if (IST_APP) import('@capacitor/app').then(({ App }) => App.addListener('resume', () => yukle())).then((h) => { if (aktiv) abo = h; else h.remove() }).catch(() => {})
    return () => { aktiv = false; document.removeEventListener('visibilitychange', f); abo?.remove() }
  }, [yukle])

  const kaydet = async (n: Partial<Pick<Tercih, 'turler' | 'ses'>>) => {
    if (!tercih) return
    const onceki = tercih
    setTercih({ ...tercih, ...n, turler: { ...tercih.turler, ...(n.turler || {}) } })
    if (n.ses) sesTercihiYaz(n.ses)
    try { await ve.put('/bildirimler/push-tercih', n) } catch (e) { setTercih(onceki); setHata((e as Error)?.message || t('Kaydedilemedi.')) }
  }

  // Fix 6: Zustimmung „Favorilerime benzer Süper İlanlar“ – Server speichert Zeitpunkt und Quelle (web/app)
  const benzerSuperKaydet = async (acik: boolean) => {
    if (!tercih) return
    const onceki = tercih
    setTercih({ ...tercih, benzer_super: { acik, zaman: new Date().toISOString() } })
    try { const r = await ve.put<Tercih>('/bildirimler/push-tercih', { benzer_super: acik, kaynak: IST_APP ? 'app' : 'web', dil: aktifDil() }); setTercih(r) }
    catch (e) { setTercih(onceki); setHata((e as Error)?.message || t('Kaydedilemedi.')) }
  }

  const ayarlariAc = async (h: AyarHedef, kanal?: string) => {
    const ok = await ayarAc(h, kanal)
    setAyarNot(ok ? '' : t('Bu ayar bu sürümde doğrudan açılamıyor. Telefonun Ayarlar › Uygulamalar › Kap Beni bölümünden açabilirsin.'))
  }

  const denemeGonder = async () => {
    setDeneme({ yuk: true })
    try {
      const r = await ve.post<{ durum: string; gonderildi: number; cihaz: number; hata?: string }>('/bildirimler/push-deneme', {})
      if (r.durum === 'yapilandirilmamis') setDeneme({ yuk: false, ok: false, mesaj: t('Bildirim sunucusu henüz kurulmadı. Kurulunca bildirimler otomatik başlar.') })
      else if (!r.cihaz) {
        // Fix 8a (E3): In der App mit erteilter Erlaubnis ist „melde dich an und erlaube“ irreführend –
        // dann konnte dieses Gerät nicht registriert werden. Neuer Versuch im Hintergrund.
        const hata = pushKayitHatasi()
        if (IST_APP && izin === 'granted') {
          pushYenidenKaydet()
          setDeneme({ yuk: false, ok: false, mesaj: hata
            ? t('Bu telefon bildirimler için henüz kaydedilemedi (hata: {hata}). Uygulama birkaç dakika içinde tekrar deneyecek; sorun sürerse uygulamayı kapatıp yeniden aç.', { hata })
            : t('Bu telefon bildirimler için henüz kaydedilemedi. Uygulama birkaç dakika içinde tekrar deneyecek; sorun sürerse uygulamayı kapatıp yeniden aç.') })
        } else setDeneme({ yuk: false, ok: false, mesaj: t('Bu hesaba kayıtlı telefon yok. Kap Beni uygulamasında giriş yap ve bildirim izni ver.') })
      }
      else if (r.gonderildi > 0) setDeneme({ yuk: false, ok: true, mesaj: t('Deneme bildirimi gönderildi. Birkaç saniye içinde telefonunda görünmeli.') })
      else setDeneme({ yuk: false, ok: false, mesaj: t('Gönderilemedi: {hata}', { hata: r.hata || '—' }) })
    } catch (e) { setDeneme({ yuk: false, ok: false, mesaj: (e as Error)?.message || t('Gönderilemedi.') }) }
  }

  const izinMetin: Record<PushIzin, { t: string; renk: string; icon: string }> = {
    granted: { t: 'Bildirimlere izin verildi', renk: 'var(--green)', icon: 'ti-circle-check' },
    denied: { t: 'Bildirimler telefonda kapalı', renk: 'var(--red)', icon: 'ti-circle-x' },
    prompt: { t: 'Bildirim izni henüz verilmedi', renk: 'var(--ink)', icon: 'ti-alert-circle' },
    yok: { t: 'Bu uygulama sürümü bildirimleri henüz desteklemiyor. Yeni sürüm gelince otomatik açılır.', renk: 'var(--ink)', icon: 'ti-info-circle' },
    web: { t: 'Telefonda anlık bildirimleri Kap Beni uygulaması gönderir. Bu tarayıcı için bildirimleri aşağıdan açabilirsin.', renk: 'var(--ink)', icon: 'ti-info-circle' },
  }
  const kapaliKanallar = (cihaz.kanallar || []).filter((k) => k.importance === 0)
  const m = MARKALAR.find((x) => x.key === marka) || MARKALAR[MARKALAR.length - 1]

  return (
    <div className="kb-ba">
      {hata && <div className="kb-hs-hata" role="alert">{hata}</div>}
      {tercih?.sunucu === 'yapilandirilmamis' && (
        <div className="kb-ba-not"><i className="ti ti-info-circle" /> {t('Anlık bildirim sunucusu henüz kurulmadı. Ayarların kaydedilir, kurulunca otomatik çalışır.')}</div>
      )}

      <details className="kb-ba-blok" open>
        <summary><i className="ti ti-device-mobile" /> {t('Telefon durumu')}<AcKapat /></summary>
        <div className="kb-ba-ic">
          <p className="kb-ba-durum" style={{ color: izinMetin[izin].renk }}><i className={`ti ${izinMetin[izin].icon}`} /> {t(izinMetin[izin].t)}</p>
          {kapaliKanallar.length > 0 && <p className="kb-ba-durum" style={{ color: 'var(--red)' }}><i className="ti ti-alert-triangle" /> {t('{n} bildirim türü telefonda kapalı.', { n: kapaliKanallar.length })}</p>}
          {cihaz.pilOptimizasyonu && <p className="kb-ba-durum"><i className="ti ti-battery-2" /> {t('Pil optimizasyonu açık: bildirimler gecikebilir.')}</p>}
          <div className="kb-ba-btns">
            {izin === 'prompt' && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={async () => setIzin(await izinIste())}><i className="ti ti-bell" /> {t('Bildirimlere izin ver')}</button>}
            {IST_APP && izin !== 'web' && <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => ayarlariAc('bildirim')}><i className="ti ti-settings" /> {t('Telefon ayarlarını aç')}</button>}
            {!IST_APP && <a className="kb-btn kb-btn-ghost kb-btn-sm" href={APP_INDIR_URL} target="_blank" rel="noopener"><i className="ti ti-download" /> {t('Uygulamayı indir')}</a>}
          </div>
          {ayarNot && <p className="kb-ba-kucuk">{ayarNot}</p>}
        </div>
      </details>

      {!IST_APP && (
        <details className="kb-ba-blok" open data-testid="web-push-blok">
          <summary><i className="ti ti-browser" /> {t('Tarayıcı bildirimleri')}<AcKapat /></summary>
          <div className="kb-ba-ic">
            <p className="kb-ba-kucuk">{t('Site kapalıyken de yeni mesaj, teklif ve diğer bildirimler bu tarayıcıda ürün görseliyle görünür. İstediğin zaman kapatabilirsin.')}</p>
            {web === 'acik' && <p className="kb-ba-durum" style={{ color: 'var(--green)' }}><i className="ti ti-circle-check" /> {t('Bu tarayıcıda bildirimler açık')}</p>}
            {web === 'engellendi' && <p className="kb-ba-durum" style={{ color: 'var(--red)' }}><i className="ti ti-circle-x" /> {t('Bildirimler bu tarayıcıda engellenmiş. Adres çubuğundaki kilit simgesinden izin verebilirsin.')}</p>}
            {web === 'desteklenmiyor' && <p className="kb-ba-durum"><i className="ti ti-info-circle" /> {t('Bu tarayıcı anlık bildirimleri desteklemiyor.')}</p>}
            {web === 'sunucu_kapali' && <p className="kb-ba-durum"><i className="ti ti-info-circle" /> {t('Tarayıcı bildirimleri şu anda kullanılamıyor.')}</p>}
            <div className="kb-ba-btns">
              {web === 'kapali' && <button className="kb-btn kb-btn-red kb-btn-sm" disabled={webYuk} onClick={webAc} data-testid="web-push-ac"><i className="ti ti-bell" /> {t('Tarayıcı bildirimlerini aç')}</button>}
              {web === 'acik' && <button className="kb-btn kb-btn-ghost kb-btn-sm" disabled={webYuk} onClick={webDeneme}><i className="ti ti-send" /> {t('Deneme bildirimi gönder')}</button>}
              {web === 'acik' && <button className="kb-btn kb-btn-ghost kb-btn-sm" disabled={webYuk} onClick={webKapat} data-testid="web-push-kapat"><i className="ti ti-bell-off" /> {t('Tarayıcı bildirimlerini kapat')}</button>}
            </div>
            {webNot && <p className="kb-ba-durum" role="status" style={{ color: webNot.ok ? 'var(--green)' : 'var(--ink)' }}>{webNot.t}</p>}
            <p className="kb-ba-kucuk">{t('Site açıkken yeni teklif ve mesajlarda kısa bir ses çalar. Sesi “Bildirim sesi” bölümünden “Sessiz” seçerek kapatabilirsin.')}</p>
          </div>
        </details>
      )}

      <details className="kb-ba-blok" open>
        <summary><i className="ti ti-bell" /> {t('Anlık bildirimler')}<AcKapat /></summary>
        <div className="kb-ba-ic">
          {TURLER.map((x) => (
            <div key={x.key} className="kb-ba-satir">
              <i className={`ti ${x.icon}`} />
              <div><b>{t(x.label)}</b><small>{t(x.desc)}</small></div>
              <Sw on={!!tercih?.turler[x.key]} disabled={!tercih} label={t(x.label)} onClick={() => tercih && kaydet({ turler: { [x.key]: !tercih.turler[x.key] } as Record<Tur, boolean> })} />
            </div>
          ))}
        </div>
      </details>

      <details className="kb-ba-blok" open>
        <summary><i className="ti ti-sparkles" /> {t('Öneriler')}<AcKapat /></summary>
        <div className="kb-ba-ic">
          <div className="kb-ba-satir">
            <i className="ti ti-heart" />
            {/* Fix 8b (K9.3): Auslöser auch Suchverlauf – Schaltertext v2 (Nachweis METIN_SURUM in lib/benzerSuper.js) */}
            <div><b>{t('Favorilerime ve son aramalarıma benzer Süper İlanlar')}</b>
              {/* Fix 8a (E5): Tageshöchstzahl aus der Admin-Einstellung (GET /bildirimler/push-tercih → benzer_super.gunluk_max) */}
              <small>{t('Açarsan, favorilerine eklediğin ilanlara ve son aramalarına benzeyen Süper İlanları (aynı kategoriden, mümkünse yakınından ve benzer fiyatta) ürün görseliyle bildirim olarak alırsın.')}{' '}
                {t('Bunun için son aramaların (arama kelimesi, kategori, şehir ve fiyat aralığı) hesabında en fazla 30 gün saklanır; kapattığında hemen silinir.')}{' '}
                {(() => { const n = tercih?.benzer_super?.gunluk_max; return n == null ? t('Gece gönderilmez.') : n <= 0 ? t('Bu öneriler şu anda gönderilmiyor.') : n === 1 ? t('Günde en fazla 1 bildirim, gece gönderilmez.') : t('Günde en fazla {n} bildirim, gece gönderilmez.', { n }) })()}{' '}
                {t('İstediğin zaman kapatabilirsin.')}</small>
              {tercih?.benzer_super?.zaman && <small>{t(tercih.benzer_super.acik ? 'Açıldı: {tarih}' : 'Kapatıldı: {tarih}', { tarih: new Date(tercih.benzer_super.zaman).toLocaleString(yerel(), { dateStyle: 'short', timeStyle: 'short' }) })}</small>}
            </div>
            <Sw on={!!tercih?.benzer_super?.acik} disabled={!tercih} label={t('Favorilerime ve son aramalarıma benzer Süper İlanlar')} onClick={() => tercih && benzerSuperKaydet(!tercih.benzer_super?.acik)} />
          </div>
          {!IST_APP && <p className="kb-ba-kucuk">{t('Tarayıcıda bu öneriler zil simgesinde görünür.')}</p>}
        </div>
      </details>

      <details className="kb-ba-blok">
        <summary><i className="ti ti-volume" /> {t('Bildirim sesi')}<AcKapat /></summary>
        <div className="kb-ba-ic">
          <div className="kb-ba-ses" role="radiogroup" aria-label={t('Bildirim sesi')}>
            {SESLER.map((s) => (
              <button key={s.key} role="radio" aria-checked={tercih?.ses === s.key} disabled={!tercih}
                className={`kb-chip${tercih?.ses === s.key ? ' on' : ''}`} onClick={() => kaydet({ ses: s.key })}>
                <i className={`ti ${s.icon}`} /> {t(s.label)}
              </button>
            ))}
          </div>
          <p className="kb-ba-kucuk">{t('“Kap Beni” kendi kısa sesimizi çalar. “Telefonun sesi” telefonundaki bildirim sesini kullanır.')}</p>
          <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => sesCal(true)}><i className="ti ti-player-play" /> {t('Sesi dinle')}</button>
        </div>
      </details>

      <details className="kb-ba-blok">
        <summary><i className="ti ti-send" /> {t('Deneme bildirimi')}<AcKapat /></summary>
        <div className="kb-ba-ic">
          <p className="kb-ba-kucuk">{t('Bildirimlerin telefonuna ulaşıp ulaşmadığını dene. Uygulamayı kapatıp bekleyebilirsin.')}</p>
          <button className="kb-btn kb-btn-red kb-btn-sm" disabled={deneme.yuk} onClick={denemeGonder}>
            <i className={`ti ${deneme.yuk ? 'ti-loader-2 kb-spin' : 'ti-send'}`} /> {t('Deneme bildirimi gönder')}
          </button>
          {deneme.mesaj && <p className="kb-ba-durum" role="status" style={{ color: deneme.ok ? 'var(--green)' : 'var(--ink)' }}>{deneme.mesaj}</p>}
        </div>
      </details>

      <details className="kb-ba-blok" open={telefonAcik || kurulumAcik}>
        <summary><i className="ti ti-tool" /> {t('Telefon kurulumu')}<AcKapat /></summary>
        <div className="kb-ba-ic">
          <p className="kb-ba-kucuk">{t('Bazı telefonlar pil tasarrufu için uygulamaları arka planda durdurur. O zaman bildirimler geç gelir veya hiç gelmez. Telefonunu seç ve adımları uygula.')}</p>
          <div className="kb-ba-ses">
            {MARKALAR.map((x) => <button key={x.key} className={`kb-chip kb-chip-sm${marka === x.key ? ' on' : ''}`} onClick={() => setMarka(x.key)}>{t(x.ad)}</button>)}
          </div>
          <ol className="kb-ba-adim">{m.adimlar.map((a) => <li key={a}>{t(a)}</li>)}</ol>
          {IST_APP && <div className="kb-ba-btns">{m.hedefler.map((h) => <button key={h} className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => ayarlariAc(h, h === 'kanal' ? 'kb_mesajlar_v1' : undefined)}>{t(HEDEF_ETIKET[h])}</button>)}</div>}
          <p className="kb-ba-kucuk">{t('Ayarların adı telefon modeline göre biraz farklı olabilir.')}</p>
        </div>
      </details>
    </div>
  )
}
