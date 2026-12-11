// ════════════════════════════════════════════════════════════════════════════
//  Satıcı-Profil (öffentlich) – UI A Stufe 4, Route #/satici/<id>.
//  Kopf: Name, Kurumsal-Kennzeichen, „T.C. kimlik doğrulandı“ NUR bei echter
//  Prüfung (API-Feld tc_dogrulandi = Status „dogrulandi“ aus dem T.C.-Modul D1, wie satici_tc_dogrulandi
//  in Stufe 2; Prüfziffer/OTP-Simulation zählen nicht). Danach İlanlar-Raster
//  und Değerlendirmeler. Keine erfundenen Werte.
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect } from 'react'
import { saticiApi, ilanZuListing, type Listing } from '../api'
import ProductCard from '../components/ProductCard'
import { UyelikChip } from '../components/UyeRozeti'
import GuvenRozeti, { kurumsalDogrulandi } from '../components/kb/GuvenRozeti'
import { PuanRoller, Yildizlar, puanText } from '../components/kb/Puan'
import PuanAcilir from '../components/kb/PuanAcilir'
import DegerlendirmeSheet, { type DgModus } from '../components/DegerlendirmeSheet'
import { useAuth } from '../context/AuthContext'
import { t, yerel } from '../lib/dil'

interface Props {
  sellerId: string
  onBack: () => void
  onSelectProduct: (l: Listing) => void
  onToggleFavorite?: (id: string, e: React.MouseEvent) => void
  /** Favoriten-Zustand aus App.tsx (Herz auf den Karten) */
  favIds?: Set<string>
}

const tarih = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(yerel(), { day: '2-digit', month: 'short', year: 'numeric' }) : '')

export default function SellerProfile({ sellerId, onBack, onSelectProduct, onToggleFavorite, favIds }: Props) {
  const [profil, setProfil] = useState<any>(null)
  const [ilanlar, setIlanlar] = useState<Listing[]>([])
  const [loading, setLoading] = useState(true)
  const [reiter, setReiter] = useState<'ilanlar' | 'degerlendirmeler'>('ilanlar')
  const [dgModus, setDgModus] = useState<DgModus | null>(null)
  const { user } = useAuth()

  useEffect(() => {
    setLoading(true)
    Promise.all([saticiApi.getProfil(sellerId), saticiApi.getIlanlar(sellerId)])
      .then(([p, d]: [any, any]) => {
        setProfil(p)
        // Fix 11 (N5): Mağaza-Karten tragen wie in Keşfet das Abzeichen „Kurumsal satıcı“ (Satıcı-Route liefert kein satici_tipi)
        const kur = p?.hesap_tipi === 'kurumsal'
        setIlanlar(((d && d.ilanlar) || []).map((l: any) => ({ ...ilanZuListing(l), sellerName: (kur && p?.firma_adi) || p?.ad || '', ...(kur ? { kurumsal: true } : {}) })))
      })
      .catch(() => setProfil(null))
      .finally(() => setLoading(false))
  }, [sellerId])

  if (loading) return <div className="kb-bos" style={{ marginBlock: 24 }}>{t('Yükleniyor…')}</div>
  if (!profil) return (
    <div className="kb-bos" style={{ marginBlock: 24, padding: 36 }}>
      <p>{t('Kullanıcı bulunamadı.')}</p>
      <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={onBack}>{t('Geri dön')}</button>
    </div>
  )

  const kurumsal = profil.hesap_tipi === 'kurumsal'
  const ad: string = kurumsal && profil.firma_adi ? profil.firma_adi : profil.ad || t('Üye')
  const yorumlar: any[] = Array.isArray(profil.son_degerlendirmeler) ? profil.son_degerlendirmeler : []
  const ort = Number(profil.degerlendirme_ortalama) || 0

  return (
    <div style={{ paddingBlock: '14px 32px' }}>
      {/* E-Fix #22: „Geri“ als Chip wie auf der Detailseite */}
      <div style={{ marginBottom: 10 }}>
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={onBack}><i className="ti ti-chevron-left" /> {t('Geri')}</button>
      </div>

      <div className="kb-hs-kart">
        <div className="kb-sp-kopf">
          <span className="kb-hs-av lg">{profil.avatar_url ? <img src={profil.avatar_url} alt="" /> : (ad[0] || '?').toUpperCase()}</span>
          <div>
            {/* Fix 9 (G10): Namen als eigene Richtungseinheit (bdi), Künye-Werte dir="auto" */}
            <h1><bdi>{ad}</bdi></h1>
            {kurumsal && profil.firma_adi && profil.ad && profil.ad !== profil.firma_adi && <div style={{ fontSize: 13, color: 'var(--ink2)' }}><bdi>{profil.ad}</bdi></div>}
            <div className="tags">
              {/* Fix 16: geprüfter Geschäftskunde → nur der grüne Block */}
              {kurumsal && !kurumsalDogrulandi(kurumsal, profil.kayitli_satici === true, profil.tc_dogrulandi === true ? 'dogrulandi' : profil.tc_durumu) && <span className="kb-hs-tag"><i className="ti ti-building-store" /> {t('Kurumsal')}</span>}
              <GuvenRozeti kurumsal={!!kurumsal} kayitliSatici={profil.kayitli_satici === true} kayitTarihi={profil.kayit_tarihi}
                tcDurumu={profil.tc_dogrulandi === true ? 'dogrulandi' : profil.tc_durumu} />
              {profil.kayit_tarihi && <UyelikChip tarih={profil.kayit_tarihi} />}
            </div>
          </div>
        </div>
        <div className="kb-sp-zahlen">
          <span><b>{profil.ilan_sayisi ?? ilanlar.length}</b> {t('ilan')}</span>
          {profil.degerlendirme_sayisi > 0 && <span><i className="ti ti-star-filled" style={{ color: 'var(--gold)' }} /> <b>{puanText(ort)}</b> / 5 · {t('{n} değerlendirme (satıcı)', { n: profil.degerlendirme_sayisi })}</span>}
          {profil.sehir && <span><i className="ti ti-map-pin" /> {profil.sehir}</span>}
        </div>
        {/* G1: getrennt nach Rolle */}
        {/* Paket B (P4): je Rolle aufklappbar (Verteilung, Teilnoten, Kommentare) */}
        {(profil.puan?.satici?.say || 0) + (profil.puan?.alici?.say || 0) > 0 ? (
          <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
            {(profil.puan?.satici?.say || 0) > 0 && <PuanAcilir kullaniciId={sellerId} rol="satici" ort={profil.puan.satici.ort} say={profil.puan.satici.say} onSikayet={user ? (id) => setDgModus({ art: 'sikayet', id }) : undefined} />}
            {(profil.puan?.alici?.say || 0) > 0 && <PuanAcilir kullaniciId={sellerId} rol="alici" ort={profil.puan.alici.ort} say={profil.puan.alici.say} onSikayet={user ? (id) => setDgModus({ art: 'sikayet', id }) : undefined} />}
          </div>
        ) : <div className="kb-dg-ozet" style={{ marginTop: 10 }}><PuanRoller puan={profil.puan} /></div>}
        {profil.hakkinda && <p style={{ fontSize: 14, color: 'var(--ink2)', margin: '12px 0 0', overflowWrap: 'anywhere' }}>{profil.hakkinda}</p>}
      </div>

      {/* G2: Künye „Satıcı bilgileri“ (nur Kurumsal, Angaben des Satıcı; Kap Beni prüft nur das Format) */}
      {kurumsal && profil.kunye?.satirlar?.length > 0 && (
        <div className="kb-hs-kart" style={{ marginTop: 12 }}>
          <h2 style={{ fontSize: 15, fontWeight: 800, margin: '0 0 10px' }}><i className="ti ti-building-store" /> {t('Satıcı bilgileri')}</h2>
          <dl className="kb-kunye">
            {profil.kunye.satirlar.map((r: { etiket: string; deger: string }) => (
              <div key={r.etiket} style={{ display: 'contents' }}><dt>{r.etiket}</dt><dd dir="auto">{r.deger}</dd></div>
            ))}
          </dl>
          <p className="kb-hs-not" style={{ marginTop: 10 }}>
            {profil.kunye.kayitli_satici
              ? t('Bu bilgiler satıcı tarafından girilmiştir ve biçim olarak kontrol edilmiştir. Kap Beni yalnızca ilan platformudur, satışa taraf değildir.')
              : t('Satıcı zorunlu ticari bilgilerinin bir kısmını henüz girmedi. Kap Beni yalnızca ilan platformudur, satışa taraf değildir.')}
          </p>
        </div>
      )}

      <div className="kb-hscroll" style={{ marginBlock: '14px 6px' }}>
        <button className={`kb-chip kb-chip-sm${reiter === 'ilanlar' ? ' on' : ''}`} onClick={() => setReiter('ilanlar')}>{t('İlanlar ({n})', { n: ilanlar.length })}</button>
        <button className={`kb-chip kb-chip-sm${reiter === 'degerlendirmeler' ? ' on' : ''}`} onClick={() => setReiter('degerlendirmeler')}>{t('Değerlendirmeler ({n})', { n: (profil.puan?.satici?.say || 0) + (profil.puan?.alici?.say || 0) })}</button>
      </div>

      {reiter === 'ilanlar' ? (
        ilanlar.length === 0 ? <div className="kb-bos">{t('Bu satıcının yayında ilanı yok.')}</div> : (
          <div className="kb-grid">
            {ilanlar.map((l) => (
              <ProductCard key={l.id} listing={{ ...l, isFavorite: !!favIds?.has(l.id) }} isGridView
                onSelect={() => onSelectProduct(l)} onToggleFavorite={onToggleFavorite || (() => {})} favGizle={!onToggleFavorite} />
            ))}
          </div>
        )
      ) : (
        yorumlar.length === 0 ? <div className="kb-bos">{t('Henüz değerlendirme yok.')}</div> : (
          <div className="kb-hs-kart">
            {yorumlar.map((d, i) => (
              <div key={i} className="kb-hs-row" style={{ alignItems: 'flex-start' }}>
                <span className="ic"><i className="ti ti-user" /></span>
                <div className="tx">
                  <b>{d.yorum_sahibi_ad || t('Üye')} <span className="kb-hs-tag" style={{ marginLeft: 4 }}>{d.rol === 'alici' ? t('alıcı olarak') : t('satıcı olarak')}</span></b>
                  <small><Yildizlar puan={Number(d.puan) || 0} /> {tarih(d.created_at)}</small>
                  {d.yorum && <p dir="auto">{d.yorum}</p>}
                  {d.cevap && <p className="kb-dg-cevap" dir="auto"><i className="ti ti-corner-down-right" /> {d.cevap}</p>}
                </div>
                {user && <button className="kb-lnk" style={{ fontSize: 12, alignSelf: 'flex-start' }} onClick={() => setDgModus({ art: 'sikayet', id: d.id })}>{t('Şikayet et')}</button>}
              </div>
            ))}
            {(profil.puan?.satici?.say || 0) + (profil.puan?.alici?.say || 0) > yorumlar.length && <p className="kb-hs-not" style={{ marginTop: 8 }}>{t('Son {n} değerlendirme gösteriliyor.', { n: yorumlar.length })}</p>}
          </div>
        )
      )}
      <DegerlendirmeSheet modus={dgModus} onKapat={() => setDgModus(null)} onTamam={() => {}} />
    </div>
  )
}
