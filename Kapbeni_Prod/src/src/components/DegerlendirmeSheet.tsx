// ════════════════════════════════════════════════════════════════════════════
//  Fenster für Bewertungen (Stufe G1, 09, 02.12.2026): schreiben, beantworten, melden.
//  Optik wie Teklif/Şikayet in Details (kb-ov + kb-sheet), eigener History-Eintrag.
//  Kap Beni ist nur Plattform: der Text erinnert daran, sachlich und ohne persönliche Daten zu schreiben.
//  Paket B (Sammelliste 4, Punkt 4): Teilnoten (Ürün, İletişim, Güvenilirlik, Gönderim/Buluşma),
//  Übergabeart, Namenswahl Adımla / Kısaltılmış / Anonim, Hinweis auf die blinde Veröffentlichung.
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef } from 'react'
import { degerlendirmeApi } from '../api'
import { useGeriKapat } from '../lib/geriTusu'
import { t, aktifDil } from '../lib/dil'
import { useAuth } from '../context/AuthContext'
import { eksikAlanaGit } from '../lib/ileri'

/** Gleiche Maske wie api/src/lib/gorunenAd.js: „Ali Burak“ → „A*** B***“ */
const maske = (s?: string) => String(s || '').trim().split(/\s+/).filter(Boolean).map((w) => w[0].toLocaleUpperCase('tr-TR') + '***').join(' ')
type AdMod = 'adimla' | 'kisaltilmis' | 'anonim'
type Teslim = 'elden' | 'kargo'

/** Kleine Sternreihe für eine Teilnote. */
function MiniSterne({ wert, onWert, etiket }: { wert: number; onWert: (n: number) => void; etiket: string }) {
  return (
    <div className="kb-dg-kriter">
      <span>{etiket}</span>
      <div role="radiogroup" aria-label={etiket}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={wert === n} aria-label={t('{n} yıldız', { n })}
            className={n <= wert ? 'on' : ''} onClick={() => onWert(wert === n ? 0 : n)}><i className="ti ti-star-filled" /></button>
        ))}
      </div>
    </div>
  )
}

export type DgModus =
  | { art: 'yaz'; ilan_uuid: string; baslik: string; karsi_id: string; karsi_ad: string; karsi_rol: 'satici' | 'alici'; teslim_sekli?: Teslim | null }
  | { art: 'cevap'; id: number; yorum: string; ad: string }
  | { art: 'sikayet'; id: number }

const NEDENLER: [string, string][] = [
  ['hakaret', 'Hakaret veya küfür içeriyor'], ['yanlis_bilgi', 'Gerçeğe aykırı bilgi'], ['alakasiz', 'İlanla / alışverişle ilgisiz'],
  ['kisisel_veri', 'Kişisel veri içeriyor (telefon, adres…)'], ['sahte', 'Sahte değerlendirme şüphesi'], ['diger', 'Diğer'],
]
const PUAN_ETIKET = ['', 'Çok kötü', 'Kötü', 'Orta', 'İyi', 'Çok iyi']

// Fix-Paket 2 (Punkt 6): nach erfolgreichem Gönder Erfolgsmeldung, dann schließt das Fenster selbst (2,5 s);
// Doppelklick sendet nicht zweimal (Sperre per Ref, nicht erst nach dem Neuzeichnen); 409 „schon bewertet/beantwortet/
// gemeldet“ gilt als erledigt (Hinweis statt Fehler), der Aufrufer bekommt onTamam und zeigt „bereits bewertet“.
export default function DegerlendirmeSheet({ modus, onKapat, onTamam }: { modus: DgModus | null; onKapat: () => void; onTamam: (art?: DgModus['art']) => void }) {
  const offen = modus != null
  const kapat = useGeriKapat(offen, onKapat, { escape: true })
  const [puan, setPuan] = useState(0)
  const [metin, setMetin] = useState('')
  const [neden, setNeden] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [hata, setHata] = useState<string | null>(null)
  const [ok, setOk] = useState(false)
  const [gorunur, setGorunur] = useState(false)
  const [schon, setSchon] = useState(false)
  // Portalbewertung (Burak 23.12.2026): Frage nur, wenn der Server es erlaubt; Daten gehen erst nach „Evet“ raus
  const [davet, setDavet] = useState<'yok' | 'sor' | 'evet'>('yok')
  const [davetLaeuft, setDavetLaeuft] = useState(false)
  const sendet = useRef(false)
  const { user } = useAuth()
  const u = user as any
  // Teilnoten + Übergabe + Namenswahl
  const [urun, setUrun] = useState(0)
  const [iletisim, setIletisim] = useState(0)
  const [guven, setGuven] = useState(0)
  const [teslimat, setTeslimat] = useState(0)
  const [teslim, setTeslim] = useState<Teslim>('elden')
  const [adMod, setAdMod] = useState<AdMod>('kisaltilmis')
  useEffect(() => {
    if (offen) {
      setPuan(0); setMetin(''); setNeden(''); setHata(null); setOk(false); setGorunur(false); setSchon(false); setDavet('yok'); setDavetLaeuft(false); sendet.current = false
      setUrun(0); setIletisim(0); setGuven(0); setTeslimat(0); setAdMod('kisaltilmis')
      setTeslim(modus && modus.art === 'yaz' && modus.teslim_sekli === 'kargo' ? 'kargo' : 'elden')
    }
  }, [offen])
  // Erfolg: kurz zeigen, dann selbst schließen (der Knopf „Kapat“ bleibt für sofortiges Schließen)
  useEffect(() => {
    if (!ok || davet === 'sor') return
    const z = window.setTimeout(() => kapat(), davet === 'evet' ? 4000 : 2500)
    return () => window.clearTimeout(z)
  }, [ok, davet])
  if (!modus) return null
  const firma = u?.hesap_tipi === 'kurumsal' && u?.firma_adi
  const adOnizleme: Record<AdMod, string> = {
    adimla: firma || [u?.ad, u?.soyad].filter(Boolean).join(' ') || t('Adın'),
    kisaltilmis: firma || [maske(u?.ad), maske(u?.soyad)].filter(Boolean).join(' ') || 'A*** B***',
    anonim: t('Kap Beni kullanıcısı'),
  }

  const gonder = async () => {
    if (sendet.current) return
    sendet.current = true
    setHata(null); setLaeuft(true)
    try {
      if (modus.art === 'yaz') {
        const r = await degerlendirmeApi.yaz({ ilan_uuid: modus.ilan_uuid, degerlendirilen_id: modus.karsi_id, puan, yorum: metin.trim() || undefined,
          urun_puan: modus.karsi_rol === 'satici' && urun ? urun : undefined, iletisim_puan: iletisim || undefined,
          guvenilirlik_puan: guven || undefined, teslimat_puan: teslimat || undefined, teslim_sekli: teslim, ad_gosterim: adMod })
        setGorunur(!!r?.gorunur)
        if (r?.portal_davet) setDavet('sor')
      }
      else if (modus.art === 'cevap') await degerlendirmeApi.cevap(modus.id, metin.trim())
      else await degerlendirmeApi.sikayet(modus.id, neden, metin.trim() || undefined)
      setOk(true); onTamam(modus.art)
    } catch (e: any) {
      if (e?.status === 409) { setSchon(true); setOk(true); onTamam(modus.art); return }
      sendet.current = false
      setHata(e?.message || t('Kaydedilemedi. Lütfen tekrar deneyin.'))
    } finally { setLaeuft(false) }
  }
  const davetCevap = async (kabul: boolean) => {
    if (modus.art !== 'yaz' || davetLaeuft) return
    setHata(null); setDavetLaeuft(true)
    try {
      await degerlendirmeApi.portalDavet({ ilan_uuid: modus.ilan_uuid, karsi_id: modus.karsi_id, kabul, dil: aktifDil() })
      if (kabul) setDavet('evet'); else kapat()
    } catch (e: any) {
      if (!kabul || e?.status === 409) kapat()
      else setHata(e?.message || t('Kaydedilemedi. Lütfen tekrar deneyin.'))
    } finally { setDavetLaeuft(false) }
  }
  const bereit = modus.art === 'yaz' ? puan > 0 : modus.art === 'cevap' ? !!metin.trim() : !!neden
  const titel = modus.art === 'yaz' ? (modus.karsi_rol === 'satici' ? t('Satıcıyı değerlendir') : t('Alıcıyı değerlendir'))
    : modus.art === 'cevap' ? t('Değerlendirmeye yanıt ver') : t('Değerlendirmeyi şikayet et')

  return (
    <div className="kb-ov" onClick={kapat}>
      <div className="kb-sheet" role="dialog" aria-modal="true" aria-label={titel} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={kapat}><i className="ti ti-x" /></button>
        {ok ? (
          <div className="kb-det-ok">
            <span><i className="ti ti-check" /></span>
            <h3>{schon ? (modus.art === 'yaz' ? t('Bu alışverişi zaten değerlendirdin') : modus.art === 'cevap' ? t('Bu değerlendirme zaten yanıtlandı') : t('Bu değerlendirmeyi zaten şikayet ettin'))
              : modus.art === 'yaz' ? (gorunur ? t('Değerlendirmen yayında') : t('Değerlendirmen kaydedildi')) : modus.art === 'cevap' ? t('Yanıtın yayında') : t('Şikayetin alındı')}</h3>
            <p>{schon ? t('Tekrar göndermene gerek yok.') : modus.art === 'sikayet' ? t('Ekibimiz değerlendirmeye bakacak.')
              : modus.art === 'yaz' && !gorunur ? t('Karşı taraf da değerlendirdiğinde veya en geç 14 gün sonra görünür. Sonradan değiştirilemez.') : t('Teşekkürler.')}</p>
            {davet === 'sor' ? (
              <div className="kb-pd" data-testid="portal-davet">
                <b>{t('Kap Beni’yi de değerlendirmek ister misin?')}</b>
                <p>{t('Kabul edersen e-posta adresin, adın ve satış numaran Compendus Security’ye iletilir. Birkaç gün sonra sana e-posta ile bir değerlendirme bağlantısı gönderilir. İstemezsen hiçbir bilgi paylaşılmaz.')} <a href="/#/kvkk" target="_blank" rel="noopener">{t('KVKK Aydınlatma Metni')}</a></p>
                {hata && <p role="alert" className="kb-hs-hata">{hata}</p>}
                <div className="kb-det-mbtn">
                  <button type="button" className="kb-btn kb-btn-ghost" disabled={davetLaeuft} onClick={() => davetCevap(false)}>{t('Hayır, teşekkürler')}</button>
                  <button type="button" className="kb-btn kb-btn-red" disabled={davetLaeuft} onClick={() => davetCevap(true)}>{t('Evet, kabul ediyorum')}</button>
                </div>
              </div>
            ) : (
              <>
                {davet === 'evet' && <p role="status">{t('Teşekkürler. Değerlendirme bağlantısı birkaç gün içinde e-posta adresine gelecek.')}</p>}
                <button type="button" className="kb-btn kb-btn-red" onClick={kapat}>{t('Kapat')}</button>
              </>
            )}
          </div>
        ) : (
          <>
            <h3>{titel}</h3>
            {modus.art === 'yaz' && (
              <>
                <p className="kb-det-sub">{/* Fix 11 (G10): Firmen-/Nutzername als eigene Richtungseinheit – in AR stand der Punkt von „Ltd. Şti.“ vorne */}<bdi dir="auto">{modus.karsi_ad}</bdi> · <bdi dir="auto">{modus.baslik}</bdi></p>
                <div className="kb-dg-sterne" role="radiogroup" aria-label={t('Puan')}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" role="radio" aria-checked={puan === n} aria-label={t('{n} yıldız', { n })}
                      className={n <= puan ? 'on' : ''} onClick={() => setPuan(n)}><i className="ti ti-star-filled" /></button>
                  ))}
                  <span>{PUAN_ETIKET[puan] ? t(PUAN_ETIKET[puan]) : t('Puan seç')}</span>
                </div>
                {/* Paket B: Übergabeart (aus dem Satış kaydı vorbelegt) und Teilnoten, alle optional */}
                <div className="kb-hscroll" style={{ margin: '4px 0 6px' }} role="radiogroup" aria-label={t('Teslim şekli')}>
                  <button type="button" role="radio" aria-checked={teslim === 'elden'} className={`kb-chip kb-chip-sm${teslim === 'elden' ? ' on' : ''}`} onClick={() => setTeslim('elden')}><i className="ti ti-hand-finger" /> {t('Elden teslim')}</button>
                  <button type="button" role="radio" aria-checked={teslim === 'kargo'} className={`kb-chip kb-chip-sm${teslim === 'kargo' ? ' on' : ''}`} onClick={() => setTeslim('kargo')}><i className="ti ti-truck-delivery" /> {t('Kargo ile')}</button>
                </div>
                <div className="kb-dg-kriterler">
                  {modus.karsi_rol === 'satici' && <MiniSterne etiket={t('Ürün ilandaki gibiydi')} wert={urun} onWert={setUrun} />}
                  <MiniSterne etiket={t('İletişim')} wert={iletisim} onWert={setIletisim} />
                  <MiniSterne etiket={t('Güvenilirlik (ciddiyet)')} wert={guven} onWert={setGuven} />
                  <MiniSterne etiket={teslim === 'kargo' ? (modus.karsi_rol === 'satici' ? t('Gönderim hızı ve paketleme') : t('Ödeme ve teslim alma')) : t('Buluşmaya zamanında geldi')} wert={teslimat} onWert={setTeslimat} />
                </div>
                {/* Fix 19: grüne Auswahl-Optik (kb-wahl) statt roter Radio-Punkte */}
                <div className="kb-dg-adsec">
                  <b style={{ fontSize: 13 }} id="dg-ad-baslik">{t('Adın nasıl görünsün?')}</b>
                  <div className="kb-dg-adwahl" role="radiogroup" aria-labelledby="dg-ad-baslik">
                    {(['adimla', 'kisaltilmis', 'anonim'] as AdMod[]).map((m) => (
                      <button key={m} type="button" role="radio" aria-checked={adMod === m} className={`kb-wahl${adMod === m ? ' on' : ''}`} onClick={() => setAdMod(m)}>
                        <span>{m === 'adimla' ? t('Adımla') : m === 'kisaltilmis' ? t('Kısaltılmış') : t('Anonim')} <small>· <bdi dir="auto">{adOnizleme[m]}</bdi></small></span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            {modus.art === 'cevap' && <p className="kb-det-sub" dir="auto">“{modus.yorum || '—'}” · <bdi dir="auto">{modus.ad}</bdi></p>}
            {modus.art === 'sikayet' && (
              <div className="kb-det-radio">
                {NEDENLER.map(([v, l]) => (
                  <label key={v} className={neden === v ? 'on' : ''}>
                    <input type="radio" name="dg-neden" value={v} checked={neden === v} onChange={() => setNeden(v)} /><span>{t(l)}</span>
                  </label>
                ))}
              </div>
            )}
            <textarea dir="auto" className="kb-inp kb-ta" rows={3} maxLength={500} value={metin} onChange={(e) => setMetin(e.target.value)}
              placeholder={modus.art === 'yaz' ? t('Kısa yorum (isteğe bağlı) – iletişim, ürünün anlatılana uygunluğu, teslim…') : modus.art === 'cevap' ? t('Yanıtın (bir kez yazılabilir)…') : t('Ek açıklama (isteğe bağlı)…')} />
            <p className="kb-hs-not" style={{ margin: '6px 0 0' }}>
              {modus.art === 'sikayet' ? t('Şikayetler ekibimiz tarafından incelenir.') : t('Herkese açık görünür. Telefon, adres, IBAN gibi kişisel bilgiler yazmayın. Kap Beni yalnızca ilan platformudur, alışverişe taraf değildir.')}
              {modus.art === 'yaz' && <> {t('İki taraf da değerlendirdiğinde veya 14 gün sonra görünür; sonradan değiştirilemez. Hakaret ve kişisel veri içeren yorumlar şikayet üzerine kaldırılabilir.')}</>}
            </p>
            {hata && <p role="alert" className="kb-hs-hata" style={{ marginTop: 8 }}>{hata}</p>}
            <div className="kb-det-mbtn">
              <button type="button" className="kb-btn kb-btn-ghost" onClick={kapat}>{t('Vazgeç')}</button>
              <button type="button" className={`kb-btn kb-btn-red kb-ileri${bereit ? '' : ' eksik'}`} aria-disabled={!bereit || undefined} disabled={laeuft}
                onClick={(e) => (bereit ? gonder() : eksikAlanaGit((e.currentTarget.closest('.kb-sheet') as HTMLElement | null)?.querySelector('.kb-dg-yildiz, [role="radiogroup"], textarea') as HTMLElement | null))}>{laeuft ? t('Gönderiliyor…') : t('Gönder')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
