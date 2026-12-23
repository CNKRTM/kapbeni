// Fix 29 (Burak 20.12.2026): Frage „Ürününü sattın mı? / Ürünü aldın mı?“ auf der Detailseite (ein Tipp).
// Daten: GET /api/satildi-soru/ilan/:uuid, Antwort POST /api/satildi-soru/:id/cevap (lib/satildiSoru.js).
import { useCallback, useEffect, useRef, useState } from 'react'
import { ve } from '../../api'
import { t } from '../../lib/dil'
import { satildiSorAl, SATILDI_SOR } from '../../lib/satildiSoru'

interface Soru { id: number; rol: 'satici' | 'alici'; anlass: string; cevap: string | null; alici_bildirdi: boolean; vazgecti_olur?: boolean }

export default function SatildiSoruKutu({ ilanUuid, onDegisti, cokAdet = false }: { ilanUuid: string; onDegisti?: (durum: string, stok?: number) => void; cokAdet?: boolean }) {
  const [sorular, setSorular] = useState<Soru[]>([])
  const [mesgul, setMesgul] = useState(false)
  const [hata, setHata] = useState('')
  const [bitti, setBitti] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const sprung = useRef(false)

  const yukle = useCallback(() => {
    ve.get<{ sorular: Soru[] }>(`/satildi-soru/ilan/${encodeURIComponent(ilanUuid)}`)
      .then((d) => setSorular(Array.isArray(d?.sorular) ? d.sorular : []))
      .catch(() => setSorular([]))
  }, [ilanUuid])
  useEffect(() => { setBitti(''); setHata(''); sprung.current = satildiSorAl(ilanUuid); yukle() }, [ilanUuid, yukle])
  // Bildirim angetippt, während die Seite schon offen ist
  useEffect(() => {
    const f = (e: Event) => { if ((e as CustomEvent<string>).detail === ilanUuid) { satildiSorAl(ilanUuid); sprung.current = true; yukle() } }
    window.addEventListener(SATILDI_SOR, f)
    return () => window.removeEventListener(SATILDI_SOR, f)
  }, [ilanUuid, yukle])
  useEffect(() => {
    if (sprung.current && (sorular.length || bitti) && ref.current) {
      sprung.current = false
      ref.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [sorular, bitti])

  const cevap = async (s: Soru, c: 'evet' | 'hayir' | 'satista' | 'vazgecti') => {
    setMesgul(true); setHata('')
    try {
      const r = await ve.post<{ ok: boolean; durum: string; stok_adet?: number }>(`/satildi-soru/${s.id}/cevap`, { cevap: c })
      const d = r?.durum || ''
      setBitti(d === 'satildi' || d === 'zaten_satildi' ? t('İlanın Satıldı olarak işaretlendi.')
        : d === 'stok_dustu' ? t('1 adet satıldı olarak işaretlendi. Kalan {n} adet yayında.', { n: r.stok_adet ?? 0 })
        : d === 'satista' ? t('Teşekkürler! İlanın satışta kalmaya devam ediyor.')
        : d === 'vazgecti' ? t('Tamam. İlanın yayında kalıyor, bu alıcı seni bu ilan için değerlendiremez.')
        : d === 'alici_bildirdi' ? t('Teşekkürler! Satıcıya bildirdik.')
        : t('Teşekkürler!'))
      setSorular([])
      onDegisti?.(d, r?.stok_adet)
    } catch (e: any) {
      setHata(e?.message && e.message !== 'Unauthorized' ? e.message : t('İşlem yapılamadı. Lütfen tekrar deneyin.'))
    } finally { setMesgul(false) }
  }

  if (bitti) return <div ref={ref} className="kb-soru-kutu" role="status" data-testid="satildi-soru-bitti"><span className="bas"><i className="ti ti-circle-check" /> {bitti}</span></div>
  const s = sorular[0]
  if (!s) return null
  const satici = s.rol === 'satici'
  const aliciBekliyor = !satici && s.cevap === 'evet'
  return (
    <div ref={ref} className="kb-soru-kutu" data-testid="satildi-soru" role="region" aria-label={satici ? t('Ürününü sattın mı?') : t('Ürünü aldın mı?')}>
      <span className="bas">{satici ? t('Ürününü sattın mı?') : t('Ürünü aldın mı?')}</span>
      {satici && s.alici_bildirdi && (
        <span className="alt" data-testid="satildi-soru-alici">{t('Alıcı ürünü aldığını bildirdi. Sen cevap verene kadar ilanın yayında kalır.')}</span>
      )}
      {/* Fix 31 (Punkt 3): Folge von „Evet, sattım“ wie im Dashboard-Dialog */}
      {satici && !s.alici_bildirdi && <span className="alt" data-testid="satildi-soru-not">{cokAdet ? t('1 adet satıldı olarak işaretlenir, kalan adet yayında kalır.') : t('İlan "Satıldı" etiketiyle görünür kalır; artık kimse bu ilan için mesaj veya teklif gönderemez.')}</span>}
      {!satici && !aliciBekliyor && <span className="alt">{t('Ürünü satıcıdan aldıysan tek dokunuşla bildirebilirsin.')}</span>}
      {aliciBekliyor && <span className="alt">{t('Teşekkürler! Satıcıya bildirdik.')}</span>}
      {!aliciBekliyor && (
        <div className="kn">
          {satici ? (<>
            <button type="button" className="kb-btn kb-btn-red" disabled={mesgul} onClick={() => cevap(s, 'evet')} data-testid="satildi-evet">
              <i className="ti ti-circle-check" /> {t('Evet, sattım')}</button>
            <button type="button" className="kb-btn kb-btn-ghost" disabled={mesgul} onClick={() => cevap(s, 'satista')} data-testid="satildi-satista">
              <i className="ti ti-tag" /> {t('Hâlâ satışta')}</button>
            {s.vazgecti_olur && <button type="button" className="kb-btn kb-btn-ghost" disabled={mesgul} onClick={() => cevap(s, 'vazgecti')} data-testid="satildi-vazgecti">
              <i className="ti ti-user-x" /> {t('Alıcı vazgeçti')}</button>}
          </>) : (<>
            <button type="button" className="kb-btn kb-btn-red" disabled={mesgul} onClick={() => cevap(s, 'evet')} data-testid="aldim-evet">
              <i className="ti ti-circle-check" /> {t('Evet, aldım')}</button>
            <button type="button" className="kb-btn kb-btn-ghost" disabled={mesgul} onClick={() => cevap(s, 'hayir')} data-testid="aldim-hayir">
              {t('Hayır')}</button>
          </>)}
        </div>
      )}
      {hata && <span className="alt" role="alert" style={{ color: 'var(--red)' }}>{hata}</span>}
    </div>
  )
}
