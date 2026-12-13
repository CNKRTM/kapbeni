// ════════════════════════════════════════════════════════════════════════════
//  Fix 22 (13.12.2026, GO Burak): „İlanlarımı indir“ – Karte im Konto (Hesabım › İlanlarım und
//  Ayarlar › Hesap İşlemleri), Web und App, für Bireysel und Kurumsal, kostenlos, ohne Paket.
//  Ablauf: POST /api/ilan-disa-aktarim → Status alle 1,5 s abfragen → bei „hazir“ Datei holen
//  (Web: Link, App: Teilen-Dialog). Der Link gilt 15 Minuten, danach löscht der Server die Datei.
//  Texte: Schlüssel Türkisch, Übersetzungen in i18n/<dil>/fix22.ts.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { disaAktarimApi } from '../../api'
import { t, yerel } from '../../lib/dil'

type Zustand = 'bos' | 'hazirlaniyor' | 'hazir' | 'hata'

export default function IlanDisaAktar({ kompakt = false }: { kompakt?: boolean }) {
  const [zustand, setZustand] = useState<Zustand>('bos')
  const [hata, setHata] = useState('')
  const [link, setLink] = useState<{ url: string; bis: string; ilan: number; foto: number } | null>(null)
  const zeit = useRef<number | null>(null)
  const lebt = useRef(true)

  useEffect(() => () => { lebt.current = false; if (zeit.current) window.clearTimeout(zeit.current) }, [])

  const holen = async (url: string) => {
    try { await disaAktarimApi.indir(url) } catch (e: any) { setHata(e?.message || t('İndirme başlatılamadı.')) }
  }

  const abfragen = (id: number, url: string, versuch = 0) => {
    zeit.current = window.setTimeout(async () => {
      if (!lebt.current) return
      try {
        const d = await disaAktarimApi.durum(id)
        if (!lebt.current) return
        if (d.durum === 'hazirlaniyor') return abfragen(id, url, versuch + 1)
        if (d.durum === 'hazir') {
          setLink({ url, bis: d.son_gecerlilik || '', ilan: d.ilan_sayisi || 0, foto: d.foto_sayisi || 0 })
          setZustand('hazir')
          holen(url)
          return
        }
        setZustand('hata'); setHata(d.hata ? t(d.hata) : t('İndirme başlatılamadı.'))
      } catch (e: any) {
        if (versuch < 3) return abfragen(id, url, versuch + 1)
        setZustand('hata'); setHata(e?.message || t('İndirme başlatılamadı.'))
      }
    }, versuch === 0 ? 800 : 1500)
  }

  const starten = async () => {
    setHata(''); setLink(null); setZustand('hazirlaniyor')
    try {
      const d = await disaAktarimApi.baslat()
      if (!d.url) throw new Error(t('İndirme başlatılamadı.'))
      abfragen(d.id, d.url)
    } catch (e: any) {
      setZustand('hata')
      let m = e?.message || t('İndirme başlatılamadı.')
      const tekrar = e?.daten?.tekrar
      if (e?.status === 429 && tekrar) m += ' ' + t('Tekrar deneme: {saat}', { saat: new Date(tekrar).toLocaleString(yerel(), { dateStyle: 'short', timeStyle: 'short' }) })
      setHata(m)
    }
  }

  const saat = link?.bis ? new Date(link.bis).toLocaleTimeString(yerel(), { hour: '2-digit', minute: '2-digit' }) : ''

  return (
    <div className="kb-hs-kart" data-testid="ilan-disa-aktar" style={kompakt ? { boxShadow: 'none', padding: 0, background: 'transparent' } : undefined}>
      <h2><i className="ti ti-download" aria-hidden="true" /> {t('İlanlarımı indir')}</h2>
      <p style={{ fontSize: 13.5, color: 'var(--ink)', margin: '0 0 8px', lineHeight: 1.45 }}>
        {t('İlanlarınızı istediğiniz zaman ücretsiz indirebilir ve başka platformlarda kullanabilirsiniz.')}
      </p>
      <p className="kb-hs-not" style={{ marginBottom: 10 }}>
        {t('ZIP dosyası: ilanlar.json, Excel için ilanlar.csv ve her ilan için kendi fotoğraflarınız (1200 px Kap Beni filigranlı, 480 px filigransız). Mesajlar, teklifler ve değerlendirmeler dahil değildir. Günde en fazla 3 kez.')}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={starten} disabled={zustand === 'hazirlaniyor'}
          aria-busy={zustand === 'hazirlaniyor'} data-testid="ilan-disa-aktar-btn">
          <i className={`ti ${zustand === 'hazirlaniyor' ? 'ti-loader-2 kb-spin' : 'ti-file-zip'}`} aria-hidden="true" />{' '}
          {zustand === 'hazirlaniyor' ? t('Hazırlanıyor…') : t('İlanlarımı indir')}
        </button>
        {zustand === 'hazir' && link && (
          <button type="button" className="kb-btn kb-btn-red kb-btn-sm" onClick={() => holen(link.url)} data-testid="ilan-disa-aktar-indir">
            <i className="ti ti-download" aria-hidden="true" /> {t('Dosyayı indir')}
          </button>
        )}
      </div>
      {zustand === 'hazir' && link && (
        <p role="status" style={{ fontSize: 12.5, color: 'var(--ink2)', margin: '8px 0 0' }}>
          {t('{n} ilan, {f} fotoğraf.', { n: link.ilan, f: link.foto })}{' '}
          {saat && t('Bağlantı {saat} saatine kadar geçerlidir, sonra dosya silinir.', { saat })}
        </p>
      )}
      {hata && <p role="alert" style={{ fontSize: 12.5, color: 'var(--kb-red)', margin: '8px 0 0' }}>{hata}</p>}
    </div>
  )
}
