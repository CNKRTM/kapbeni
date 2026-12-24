// ════════════════════════════════════════════════════════════════════════════
//  Kasse „Süper İlan“ (Sitzung 21, 07.12.2026) – Handy zuerst, Schrittleiste.
//  Bireysel: İlan · Süre · Ödeme → POST /api/super/siparis → iyzico (wie der Paketkauf in
//  PackagesModal: gleiche Rechnungsfelder, gleiche Haken, Weiterleitung auf odeme_url,
//  Ergebnis über #/odeme/sonuc → OdemeSonucModal).
//  Kurumsal: Paket · Ödeme → POST /api/super/kurumsal-siparis.
//  Kontingent (Kurumsal mit Abo): „Süper hakkı kullan“ – ein Tipp + Bestätigung, ohne Kasse.
//  Start aus einer İlan heraus überspringt den Schritt İlan. Beträge setzt immer der Server.
//  Sitzung 24: Modus 'sepet' (Sammelkasse aus İlanlarım): mehrere İlanlar, eine Bestellung, eine
//  iyzico-Zahlung (POST /api/super/sepet-siparis). Preise netto + 20 % KDV: Übersicht mit Ara toplam,
//  Kupon indirimi, KDV %20, Toplam.
//  Fix 12 (10.12.2026): Preise brutto (KDV dahil) aus der API; Startaktion → Normalpreis sichtbar, Toplam 0 TL,
//  Knopf „Ücretsiz etkinleştir“, kein Gateway, keine Rechnungsfelder, kein Kupon (Server: kampanyaBaslat).
//  Kupon (08.12.2026): Feld KuponAlani im Schritt Ödeme (alle Modi). Prüfung = Server-Vorschau mit kupon_kodu
//  (onizleme bzw. sepet-onizleme); Rabatt netto als Belegrabatt, Zeile „Kupon indirimi (KOD) −x“ vor der KDV.
//  Bestellung schickt kupon_kodu mit, der Server rechnet neu; ungültig → Meldung, Kupon wird entfernt.
//  Fix 13 (10.12.2026): In der App öffnet die Kasse nur für Vorgänge ohne Geldfluss (superKasseAc ucretsiz):
//  Kontingent einlösen und Startaktion 0 TL. Kein Kaufknopf, kein Kupon, keine Zahlungsart; ohne Kampagne endet
//  der Weg mit einem neutralen Hinweis. Preisliste frisch (useSuperFiyatlar), Betrag immer aus der Servervorschau.
//  0-TL-Kasse: Schritt heißt „Onay“ statt „Ödeme“, die Schrittleiste mit nur einem Schritt entfällt.
//  Fix 14 (10.12.2026, Burak): In der Aktion Preise ausgegraut („Ücretsiz“ groß, Normalpreis klein als
//  „Kampanya sonrası …“), Hinweis „Yeni kullanıcılar için ücretsiz“ mit Enddatum; Übersicht ohne Minus-Zeile.
// ════════════════════════════════════════════════════════════════════════════
import { createPortal } from 'react-dom'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { odemeApi } from '../api'
import { IST_APP } from '../lib/app'
import { useGeriKapat } from '../lib/geriTusu'
import { t, aktifDil, yerel } from '../lib/dil'
import CaymaOnay from './CaymaOnay'   // Fix 24
import IlIlceAlanlari from './IlIlceAlanlari'
import KuponAlani from './KuponAlani'
import { kuponHataMetni } from '../lib/kupon'
import FaturaTcknAlani, { tcknNoetig } from './FaturaTcknAlani'
import SuperVorteile from './kb/SuperVorteile'
import KampanyaHinweis from './kb/KampanyaHinweis'
import { useIller, tuerkischGleich } from '../data/iller'
import {
  useSuperFiyatlar, superBenim, superApi, kalanGun, para, tarihKisa, ilanFaktor, faktorVasitaEmlak,
  bruttoMitFaktor, fiyatGizli, KDV_ORANI,
  SUPER_DEGISTI, type SuperAcDetay, type SuperBenim, type SuperIlan, type SepetOzet,
} from '../lib/super'

const ALAN_AD: Record<string, string> = { unvan: 'Unvan', vkn: 'Vergi no', vergi_dairesi: 'Vergi dairesi', ad_soyad: 'Ad soyad', adres: 'Adres', il: 'İl', tckn: 'T.C. kimlik no / YKN' }
type Adim = 'ilan' | 'hak' | 'sure' | 'paket' | 'odeme' | 'tamam'

/** Gleiche İlan? ilan_id (Zahl oder UUID) bzw. uuid */
const gleich = (i: SuperIlan, id: string | number | undefined) =>
  id != null && (String(i.ilan_id) === String(id) || (!!i.uuid && i.uuid === String(id)))
/** Kennung für Links/Anfragen: UUID bevorzugt */
const kennung = (i: SuperIlan) => i.uuid || i.ilan_id

/** Anzeigen ohne Paket; in der Startphase ehrlich sagen, dass die Anzeigenzahl des Pakets noch keine Rolle spielt */
function FirmaUcretsiz({ f, aktion }: { f?: { sinir: number; baslangic_donemi: boolean }; aktion?: { ilan: number } | null }) {
  if (!f) return null
  if (aktion && aktion.ilan > f.sinir) return <p className="kb-hs-not" data-testid="firma-ucretsiz">{t('Kurumsal hesaplar 3 ay boyunca aynı anda {n} ilanı ücretsiz yayınlayabilir. Paketin ilan sayısı bu dönem bitince önem kazanır.', { n: aktion.ilan.toLocaleString(yerel()) })}</p>
  const n = f.sinir.toLocaleString(yerel())
  return <p className="kb-hs-not" data-testid="firma-ucretsiz">{f.baslangic_donemi
    ? t('Başlangıç döneminde her kurumsal hesap aynı anda {n} ilanı ücretsiz yayınlayabilir. Paketin ilan sayısı bu dönem bitince önem kazanır.', { n })
    : t('Paketsiz aynı anda {n} ilan ücretsiz.', { n })}</p>
}

export default function SuperKasse({ detay, onClose, onGiris }: { detay: SuperAcDetay; onClose: () => void; onGiris: () => void }) {
  const { isLoggedIn, user } = useAuth()
  const kurumsalMod = detay.mod === 'kurumsal'
  const sepetMod = detay.mod === 'sepet' && Array.isArray(detay.sepet) && detay.sepet.length > 0
  const zu = useGeriKapat(true, onClose, { escape: true })

  // Fix 13: frisch beim Öffnen, neu nach App-Resume (Kampagne an/aus ohne Neustart)
  const { fiyat, hata: fiyatHata } = useSuperFiyatlar()
  const [benim, setBenim] = useState<SuperBenim | null>(null)
  const [adim, setAdim] = useState<Adim>(sepetMod ? 'odeme' : kurumsalMod ? 'paket' : 'ilan')
  // Sammelkasse: Zeilen + Kopf vom Server (POST /super/sepet-onizleme)
  const [sepet, setSepet] = useState<SepetOzet | null>(null)
  const [ilan, setIlan] = useState<SuperIlan | null>(null)
  const [kod, setKod] = useState<string | undefined>(detay.kod)
  const [odemeAktif, setOdemeAktif] = useState<boolean | null>(null)
  const [hesapTipi, setHesapTipi] = useState<'bireysel' | 'kurumsal' | null>((user as any)?.hesap_tipi || null)
  const [fatura, setFatura] = useState<any>({})
  const [faturaGeladen, setFaturaGeladen] = useState(false)
  const iller = useIller()
  const [onayMs, setOnayMs] = useState(false)
  const [onayOb, setOnayOb] = useState(false)
  const [onayCy, setOnayCy] = useState(false)   // Fix 24: Pflicht-Haken Cayma (nur bei Kauf mit Betrag)
  const [hata, setHata] = useState<string | null>(null)
  const [hataAlan, setHataAlan] = useState<string[]>([])
  // K4: TCKN-Grenze aus /odeme/config, Eingabe nur im State (wird nicht gespeichert)
  const [tcknGrenze, setTcknGrenze] = useState<number | null>(null)
  const [tckn, setTckn] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [sonucBitis, setSonucBitis] = useState<string | null>(null)
  // Fix 12: Ergebnis einer Bestellung der Startaktion (0 TL, ohne Zahlung)
  const [kampanyaSonuc, setKampanyaSonuc] = useState<{ siparis_no: string } | null>(null)
  // Server-Vorschau (GET /super/onizleme): Faktor der gewählten İlan und der endgültige Betrag
  const [ozet, setOzet] = useState<any>(null)
  const [ozetHata, setOzetHata] = useState<string | null>(null)
  // Kupon: angewandter Code (null = keiner); Beträge kommen aus sepet/ozet
  const [kuponKod, setKuponKod] = useState<string | null>(null)
  const [kuponHinweis, setKuponHinweis] = useState<string | null>(null)

  useEffect(() => {
    if (!isLoggedIn) return
    superBenim().then((b) => {
      setBenim(b)
      // Start aus einer İlan heraus: Schritt İlan überspringen
      if (!kurumsalMod && !sepetMod && detay.ilanId != null) {
        const i = b.ilanlar.find((x) => gleich(x, detay.ilanId))
        if (i) { setIlan(i); setAdim(b.kontingent && b.kontingent.birim_kalan > 0 ? 'hak' : 'sure') }
      }
    }).catch(() => setBenim({ ilanlar: [], kontingent: null }))
    if (sepetMod) superApi.sepetOnizleme(detay.sepet || []).then(setSepet).catch((e) => setOzetHata(e?.message || t('İşlem yapılamadı.')))
    if (!IST_APP) odemeApi.config().then((c: any) => { setOdemeAktif(!!c?.aktif); setTcknGrenze(Number(c?.tckn_grenze) || null) }).catch(() => setOdemeAktif(false))
    // Vorbelegung (letzte Bestellung bzw. Profil) auch in der App, damit İl/İlçe nicht leer stehen
    odemeApi.faturaBilgisi().then((f: any) => { setFatura((alt: any) => ({ ...(f || {}), ...alt })); if (f?.hesap_tipi) setHesapTipi(f.hesap_tipi) })
      .catch(() => {}).finally(() => setFaturaGeladen(true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoggedIn])

  // Kein İl aus Profil/letzter Bestellung: Standort der gewählten İlan übernehmen
  useEffect(() => {
    if (!faturaGeladen || !ilan?.sehir) return
    setFatura((f: any) => (f.il ? f : { ...f, il: ilan.sehir, ilce: f.ilce || ilan.ilce || '' }))
  }, [faturaGeladen, ilan])

  // Vorbelegung der Stufe: Wahl von der Preisseite, sonst die mittlere (empfohlene)
  useEffect(() => {
    if (!fiyat || kod) return
    const liste = kurumsalMod ? fiyat.kurumsal : fiyat.bireysel
    if (liste.length) setKod(liste[Math.min(1, liste.length - 1)].kod)
  }, [fiyat, kod, kurumsalMod])

  const aktiveIlanlar = (benim?.ilanlar || []).filter((i) => i.yayinda !== false && (!i.ilan_durum || i.ilan_durum === 'aktif'))
  const kontingent = benim?.kontingent && benim.kontingent.birim_kalan > 0 ? benim.kontingent : null
  // Faktor der gewählten İlan; ohne Zuordnung bei Start „Vasıta & Emlak“ von der Preisseite der höhere Wert
  const faktor = useMemo(() => {
    if (!fiyat) return 1
    if (ilan && ozet && Number(ozet.faktor) > 0) return Number(ozet.faktor)
    const f = ilanFaktor(ilan, fiyat.kategori_faktor)
    if (f !== 1) return f
    return !ilan && detay.vasitaEmlak ? faktorVasitaEmlak(fiyat.kategori_faktor) : 1
  }, [fiyat, ilan, ozet, detay.vasitaEmlak])
  const stufe = fiyat?.bireysel.find((s) => s.kod === kod) || null
  const paket = fiyat?.kurumsal.find((s) => s.kod === kod) || null
  // Fix 12: Admin-Preise sind brutto (KDV dahil); netto nur für die Übersicht, solange die Servervorschau fehlt
  const kampanya = fiyat?.kampanya?.aktif ? fiyat.kampanya : null
  // Fix 14: Preisanzeige in der Aktion ausgegraut
  const gizli = fiyatGizli(kampanya)
  const listeLokal = kurumsalMod ? (paket?.fiyat || 0) : bruttoMitFaktor(stufe?.fiyat || 0, faktor)
  const betragLokal = kampanya ? 0 : listeLokal
  const nettoLokal = Math.round((listeLokal * 100) / (100 + KDV_ORANI) * 100) / 100
  // Maßgeblich ist der Serverbetrag; die lokale Rechnung nur, solange die Vorschau fehlt
  const ozetPasst = !!ozet && (Number(ozet.toplam) > 0 || !!ozet.kampanya) && (kurumsalMod || ozet.gun === stufe?.gun)
  const kampanyaAktif = sepetMod ? !!sepet?.kampanya : ozetPasst ? !!ozet.kampanya : !!kampanya
  const listeFiyati = sepetMod ? Number(sepet?.liste_fiyati ?? sepet?.toplam ?? 0) : ozetPasst ? Number(ozet.liste_fiyati ?? listeLokal) : listeLokal
  const betrag = sepetMod ? Number(sepet?.toplam || 0) : ozetPasst ? Number(ozet.toplam) : betragLokal
  // Ara toplam = Netto-Summe VOR dem Kupon (Positionen zum Listenpreis), dann Kupon, dann KDV auf den Rest
  const araToplam = sepetMod ? Number(sepet?.netto_toplam ?? sepet?.ara_toplam ?? 0) : ozetPasst ? Number(ozet.netto_toplam ?? ozet.ara_toplam) : nettoLokal
  const kdvTutar = sepetMod ? Number(sepet?.kdv_tutari || 0) : ozetPasst ? Number(ozet.kdv_tutari) : Math.round((listeLokal - nettoLokal) * 100) / 100
  const kuponIndirim = sepetMod ? Number(sepet?.indirim_netto || 0) : ozetPasst ? Number(ozet.indirim_netto || 0) : 0
  const kuponBilgi = (sepetMod ? sepet?.kupon : ozetPasst ? ozet?.kupon : null) || null

  // Kupon anwenden: Vorschau mit Code; Fehler wirft KuponAlani als Meldung aus
  const kuponUygula = async (k: string) => {
    setKuponHinweis(null)
    if (sepetMod) { const o = await superApi.sepetOnizleme(detay.sepet || [], k); setSepet(o) }
    else { if (!kod) return; const o = await superApi.onizleme(kod, kurumsalMod ? undefined : kennung(ilan as SuperIlan), k); setOzet(o) }
    setKuponKod(k)
  }
  const kuponKaldir = () => {
    setKuponKod(null); setKuponHinweis(null)
    if (sepetMod) superApi.sepetOnizleme(detay.sepet || []).then(setSepet).catch((e) => setOzetHata(e?.message || t('İşlem yapılamadı.')))
  }

  // Vorschau laden, sobald İlan + Stufe bzw. Kurumsal-Paket feststehen (liefert auch den Vasıta/Emlak-Faktor)
  useEffect(() => {
    if (!isLoggedIn || !kod || (!kurumsalMod && !ilan) || (kurumsalMod && hesapTipi !== 'kurumsal')) return
    let ok = true
    setOzetHata(null)
    superApi.onizleme(kod, kurumsalMod ? undefined : kennung(ilan as SuperIlan), kuponKod)
      .then((o) => { if (ok) setOzet(o) })
      .catch((e) => {
        if (!ok) return
        // Kupon passt nach Wechsel der Stufe nicht mehr → Kupon entfernen, Hinweis zeigen, ohne Kupon neu laden
        const km = kuponHataMetni(e, para)
        if (km && kuponKod) { setKuponKod(null); setKuponHinweis(km); return }
        setOzet(null); setOzetHata(e?.message || null)
      })
    return () => { ok = false }
  }, [isLoggedIn, kod, ilan, kurumsalMod, hesapTipi, kuponKod])
  // Bitiş: läuft Süper schon, wird verlängert
  const bitis = useMemo(() => {
    if (!stufe) return null
    const basis = ilan?.boost_bitis && kalanGun(ilan.boost_bitis) > 0 ? new Date(ilan.boost_bitis) : new Date()
    return new Date(basis.getTime() + stufe.gun * 86400000)
  }, [stufe, ilan])

  // Fix 13: in der 0-TL-Aktion heißt der letzte Schritt „Onay“ (keine Zahlung); ein einzelner Schritt wird nicht angezeigt
  const sonAd = kampanyaAktif ? 'Onay' : 'Ödeme'
  const adimlar: [Adim, string][] = sepetMod ? [['odeme', sonAd]] : kurumsalMod ? [['paket', 'Paket'], ['odeme', sonAd]] : [['ilan', 'İlan'], ['sure', 'Süre'], ['odeme', sonAd]]
  const adimLeiste = !(kampanyaAktif && adimlar.length === 1)
  // Fix 13: App ohne kostenlosen Weg (kein Kontingent, keine Aktion) → nichts anbieten
  const appGesperrt = IST_APP && !kontingent && !kampanya
  const adimIdx = adimlar.findIndex(([a]) => a === (adim === 'hak' ? 'sure' : adim))

  const odemeyeGec = async () => {
    setHata(null); setHataAlan([])
    if (!onayMs || !onayOb) { setHata(t('Devam etmek için iki metni de onaylamalısın.')); return }
    if (!kampanyaAktif && !onayCy) { setHata(t('Satın alma için hizmetin hemen başlamasını onaylamalısın.')); return }
    if (!kod && !sepetMod) return
    // İl muss aus der Liste der 81 Provinzen stammen (Schreibweise der DB); Startaktion: keine Rechnung → keine Prüfung
    let fb = fatura
    if (iller.length && !kampanyaAktif) {
      const bekannt = iller.find((x) => tuerkischGleich(x.ad, String(fatura.il || '').trim()))
      if (!bekannt) { setHata(t('Lütfen listeden bir il seçin.')); setHataAlan(['il']); return }
      if (bekannt.ad !== fatura.il) { fb = { ...fatura, il: bekannt.ad }; setFatura(fb) }
    }
    if (tcknNoetig(hesapTipi === 'kurumsal', betrag, tcknGrenze)) fb = { ...fb, tckn }
    setLaeuft(true)
    try {
      const onaylar = { mesafeli_satis: true, on_bilgilendirme: true, cayma_feragat: !kampanyaAktif && onayCy }
      const kp = kuponKod && !kampanyaAktif ? { kupon_kodu: kuponKod } : {}
      const r: any = sepetMod
        ? await superApi.sepetSiparis({ kalemler: detay.sepet || [], fatura: fb, onaylar, dil: aktifDil(), ...kp })
        : kurumsalMod
        ? await superApi.kurumsalSiparis({ kod: kod as string, fatura: fb, onaylar, dil: aktifDil(), ...kp })
        : await superApi.siparis({ ilan_id: kennung(ilan as SuperIlan), kod: kod as string, fatura: fb, onaylar, dil: aktifDil(), ...kp })
      if (r?.kampanya && r?.siparis_no) {
        // Startaktion: sofort verbucht, kein Gateway
        setKampanyaSonuc({ siparis_no: r.siparis_no })
        if (!kurumsalMod && !sepetMod && bitis) setSonucBitis(bitis.toISOString())
        setAdim('tamam')
        try { window.dispatchEvent(new Event(SUPER_DEGISTI)) } catch { /* alt */ }
        return
      }
      if (r?.odeme_url) { window.location.href = r.odeme_url; return }
      setHata(t('Ödeme sayfası açılamadı.'))
    } catch (e: any) {
      // Kupon inzwischen ungültig (Limit, Ablauf): Kupon entfernen, Beträge ohne Kupon neu laden, nichts bezahlen
      const km = kuponHataMetni(e, para)
      if (km) { kuponKaldir(); setKuponHinweis(km); return }
      setHata(e?.message || t('Ödeme başlatılamadı.'))
      if (Array.isArray(e?.daten?.alanlar)) setHataAlan(e.daten.alanlar)
    } finally { setLaeuft(false) }
  }

  const hakKullan = async () => {
    if (!ilan) return
    setHata(null); setLaeuft(true)
    try {
      const r: any = await superApi.kontingentKullan(kennung(ilan))
      setSonucBitis(r?.boost_bitis || new Date(Date.now() + 7 * 86400000).toISOString())
      setAdim('tamam')
      try { window.dispatchEvent(new Event(SUPER_DEGISTI)) } catch { /* alt */ }
    } catch (e: any) { setHata(e?.message || t('İşlem yapılamadı.')) } finally { setLaeuft(false) }
  }

  const git = (link: string) => { onClose(); setTimeout(() => window.dispatchEvent(new CustomEvent('kapbeni:git', { detail: link })), 0) }

  const feld = (k: string, label: string, opt = false) => (
    <div className={`kb-f${hataAlan.includes(k) ? ' bad' : ''}`}>
      <label htmlFor={`sk-${k}`}>{label}{opt ? <>{' '}<span className="opt">{t('isteğe bağlı')}</span></> : <span className="req">*</span>}</label>
      <input id={`sk-${k}`} className="kb-inp" style={hataAlan.includes(k) ? { borderColor: 'var(--red)' } : undefined}
        value={fatura[k] || ''} onChange={(e) => setFatura({ ...fatura, [k]: e.target.value })} />
    </div>
  )

  const radio = (an: boolean, onClick: () => void, inhalt: React.ReactNode, key: string) => (
    <button key={key} type="button" role="radio" aria-checked={an} className="kb-spr-radio" onClick={onClick}>
      {inhalt}<span className="dot" aria-hidden="true" />
    </button>
  )

  // ── Schritte ──
  const schrittIlan = () => (
    <>
      <p className="text-sm text-[var(--ink2)] m-0 mb-3">{t('Süper yapmak istediğin ilanı seç.')}</p>
      {!benim ? <p className="text-sm text-[var(--mute)]">{t('Yükleniyor…')}</p> : aktiveIlanlar.length === 0 ? (
        <div className="kb-bos" style={{ boxShadow: 'none', background: 'var(--bg)' }}>{t('Süper yapılabilecek yayında ilanın yok.')}</div>
      ) : (
        <div className="kb-spr-secim" role="radiogroup" aria-label={t('İlan seç')}>
          {aktiveIlanlar.map((i) => {
            const kalan = kalanGun(i.boost_bitis)
            return radio(!!ilan && gleich(i, ilan.ilan_id), () => setIlan(i), (
              <>
                {i.resim ? <img src={i.resim} alt="" /> : <span className="ph"><i className="ti ti-photo" /></span>}
                <span className="tx"><b dir="auto">{i.baslik}</b>
                  <small>{i.fiyat ? para(i.fiyat) : ''}{kalan > 0 ? <> · <span className="kb-spr-etiket">★ {t('Süper · {n} gün kaldı', { n: kalan })}</span></> : null}</small>
                </span>
              </>
            ), String(i.ilan_id))
          })}
        </div>
      )}
      {ilan && kalanGun(ilan.boost_bitis) > 0 && <p className="kb-f-hint">{t('Bu ilan zaten Süper; yeni süre kalan süreye eklenir.')}</p>}
      <div className="mt-5 pt-4 border-t border-[var(--line)]">
        <button type="button" className="kb-btn kb-btn-red w-full disabled:opacity-60" disabled={!ilan || appGesperrt}
          onClick={() => setAdim(kontingent ? 'hak' : 'sure')}>{t('Devam et')}</button>
        {appGesperrt && <p className="kb-f-hint text-center" style={{ fontSize: 12.5 }} data-testid="app-gesperrt">{t('Bu işlem uygulamada kullanılamıyor.')}</p>}
      </div>
    </>
  )

  const schrittHak = () => (
    <>
      <div className="kb-spr-hak">
        <b>{t('Süper hakkı kullan ({n} kaldı)', { n: kontingent?.birim_kalan ?? 0 })}</b><br />
        {t('1 Süper hafta = 1 ilanın 7 gün Süper gösterilmesi.')}
        {kontingent?.bitis ? <><br />{t('Kullanılmayan haklar {tarih} tarihinde sona erer.', { tarih: tarihKisa(kontingent.bitis) })}</> : null}
      </div>
      {ilan && <p className="text-sm text-[var(--ink)] m-0"><b dir="auto">{ilan.baslik}</b></p>}
      <div className="mt-5 pt-4 border-t border-[var(--line)] grid gap-2">
        <button type="button" className="kb-btn kb-btn-red w-full disabled:opacity-60" disabled={laeuft} onClick={hakKullan}>
          ★ {laeuft ? t('İşleniyor…') : t('Süper hakkı kullan')}
        </button>
        {/* Fix 13: App – ohne Hak nur weiter, wenn die Startaktion läuft (0 TL) */}
        {(!IST_APP || kampanya) && <button type="button" className="kb-btn kb-btn-ghost w-full" onClick={() => setAdim('sure')}>{IST_APP ? t('Ücretsiz Süper yap') : t('Hak kullanmadan satın al')}</button>}
        {hata && <p className="kb-f-err text-center" role="alert">{hata}</p>}
      </div>
    </>
  )

  const schrittSure = () => (
    <>
      {ilan && <p className="text-sm text-[var(--ink2)] m-0 mb-3">{t('İlan')}: <b className="text-[var(--ink)]" dir="auto">{ilan.baslik}</b></p>}
      <KampanyaHinweis kampanya={kampanya} kompakt />
      <div className="kb-spr-secim" role="radiogroup" aria-label={t('Süre')}>
        {(fiyat?.bireysel || []).map((s) => {
          const f = bruttoMitFaktor(s.fiyat, faktor)
          return radio(kod === s.kod, () => setKod(s.kod), (
            <>
              <span className="tx"><b>{t('Süper {n} gün', { n: s.gun })}</b>{gizli
                ? <small className="kb-kamp-grau">{t('Kampanya sonrası: {tutar}', { tutar: para(f) })} · {t('KDV dahil')}</small>
                : <small>{t('günlük {tutar}', { tutar: para(f / s.gun) })} · {t('KDV dahil')}</small>}</span>
              {gizli ? <span className="fy kb-kamp-frei">{t('Ücretsiz')}</span> : <span className="fy">{para(f)}</span>}
            </>
          ), s.kod)
        })}
      </div>
      {faktor !== 1 && <p className="kb-f-hint">{t('Vasıta ve emlak ilanlarında Süper fiyatı farklıdır.')}</p>}
      {/* Fix 8a (K9): Vorteile als Liste – enthält den Fix-6-Hinweis (keine Garantie, keine Zahlen) */}
      <SuperVorteile />
      <div className="mt-5 pt-4 border-t border-[var(--line)]">
        <button type="button" className="kb-btn kb-btn-red w-full disabled:opacity-60" disabled={!stufe || !ilan} onClick={() => setAdim('odeme')}>{t('Devam et')}</button>
      </div>
    </>
  )

  const schrittPaket = () => (
    <>
      <p className="text-sm text-[var(--ink2)] m-0 mb-3">{t('1 Süper hafta, bir ilanının 7 gün Süper İlan olarak gösterilmesidir. Haftaları ilanların arasında dilediğin gibi dağıtabilirsin. Kullanılmayan haftalar 30 gün sonunda sona erer. Otomatik yenileme yoktur.')}</p>
      <KampanyaHinweis kampanya={kampanya} kompakt />
      <div className="kb-spr-secim" role="radiogroup" aria-label={t('Paket')}>
        {(fiyat?.kurumsal || []).map((p, k) => radio(kod === p.kod, () => setKod(p.kod), (
          <>
            <span className="tx"><b>{t(KURUMSAL_AD[k] || 'Kurumsal')}</b>{gizli
              ? <small>{!!p.ilan_siniri && <>{t('Aynı anda {n} ilan', { n: p.ilan_siniri.toLocaleString(yerel()) })} · </>}{t('{n} Süper hafta', { n: p.birim })} · <span className="kb-kamp-grau">{t('Kampanya sonrası: {tutar}', { tutar: para(p.fiyat) })} · {t('KDV dahil')}</span></small>
              : <small>{!!p.ilan_siniri && <>{t('Aynı anda {n} ilan', { n: p.ilan_siniri.toLocaleString(yerel()) })} · </>}{t('{n} Süper hafta', { n: p.birim })} · {t('Süper hafta başına {tutar}', { tutar: para(p.fiyat / p.birim) })} · {t('KDV dahil')}</small>}</span>
            {gizli ? <span className="fy kb-kamp-frei">{t('Ücretsiz')}</span> : <span className="fy">{para(p.fiyat)}</span>}
          </>
        ), p.kod))}
      </div>
      <FirmaUcretsiz f={fiyat?.firma_ucretsiz} aktion={fiyat?.firma_aktion} />
      {/* Fix 8a (K9) */}
      <SuperVorteile />
      <div className="mt-5 pt-4 border-t border-[var(--line)]">
        <button type="button" className="kb-btn kb-btn-red w-full disabled:opacity-60" disabled={!paket || hesapTipi !== 'kurumsal'} onClick={() => setAdim('odeme')}>{t('Devam et')}</button>
        {hesapTipi !== 'kurumsal' && <p className="kb-f-hint text-center" style={{ fontSize: 12.5 }}>{t('Kurumsal paketler yalnız kurumsal hesaplar içindir.')}</p>}
      </div>
    </>
  )

  const schrittOdeme = () => {
    const kur = hesapTipi === 'kurumsal'
    return (
      <>
        {sepetMod && <SuperVorteile />}
        {kampanyaAktif && <KampanyaHinweis kampanya={kampanya || { aktif: true, bitis: null }} kompakt />}
        <div className="kb-spr-ozet">
          <table><tbody>
            {sepetMod ? (<>
              {!sepet ? <tr><td colSpan={2}>{t('Yükleniyor…')}</td></tr> : sepet.kalemler.map((k) => (
                <tr key={k.sira}><td><b style={{ color: 'var(--ink)' }} dir="auto">{k.baslik}</b><br /><small className="text-[var(--mute)]">{t('Süper {n} gün', { n: k.gun })}</small></td>
                  <td style={{ whiteSpace: 'nowrap' }}>{kampanyaAktif ? <b className="kb-kamp-frei">{t('Ücretsiz')}</b> : <><b>{para(k.tutar)}</b><br /><small className="text-[var(--mute)]">{t('KDV dahil')}</small></>}</td></tr>
              ))}
            </>) : kurumsalMod ? (<>
              <tr><td>{t('Paket')}</td><td><b>{t(KURUMSAL_AD[(fiyat?.kurumsal || []).findIndex((p) => p.kod === kod)] || 'Kurumsal')}</b></td></tr>
              <tr><td>{t('İçerik')}</td><td>{!!paket?.ilan_siniri && <>{t('Aynı anda {n} ilan', { n: paket.ilan_siniri.toLocaleString(yerel()) })}<br /></>}{t('{n} Süper hafta', { n: paket?.birim ?? 0 })}</td></tr>
              <tr><td>{t('Süre')}</td><td>{t('{n} gün', { n: paket?.gun ?? 30 })}</td></tr>
            </>) : (<>
              <tr><td>{t('İlan')}</td><td><b>{ilan?.baslik}</b></td></tr>
              <tr><td>{t('Süre')}</td><td>{t('Süper {n} gün', { n: stufe?.gun ?? 0 })}</td></tr>
              <tr><td>{t('Başlangıç')}</td><td>{ilan?.boost_bitis && kalanGun(ilan.boost_bitis) > 0 ? t('mevcut süre bitince') : t('hemen')}</td></tr>
              {bitis && <tr><td>{t('Bitiş')}</td><td>{tarihKisa(bitis)}</td></tr>}
            </>)}
            {kampanyaAktif ? (<>
              {/* Fix 14: Normalpreis nur klein und grau als Information (kein Streichpreis, keine Minus-Zeile, keine Prozentangabe) */}
              <tr className="kb-kamp-grau" data-testid="kampanya-satir"><td><small>{t('Kampanya sonrası fiyat (KDV dahil)')}</small></td><td><small>{para(listeFiyati)}</small></td></tr>
            </>) : (<>
            <tr><td>{kuponIndirim > 0 ? t('Ara toplam (KDV hariç)') : t('Ara toplam')}</td><td>{para(araToplam)}</td></tr>
            {kuponIndirim > 0 && <tr><td>{kuponBilgi?.kod ? t('Kupon indirimi ({kod})', { kod: kuponBilgi.kod }) : t('Kupon indirimi')}</td><td><bdi dir="ltr">−{para(kuponIndirim)}</bdi></td></tr>}
            <tr><td>{t('KDV %{n}', { n: KDV_ORANI })}</td><td>{para(kdvTutar)}</td></tr>
            </>)}
            <tr><td className="font-extrabold" style={{ color: 'var(--ink)' }}>{t('Toplam')}</td><td><b style={{ fontSize: 16 }}>{para(betrag)}</b> <small className="text-[var(--mute)]">{t('KDV dahil')}</small></td></tr>
          </tbody></table>
        </div>

        {!IST_APP && !kampanyaAktif && (<>
          <KuponAlani id="sk-kupon" aktif={kuponKod ? kuponBilgi : null} onUygula={kuponUygula} onKaldir={kuponKaldir} para={para} />
          {kuponHinweis && <p className="kb-f-err mt-1 mb-0" role="alert">{kuponHinweis}</p>}
          {kuponIndirim > 0 && <p className="kb-f-hint mt-1 mb-0">{t('Kupon indirimi KDV hariç tutardan düşülür; KDV indirimli tutar üzerinden hesaplanır.')}</p>}
        </>)}

        {kampanyaAktif && <p className="kb-f-hint mt-3 mb-0" data-testid="kampanya-kasse">{t('Kampanya süresince ücret alınmaz, ödeme sayfası açılmaz ve fatura düzenlenmez.')}</p>}
        {!kampanyaAktif && (<>
        <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--mute)] mt-4 mb-0">{t('Fatura bilgileri')} · {kur ? t('Kurumsal') : t('Bireysel')}</p>
        {kur ? (<>
          {feld('unvan', t('Unvan'))}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">{feld('vkn', t('Vergi no (VKN)'))}{feld('vergi_dairesi', t('Vergi dairesi'))}</div>
        </>) : feld('ad_soyad', t('Ad soyad'))}
        {feld('adres', t('Adres'))}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-3">
          {/* İl/İlçe: dieselben Auswahlfelder wie in İlan ver (Daten aus /api/iller, 81 İl, İlçe je İl) */}
          <IlIlceAlanlari il={fatura.il || ''} ilce={fatura.ilce || ''}
            onIl={(v) => { setFatura((f: any) => ({ ...f, il: v })); setHataAlan((a) => a.filter((x) => x !== 'il')) }}
            onIlce={(v) => setFatura((f: any) => ({ ...f, ilce: v }))}
            inputCls="kb-inp" labelCls="" ilLabel={t('İl')} ilceLabel={t('İlçe')} ilId="sk-il"
            inputStyle={hataAlan.includes('il') ? { borderColor: 'var(--red)' } : undefined}
            zelleCls={{ il: `kb-f${hataAlan.includes('il') ? ' bad' : ''}`, ilce: 'kb-f' }}
            ilEk={<span className="req">*</span>} ilceEk={<span className="opt">{t('isteğe bağlı')}</span>} />
          {feld('posta_kodu', t('Posta kodu'), true)}
        </div>
        {tcknNoetig(kur, betrag, tcknGrenze) && (
          <FaturaTcknAlani id="sk-tckn" wert={tckn} onChange={setTckn} grenze={tcknGrenze} maske={fatura.tckn_maske} fehler={hataAlan.includes('tckn')} para={para} />
        )}
        </>)}

        <label className="kb-chk">
          <input type="checkbox" checked={onayMs} onChange={(e) => setOnayMs(e.target.checked)} />
          <span><a href="#/mesafeli-satis" target="_blank" rel="noopener">{t('Mesafeli Satış Sözleşmesi')}</a>{t('’ni okudum ve kabul ediyorum.')}<span className="req">*</span></span>
        </label>
        <label className="kb-chk">
          <input type="checkbox" checked={onayOb} onChange={(e) => setOnayOb(e.target.checked)} />
          <span><a href="#/on-bilgilendirme" target="_blank" rel="noopener">{t('Ön Bilgilendirme Formu')}</a>{t('’nu okudum.')}<span className="req">*</span></span>
        </label>
        {!kampanyaAktif && <CaymaOnay checked={onayCy} onChange={setOnayCy} />}

        <div className="mt-5 pt-4 border-t border-[var(--line)]">
          {/* App: kein Kauf und kein Hinweis auf einen anderen Zahlungsweg (Google Play, 07.12.2026).
              Fix 13: Startaktion 0 TL ist ohne Geldfluss → Knopf „Ücretsiz etkinleştir“ auch in der App. */}
          {IST_APP && !kampanyaAktif ? <p className="kb-f-hint text-center" style={{ fontSize: 12.5 }} data-testid="app-gesperrt">{t('Bu işlem uygulamada kullanılamıyor.')}</p> : (<>
            <button type="button" onClick={odemeyeGec} disabled={laeuft || !onayMs || !onayOb || (!kampanyaAktif && !onayCy) || (odemeAktif === false && !kampanyaAktif) || (sepetMod && !sepet)}
              className="kb-btn kb-btn-red w-full disabled:opacity-60 disabled:cursor-not-allowed">
              {kampanyaAktif ? (laeuft ? t('Etkinleştiriliyor…') : t('Ücretsiz etkinleştir')) : laeuft ? t('Yönlendiriliyor…') : `${para(betrag)} · ${t('Ödemeye geç')}`}
            </button>
            {odemeAktif === false && !kampanyaAktif && <p className="kb-f-err text-center" role="alert">{t('Ödeme şu an kullanılamıyor: ödeme sağlayıcısı henüz yapılandırılmadı.')}</p>}
            {!kampanyaAktif && <p className="kb-f-hint text-center" style={{ fontSize: 12.5 }}>{t('Ödeme iyzico altyapısıyla alınır.')}</p>}
          </>)}
          {ozetHata && !hata && <p className="kb-f-err text-center" role="alert">{ozetHata}</p>}
          {hata && <p className="kb-f-err text-center" role="alert">{hata}{hataAlan.length && hata !== t('Lütfen listeden bir il seçin.') ? `: ${hataAlan.map((a) => (ALAN_AD[a] ? t(ALAN_AD[a]) : a)).join(', ')}` : ''}</p>}
        </div>
      </>
    )
  }

  const schrittTamam = () => (
    <div className="text-center">
      <i className="ti ti-circle-check" style={{ fontSize: 48, color: 'var(--green)' }} />
      <h3 className="mt-2">{kampanyaSonuc && kurumsalMod ? t('Süper hakların hesabına tanımlandı.') : kampanyaSonuc && sepetMod ? t('İlanların Süper oldu.') : t('İlanın Süper oldu.')}</h3>
      {sonucBitis && <p className="text-sm text-[var(--ink2)]">{t('Bitiş: {tarih}', { tarih: tarihKisa(sonucBitis) })}</p>}
      {kampanyaSonuc && <p className="text-sm text-[var(--ink2)]" data-testid="kampanya-sonuc">{t('Kampanya kapsamında ücretsiz etkinleştirildi. Sipariş no: {no}', { no: kampanyaSonuc.siparis_no })}</p>}
      <div className="flex gap-2 mt-4">
        {ilan && <button type="button" className="kb-btn kb-btn-ghost flex-1" onClick={() => git(`#/ilan/${encodeURIComponent(String(kennung(ilan)))}`)}>{t('İlanı gör')}</button>}
        <button type="button" className="kb-btn kb-btn-red flex-1" onClick={() => git('#/panel/ilanlarim')}>{t('İlanlarım')}</button>
      </div>
    </div>
  )

  const zurueckZu: Partial<Record<Adim, Adim>> = sepetMod ? {} : kurumsalMod ? { odeme: 'paket' } : { sure: kontingent ? 'hak' : 'ilan', hak: 'ilan', odeme: 'sure' }
  const zurueckZiel = zurueckZu[adim]

  return createPortal(
    <div className="kb-ov" onClick={zu}>
      <div className="kb-sheet kb-spr-kasse" style={{ maxWidth: 560 }} role="dialog" aria-modal="true" aria-label={t('Süper İlan')} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={zu}><i className="ti ti-x" /></button>
        <h3 className="pr-11">{kurumsalMod ? t('Kurumsal Süper paketi') : sepetMod ? t('Süper İlan · {n} ilan', { n: detay.sepet?.length || 0 }) : t('Süper İlan')}</h3>
        {adim !== 'tamam' && isLoggedIn && adimLeiste && (
          <div className="kb-spr-adim" aria-label={t('Adımlar')}>
            {adimlar.map(([a, ad], k) => <span key={a} className={k === adimIdx ? 'on' : k < adimIdx ? 'ok' : ''}>{k < adimIdx ? <i className="ti ti-check" /> : `${k + 1}.`} {t(ad)}</span>)}
          </div>
        )}
        {zurueckZiel && adim !== 'tamam' && isLoggedIn && (
          <button type="button" className="kb-lnk" style={{ fontSize: 13, marginBottom: 8 }} onClick={() => { setAdim(zurueckZiel); setHata(null) }}>
            <i className="ti ti-arrow-left" /> {t('Geri')}
          </button>
        )}

        {!isLoggedIn ? (
          <div className="kb-bos mt-2" style={{ boxShadow: 'none', background: 'var(--bg)' }}>
            <span className="kb-bos-ic"><i className="ti ti-login-2" /></span>
            <p className="font-extrabold text-[var(--ink)] mt-3 mb-1">{t('Giriş yapın')}</p>
            <p className="m-0">{t('Süper İlan için önce giriş yapmalısın.')}</p>
            <button type="button" className="kb-btn kb-btn-red mt-3" onClick={() => { onClose(); setTimeout(onGiris, 0) }}>{t('Giriş yap')}</button>
          </div>
        ) : fiyatHata ? (
          <div className="kb-bos mt-2" style={{ boxShadow: 'none', background: 'var(--bg)' }}>{t('Fiyatlar şu an yüklenemedi. Lütfen biraz sonra tekrar deneyin.')}</div>
        ) : !fiyat ? (
          <p className="text-sm text-[var(--mute)]">{t('Yükleniyor…')}</p>
        ) : adim === 'ilan' ? schrittIlan()
          : adim === 'hak' ? schrittHak()
          : adim === 'sure' ? schrittSure()
          : adim === 'paket' ? schrittPaket()
          : adim === 'odeme' ? schrittOdeme()
          : schrittTamam()}
      </div>
    </div>,
    document.body
  )
}

/** Anzeigenamen der Kurumsal-Stufen nach Reihenfolge (Gestaltung §6); Inhalt/Preis kommen aus der API */
export const KURUMSAL_AD = ['Başlangıç', 'Pro', 'Mağaza+']
