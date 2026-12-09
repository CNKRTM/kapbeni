// ════════════════════════════════════════════════════════════════════════════
//  İade einer Paket-/Kredi-Bestellung (Etappe 2, 08.12.2026).
//  Vorlage: Cankartim lib/refund/workflow.ts + edocument.ts, verkleinert (kein Lager, keine NFC,
//  nur volle Erstattung, Modus „Admin löst aus, Teilaktionen laufen automatisch, Wiederholung per Knopf“).
//
//  Teilaktionen (Gesamtstatus wird berechnet, nie von Hand gesetzt):
//   1. Zahlung (iyzico): am Zahltag (İstanbul) cancel(paymentId), sonst refund(paymentTransactionId, Betrag).
//      Erst wenn iyzico „success“ meldet, geht es weiter. Ohne iyzico-Einstellung: Fehler, nichts geändert.
//   2. Hak: Abo sofort beenden (durum 'iade', bitis=now, ilan_hakki_kalan=0) bzw. Kredi zurücknehmen
//      (höchstens das vorhandene Guthaben; Rest im Protokoll), Bestellung durum='iade'.
//   3. Beleg (KolayBi): e-Arşiv → e-document/cancel; e-Fatura → nur manuell (KolayBi-API kann das nicht,
//      wie Cankartim „MANUAL_REQUIRED“); noch keine Rechnung → entfällt (fatura_durum='iptal').
//   4. Bildirim: Mail an den Kunden (ohne erfundene Fristen).
//  Gründe nur als Enum wie bei iyzico: double_payment | buyer_request | fraud | other.
//  Keine Treuhand, kein Kargo: es geht nur um Kap-Beni-eigene Leistungen (Paket/Kredi).
//  Paket 26-G: Bestellungen über das CNKRT-Gateway (saglayici='cankartim_gateway') erstatten über
//  POST /odeme/:id/iade (iade_ref KB-IADE-<id>, idempotent); das Gateway storniert auch das e-Arşiv.
//  v1.102.3: nach gescheiterter Erstattung neuer Versuch nur manuell mit neuer Referenz KB-IADE-<id>-2, -3 …
//  (Admin „Tekrar dene“ + Bestätigung iyzico-Panel), jeder Aufruf steht in siparis_iade_denemeleri.
//  Antwortet es noch nicht „tamam“, kommt der Rest per Webhook iade.tamam / fatura.iptal (lib/gateway.js).
// ════════════════════════════════════════════════════════════════════════════
const { pool } = require('../db/pool');

const SEBEPLER = ['double_payment', 'buyer_request', 'fraud', 'other'];
const SEBEP_AD = { double_payment: 'Mükerrer ödeme', buyer_request: 'Müşteri talebi', fraud: 'Dolandırıcılık şüphesi', other: 'Diğer' };

// Austauschbar für Tests (iyzico-/KolayBi-Attrappen)
const B = { iyzico: require('./iyzico'), kolaybi: require('./kolaybi'), mail: (...a) => require('../utils/mailer').sendMail(...a) };

class IadeHata extends Error { constructor(m, status = 400) { super(m); this.status = status; } }

const istanbulGun = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(d));
async function olay(siparisId, ad, detay = {}) {
  try { await pool.query('INSERT INTO siparis_olaylari (siparis_id, olay, detay) VALUES ($1,$2,$3)', [siparisId, ad, detay]); } catch { /* */ }
}

function genelDurum(i) {
  if (i.odeme_durum === 'hata' || i.hak_durum === 'hata' || i.belge_durum === 'hata') return 'hata';
  if (i.odeme_durum !== 'basarili' || i.hak_durum !== 'basarili' || i.belge_durum === 'bekliyor') return 'isleniyor';
  if (i.belge_durum === 'manuel') return 'manuel';
  return 'tamamlandi';
}
async function iadeGuncelle(id, alanlar) {
  const k = Object.keys(alanlar);
  const { rows: [i] } = await pool.query(`UPDATE siparis_iadeleri SET ${k.map((x, n) => `${x}=$${n + 2}`).join(', ')}, updated_at=now() WHERE id=$1 RETURNING *`, [id, ...k.map((x) => alanlar[x])]);
  const d = genelDurum(i);
  if (d !== i.durum) {
    const { rows: [j] } = await pool.query(`UPDATE siparis_iadeleri SET durum=$2::varchar, tamamlandi_at=CASE WHEN $2::varchar IN ('tamamlandi','manuel') THEN now() ELSE tamamlandi_at END WHERE id=$1 RETURNING *`, [id, d]);
    return j;
  }
  return i;
}

// Admin-Meldung bei 409 iade_durum (Gateway hält die Zahlung für nicht erstattbar)
const MSG_IADE_DURUM = 'Ödeme sistemi bu ödemeyi iade edilebilir görmüyor (iade_durum): ödeme uygun durumda değil veya zaten tamamen iade edilmiş. '
  + 'Siparişte hiçbir değişiklik yapılmadı; durumu Entegrasyonlar › Cankartim Ödeme Gateway üzerinden kontrol edin.';
/** Gateway-„belge“ (e_arsiv_iptal | iade_faturasi | manuel | yok) → Teilaktion Beleg. e_arsiv_iptal wartet auf fatura.iptal. */
function gatewayBelge(b, kismi = false) {
  // Fix-Paket 2: Teil-İade storniert die Rechnung nie (Gebühr bleibt fakturiert) → iade faturası nur über den erstatteten Teil, elle
  if (kismi) return { belge_aksiyon: 'manuel', belge_durum: 'manuel', belge_hata: MSG_KISMI_BELGE };
  if (b === 'e_arsiv_iptal') return { belge_aksiyon: 'e_arsiv_iptal', belge_durum: 'bekliyor' };
  if (b === 'manuel') return { belge_aksiyon: 'manuel', belge_durum: 'manuel', belge_hata: 'Gateway: belge elle işlenmeli (e-Fatura veya kısmi iade)' };
  if (b === 'iade_faturasi') return { belge_aksiyon: 'manuel', belge_durum: 'manuel', belge_hata: 'Gateway: iade faturası gerekli — elle kontrol' };
  return { belge_aksiyon: 'gerekmez', belge_durum: 'gerekmez' };
}
const MSG_KISMI_BELGE = 'Kısmi iade: fatura iptal edilmez. Yalnız iade edilen tutar için iade faturası (KolayBi/GİB) elle düzenlenmeli; kesilen işlem masrafı faturada kalır.';
/** Teil-İade? (erstatteter Betrag kleiner als bezahlt) */
const kismiMi = (s, i) => Number(i.tutar) + 0.0001 < Number(s.odenen_tutar || s.toplam);
const KILIT = 727301;   // pg_advisory_lock-Namensraum „İade“ (zweiter Schlüssel = siparis_id)

// ── v1.102.3: „Tekrar dene“ mit neuer iade_ref ──────────────────────────────
// Das Gateway beantwortet eine schon bekannte iade_ref immer mit dem gespeicherten Ergebnis (200 {durum:"hata",
// tekrar:true}) und ruft iyzico nicht erneut auf. Ein echter neuer Versuch braucht deshalb eine neue Referenz
// KB-IADE-<id>-2, -3 … Er wird NUR von einem Menschen im Admin ausgelöst, nachdem er im iyzico-Panel geprüft hat, dass
// die erste Erstattung nicht doch angekommen ist (Restrisiko Zeitüberschreitung bei iyzico → sonst Doppel-Erstattung).
// Kein Cron, kein automatischer Neuversuch.
const ONAY_METNI = 'iyzico panelinde kontrol ettim, iade yapılmamış';
const MSG_YENI_DENEME = 'Ödeme adımı başarısız. Aynı iade numarası yeniden gönderilmez (ödeme sistemi kayıtlı “hata” sonucunu döndürür). '
  + 'Yeni deneme yalnız İadeler › “Tekrar dene” penceresinde iyzico kontrolü onaylanarak başlatılabilir.';
const MSG_IADE_TUTAR = 'Ödeme sistemi tutarı kabul etmedi (iade_tutar): istenen tutar, ödenen tutardan başarılı iadeler düşüldükten sonra kalan tutarı aşıyor. '
  + 'Önceki bir deneme iyzico’da başarılı olmuş olabilir — iyzico panelini kontrol edin. Siparişte hiçbir değişiklik yapılmadı.';
const MSG_ISLEM_SURUYOR = 'Bu iade için şu anda başka bir işlem sürüyor. Birkaç saniye sonra sayfayı yenileyin; çift gönderim yapılmadı.';
const REF_RE = /^KB-IADE-(\d+)(?:-(\d+))?$/;

/** Aktuelle iade_ref des Vorgangs (vor v1.102.3 und beim ersten Versuch: KB-IADE-<id>). */
const aktuelleRef = (i) => i.iade_ref || `KB-IADE-${i.id}`;

/** Versuch protokollieren, bevor das Gateway aufgerufen wird. Wirft nie (Protokoll darf die İade nicht blockieren). */
async function denemeBasla(s, i, ref, adminId, onay) {
  try {
    const { rows: [d] } = await pool.query(`INSERT INTO siparis_iade_denemeleri (iade_id, siparis_id, sira, iade_ref, admin_id, onay_admin_id, onay_at, onay_metni)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [i.id, s.id, Number(i.deneme_sira || 1), ref, adminId || null, onay?.adminId || null, onay?.at || null, onay ? ONAY_METNI : null]);
    return d;
  } catch (e) { console.error('[iade] deneme kaydı', e.message); return null; }
}
async function denemeBitir(d, r) {
  if (!d) return;
  const sonuc = { tamam: 'tamam', hata: 'hata', belirsiz: 'belirsiz', reddedildi: 'reddedildi', tutar: 'tutar' }[r.sonuc] || 'hata';
  await pool.query(`UPDATE siparis_iade_denemeleri SET sonuc=$2, http_status=$3, kod=$4, mesaj=$5, gateway_iade_id=$6, tekrar=$7, bitis_at=now() WHERE id=$1`,
    [d.id, sonuc, r.status || null, r.kod ? String(r.kod).slice(0, 40) : null, r.hata ? String(r.hata).slice(0, 500) : null, r.iade_id || null, !!r.tekrar])
    .catch((e) => console.error('[iade] deneme sonucu', e.message));
}

/**
 * Neuer Versuch nach gescheiterter Gateway-Erstattung: prüft Bestätigung, Zustand und erwartete Referenz (gegen
 * Doppelklick/zweiten Tab) und schaltet atomar auf die nächste Referenz KB-IADE-<id>-<n>. Rückgabe { i, onay }.
 */
async function yeniDenemeHazirla(s, i, yd) {
  if (yd.onay !== true) throw new IadeHata(`“${ONAY_METNI}” kutusu işaretlenmeden yeni deneme başlatılamaz.`, 400);
  if (s.saglayici !== 'cankartim_gateway') throw new IadeHata('Yeni iade numarasıyla deneme yalnız gateway ödemelerinde yapılır', 409);
  if (i.odeme_durum !== 'hata') throw new IadeHata(`Yeniden denenecek başarısız ödeme adımı yok (ödeme durumu: ${i.odeme_durum}). Sayfayı yenileyin.`, 409);
  const eski = aktuelleRef(i);
  if (String(yd.beklenenRef || '') !== eski) throw new IadeHata(`Bu iade için yeni bir deneme zaten yapıldı (güncel numara ${eski}). Sayfayı yenileyin.`, 409);
  const sira = Number(i.deneme_sira || 1) + 1;
  const yeniRef = `KB-IADE-${i.id}-${sira}`;
  const { rows: [j] } = await pool.query(`UPDATE siparis_iadeleri SET deneme_sira=$2, iade_ref=$3, updated_at=now()
      WHERE id=$1 AND odeme_durum='hata' AND COALESCE(iade_ref, 'KB-IADE-' || id)=$4 RETURNING *`, [i.id, sira, yeniRef, eski]);
  if (!j) throw new IadeHata(MSG_ISLEM_SURUYOR, 409);
  const onay = { adminId: yd.adminId || null, at: new Date() };
  await olay(s.id, 'iade_tekrar_onay', { admin_id: onay.adminId, onay_at: onay.at.toISOString(), onay_metni: ONAY_METNI, eski_ref: eski, yeni_ref: yeniRef, sira });
  console.warn(`[iade] ${s.siparis_no}: neuer Versuch ${yeniRef} (vorher ${eski}), bestätigt von Admin ${onay.adminId || '—'}`);
  return { i: j, onay };
}

/**
 * İade-Vorgang anlegen oder (bei Fehler/Teilschritten) fortsetzen. Rückgabe: Zeile aus siparis_iadeleri.
 * v1.102.2: je Bestellung nur ein Lauf zur Zeit (Advisory-Lock, auch über Prozesse) – die POST-Antwort „tamam“ und der
 * gleich danach eintreffende Webhook iade.tamam dürfen Paket/Kredi/Süper nicht doppelt zurücknehmen oder doppelt mailen.
 */
async function uygula(siparisNo, opt = {}) {
  const { rows: [s] } = await pool.query('SELECT id FROM paket_siparisleri WHERE siparis_no=$1', [String(siparisNo)]);
  if (!s) throw new IadeHata('Sipariş bulunamadı', 404);
  // v1.102.3: Neuer Versuch – Bestätigung zuerst und serverseitig (auch ohne Admin-Oberfläche)
  if (opt.yeniDeneme && opt.yeniDeneme.onay !== true) throw new IadeHata(`“${ONAY_METNI}” kutusu işaretlenmeden yeni deneme başlatılamaz.`, 400);
  const c = await pool.connect();
  let abgleich = false;
  let gesperrt = false;
  try {
    if (opt.yeniDeneme || opt.musteri) {
      // Doppelklick/zweiter Tab (Fix-Paket 2: auch bei der Kunden-Stornierung): nicht warten und danach noch einmal senden, sondern sofort ablehnen
      gesperrt = (await c.query('SELECT pg_try_advisory_lock($1, $2) AS ok', [KILIT, s.id])).rows[0].ok;
      if (!gesperrt) throw new IadeHata(MSG_ISLEM_SURUYOR, 409);
    } else { await c.query('SELECT pg_advisory_lock($1, $2)', [KILIT, s.id]); gesperrt = true; }
    // Fix-Paket 2: Stand vorher merken – automatische Folgeschritte (Webhook/Abgleich) bekommen einen eigenen,
    // verknüpften Eintrag im İşlem günlüğü statt den Zwischenstand des Admin-Eintrags stehen zu lassen
    const vorher = opt.adminId ? null : (await pool.query('SELECT durum, odeme_durum, hak_durum, belge_durum FROM siparis_iadeleri WHERE siparis_id=$1', [s.id]).catch(() => ({ rows: [] }))).rows[0];
    try {
      const i = await uygulaIc(siparisNo, opt);
      if (vorher && i && ['durum', 'odeme_durum', 'hak_durum', 'belge_durum'].some((k) => vorher[k] !== i[k])) {
        const kurz = (x) => ({ durum: x.durum, odeme: x.odeme_durum, hak: x.hak_durum, belge: x.belge_durum });
        await require('./sistemLog').yaz({ olay: 'iade.durum', hedefTip: 'siparis', hedefId: String(siparisNo), onceki: kurz(vorher), sonraki: kurz(i),
          yontem: 'SISTEM', kaynak: 'iade_devam', bagli: { olaylar: ['iade.uygula', 'iade.tekrar'] } });
      }
      return i;
    } catch (e) { abgleich = !!e.abgleich; throw e; }
  } finally {
    if (gesperrt) await c.query('SELECT pg_advisory_unlock($1, $2)', [KILIT, s.id]).catch(() => {});
    c.release();
    // 409 iade_durum: vielleicht ist die Zahlung beim Gateway schon erstattet → nach dem Entsperren abgleichen
    // (esitle kann über iade.tamam selbst uygula aufrufen und bräuchte dieselbe Sperre)
    if (abgleich) {
      const sn = (await pool.query('SELECT * FROM paket_siparisleri WHERE id=$1', [s.id]).catch(() => ({ rows: [] }))).rows[0];
      if (sn) await require('./gateway').esitle(sn).catch(() => {});
    }
  }
}

/**
 * Fix 4: Süper-Tage eines İlan zurücknehmen und den Stand davor liefern (für super_hareketleri.onceki_bitis).
 * Zeile wird gesperrt, damit „vorher“ und „nachher“ zusammenpassen. Rückgabe { uuid, boost_bitis, onceki_bitis } oder null.
 */
async function superKuerzen(c, ilanId, gun) {
  const { rows: [alt] } = await c.query(`SELECT boost_bitis FROM ilanlar WHERE id=$1 AND boost_type='super' AND boost_bitis IS NOT NULL FOR UPDATE`, [ilanId]);
  if (!alt) return null;
  const { rows: [il] } = await c.query(`UPDATE ilanlar SET boost_bitis = GREATEST(now(), boost_bitis - make_interval(days => $2))
     WHERE id=$1 AND boost_type='super' AND boost_bitis IS NOT NULL RETURNING uuid, boost_bitis`, [ilanId, gun]);
  return il ? { ...il, onceki_bitis: alt.boost_bitis } : null;
}

async function uygulaIc(siparisNo, { sebep, aciklama, adminId, yeniDeneme, tutar, kaynak } = {}) {
  const { rows: [s] } = await pool.query('SELECT * FROM paket_siparisleri WHERE siparis_no=$1', [String(siparisNo)]);
  if (!s) throw new IadeHata('Sipariş bulunamadı', 404);
  let { rows: [i] } = await pool.query('SELECT * FROM siparis_iadeleri WHERE siparis_id=$1', [s.id]);
  let yeni = false;
  if (yeniDeneme && !i) throw new IadeHata('Bu sipariş için iade kaydı yok', 404);
  // v1.102.3: gescheiterte Gateway-Zahlung nie still mit derselben iade_ref wiederholen (Gateway antwortet nur „tekrar hata“)
  if (i && !yeniDeneme && s.saglayici === 'cankartim_gateway' && i.odeme_durum === 'hata') throw new IadeHata(MSG_YENI_DENEME, 409);
  if (!i) {
    if (s.durum !== 'odendi') throw new IadeHata('Yalnız ödenmiş siparişler iade edilebilir (durum: ' + s.durum + ')', 409);
    if (!SEBEPLER.includes(sebep)) throw new IadeHata('Geçersiz iade sebebi');
    const gw = s.saglayici === 'cankartim_gateway';
    if (gw && !s.gateway_odeme_id) throw new IadeHata('Siparişte gateway ödeme numarası yok', 409);
    if (!gw && !s.iyzico_payment_id) throw new IadeHata('Siparişte iyzico ödeme numarası yok', 409);
    const ayniGun = s.odendi_at && istanbulGun(s.odendi_at) === istanbulGun(new Date());
    // Fix-Paket 2 (Punkt 17): Teilbetrag (Kunden-Storno mit İşlem masrafı). cancel storniert immer voll → bei Teil-İade refund.
    const odenen = Number(s.odenen_tutar || s.toplam);
    const istenen = tutar != null ? Math.round(Number(tutar) * 100) / 100 : odenen;
    if (!(istenen > 0) || istenen > odenen + 0.0001) throw new IadeHata('Geçersiz iade tutarı', 400);
    const kismi = istenen + 0.0001 < odenen;
    try {
      i = (await pool.query(`INSERT INTO siparis_iadeleri (siparis_id, tutar, sebep, aciklama, odeme_aksiyon, admin_id, durum, kaynak)
        VALUES ($1,$2,$3,$4,$5,$6,'isleniyor',$7) RETURNING *`,
      [s.id, istenen, sebep, aciklama ? String(aciklama).slice(0, 1000) : null, ayniGun && !kismi ? 'cancel' : 'refund', adminId || null,
        kaynak === 'musteri' ? 'musteri' : 'admin'])).rows[0];
    } catch (e) { if (e.code === '23505') throw new IadeHata('Bu sipariş için iade zaten başlatılmış', 409); throw e; }
    yeni = true;
    await olay(s.id, 'iade_baslatildi', { sebep, aksiyon: i.odeme_aksiyon, tutar: Number(i.tutar), admin_id: adminId || null,
      ...(kismi ? { kismi: true, odenen } : {}), ...(kaynak === 'musteri' ? { kaynak: 'musteri' } : {}) });
  } else if (i.durum === 'tamamlandi') {
    if (yeniDeneme) throw new IadeHata('İade zaten tamamlanmış; yeni deneme yapılmadı.', 409);
    return i;
  }
  // Fix 4: „deneme“ zählt nur echte Zahlungsversuche (Gateway/iyzico), nicht jeden Durchlauf (Webhook, Abgleich)
  const denemeZaehlen = (id) => pool.query('UPDATE siparis_iadeleri SET deneme=deneme+1 WHERE id=$1', [id]);

  // ── 1. Zahlung ──────────────────────────────────────────────────────────
  if (i.odeme_durum !== 'basarili' && s.saglayici === 'cankartim_gateway') {
    const G = require('./gateway');
    const cfg = await G.ayar();
    if (!cfg) { i = await iadeGuncelle(i.id, { odeme_durum: 'hata', odeme_hata: 'Gateway bağlı değil (Admin › Entegrasyonlar › Cankartim Ödeme Gateway)' }); return i; }
    // iade_ref: KB-IADE-<id> bzw. nach bestätigtem neuem Versuch KB-IADE-<id>-<n>. Ohne neuen Versuch (Verbindungsabbruch,
    // „bekliyor“) schickt eine Wiederholung dieselbe Referenz – das Gateway bucht nie doppelt.
    let onay = null;
    if (yeniDeneme) ({ i, onay } = await yeniDenemeHazirla(s, i, yeniDeneme));
    const ref = G.iadeRef(i);
    const deneme = await denemeBasla(s, i, ref, adminId || yeniDeneme?.adminId, onay);
    await denemeZaehlen(i.id);
    const r = await G.iadeBaslat(cfg, s, i);
    await denemeBitir(deneme, r);
    // Fix 4: iade_ref immer mit der gesendeten Gateway-Referenz füllen (vorher nur bei „Tekrar dene“ gesetzt)
    const ortak = { gateway_iade_id: r.iade_id || i.gateway_iade_id || null, gateway_belge: r.belge || i.gateway_belge || null,
      odeme_aksiyon: r.aksiyon || i.odeme_aksiyon, iade_ref: ref };
    const kayit = { kaynak: 'gateway', status: r.status, kod: r.kod || null, iade_id: r.iade_id, iade_ref: ref, tekrar: r.tekrar || undefined };

    if (r.sonuc === 'reddedildi' || r.sonuc === 'tutar') {
      // 409 iade_durum (nicht erstattbar) bzw. 422 iade_tutar (Betrag > bezahlt − erfolgreiche İade): kein Statuswechsel.
      // Ein eben erst angelegter Vorgang wird zurückgenommen (das Gateway hat dazu keinen Eintrag), ein bestehender
      // behält seinen Stand und bekommt nur die Meldung. Danach Abgleich (vielleicht ist schon erstattet).
      const msg = r.sonuc === 'tutar' ? MSG_IADE_TUTAR : MSG_IADE_DURUM;
      await olay(s.id, 'iade_reddedildi', { ...kayit, mesaj: r.hata || null });
      if (yeni) await pool.query('DELETE FROM siparis_iadeleri WHERE id=$1 AND odeme_durum<>$2', [i.id, 'basarili']);
      else await pool.query('UPDATE siparis_iadeleri SET odeme_hata=$2, iade_ref=COALESCE(iade_ref, $3), updated_at=now() WHERE id=$1', [i.id, msg, ref]);
      console.warn(`[iade] ${s.siparis_no} ${ref}: Gateway ${r.status} ${r.kod} – nichts geändert`);
      const e = new IadeHata(msg, r.sonuc === 'tutar' ? 422 : 409); e.abgleich = true; throw e;
    }
    if (r.sonuc === 'hata') {
      // 502 iade_hata (iyzico lehnte ab, Gateway-Eintrag durum "hata") bzw. 200 tekrar mit gespeichertem "hata"
      const txt = `Gateway: ${r.kod || 'iade_hata'} — ${r.hata || 'İade ödeme sisteminde başarısız oldu.'}`
        + `${r.tekrar ? ' (aynı iade_ref için kayıtlı sonuç, tekrar)' : ''} Hiçbir tutar iade edilmiş sayılmadı.`;
      i = await iadeGuncelle(i.id, { ...ortak, odeme_durum: 'hata', odeme_hata: txt.slice(0, 500) });
      await olay(s.id, 'iade_odeme_hata', { ...kayit, mesaj: r.hata || null });
      console.error(`[iade] ${s.siparis_no} ${ref}: Gateway ${r.status} ${r.kod}${r.tekrar ? ' (tekrar)' : ''} – Erstattung fehlgeschlagen, nichts erstattet`);
      return i;
    }
    if (r.sonuc === 'belirsiz') {
      // Keine verwertbare Antwort: weder erstattet noch gescheitert → Cron gleicht über GET /odeme/:id (iadeler[]) ab
      i = await iadeGuncelle(i.id, { ...ortak, odeme_durum: 'bekliyor',
        odeme_hata: `Gateway yanıtı alınamadı (${r.kod || r.durum || '—'}); durum otomatik sorgulanacak. Tekrar denemede aynı iade_ref (${ref}) kullanılır.`.slice(0, 500) });
      await olay(s.id, 'iade_odeme_bekliyor', { ...kayit, durum: r.durum || null });
      return i;
    }
    // 200 durum "tamam" (auch tekrar:true): erstattet. aksiyon cancel|refund, belge e_arsiv_iptal|iade_faturasi|manuel|yok
    i = await iadeGuncelle(i.id, { ...ortak, odeme_durum: 'basarili', odeme_hata: null, odeme_ref: r.iade_id ? String(r.iade_id).slice(0, 64) : i.odeme_ref,
      ...(['bekliyor', 'hata'].includes(i.belge_durum) ? gatewayBelge(r.belge, kismiMi(s, i)) : {}) });
    await olay(s.id, 'iade_odeme_basarili', { ...kayit, aksiyon: r.aksiyon, belge: r.belge, tutar: Number(i.tutar) });
  }
  // Zahlung per Webhook/Abgleich bestätigt (iade.tamam bzw. iadeler[]): belge aus dem Gateway-Rohwert übernehmen
  if (s.saglayici === 'cankartim_gateway' && i.odeme_durum === 'basarili' && !i.belge_aksiyon && i.gateway_belge && ['bekliyor', 'hata'].includes(i.belge_durum)) {
    i = await iadeGuncelle(i.id, gatewayBelge(i.gateway_belge, kismiMi(s, i)));
  }
  if (i.odeme_durum !== 'basarili') {
    const cfg = await B.iyzico.ayar();
    if (!cfg) { i = await iadeGuncelle(i.id, { odeme_durum: 'hata', odeme_hata: 'iyzico bağlı değil veya anahtar eksik (Admin › Entegrasyonlar › iyzico)' }); return i; }
    let d;
    await denemeZaehlen(i.id);
    try {
      d = i.odeme_aksiyon === 'cancel'
        ? await B.iyzico.odemeIptal(cfg, { paymentId: s.iyzico_payment_id, conversationId: s.siparis_no, reason: i.sebep, description: i.aciklama })
        : await B.iyzico.odemeIade(cfg, { paymentTransactionId: s.iyzico_payment_tx_id, price: Number(i.tutar), conversationId: s.siparis_no, reason: i.sebep, description: i.aciklama });
    } catch (e) { d = { status: 'failure', errorMessage: e.message }; }
    if (d.status !== 'success') {
      i = await iadeGuncelle(i.id, { odeme_durum: 'hata', odeme_hata: `${d.errorCode || ''} ${d.errorMessage || 'iyzico yanıtı başarısız'}`.trim().slice(0, 500) });
      await olay(s.id, 'iade_odeme_hata', { aksiyon: i.odeme_aksiyon, kod: d.errorCode || null, mesaj: d.errorMessage || null });
      return i;
    }
    i = await iadeGuncelle(i.id, { odeme_durum: 'basarili', odeme_hata: null, odeme_ref: String(d.paymentId || d.paymentTransactionId || s.iyzico_payment_id).slice(0, 64) });
    await olay(s.id, 'iade_odeme_basarili', { aksiyon: i.odeme_aksiyon, tutar: Number(i.tutar), ref: i.odeme_ref, sandbox: !!cfg.sandbox });
  }

  // ── 2. Hak (Abo / Kredi) + Bestellstatus ───────────────────────────────
  if (i.hak_durum !== 'basarili') {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const detay = {};
      if (s.abonelik_id) {
        await c.query(`UPDATE abonelikler SET durum='iade', bitis=LEAST(COALESCE(bitis, now()::timestamp), now()::timestamp), ilan_hakki_kalan=0 WHERE id=$1`, [s.abonelik_id]);
        detay.abonelik_id = s.abonelik_id;
      }
      if (s.kalem_tipi === 'kredi' && s.kredi_hareket_id) {
        const kt = Number(s.urun_snapshot?.kredi_tutari || 0);
        const { rows: [u] } = await c.query('SELECT COALESCE(kredi_bakiye,0)::numeric AS b FROM users WHERE id=$1 FOR UPDATE', [s.user_id]);
        const dus = Math.min(kt, Math.max(0, Number(u?.b || 0)));
        await c.query('UPDATE users SET kredi_bakiye=COALESCE(kredi_bakiye,0)-$1 WHERE id=$2', [dus, s.user_id]);
        await c.query(`INSERT INTO kredi_hareketler (user_id, tutar, tip, aciklama) VALUES ($1,$2,'iade',$3)`, [s.user_id, -dus, `İade ${s.siparis_no}: ${dus} TL kredi geri alındı${dus < kt ? ` (${kt - dus} TL önceden kullanılmış)` : ''}`]);
        Object.assign(detay, { kredi_tutari: kt, geri_alinan: dus, kullanilmis: kt - dus });
      }
      // Sitzung 21: Süper İlan – gekaufte Tage wieder abziehen (frühestens jetzt), Kontingent sperren
      if (s.kalem_tipi === 'super' && s.ilan_id) {
        const gun = Number(s.urun_snapshot?.gun || 0);
        const il = await superKuerzen(c, s.ilan_id, gun);
        if (il) {
          await c.query(`INSERT INTO super_hareketleri (ilan_id, user_id, kaynak, siparis_id, gun, onceki_bitis, yeni_bitis) VALUES ($1,$2,'iade',$3,$4,$5,$6)`,
            [s.ilan_id, s.user_id, s.id, -gun, il.onceki_bitis, il.boost_bitis]);
          Object.assign(detay, { super_ilan_id: s.ilan_id, super_gun_geri: gun, yeni_bitis: il.boost_bitis });
          detay._uuids = [String(il.uuid)];
        }
      }
      // Fix-Paket 2 (Punkt 17): Sammelkasse – je Zeile die gebuchten Tage zurücknehmen (fehlte bisher ganz)
      if (s.kalem_tipi === 'super_sepet') {
        const { rows: kl } = await c.query('SELECT id, ilan_id, gun FROM siparis_kalemleri WHERE siparis_id=$1 AND uygulandi_at IS NOT NULL AND ilan_id IS NOT NULL ORDER BY sira', [s.id]);
        detay.kalemler = []; detay._uuids = [];
        for (const k of kl) {
          const il = await superKuerzen(c, k.ilan_id, Number(k.gun));
          if (!il) { detay.kalemler.push({ ilan_id: k.ilan_id, super_yok: true }); continue; }
          await c.query(`INSERT INTO super_hareketleri (ilan_id, user_id, kaynak, siparis_id, gun, onceki_bitis, yeni_bitis) VALUES ($1,$2,'iade',$3,$4,$5,$6)`,
            [k.ilan_id, s.user_id, s.id, -Number(k.gun), il.onceki_bitis, il.boost_bitis]);
          detay.kalemler.push({ ilan_id: k.ilan_id, super_gun_geri: Number(k.gun), yeni_bitis: il.boost_bitis });
          detay._uuids.push(String(il.uuid));
        }
      }
      // Süper sofort beenden, wenn keine Resttage (aus anderen Bestellungen) bleiben: gelber Rahmen weg, İlan bleibt
      // als normales İlan veröffentlicht (nur boost_* wird zurückgesetzt, ilan_durum unverändert)
      if (detay._uuids && detay._uuids.length) {
        const { rows: bitti } = await c.query(`UPDATE ilanlar SET boost_type=NULL, boost_kalan_gun=0, super_uyari_at=NULL, updated_at=now()
           WHERE uuid = ANY($1::uuid[]) AND boost_type='super' AND boost_bitis <= now() RETURNING id`, [detay._uuids]);
        detay.super_bitti = bitti.map((r) => r.id);
        await c.query(`UPDATE ilanlar SET boost_kalan_gun = GREATEST(0, CEIL(EXTRACT(EPOCH FROM (boost_bitis - now())) / 86400))::int
           WHERE uuid = ANY($1::uuid[]) AND boost_type='super'`, [detay._uuids]);
      }
      if (s.kalem_tipi === 'super_kurumsal') {
        const { rows: [k] } = await c.query(`UPDATE super_kontingent SET iptal_at=now(), birim_kalan=0 WHERE siparis_id=$1 AND iptal_at IS NULL
           RETURNING id, birim_toplam, birim_kalan`, [s.id]);
        if (k) Object.assign(detay, { kontingent_id: k.id, kontingent_iptal: true });
      }
      // Kupon (08.12.2026): Nutzung zurückgeben
      if (s.kupon_id) detay.kupon_geri = await require('./kupon').iadeEt(c, s.id);
      // Fix 4: Kunden-Stornierung setzt zusätzlich iptal_at (Zeitpunkt der Stornierung), Admin-İade nur iade_at
      await c.query(`UPDATE paket_siparisleri SET durum='iade', iade_at=now(), durum_sebebi=$2,
          iptal_at = CASE WHEN $3::boolean THEN COALESCE(iptal_at, now()) ELSE iptal_at END, updated_at=now() WHERE id=$1`,
        [s.id, 'iade: ' + i.sebep, i.kaynak === 'musteri']);
      await c.query('COMMIT');
      // Süper: Index nachziehen (läuft der Rest jetzt sofort ab, setzt der Cron boost_type zurück)
      if (detay._uuids) { const us = detay._uuids; delete detay._uuids; for (const u of us) { try { await require('./meiliSync').syncListing(u); } catch { /* egal */ } } }
      i = await iadeGuncelle(i.id, { hak_durum: 'basarili', hak_detay: detay });
      await olay(s.id, 'iade_hak_geri_alindi', detay);
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      i = await iadeGuncelle(i.id, { hak_durum: 'hata' });
      await olay(s.id, 'iade_hak_hata', { mesaj: e.message });
      return i;
    } finally { c.release(); }
  }

  // ── 3. Beleg ───────────────────────────────────────────────────────────
  if (['bekliyor', 'hata'].includes(i.belge_durum)) {
    const sn = (await pool.query('SELECT * FROM paket_siparisleri WHERE id=$1', [s.id])).rows[0];
    if (kismiMi(sn, i)) {
      // Fix-Paket 2: Teil-İade (Kunden-Storno mit İşlem masrafı) – Rechnung bleibt, iade faturası nur über den erstatteten Teil
      i = await iadeGuncelle(i.id, { belge_aksiyon: 'manuel', belge_durum: 'manuel', belge_hata: MSG_KISMI_BELGE });
      await olay(s.id, 'iade_belge_manuel', { kismi: true, tutar: Number(i.tutar), odenen: Number(sn.odenen_tutar || sn.toplam) });
    } else if (sn.saglayici === 'cankartim_gateway') {
      // Storno macht das Gateway; erledigt, sobald fatura.iptal kam (fatura_durum='iptal') oder kein Beleg existiert
      if (sn.fatura_durum === 'iptal' || (!sn.fatura_uuid && !sn.fatura_no)) {
        if (sn.fatura_durum !== 'iptal') await pool.query(`UPDATE paket_siparisleri SET fatura_durum='iptal', fatura_hata=NULL, fatura_sonraki_deneme=NULL WHERE id=$1`, [s.id]);
        i = await iadeGuncelle(i.id, { belge_durum: i.belge_aksiyon === 'e_arsiv_iptal' && sn.fatura_uuid ? 'basarili' : 'gerekmez',
          belge_aksiyon: i.belge_aksiyon || 'gerekmez', belge_hata: null });
      }
    } else if (!sn.fatura_uuid) {
      // Noch kein e-Beleg: Rechnung entfällt; ein bereits angelegter KolayBi-Entwurf ist kein GİB-Beleg
      await pool.query(`UPDATE paket_siparisleri SET fatura_durum='iptal', fatura_hata=NULL, fatura_sonraki_deneme=NULL WHERE id=$1`, [s.id]);
      i = await iadeGuncelle(i.id, { belge_aksiyon: 'gerekmez', belge_durum: 'gerekmez', belge_hata: sn.kolaybi_belge_id ? `KolayBi taslağı ${sn.kolaybi_belge_id} GİB’e gönderilmemişti; KolayBi’de elle silinebilir` : null });
    } else if (sn.fatura_senaryo && sn.fatura_senaryo !== 'EARSIVFATURA') {
      i = await iadeGuncelle(i.id, { belge_aksiyon: 'manuel', belge_durum: 'manuel',
        belge_hata: `e-Fatura ${sn.fatura_no || sn.fatura_uuid}: iptal API ile yapılamaz. Alıcı iade faturası düzenlemeli veya KolayBi/GİB üzerinden elle işlem yapılmalı.` });
      await olay(s.id, 'iade_belge_manuel', { fatura_no: sn.fatura_no });
    } else {
      const a = await B.kolaybi.ayar();
      if (a.durum !== 'hazir') {
        i = await iadeGuncelle(i.id, { belge_aksiyon: 'e_arsiv_iptal', belge_durum: 'hata', belge_hata: 'KolayBi bağlı değil — e-Arşiv iptali bekliyor' });
      } else {
        try {
          await B.kolaybi.eArsivIptal(a.cfg, sn.kolaybi_belge_id, sn.fatura_senaryo, { siparisId: s.id });
          await pool.query(`UPDATE paket_siparisleri SET fatura_durum='iptal', updated_at=now() WHERE id=$1`, [s.id]);
          i = await iadeGuncelle(i.id, { belge_aksiyon: 'e_arsiv_iptal', belge_durum: 'basarili', belge_hata: null });
          await olay(s.id, 'iade_earsiv_iptal', { fatura_no: sn.fatura_no });
        } catch (e) {
          i = await iadeGuncelle(i.id, { belge_aksiyon: 'e_arsiv_iptal', belge_durum: 'hata', belge_hata: e.message.slice(0, 500) });
          await olay(s.id, 'iade_belge_hata', { mesaj: e.message });
        }
      }
    }
  }

  // ── 4. Bildirim (nicht entscheidend für den Gesamtstatus) ─────────────
  // Fix-Paket 2: zuerst In-App-Bildirim (+ Push) „İade yapıldı“ – genau einmal je Bestellung,
  // auch für Testkonten (die bekommen keine Mail und sonst gar keine Rückmeldung).
  // Fix 4: merken, ob die In-App-Meldung (+ Push) raus ist – bildirim_durum zeigt dann „basarili“, auch wenn die Mail entfällt
  let uygulamaBildirimi = false;
  if (i.bildirim_durum === 'bekliyor' || i.bildirim_durum === 'hata') uygulamaBildirimi = await iadeBildirimi(s, i);
  // Fix 3 (Punkt 12): Süper durch İade/Storno beendet oder gekürzt → eigene Meldung (statt später „Süper İlan süren bitti“)
  await superIptalBildirimi(s, i);
  if (i.bildirim_durum === 'bekliyor' || i.bildirim_durum === 'hata') {
    // Fix-Paket 2 (E2E2 Befund 13): wie Fatura-Mail nie an Testkonten/Testadressen; protokolliert in siparis_olaylari
    const BM = require('./bilgiMail');
    const u = await BM.alici(s.user_id).catch(() => null);
    const testHesap = !!(u ? u.test_verisi : s.test_verisi);
    if (s.fatura_eposta && !BM.mailErlaubt(s.fatura_eposta, testHesap)) {
      await olay(s.id, 'iade_mail_atlandi', { sebep: 'test_hesabi_veya_adres', adres_test: BM.TEST_ADRES.test(String(s.fatura_eposta)), hesap_test: testHesap });
      i = await iadeGuncelle(i.id, { bildirim_durum: uygulamaBildirimi ? 'basarili' : 'gerekmez' });
    } else if (!s.fatura_eposta) i = await iadeGuncelle(i.id, { bildirim_durum: uygulamaBildirimi ? 'basarili' : 'gerekmez' });
    else {
      const tl = Number(i.tutar).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const r = await B.mail({ to: s.fatura_eposta, subject: `İade işleminiz — ${s.siparis_no} · Kap Beni`,
        html: `<div style="font-family:Arial,sans-serif;line-height:1.6"><p>Merhaba,</p><p><b>${s.siparis_no}</b> numaralı siparişiniz (${String(s.urun_adi).replace(/[<>&]/g, '')}) için <b>${tl} TL</b> iade işlemi ödeme kuruluşuna iletildi. Tutarın kartınıza yansıma süresi bankanıza bağlıdır.</p>${kismiMi(s, i) ? `<p>Ödenen ${Number(s.odenen_tutar || s.toplam).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL tutardan ${(Number(s.odenen_tutar || s.toplam) - Number(i.tutar)).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL işlem masrafı (ödeme kuruluşu vb.) kesilmiştir.</p>` : ''}<p>İlgili paket/kredi hesabınızdan kaldırılmıştır.</p><p style="font-size:12px;color:#666">Compendus Bilişim Teknolojileri İthalat ve İhracat Ltd. Şti. · Kap Beni</p></div>` }).catch((e) => ({ gonderildi: false, hata: e.message }));
      i = await iadeGuncelle(i.id, { bildirim_durum: r && r.gonderildi ? 'basarili' : 'hata' });
      await olay(s.id, r && r.gonderildi ? 'iade_mail_gonderildi' : 'iade_mail_hata', { kanal: r?.kanal || null, hata: r?.hata || null, atlandi: r?.atlandi || null });
    }
  }
  return i;
}

/** In-App-Bildirim + Push „İade yapıldı“ (Fix-Paket 2). Doppelt-Schutz über bildirimler (tip iade, kaynak siparis). Wirft nie.
 *  Rückgabe (Fix 4): true = Meldung liegt beim Kunden (neu angelegt oder schon vorhanden), false = nicht zugestellt. */
async function iadeBildirimi(s, i) {
  try {
    const { rows } = await pool.query("SELECT 1 FROM bildirimler WHERE user_id=$1 AND tip='iade' AND kaynak_tip='siparis' AND kaynak_id=$2 LIMIT 1", [s.user_id, s.id]);
    if (rows[0]) return true;
    const tutar = Number(i.tutar).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL';
    // Texte = Vorlagen in Kapbeni_Prod lib/bildirimMetin.ts (dort übersetzt angezeigt)
    await require('./bildirim').gonder({ userId: s.user_id, tip: 'iade', kaynakTip: 'siparis', kaynakId: s.id,
      baslik: `İade yapıldı: ${tutar}`,
      icerik: `${s.siparis_no} numaralı siparişinizin tutarı ödeme kuruluşuna iade edildi. Kartınıza yansıma süresi bankanıza bağlıdır.`,
      link: '/#/panel/paketler',
      push: { tur: 'hesap', metin: { anahtar: 'iade_yapildi', p: { tutar, siparis: s.siparis_no } }, olay: `iade:${s.id}` } });
    await olay(s.id, 'iade_bildirim', { kanal: 'uygulama' });
    const { rows: da } = await pool.query("SELECT 1 FROM bildirimler WHERE user_id=$1 AND tip='iade' AND kaynak_tip='siparis' AND kaynak_id=$2 LIMIT 1", [s.user_id, s.id]);
    return !!da[0];
  } catch (e) { console.error('[iade] bildirim', e.message); return false; }
}

/**
 * Fix 3 (Punkt 12): Meldung „Süper İlan iptal edildi“ je betroffenem İlan, wenn eine İade/ein Kunden-Storno die
 * Süper-Tage zurückgenommen hat. Endet Süper sofort → „iptal edildi“, bleiben Tage aus anderen Bestellungen →
 * „süresi kısaldı“. Genau einmal je Bestellung (siparis_olaylari 'super_iptal_bildirim'). Wirft nie.
 * Texte = Vorlagen in Kapbeni_Prod lib/bildirimMetin.ts (dort übersetzt angezeigt), Push in pushMetin.js.
 */
async function superIptalBildirimi(s, i) {
  try {
    const d = i && i.hak_detay;
    if (!d || i.hak_durum !== 'basarili') return;
    const ilanIds = [];
    if (d.super_ilan_id) ilanIds.push(Number(d.super_ilan_id));
    for (const k of d.kalemler || []) if (k.ilan_id && !k.super_yok) ilanIds.push(Number(k.ilan_id));
    if (!ilanIds.length) return;
    const { rows: schon } = await pool.query("SELECT 1 FROM siparis_olaylari WHERE siparis_id=$1 AND olay='super_iptal_bildirim' LIMIT 1", [s.id]);
    if (schon[0]) return;
    const { rows } = await pool.query(
      `SELECT id, uuid, baslik, (boost_type='super' AND boost_bitis > now()) AS hala_super FROM ilanlar WHERE id = ANY($1::int[])`, [[...new Set(ilanIds)]]);
    const B2 = require('./bildirim');
    const tutar = Number(i.tutar).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL';
    for (const r of rows) {
      const ilan = B2.kisalt(r.baslik, 60);
      const kisaldi = !!r.hala_super;
      await B2.gonder({ userId: s.user_id, tip: 'super_iptal', kaynakTip: 'ilan', kaynakId: r.id,
        baslik: kisaldi ? 'Süper İlan süren kısaldı' : 'Süper İlan iptal edildi',
        icerik: kisaldi
          ? `"${ilan}" ilanının Süper İlan süresi ${s.siparis_no} numaralı siparişin iadesi nedeniyle kısaldı. Ücret iadesi: ${tutar}.`
          : `"${ilan}" ilanının Süper İlan’ı ${s.siparis_no} numaralı siparişin iadesi nedeniyle sona erdi. Ücret iadesi: ${tutar}. İlanın normal şekilde yayında kalmaya devam ediyor.`,
        link: '/#/panel/paketler',
        push: { tur: 'hesap', metin: { anahtar: kisaldi ? 'super_kisaldi' : 'super_iptal', p: { ilan, siparis: s.siparis_no, tutar } }, olay: `super_iptal:${s.id}:${r.id}` } });
    }
    await olay(s.id, 'super_iptal_bildirim', { ilanlar: rows.map((r) => r.id) });
  } catch (e) { console.error('[iade] super_iptal', e.message); }
}

module.exports = { uygula, superIptalBildirimi, SEBEPLER, SEBEP_AD, genelDurum, IadeHata, B, ONAY_METNI, REF_RE, aktuelleRef };
