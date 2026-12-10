// ════════════════════════════════════════════════════════════════════════════
//  „İşletme bilgilerini tamamla“ (v1.60, Burak 03.12.2026) — nur Kurumsal-Konten.
//
//  Öffnet sich nach dem Login eines Kurumsal-Kontos, solange etwas fehlt (je Browser-Sitzung
//  einmal, „Daha sonra“ schiebt auf), und jederzeit aus Hesabım. Inhalt:
//   1. Adres: İl/İlçe nur aus der Liste, Straße + Kapı no komplett, MERSİS no.
//   2. Belgeler: İmza sirküleri, Ticaret Sicil Gazetesi (PDF/Foto, Kamera oder Datei).
//   3. Logo / Profil görseli mit Zuschnitt (GorselKirp: verschieben, zoomen).
//  API: GET /isletme, PUT /isletme/adres, POST /isletme/belge/:tur, DELETE /isletme/belge/:id,
//  POST /users/avatar. Kap Beni prüft die Belgen nicht und zeigt sie nicht öffentlich.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { ve, profileApi } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useGeriKapat } from '../../lib/geriTusu'
import { useIller, useIlceler, tuerkischGleich } from '../../data/iller'
import { KbMehrHinweis } from './KbScrollHint'
import GorselKirp from './GorselKirp'
import { bildVerkleinern } from '../../lib/bildVerkleinern'
import { t } from '../../lib/dil'
import { IST_APP } from '../../lib/app'
import { kimlikAppBaslat } from '../../lib/kimlikAkis'

interface Belge { id: number; tur: string; etiket: string; dosya_adi: string | null; durum: string; red_sebebi: string | null; created_at: string }
interface Daten {
  isletme_turu: string | null; firma_adi: string | null; il: string; ilce: string; sokak: string; mersis_no: string
  avatar_url: string | null; belgeler: Belge[]; eksik: string[]; belge_turleri: Record<string, string>; max_mb: number
  // Fix 11 (N1/N3)
  ticaret_sicil_no?: string; oda_adi?: string; kimlik_tamam?: boolean
}
const DURUM: Record<string, string> = { bekliyor: 'Yüklendi', onayli: 'Dosyalandı', reddedildi: 'Yenisi gerekli' }

/** Merkt „Daha sonra“ bis zum nächsten Login (sessionStorage je Konto). */
export const isletmeErteleKey = (id: number | string) => `kb_isletme_ertele_${id}`

export default function IsletmeTamamla({ acik, onKapat, onKimlik }: { acik: boolean; onKapat: () => void; onKimlik?: () => void }) {
  const kapat = useGeriKapat(acik, onKapat, { escape: true })
  const { user, refreshUser } = useAuth()
  const bodyRef = useRef<HTMLDivElement>(null)
  const [d, setD] = useState<Daten | null>(null)
  const [hata, setHata] = useState('')
  const [bilgi, setBilgi] = useState('')
  const [il, setIl] = useState('')
  const [ilce, setIlce] = useState('')
  const [sokak, setSokak] = useState('')
  const [mersis, setMersis] = useState('')
  const [sicil, setSicil] = useState('')
  const [oda, setOda] = useState('')
  const [kimlikLaeuft, setKimlikLaeuft] = useState(false)
  const [bad, setBad] = useState('')
  const [speichert, setSpeichert] = useState(false)
  const [laedt, setLaedt] = useState<string | null>(null)   // Belge-Typ, der gerade hochlädt
  const [logoOffen, setLogoOffen] = useState(false)
  const iller = useIller()
  const ilceler = useIlceler(il)

  const laden = () => ve.get<Daten>('/isletme').then((x) => {
    setD(x); setIl(x.il); setIlce(x.ilce); setSokak(x.sokak); setMersis(x.mersis_no)
    setSicil(x.ticaret_sicil_no || ''); setOda(x.oda_adi || '')
  }).catch((e) => setHata(e.message || t('Bilgiler yüklenemedi.')))
  useEffect(() => { if (acik) { setHata(''); setBilgi(''); laden() } }, [acik])
  if (!acik) return null

  const sirket = d?.isletme_turu === 'sirket'
  const esnaf = d?.isletme_turu === 'esnaf'
  // Fix 11 (N1): Belge- und Logo-Upload sind ohne geprüfte Kimlik serverseitig gesperrt (Kimlik-Pflicht 26-K).
  // Statt eines stummen 403 zeigt das Fenster das vorab und führt zur Kimlik-Prüfung.
  const kimlikOk = d?.kimlik_tamam !== false
  const kimlikDogrula = async () => {
    if (IST_APP) {
      setKimlikLaeuft(true)
      try { await kimlikAppBaslat() } catch { /* Abbruch im nativen Ablauf: still */ }
      finally { setKimlikLaeuft(false); await laden(); refreshUser().catch(() => {}) }
      return
    }
    if (user?.id) sessionStorage.setItem(isletmeErteleKey(user.id), '1')
    kapat()
    onKimlik?.()
  }
  const adresKaydet = async () => {
    setHata(''); setBilgi(''); setBad('')
    if (!iller.some((x) => tuerkischGleich(x.ad, il))) { setBad('il'); setHata(t('İli listeden seçin.')); return }
    if (!ilceler.some((x) => tuerkischGleich(x, ilce))) { setBad('ilce'); setHata(t('İlçeyi listeden seçin.')); return }
    const s = sokak.replace(/\s+/g, ' ').trim()
    if (s.length < 8 || s.split(' ').length < 2 || !/\d/.test(s)) { setBad('sokak'); setHata(t('Mahalle, cadde/sokak ve kapı numarasını eksiksiz girin.')); return }
    if (mersis && mersis.length !== 16) { setBad('mersis_no'); setHata(t('MERSİS No 16 haneli olmalıdır.')); return }
    if (!sicil.trim()) { setBad('sicil'); setHata(esnaf ? t('Esnaf sicil numarasını gir.') : t('Ticaret sicil numarasını gir.')); return }
    if (esnaf && !oda.trim()) { setBad('oda'); setHata(t('Kayıtlı olduğun odayı gir.')); return }
    setSpeichert(true)
    try {
      await ve.put('/isletme/adres', { il, ilce, sokak: s, mersis_no: mersis, ticaret_sicil_no: sicil.trim(), oda_adi: oda.trim() })
      setBilgi(t('Adres kaydedildi.')); await laden(); refreshUser().catch(() => {})
    } catch (e: any) { setHata(e.message || t('Adres kaydedilemedi.')) }
    finally { setSpeichert(false) }
  }
  const belgeYukle = async (tur: string, f: File | undefined) => {
    if (!f || !d) return
    setHata(''); setBilgi('')
    // v1.64: Fotos von Belgen vorher verkleinern (lesbar bleiben: 2400 px wie auf dem Server)
    if (f.type.startsWith('image/')) f = await bildVerkleinern(f, { kante: 2400, qualitaet: 0.88 })
    if (f.size > d.max_mb * 1024 * 1024) { setHata(t('Dosya en fazla {n} MB olabilir.', { n: d.max_mb })); return }
    const form = new FormData(); form.append('dosya', f, f.name)
    setLaedt(tur)
    try { await ve.postForm(`/isletme/belge/${tur}`, form); setBilgi(t('{belge} yüklendi.', { belge: d.belge_turleri[tur] })); await laden() }
    catch (e: any) { setHata(e.message || t('Belge yüklenemedi.')) }
    finally { setLaedt(null) }
  }
  const belgeSil = async (b: Belge) => {
    setHata('')
    try { await ve.del(`/isletme/belge/${b.id}`); await laden() } catch (e: any) { setHata(e.message || t('Belge silinemedi.')) }
  }
  const logoKaydet = async (blob: Blob) => {
    await profileApi.uploadAvatar(blob)
    setLogoOffen(false); setBilgi(t('Logo kaydedildi.')); await laden(); await refreshUser().catch(() => {})
  }
  const spaeter = () => { if (user?.id) sessionStorage.setItem(isletmeErteleKey(user.id), '1'); kapat() }
  const fertig = d && d.eksik.length === 0

  return (
    <div className="kb-ov" role="dialog" aria-modal="true" aria-label={t('İşletme bilgilerini tamamla')} onClick={spaeter}>
      <div className="kb-sheet kb-isl" ref={bodyRef} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={spaeter}><i className="ti ti-x" /></button>
        <h2 className="kb-au-t">{t('İşletme bilgilerini tamamla')}</h2>
        <p className="kb-au-sub">{d?.firma_adi ? <b><bdi dir="auto">{d.firma_adi}</bdi></b> : t('Kurumsal hesabın')} {t('için eksik bilgileri şimdi veya daha sonra Hesabım’dan ekleyebilirsin.')}</p>
        {d && (
          <div className="kb-isl-ilerleme" aria-label={t('Durum')}>
            {fertig ? <span className="ok"><i className="ti ti-circle-check" /> {t('Tüm bilgiler tamam')}</span>
              : <span><i className="ti ti-list-check" /> {t('{n} eksik bilgi', { n: d.eksik.length })}</span>}
          </div>
        )}
        {hata && <div className="kb-au-hata" role="alert">{hata}</div>}
        {bilgi && <div className="kb-au-bilgi" role="status">{bilgi}</div>}
        {!d && !hata && <p className="kb-f-hint">{t('Yükleniyor…')}</p>}

        {d && (
          <>
            {/* Fix 11 (N1): Kimlik zuerst – ohne sie kein Belge-/Logo-Upload */}
            {!kimlikOk && (
              <section className="kb-isl-blk" data-testid="isletme-kimlik">
                <h3><i className="ti ti-id" style={{ color: 'var(--kb-red)' }} /> {t('Önce kimliğini doğrula')} <span className="eks">{t('eksik')}</span></h3>
                <p className="kb-f-hint" style={{ marginTop: -4 }}>{t('Belge ve logo yüklemek için yetkili kişinin kimlik doğrulaması gereklidir. Adres ve sicil bilgilerini şimdiden kaydedebilirsin.')}</p>
                {!IST_APP && <p className="kb-f-hint">{t('Kimlik doğrulama Kap Beni uygulamasında yapılır.')}</p>}
                <button type="button" className="kb-btn kb-btn-red" disabled={kimlikLaeuft} onClick={kimlikDogrula} data-testid="isletme-kimlik-dogrula">
                  <i className="ti ti-id" /> {t('Kimliğini doğrula')}
                </button>
              </section>
            )}
            {/* 1. Adres */}
            <section className="kb-isl-blk">
              <h3><span className="nr">1</span> {t('İşletme adresi')} {d.eksik.some((e) => e === 'il_ilce' || e === 'adres') && <span className="eks">{t('eksik')}</span>}</h3>
              <div className="kb-row2">
                <div className={`kb-f${bad === 'il' ? ' bad' : ''}`}>
                  <label htmlFor="isl_il">{t('İl')}<span className="req">*</span></label>
                  <div className="kb-in">
                    <select id="isl_il" value={iller.some((x) => x.ad === il) ? il : ''} onChange={(e) => { setIl(e.target.value); setIlce(''); setBad('') }}>
                      <option value="">{t('İl seç')}</option>
                      {iller.map((x) => <option key={x.kod} value={x.ad}>{x.ad}</option>)}
                    </select>
                  </div>
                </div>
                <div className={`kb-f${bad === 'ilce' ? ' bad' : ''}`}>
                  <label htmlFor="isl_ilce">{t('İlçe')}<span className="req">*</span></label>
                  <div className="kb-in">
                    <select id="isl_ilce" value={ilceler.includes(ilce) ? ilce : ''} disabled={!il} onChange={(e) => { setIlce(e.target.value); setBad('') }}>
                      <option value="">{il ? t('İlçe seç') : t('Önce il seç')}</option>
                      {ilceler.map((x) => <option key={x} value={x}>{x}</option>)}
                    </select>
                  </div>
                </div>
              </div>
              <div className={`kb-f${bad === 'sokak' ? ' bad' : ''}`}>
                <label htmlFor="isl_sokak">{t('Mahalle, cadde/sokak, bina ve kapı no')}<span className="req">*</span></label>
                <div className="kb-in">
                  <input id="isl_sokak" value={sokak} maxLength={500} autoComplete="street-address" placeholder={t('ör. Caferağa Mah. Moda Cad. No: 12 D: 3')}
                    onChange={(e) => { setSokak(e.target.value); setBad('') }} />
                </div>
                <div className="kb-f-hint">{t('Açık adres olarak kaydedilir: “{adres}, {ilce} / {il}”', { adres: sokak.trim() || '…', ilce: ilce || t('ilçe'), il: il || t('il') })}</div>
              </div>
              {/* Fix 11 (N3): Sicil (Pflicht für „Kayıtlı satıcı“), Oda bei Esnaf */}
              <div className="kb-row2">
                <div className={`kb-f${bad === 'sicil' ? ' bad' : ''}`}>
                  <label htmlFor="isl_sicil">{esnaf ? t('Esnaf sicil no') : t('Ticaret sicil no')}<span className="req">*</span></label>
                  <div className="kb-in">
                    <input id="isl_sicil" value={sicil} maxLength={40} placeholder={t('Sicil numaranız')} onChange={(e) => { setSicil(e.target.value); setBad('') }} />
                  </div>
                </div>
                <div className={`kb-f${bad === 'oda' ? ' bad' : ''}`}>
                  <label htmlFor="isl_oda">{t('Kayıtlı olduğu oda')}{esnaf ? <span className="req">*</span> : <span className="opt">{t('varsa')}</span>}</label>
                  <div className="kb-in">
                    <input id="isl_oda" value={oda} maxLength={160} placeholder={esnaf ? t('ör. Elektrikçiler Odası') : t('ör. İstanbul Ticaret Odası')} onChange={(e) => { setOda(e.target.value); setBad('') }} />
                  </div>
                </div>
              </div>
              <div className={`kb-f${bad === 'mersis_no' ? ' bad' : ''}`}>
                {/* Fix 11 (N3): MERSİS ist weder bei der Kayıt noch auf dem Server Pflicht, daher nie Sternchen */}
                <label htmlFor="isl_mersis">MERSİS no <span className="opt">{t('varsa')}</span></label>
                <div className="kb-in">
                  <input id="isl_mersis" value={mersis} inputMode="numeric" maxLength={16} placeholder={t('16 hane')}
                    onChange={(e) => { setMersis(e.target.value.replace(/\D/g, '')); setBad('') }} />
                </div>
                {mersis && mersis.length !== 16 && <div className="kb-f-hint">{t('{n}/16 hane', { n: mersis.length })}</div>}
              </div>
              <button type="button" className="kb-btn kb-btn-red" disabled={speichert} onClick={adresKaydet}>{speichert ? t('Kaydediliyor…') : t('Bilgileri kaydet')}</button>
            </section>

            {/* 2. Belgeler */}
            <section className="kb-isl-blk">
              <h3><span className="nr">2</span> {t('Belgeler')} {d.eksik.some((e) => e in d.belge_turleri) && <span className="eks">{t('eksik')}</span>}</h3>
              <p className="kb-f-hint" style={{ marginTop: -4 }}>{t('PDF veya fotoğraf, en fazla {n} MB. Belgeler profilinde gösterilmez; yalnızca Kap Beni kayıtlarında saklanır.', { n: d.max_mb })}</p>
              {!kimlikOk && <p className="kb-f-hint"><i className="ti ti-lock" /> {t('Kimlik doğrulamasından sonra yükleyebilirsin.')}</p>}
              {Object.entries(d.belge_turleri).map(([tur, etiket]) => {
                const b = d.belgeler.find((x) => x.tur === tur)
                return (
                  <div key={tur} className="kb-isl-belge">
                    <div className="kopf">
                      <i className={`ti ${b && b.durum !== 'reddedildi' ? 'ti-file-check' : 'ti-file-upload'}`} />
                      <div>
                        <b>{etiket}{sirket && <span className="req">*</span>}</b>
                        {b ? <small>{b.dosya_adi || t('Dosya')} · {DURUM[b.durum] ? t(DURUM[b.durum]) : b.durum}{b.red_sebebi ? ` · ${b.red_sebebi}` : ''}</small>
                          : <small>{t('Henüz yüklenmedi')}</small>}
                      </div>
                    </div>
                    <div className="akt">
                      <label className="kb-btn kb-btn-ghost kb-btn-sm" aria-disabled={!kimlikOk} style={!kimlikOk ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}>
                        <i className="ti ti-camera" /> {t('Çek')}
                        <input type="file" accept="image/*" capture="environment" hidden disabled={!!laedt || !kimlikOk} onChange={(e) => { belgeYukle(tur, e.target.files?.[0]); e.target.value = '' }} />
                      </label>
                      <label className="kb-btn kb-btn-ghost kb-btn-sm" aria-disabled={!kimlikOk} style={!kimlikOk ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}>
                        <i className="ti ti-upload" /> {laedt === tur ? t('Yükleniyor…') : b ? t('Değiştir') : t('Dosya seç')}
                        <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden disabled={!!laedt || !kimlikOk} onChange={(e) => { belgeYukle(tur, e.target.files?.[0]); e.target.value = '' }} />
                      </label>
                      {b && b.durum === 'bekliyor' && <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" aria-label={t('{belge} sil', { belge: etiket })} onClick={() => belgeSil(b)}><i className="ti ti-trash" /></button>}
                    </div>
                  </div>
                )
              })}
            </section>

            {/* 3. Logo */}
            <section className="kb-isl-blk">
              <h3><span className="nr">3</span> {t('Logo / profil görseli')} {d.eksik.includes('logo') && <span className="eks">{t('eksik')}</span>}</h3>
              {logoOffen ? (
                <GorselKirp onKaydet={logoKaydet} onVazgec={() => setLogoOffen(false)} />
              ) : (
                <div className="kb-isl-logo">
                  <span className="kb-avatar lg">{d.avatar_url ? <img src={d.avatar_url} alt="" /> : <i className="ti ti-building-store" />}</span>
                  <button type="button" className="kb-btn kb-btn-ghost" disabled={!kimlikOk} title={!kimlikOk ? t('Kimlik doğrulamasından sonra yükleyebilirsin.') : undefined} onClick={() => setLogoOffen(true)}>
                    <i className="ti ti-photo-edit" /> {d.avatar_url ? t('Görseli değiştir') : t('Görsel ekle')}
                  </button>
                </div>
              )}
            </section>

            <div className="kb-isl-fuss">
              <button type="button" className="kb-btn kb-btn-ghost" onClick={spaeter}>{fertig ? t('Kapat') : t('Daha sonra')}</button>
            </div>
          </>
        )}
        <KbMehrHinweis ziel={bodyRef} abh={[!!d, logoOffen]} />
      </div>
    </div>
  )
}
