// ════════════════════════════════════════════════════════════════════════════
//  Mağazam – Dashboard für Firmenkonten (Burak 23.12.2026): Übersicht, Sammel-Import, API/KI-Agent, Hilfe-Ticket.
//  API: /api/magaza/*. Texte in 7 Sprachen: i18n/<dil>/magaza.ts. Fremde Plattformen nie beim Namen nennen.
// ════════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useRef, useState } from 'react'
import { ve } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { t, tkYol, yerel } from '../../lib/dil'
import { DURUM_SECENEKLERI } from '../../api'
import IlIlceAlanlari from '../IlIlceAlanlari'
import Combobox from '../Combobox'

type Bolum = 'ozet' | 'yukle' | 'api' | 'yardim'
interface Aktarim { id: number; ad: string; kaynak: string; durum: string; mesaj: string | null; tekrar_at: string | null; created_at: string; sayi: Record<string, number> }
interface Onizleme { satir: number; urun: number; eksik: Record<string, number>; ornekler: any[]; kategoriler: { ad: string; adet: number; id: number | null; yol: string | null; secildi: boolean }[] }
interface Detay extends Aktarim { basliklar: string[]; eslestirme: Record<string, string[]>; ayar: any; onizleme?: Onizleme }
interface Props { git: (tab: any) => void; mesajlar: () => void; paketler?: () => void; ilanVer?: () => void }

// Servercodes → Text (Schlüssel = Türkisch)
const KOD: Record<string, string> = {
  BASLIK: 'Başlık eksik veya çok kısa.', FIYAT: 'Fiyat eksik veya okunamadı.', PARA: 'Fiyat Türk lirası değil.', DURUM: 'Ürün durumu eksik.', SEHIR: 'Şehir eksik.', KATEGORI: 'Uygun kategori bulunamadı. Listeden seç.',
  GORSEL: 'Fotoğraf yok.', GORSEL_YOK: 'Fotoğraf indirilemedi.', GORSEL_ADRES: 'Fotoğraf adresi geçersiz.', GORSEL_BUYUK: 'Fotoğraf 25 MB’den büyük.', GORSEL_TUR: 'Dosya JPG, PNG veya WebP değil.', GORSEL_SURE: 'Fotoğraf sunucusu yanıt vermedi.',
  GORSEL_EKSIK: 'Yayınlandı, bazı fotoğraflar alınamadı.', KIMLIK: 'Kimlik doğrulaması bekleniyor.', PASIF: 'Güncellendi, ilan yayında değil.', STOK_YOK: 'Stok 0 olduğu için yayınlanmadı.', SATILDI: 'Bu ilan satıldı.', TEKRAR_ILAN: 'Bu ürün için zaten bir ilanın var.', YASAKLI: 'Bu ürün Kap Beni’de satılamaz.', SUNUCU: 'Bizden kaynaklanan bir hata oluştu. Tekrar dene.',
  ILAN_SAAT_SINIRI: 'Saatlik ilan sınırına ulaşıldı. Yükleme kendiliğinden devam eder.', ILAN_GUN_SINIRI: 'Günlük ilan sınırına ulaşıldı. Yükleme kendiliğinden devam eder.', YENI_HESAP: 'Yeni hesaplarda saatlik sınır var. Yükleme kendiliğinden devam eder.', TEKRAR_SINIRI: 'Günlük ilan sınırına ulaşıldı. Yükleme kendiliğinden devam eder.',
  ILAN_AKTIF_SINIRI: 'Aynı anda yayında olabilecek ilan sayısına ulaştın.', ILAN_DURAKLATILDI: 'İlan verme bir süre durduruldu. Sonra devam edebilirsin.', HESAP: 'Hesabın şu anda ilan veremiyor.',
  SUNUCU_YOGUN: 'Sunucumuz şu an yoğun. Yükleme kendiliğinden devam eder.', YOGUN: 'Şu anda çok yoğunuz. Birkaç dakika sonra tekrar dene.',
  BOS: 'Dosyada ürün bulunamadı.', BICIM: 'Bu dosya türü okunamıyor. CSV, XLSX, XML veya ZIP yükle.', XLS_ESKI: 'Eski Excel dosyası (.xls). Excel’de .xlsx olarak kaydedip tekrar yükle.', COK_SATIR: 'Dosyada en fazla 5.000 satır olabilir. Dosyayı böl.', XML_DTD: 'Bu XML dosyası güvenlik nedeniyle okunmuyor.', XML_URUN_YOK: 'Dosyada ürün bulunamadı.', ZIP_TABLO_YOK: 'ZIP içinde CSV, XLSX veya XML bulunamadı.', ZIP_BOZUK: 'ZIP dosyası bozuk.', ZIP_SIFRELI: 'Şifreli ZIP dosyası okunamaz.', ZIP_BUYUK: 'Dosya çok büyük.', BUYUK: 'Dosya en fazla 60 MB olabilir.', XLSX_BOZUK: 'Excel dosyası okunamadı.',
}
const kodText = (k?: string | null, h?: string | null) => (k && KOD[k] ? t(KOD[k]) : h ? t(h) : k || '')
const DURUM: Record<string, [string, string]> = { taslak: ['Hazırlanıyor', 'gold'], isleniyor: ['Yükleniyor', 'gold'], duraklatildi: ['Durduruldu', 'red'], bitti: ['Bitti', 'ok'], iptal: ['İptal edildi', ''] }
const ALAN: [string, string, boolean?][] = [['baslik', 'Başlık', true], ['fiyat', 'Fiyat', true], ['indirimli', 'İndirimli fiyat'], ['aciklama', 'Açıklama'], ['gorsel', 'Fotoğraflar'], ['adet', 'Stok adedi'], ['kategori', 'Kategori'], ['durum', 'Ürün durumu'], ['sku', 'Stok kodu (SKU)'], ['grup', 'Varyant grubu'], ['marka', 'Marka'], ['model', 'Model'], ['sehir', 'Şehir'], ['ilce', 'İlçe']]
const tl = (n: number | null) => n == null ? '—' : n.toLocaleString(yerel(), { maximumFractionDigits: 2 }) + ' TL'
const fehlerText = (e: any) => { if (e instanceof TypeError) return t('Bağlantı kesildi. İnternetini kontrol edip tekrar dene.'); const k = e?.govde?.kod || e?.kod || e?.data?.kod; return k && KOD[k] ? t(KOD[k]) : t(e?.message || 'İşlem yapılamadı') }
async function csvLaden(pfad: string, name: string) {
  const r = await fetch('/api' + pfad, { headers: { Authorization: 'Bearer ' + localStorage.getItem('sg_token') } }); if (!r.ok) throw new Error('Dosya indirilemedi.')
  const u = URL.createObjectURL(await r.blob()); const a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000)
}

/** Gesetzt vom Banner der Startseite: Mağazam direkt mit „Toplu yükleme“ öffnen (Zeitpunkt; gilt kurz, übersteht erneutes Einhängen) */
export const MGZ_YUKLE = 'kb_mgz_yukle'
export default function Magaza({ git, mesajlar, paketler, ilanVer }: Props) {
  const { user } = useAuth()
  const [bolum, setBolum] = useState<Bolum>(() => { try { return Date.now() - Number(sessionStorage.getItem(MGZ_YUKLE)) < 8000 ? 'yukle' : 'ozet' } catch { return 'ozet' } })
  const [destekId, setDestekId] = useState<number | null>(null)
  if ((user as any)?.hesap_tipi !== 'kurumsal') return <div className="kb-hs-kart"><p>{t('Bu bölüm kurumsal hesaplar içindir.')}</p></div>
  const yardim = (id: number | null) => { setDestekId(id); setBolum('yardim'); window.scrollTo({ top: 0 }) }
  const REITER: [Bolum, string, string][] = [['ozet', 'Mağaza özeti', 'ti-chart-bar'], ['yukle', 'Toplu yükleme', 'ti-upload'], ['api', 'API ve yapay zekâ', 'ti-robot'], ['yardim', 'Yardım iste', 'ti-headset']]
  return (
    <div className="kb-mgz">
      <div className="kb-mgz-tabs" role="tablist">{REITER.map(([k, ad, ic]) => (
        <button key={k} role="tab" aria-selected={bolum === k} className={`kb-chip kb-chip-sm${bolum === k ? ' on' : ''}`} onClick={() => setBolum(k)}><i className={`ti ${ic}`} /> {t(ad)}</button>))}</div>
      {bolum === 'ozet' && <Ozet git={git} mesajlar={mesajlar} paketler={paketler} ilanVer={ilanVer} yukle={() => setBolum('yukle')} />}
      {bolum === 'yukle' && <Yukle yardim={yardim} />}
      {bolum === 'api' && <Api yardim={() => yardim(null)} />}
      {bolum === 'yardim' && <Yardim aktarimId={destekId} />}
    </div>
  )
}

function Ozet({ git, mesajlar, paketler, ilanVer, yukle }: Props & { yukle: () => void }) {
  const [o, setO] = useState<any>(null); const [hata, setHata] = useState('')
  useEffect(() => { ve.get<any>('/magaza/ozet').then(setO).catch((e) => setHata(fehlerText(e))) }, [])
  if (hata) return <div className="kb-hs-hata" role="alert">{hata}</div>
  const K = ({ icon, sayi, ad, on }: { icon: string; sayi: any; ad: string; on: () => void }) => <button type="button" onClick={on}><i className={`ti ${icon}`} /><b>{o ? sayi : '…'}</b><span>{ad}</span></button>
  return (<>
    <div className="kb-mgz-kacheln">
      <K icon="ti-package" sayi={o?.aktif} ad={t('Yayındaki ilan')} on={() => git('ilanlarim')} />
      <K icon="ti-stack-2" sayi={o?.stok} ad={t('Stoktaki ürün')} on={() => git('ilanlarim')} />
      <K icon="ti-alert-triangle" sayi={o?.stok_az} ad={t('Son 1 adet kalan')} on={() => git('ilanlarim')} />
      <K icon="ti-shopping-bag-check" sayi={o?.satis} ad={t('Onaylanan satış')} on={() => git('ilanlarim')} />
      <K icon="ti-star" sayi={o?.puan ? o.puan.toLocaleString(yerel(), { maximumFractionDigits: 1 }) + ` (${o.puan_adet})` : '—'} ad={t('Satıcı puanı')} on={() => git('degerlendirmeler')} />
      <K icon="ti-bolt" sayi={o?.super_hak} ad={t('Süper hakkı')} on={() => git('paketler')} />
    </div>
    {o?.paket && (() => { const p = o.paket, z = (n: number) => n.toLocaleString(yerel()), g = (d: string) => new Date(d).toLocaleDateString(yerel()); return (
      <div className="kb-hs-kart" data-testid="mgz-paket"><h2>{t('İlan hakkın')}</h2>
        <p style={{ margin: 0, fontWeight: 700 }}>{t('{n} / {max} ilan yayında', { n: z(p.dolu), max: z(p.max) })}</p>
        <div className="kb-mgz-bar" role="presentation"><i style={{ width: `${Math.min(100, Math.round(p.dolu * 100 / Math.max(1, p.max)))}%` }} /></div>
        {(p.paket?.ad || !p.aktion) && <p className="kb-hs-not">{p.paket?.ad ? t('Paketin: {ad}. Bitiş: {tarih}', { ad: t(p.paket.ad), tarih: g(p.paket.bitis) }) : t('Paketin yok. Aynı anda {n} ilan ücretsiz.', { n: z(p.taban) })}</p>}
        {p.aktion && <p className="kb-hs-not" data-testid="mgz-aktion">{t('Ücretsiz dönemin {tarih} tarihine kadar sürer. Aynı anda en fazla {n} ilan yayında olabilir.', { tarih: g(p.aktion.bitis), n: z(p.max) })}</p>}
        {p.asim?.bitis && <div className="kb-hs-hata" role="alert">{t('{tarih} tarihine kadar paket almazsan en eski {n} ilan duraklatılır. Hiçbir ilan silinmez.', { tarih: g(p.asim.bitis), n: z(p.asim.adet) })}</div>}
        {p.duraklatilan > 0 && <div className="kb-hs-hata" role="status">{t('{n} ilanın duraklatıldı. Daha büyük bir paket alınca hemen yayına döner.', { n: z(p.duraklatilan) })}</div>}
        {p.degisim && <p className="kb-hs-not">{t('{tarih} tarihinden itibaren paketsiz sınır: {n} ilan.', { tarih: g(p.degisim.tarih), n: z(p.degisim.sinir) })}</p>}
        {(p.asim || p.duraklatilan > 0 || p.degisim) && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => paketler ? paketler() : git('paketler')}>{t('Paketleri gör')}</button>}
      </div>) })()}
    <div className="kb-hs-kart"><h2>{t('Hızlı işlemler')}</h2><div className="kb-mgz-kn">
      <button className="kb-btn kb-btn-red kb-btn-sm" onClick={yukle}><i className="ti ti-upload" /> {t('Toplu ürün yükle')}</button>
      {ilanVer && <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={ilanVer}><i className="ti ti-plus" /> {t('Tek ilan ver')}</button>}
      <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={mesajlar}><i className="ti ti-message-circle" /> {t('Mesajlar')}</button>
      <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => paketler ? paketler() : git('paketler')}><i className="ti ti-gift" /> {t('Paket satın al')}</button>
      <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => git('paketler')}><i className="ti ti-file-invoice" /> {t('Siparişler ve faturalar')}</button>
    </div>
    {o && <p className="kb-hs-not" style={{ marginTop: 12 }}>{t('Kurumsal sınırlar: saatte {a}, günde {b} yeni ilan; aynı anda {c} ilan yayında.', { a: o.sinir.saat, b: o.sinir.gun, c: o.sinir.aktif.toLocaleString(yerel()) })}</p>}</div>
  </>)
}

function Yukle({ yardim }: { yardim: (id: number | null) => void }) {
  const [liste, setListe] = useState<Aktarim[] | null>(null); const [acik, setAcik] = useState<number | null>(null)
  const [hata, setHata] = useState(''); const [laeuft, setLaeuft] = useState(false); const inp = useRef<HTMLInputElement>(null)
  const laden = useCallback(() => ve.get<{ aktarimlar: Aktarim[] }>('/magaza/aktarim').then((r) => setListe(r.aktarimlar)).catch((e) => setHata(fehlerText(e))), [])
  useEffect(() => { laden() }, [laden, acik])
  const datei = async (f?: File) => {
    if (!f) return; setHata(''); if (f.size > 60 * 1048576) { setHata(t(KOD.BUYUK)); return }
    setLaeuft(true); try { const fd = new FormData(); fd.append('dosya', f); const r = await ve.postForm<{ id: number }>('/magaza/aktarim', fd); setAcik(r.id) } catch (e) { setHata(fehlerText(e)) } finally { setLaeuft(false); if (inp.current) inp.current.value = '' }
  }
  if (acik) return <Detaylar id={acik} geri={() => setAcik(null)} yardim={yardim} />
  return (<>
    <div className="kb-hs-kart"><h2><i className="ti ti-upload" /> {t('Ürünlerini tek dosyayla yükle')}</h2>
      <ol className="kb-mgz-ol"><li>{t('Mağaza programından, e-ticaret sitenden veya başka bir ilan sitesinden ürünlerini dışa aktar. Dosyan yoksa şablonumuzu doldur.')}</li><li>{t('Dosyayı yükle. Sütunları biz tanırız, sen kontrol edersin.')}</li><li>{t('Onayla. İlanların sırayla yayına girer.')}</li></ol>
      <input ref={inp} id="mgz-dosya" type="file" hidden accept=".csv,.tsv,.txt,.xlsx,.xml,.zip" onChange={(e) => datei(e.target.files?.[0])} />
      <div className="kb-mgz-kn"><button className="kb-btn kb-btn-red" disabled={laeuft} onClick={() => inp.current?.click()}><i className="ti ti-file-upload" /> {laeuft ? t('Dosya okunuyor…') : t('Dosya seç')}</button>
        <a className="kb-btn kb-btn-ghost" href="/api/magaza/sablon.csv" download="kapbeni-urun-sablonu.csv"><i className="ti ti-download" /> {t('Şablonu indir')}</a></div>
      {hata && <div className="kb-hs-hata" role="alert" style={{ marginTop: 10 }}>{hata} <button className="kb-mgz-link" onClick={() => yardim(null)}>{t('Yardım iste')}</button></div>}
      <p className="kb-hs-not" style={{ marginTop: 12 }}>{t('CSV, Excel (.xlsx) ve XML dosyaları okunur; en fazla 5.000 satır. Fotoğraflar internet adresi olabilir veya tabloyla birlikte ZIP içinde gelebilir. Aynı stok koduyla tekrar yüklersen yalnızca fiyat ve stok güncellenir.')}</p></div>
    <div className="kb-hs-kart"><h2>{t('Yüklemelerim')}</h2>
      {!liste ? <p>{t('Yükleniyor…')}</p> : !liste.length ? <p className="kb-hs-not">{t('Henüz yükleme yok.')}</p> : liste.map((a) => { const n = Object.values(a.sayi).reduce((x, y) => x + y, 0); return (
        <button type="button" key={a.id} className="kb-hs-row kb-mgz-row" onClick={() => setAcik(a.id)}><span className="ic"><i className={`ti ${a.kaynak === 'api' ? 'ti-robot' : 'ti-file-spreadsheet'}`} /></span>
          <span className="tx"><b><bdi>{a.ad}</bdi></b><small>{new Date(a.created_at).toLocaleString(yerel(), { dateStyle: 'short', timeStyle: 'short' })} · {t('{n} ürün', { n })}</small></span>
          <span className={`kb-hs-tag ${DURUM[a.durum]?.[1] || ''}`}>{t(DURUM[a.durum]?.[0] || a.durum)}</span></button>) })}</div>
  </>)
}

function Detaylar({ id, geri, yardim }: { id: number; geri: () => void; yardim: (id: number | null) => void }) {
  const [d, setD] = useState<Detay | null>(null); const [hata, setHata] = useState(''); const [is, setIs] = useState(false)
  const laden = useCallback(() => ve.get<Detay>(`/magaza/aktarim/${id}`).then(setD).catch((e) => setHata(fehlerText(e))), [id])
  useEffect(() => { laden() }, [laden])
  const aktiv = d?.durum === 'isleniyor'
  useEffect(() => { if (!aktiv) return; const z = setInterval(laden, 4000); return () => clearInterval(z) }, [aktiv, laden])
  const tu = async (p: string, b?: unknown) => { setIs(true); setHata(''); try { await ve.post(`/magaza/aktarim/${id}/${p}`, b || {}); if (p === 'iptal' && d?.durum === 'taslak') geri(); else await laden() } catch (e) { setHata(fehlerText(e)) } finally { setIs(false) } }
  return (<>
    <button className="kb-btn kb-btn-ghost kb-btn-sm" style={{ marginBottom: 12 }} onClick={geri}><i className="ti ti-arrow-left" /> {t('Tüm yüklemeler')}</button>
    {hata && <div className="kb-hs-hata" role="alert" style={{ marginBottom: 10 }}>{hata}</div>}
    {!d ? <p>{t('Yükleniyor…')}</p> : d.durum === 'taslak' && d.onizleme ? <Hazirla d={d} is={is} basla={() => tu('baslat', { hak_onayi: true })} iptal={() => tu('iptal')} yardim={() => yardim(id)} /> : <Sonuc d={d} is={is} tu={tu} yardim={() => yardim(id)} />}
  </>)
}

function Hazirla({ d, is, basla, iptal, yardim }: { d: Detay; is: boolean; basla: () => void; iptal: () => void; yardim: () => void }) {
  const [on, setOn] = useState<Onizleme>(d.onizleme!); const [esl, setEsl] = useState(d.eslestirme); const [ay, setAy] = useState<any>(d.ayar)
  const [onay, setOnay] = useState(false); const [hata, setHata] = useState(''); const [laedt, setLaedt] = useState(false); const [katlar, setKatlar] = useState<{ id: number; yol: string }[]>([]); const nr = useRef(0)
  useEffect(() => { ve.get<{ kategoriler: { id: number; yol: string }[] }>('/magaza/kategoriler').then((r) => setKatlar(r.kategoriler.map((k) => ({ id: k.id, yol: tkYol(k.yol) })))).catch(() => {}) }, [])
  const sende = async (e: typeof esl, a: any) => { const n = ++nr.current; setEsl(e); setAy(a); setLaedt(true); setHata('')
    try { const r = await ve.put<{ onizleme: Onizleme }>(`/magaza/aktarim/${d.id}`, { eslestirme: e, ayar: a }); if (n === nr.current) setOn(r.onizleme) } catch (x) { setHata(fehlerText(x)) } finally { if (n === nr.current) setLaedt(false) } }
  const ort = useRef<any>(null); const ortSetzen = (a: any) => { setAy(a); clearTimeout(ort.current); ort.current = setTimeout(() => sende(esl, a), 600) }
  const x = on.eksik; const fehlt = [!esl.baslik && t('Başlık'), !esl.fiyat && t('Fiyat'), x.durum > 0 && t('Ürün durumu'), x.sehir > 0 && t('Şehir'), ay.kargo_var === false && !ay.elden_teslim && t('Teslim şekli')].filter(Boolean) as string[]
  return (<>
    <div className="kb-hs-kart"><h2><bdi>{d.ad}</bdi></h2><p>{on.satir === on.urun ? t('{n} ürün bulundu.', { n: on.urun }) : t('{s} satırda {n} ürün bulundu; varyantlar tek ilanda birleştirildi.', { s: on.satir, n: on.urun })}</p>
      <div className="kb-mgz-uyari">{([['baslik', 'başlıksız'], ['fiyat', 'fiyatsız'], ['gorsel', 'fotoğrafsız'], ['stok_yok', 'stoksuz']] as const).filter(([k]) => x[k] > 0).map(([k, ad]) => <span key={k} className="kb-hs-tag gold">{x[k]} {t(ad)}</span>)}</div>
      <div className="kb-mgz-on" aria-busy={laedt}>{on.ornekler.map((u, i) => <div key={i} className="kb-hs-row"><span className="ic"><i className={`ti ${u.gorseller.length ? 'ti-photo' : 'ti-photo-off'}`} /></span><span className="tx"><b><bdi>{u.baslik || '—'}</bdi></b><small>{[tl(u.fiyat), t('{n} adet', { n: u.adet ?? 1 }), t('{n} fotoğraf', { n: u.gorseller.length })].join(' · ')}</small></span></div>)}</div></div>
    <div className="kb-hs-kart"><h2>{t('Tüm ürünler için geçerli bilgiler')}</h2><p className="kb-f-hint">{t('Dosyada yazan bilgi önceliklidir; boş olanlar buradan tamamlanır.')}</p>
      <div className="kb-mgz-grid"><div><label className="kb-lbl" htmlFor="mgz-durum">{t('Ürün durumu')}</label><select id="mgz-durum" className="kb-inp" value={ay.durum || ''} onChange={(e) => sende(esl, { ...ay, durum: e.target.value || null })}><option value="">{t('Seç')}</option>{DURUM_SECENEKLERI.map((s: any) => <option key={s.kod ?? s[0]} value={s.kod ?? s[0]}>{t(s.etiket ?? s.ad ?? s[1])}</option>)}</select></div>
        <IlIlceAlanlari il={ay.sehir || ''} ilce={ay.ilce || ''} onIl={(v) => ortSetzen({ ...ay, sehir: v, ilce: '' })} onIlce={(v) => ortSetzen({ ...ay, ilce: v })} inputCls="kb-inp" labelCls="kb-lbl" /></div>
      <div className="kb-mgz-chk">{([['kargo_var', 'Kargo ile gönderirim'], ['elden_teslim', 'Elden teslim olur'], ['pazarlik', 'Pazarlık payı var']] as const).map(([k, ad]) => <label key={k}><input type="checkbox" checked={k === 'kargo_var' ? ay[k] !== false : !!ay[k]} onChange={(e) => sende(esl, { ...ay, [k]: e.target.checked })} /> {t(ad)}</label>)}</div></div>
    <div className="kb-hs-kart"><h2>{t('Sütunlar')}</h2><p className="kb-f-hint">{t('Yanlış tanıdıysak düzelt. Aynı biçimdeki dosyalarda seçimin hatırlanır.')}</p>
      <div className="kb-mgz-grid">{ALAN.map(([k, ad, pf]) => <div key={k}><label className="kb-lbl" htmlFor={'mgz-s-' + k}>{t(ad)}{pf && ' *'}{(esl[k]?.length || 0) > 1 && <small> · {t('{n} sütun', { n: esl[k].length })}</small>}</label>
        <select id={'mgz-s-' + k} className="kb-inp" value={esl[k]?.[0] || ''} onChange={(e) => { const y = { ...esl }; if (e.target.value) y[k] = [e.target.value]; else delete y[k]; sende(y, ay) }}><option value="">{t('Yok')}</option>{d.basliklar.map((b) => <option key={b} value={b}>{b}</option>)}</select></div>)}</div></div>
    <div className="kb-hs-kart"><h2>{t('Kategoriler')}</h2><p className="kb-f-hint">{t('Boş bıraktıklarını sistem ürünün adına göre seçer. Uygun kategori yoksa yenisini ekler.')}</p>
      {on.kategoriler.map((k) => <KatSatir key={k.ad} k={k} katlar={katlar} sec={(kid) => { const m = { ...(ay.kategori_map || {}) }; if (kid) m[k.ad] = kid; else delete m[k.ad]; sende(esl, { ...ay, kategori_map: m }) }} />)}</div>
    <div className="kb-hs-kart">{hata && <div className="kb-hs-hata" role="alert">{hata}</div>}
      <label className="kb-iptal-onay"><input id="mgz-onay" type="checkbox" checked={onay} onChange={(e) => setOnay(e.target.checked)} /><span>{t('Metinleri ve fotoğrafları kullanma hakkım var. Fiyatlar Türk lirası ve KDV dahildir.')}</span></label>
      {fehlt.length > 0 && <p className="kb-hs-not" style={{ margin: '10px 0' }}>{t('Eksik: {l}', { l: fehlt.join(', ') })}</p>}
      <div className="kb-mgz-kn" style={{ marginTop: 12 }}><button className="kb-btn kb-btn-red" disabled={is || laedt || !onay || fehlt.length > 0} onClick={basla}><i className="ti ti-rocket" /> {t('{n} ürünü yayına gönder', { n: on.urun })}</button>
        <button className="kb-btn kb-btn-ghost" disabled={is} onClick={iptal}>{t('Vazgeç')}</button><button className="kb-btn kb-btn-ghost" onClick={yardim}><i className="ti ti-headset" /> {t('Yardım iste')}</button></div></div>
  </>)
}
function KatSatir({ k, katlar, sec }: { k: Onizleme['kategoriler'][0]; katlar: { id: number; yol: string }[]; sec: (id: number | null) => void }) {
  const [v, setV] = useState(k.yol ? tkYol(k.yol) : ''); useEffect(() => { setV(k.yol ? tkYol(k.yol) : '') }, [k.yol])
  return <div className="kb-mgz-kat"><div><b><bdi>{k.ad || t('Kategorisi yazmayan ürünler')}</bdi></b><small>{t('{n} ürün', { n: k.adet })}</small></div>
    <Combobox className="kb-inp" value={v} secenekler={katlar.map((x) => x.yol)} placeholder={t('Otomatik seçilsin')} ariaLabel={k.ad || t('Kategori')} onChange={(x) => { setV(x); if (!x && k.secildi) sec(null) }} onSecim={(x) => { const f = katlar.find((y) => y.yol === x); if (f) sec(f.id) }} /></div>
}

function Sonuc({ d, is, tu, yardim }: { d: Detay; is: boolean; tu: (p: string) => void; yardim: () => void }) {
  const [grup, setGrup] = useState<'sorun' | 'tamam' | 'bekliyor'>('sorun'); const [z, setZ] = useState<any[]>([]); const [hata, setHata] = useState('')
  const s = d.sayi, n = Object.values(s).reduce((a, b) => a + b, 0), ok = (s.tamam || 0) + (s.guncellendi || 0), nok = (s.hata || 0) + (s.atlandi || 0), offen = n - ok - nok
  useEffect(() => { let da = true; ve.get<{ satirlar: any[] }>(`/magaza/aktarim/${d.id}/satirlar?grup=${grup}`).then((r) => da && setZ(r.satirlar)).catch(() => {}); return () => { da = false } }, [d.id, grup, ok, nok])
  return (<div className="kb-hs-kart"><h2><bdi>{d.ad}</bdi> <span className={`kb-hs-tag ${DURUM[d.durum]?.[1] || ''}`}>{t(DURUM[d.durum]?.[0] || d.durum)}</span></h2>
    <div className="kb-mgz-bar" role="progressbar" aria-valuemin={0} aria-valuemax={n} aria-valuenow={ok + nok}><i style={{ width: `${n ? ((ok + nok) / n) * 100 : 0}%` }} /></div>
    {d.mesaj && <p className="kb-hs-not" style={{ marginTop: 10 }}>{kodText(d.mesaj)}{d.tekrar_at && <> {t('Tahmini devam: {s}', { s: new Date(d.tekrar_at).toLocaleTimeString(yerel(), { hour: '2-digit', minute: '2-digit' }) })}</>}</p>}
    {d.durum === 'isleniyor' && !d.mesaj && <p className="kb-f-hint">{t('Ürünlerini arka planda sırayla ekliyoruz. Sayfayı kapatabilirsin; bitince bildirim göndeririz.')}</p>}
    <div className="kb-mgz-tabs" style={{ marginTop: 12 }}>{([['sorun', 'Tamamlanamayan', nok], ['tamam', 'Yayınlanan / güncellenen', ok], ['bekliyor', 'Bekleyen', offen]] as const).map(([k, ad, c]) => <button key={k} className={`kb-chip kb-chip-sm${grup === k ? ' on' : ''}`} onClick={() => setGrup(k)}>{t(ad)} ({c})</button>)}</div>
    {z.map((r) => { const m = <><span className="tx"><b><bdi>{r.baslik || r.sku || '—'}</bdi></b><small style={{ whiteSpace: 'normal' }}>{t('Satır {n}', { n: r.sira })}{(r.kod || r.uyari || r.hata) && <> · {kodText(r.kod || r.uyari, r.hata)}</>}</small></span>{r.ilan_uuid && <i className="ti ti-chevron-right kb-mgz-pf" />}</>
      return r.ilan_uuid ? <a key={r.sira} className="kb-hs-row kb-mgz-row" href={`/#/ilan/${r.ilan_uuid}`}>{m}</a> : <div key={r.sira} className="kb-hs-row">{m}</div> })}
    {z.length === 50 && <p className="kb-f-hint">{t('İlk 50 satır gösteriliyor. Tamamı sonuç dosyasında.')}</p>}{hata && <div className="kb-hs-hata" role="alert">{hata}</div>}
    <div className="kb-mgz-kn" style={{ marginTop: 14 }}>
      {d.durum === 'isleniyor' && <button className="kb-btn kb-btn-ghost kb-btn-sm" disabled={is} onClick={() => tu('duraklat')}><i className="ti ti-player-pause" /> {t('Durdur')}</button>}
      {d.durum === 'duraklatildi' && <button className="kb-btn kb-btn-red kb-btn-sm" disabled={is} onClick={() => tu('devam')}><i className="ti ti-player-play" /> {t('Devam et')}</button>}
      {(d.durum === 'isleniyor' || d.durum === 'duraklatildi') && <button className="kb-btn kb-btn-ghost kb-btn-sm" disabled={is} onClick={() => tu('iptal')}>{t('Kalanı iptal et')}</button>}
      {d.durum === 'bitti' && (s.hata || 0) > 0 && <button className="kb-btn kb-btn-red kb-btn-sm" disabled={is} onClick={() => tu('tekrar')}><i className="ti ti-refresh" /> {t('Hatalıları tekrar dene')}</button>}
      <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => csvLaden(`/magaza/aktarim/${d.id}/sonuc.csv`, `kapbeni-yukleme-${d.id}.csv`).catch((e) => setHata(t(e.message)))}><i className="ti ti-download" /> {t('Sonuç dosyası')}</button>
      <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={yardim}><i className="ti ti-headset" /> {t('Yardım iste')}</button></div></div>)
}

function Kopya({ text, ad }: { text: string; ad: string }) {
  const [ok, setOk] = useState(false); const ref = useRef<HTMLTextAreaElement>(null)
  const kop = async () => { try { await navigator.clipboard.writeText(text) } catch { ref.current?.select(); document.execCommand('copy') } setOk(true); setTimeout(() => setOk(false), 2000) }
  return <div className="kb-mgz-kopya"><textarea ref={ref} readOnly value={text} aria-label={ad} rows={Math.min(9, Math.max(2, Math.ceil(text.length / 60)))} dir={text.includes('\n') ? 'auto' : 'ltr'} /><button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={kop}><i className={`ti ${ok ? 'ti-check' : 'ti-copy'}`} /> {ok ? t('Kopyalandı') : t('Kopyala')}</button></div>
}
function Api({ yardim }: { yardim: () => void }) {
  const [l, setL] = useState<any[]>([]); const [neu, setNeu] = useState(''); const [ad, setAd] = useState(''); const [hata, setHata] = useState(''); const [is, setIs] = useState(false); const [sil, setSil] = useState<number | null>(null)
  const laden = useCallback(() => ve.get<{ anahtarlar: any[] }>('/magaza/anahtar').then((r) => setL(r.anahtarlar)).catch((e) => setHata(fehlerText(e))), []); useEffect(() => { laden() }, [laden])
  const tu = async (f: () => Promise<any>) => { setIs(true); setHata(''); try { await f(); await laden() } catch (e) { setHata(fehlerText(e)) } finally { setIs(false) } }
  const url = `${window.location.origin.startsWith('http') && /kapbeni\.com$/.test(window.location.hostname) ? window.location.origin : 'https://kapbeni.com'}/api/magaza/v1`
  const auftrag = `${t('Ürünlerimi Kap Beni mağazama yükle. API tanımı:')} ${url}/openapi.json\n${t('API anahtarım KAPBENI_ANAHTAR adlı ortam değişkeninde. Anahtarı hiçbir yere yazma.')}\n${t('Ürünlerim ekteki dosyada (veya klasörde). Her ürün için başlık, açıklama, fiyat (TL, KDV dahil), stok, durum, kategori ve fotoğrafları hazırla. Bilgi uydurma; eksik olanı bana sor.')}\n${t('Önce 3 ürünü bana göster ve onayımı al. Sonra en fazla 100’erlik gruplarla gönder, sonucu izle, hatalı satırları düzelt ve bana kısa bir özet ver.')}`
  return (<>
    <div className="kb-hs-kart"><h2><i className="ti ti-key" /> {t('API anahtarı')}</h2><p className="kb-f-hint">{t('Kendi programın veya yapay zekâ ajanın bu anahtarla ürün ekler, fiyat ve stok günceller. Mesajlarına ve ödemelerine erişemez.')}</p>
      <div className="kb-mgz-kn" style={{ margin: '10px 0' }}><input className="kb-inp" style={{ maxWidth: 240 }} aria-label={t('Anahtarın adı')} placeholder={t('Anahtarın adı')} maxLength={60} value={ad} onChange={(e) => setAd(e.target.value)} />
        <button className="kb-btn kb-btn-red" disabled={is} onClick={() => tu(async () => { const r = await ve.post<any>('/magaza/anahtar', { ad }); setNeu(r.anahtar); setAd('') })}><i className="ti ti-plus" /> {t('Anahtar oluştur')}</button></div>
      {hata && <div className="kb-hs-hata" role="alert">{hata}</div>}
      {neu && <div className="kb-hs-not"><b>{t('Anahtarı şimdi kaydet. Bir daha gösterilmez.')}</b><Kopya text={neu} ad={t('API anahtarı')} /></div>}
      {l.map((k) => <div key={k.id} className="kb-hs-row"><span className="ic"><i className="ti ti-key" /></span><span className="tx"><b><bdi>{k.ad}</bdi></b><small><bdi>{k.onek}…</bdi> · {k.son_kullanim ? t('Son kullanım: {s}', { s: new Date(k.son_kullanim).toLocaleString(yerel(), { dateStyle: 'short', timeStyle: 'short' }) }) : t('Henüz kullanılmadı')}</small></span>
        <button className="kb-btn kb-btn-ghost kb-btn-sm" disabled={is} onClick={() => sil === k.id ? tu(async () => { await ve.del(`/magaza/anahtar/${k.id}`); setSil(null); setNeu('') }) : setSil(k.id)}>{sil === k.id ? t('Evet, iptal et') : t('İptal et')}</button></div>)}</div>
    <div className="kb-hs-kart"><h2><i className="ti ti-robot" /> {t('Yapay zekâ ajanıyla yükleme: adım adım')}</h2>
      <ol className="kb-mgz-ol"><li>{t('Yukarıdan bir API anahtarı oluştur ve kaydet.')}</li>
        <li>{t('Dosya okuyabilen ve internete istek gönderebilen bir ajan seç. Önerimiz: Claude Code ile Claude Sonnet 5.6; karmaşık listelerde Claude Opus 5.6. ChatGPT kullanıyorsan özel GPT’nin “Actions” bölümüne aşağıdaki API tanımı adresini ekle ve kimlik doğrulamada “Bearer” seç. Bu yolda fotoğraflar internet adresi olarak verilmelidir.')}</li>
        <li>{t('Anahtarı sohbete yazma. Ajanın ayarlarına veya KAPBENI_ANAHTAR adlı ortam değişkenine koy.')}</li><li>{t('Ürün dosyanı ve fotoğraflarını ajana ver, aşağıdaki görevi yapıştır.')}</li><li>{t('Ajanın gösterdiği ilk ürünleri kontrol et, sonra tümünü gönder. Sonuçları “Toplu yükleme” bölümünde görürsün.')}</li></ol>
      <label className="kb-lbl">{t('Ajana verilecek görev')}</label><Kopya text={auftrag} ad={t('Ajana verilecek görev')} />
      <label className="kb-lbl" style={{ marginTop: 12 }}>{t('API tanımı (OpenAPI)')}</label><Kopya text={`${url}/openapi.json`} ad={t('API tanımı (OpenAPI)')} />
      <p className="kb-hs-not" style={{ marginTop: 12 }}>{t('Ajanın yazdığı bilgilerden satıcı olarak sen sorumlusun. Yalnızca kullanma hakkın olan metin ve fotoğrafları gönder.')} <button className="kb-mgz-link" onClick={yardim}>{t('Yardım iste')}</button></p></div>
  </>)
}

function Yardim({ aktarimId }: { aktarimId: number | null }) {
  const { user } = useAuth(); const u = user as any
  const [f, setF] = useState({ konu: '', mesaj: '', telefon: u?.isletme_telefon || u?.phone || '', geri_arama: true, uzaktan: false, zaman: '' }); const [hata, setHata] = useState(''); const [no, setNo] = useState(''); const [is, setIs] = useState(false)
  const sende = async () => { setHata(''); if (f.mesaj.trim().length < 5) { setHata(t('Sorunu kısaca yaz.')); return } setIs(true); try { const r = await ve.post<{ ticket_no: string }>('/magaza/destek', { ...f, aktarim_id: aktarimId }); setNo(r.ticket_no) } catch (e) { setHata(fehlerText(e)) } finally { setIs(false) } }
  if (no) return <div className="kb-hs-kart" role="status"><h2><i className="ti ti-circle-check" /> {t('Talebin bize ulaştı')}</h2><p>{t('Talep numaran: {no}', { no })}</p><p>{f.geri_arama ? t('Seni {t} numarasından arayacağız.', { t: f.telefon }) : t('Sana e-posta ile döneceğiz.')}</p></div>
  return (<div className="kb-hs-kart"><h2><i className="ti ti-headset" /> {t('Yardım iste')}</h2><p className="kb-f-hint">{aktarimId ? t('Yükleme raporun (dosya adı, sütunlar, hatalar) talebe eklenir.') : t('Takıldığın yeri yaz, birlikte çözelim.')}</p>
    <label className="kb-lbl" htmlFor="mgz-konu">{t('Konu')}</label><input id="mgz-konu" className="kb-inp" maxLength={150} value={f.konu} onChange={(e) => setF({ ...f, konu: e.target.value })} placeholder={t('Toplu yükleme')} />
    <label className="kb-lbl" htmlFor="mgz-mesaj">{t('Ne oldu?')}</label><textarea id="mgz-mesaj" className="kb-inp" style={{ minHeight: 110, padding: 12 }} maxLength={3000} value={f.mesaj} onChange={(e) => setF({ ...f, mesaj: e.target.value })} />
    <div className="kb-mgz-chk"><label><input type="checkbox" checked={f.geri_arama} onChange={(e) => setF({ ...f, geri_arama: e.target.checked })} /> {t('Beni arayın')}</label><label><input type="checkbox" checked={f.uzaktan} onChange={(e) => setF({ ...f, uzaktan: e.target.checked })} /> {t('Telefonda anlaşırsak ekranıma uzaktan bağlanabilirsiniz')}</label></div>
    {f.geri_arama && <div className="kb-mgz-grid"><div><label className="kb-lbl" htmlFor="mgz-tel">{t('Telefon')}</label><input id="mgz-tel" className="kb-inp" type="tel" dir="ltr" value={f.telefon} onChange={(e) => setF({ ...f, telefon: e.target.value })} /></div><div><label className="kb-lbl" htmlFor="mgz-zaman">{t('Uygun gün ve saat')}</label><input id="mgz-zaman" className="kb-inp" maxLength={120} value={f.zaman} onChange={(e) => setF({ ...f, zaman: e.target.value })} /></div></div>}
    <p className="kb-hs-not" style={{ margin: '12px 0' }}>{t('Şifreni veya API anahtarını yazma. Bunları telefonda da sormayız.')}</p>{hata && <div className="kb-hs-hata" role="alert">{hata}</div>}
    <button className="kb-btn kb-btn-red" disabled={is} onClick={sende}><i className="ti ti-send" /> {t('Gönder')}</button></div>)
}
