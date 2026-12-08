// ════════════════════════════════════════════════════════════════════════════
//  KDV-Rechnung für Kap-Beni-Leistungen (Burak 07.12.2026: „Preise + 20 % KDV“).
//
//  Die Admin-Preise (super_fiyatlar.fiyat) sind NETTO. Brutto wird JE ZEILE gebildet:
//    netto auf 2 Stellen runden → × 1,2 → auf 2 Stellen runden.
//  Gerechnet wird ausschließlich in Kuruş (Integer), damit keine Fließkomma-Reste entstehen.
//  netto_kurus × 12 / 10: 12 × n ist gerade, die Einerstelle also nie 5 → es gibt keinen
//  Halbfall, Math.round ist eindeutig.
//
//  Sammelbestellung (Abstimmung 35-CNKRT, 24-audit-freitext-cankartim.md Nachtrag, und
//  Kupon-Audit 24-audit-kupon-cankartim.md Nachtrag):
//   - Positionen bleiben beim vollen Listenpreis: netto = Listenpreis, tutar = netto × 1,2 je Zeile.
//   - Kopf: kupon_kod, indirim_netto (Belegrabatt, heute immer 0), matrah = Σ netto − indirim_netto,
//     kdv, toplam (= iyzico-Betrag = odenen_tutar).
//   - Ohne Rabatt: toplam = Σ Zeilen-tutar, kdv = Σ Zeilen-KDV (= toplam − matrah).
//   - Mit Rabatt (Kupon, lib/kupon.js seit 08.12.2026): kdv = matrah × 0,2 gerundet, toplam = matrah + kdv.
//     Beispiel 49/149/349 netto, 10 %: İskonto 54,70, Matrah 492,30, KDV 98,46, Toplam 590,76.
// ════════════════════════════════════════════════════════════════════════════
const KDV_ORANI = 20;

/** TL (Zahl oder Text) → Kuruş (Integer), kaufmännisch gerundet. */
function kurus(tl) {
  const n = Number(tl);
  if (!Number.isFinite(n)) return 0;
  // toFixed vermeidet 1.005*100 = 100.49999…
  return Math.round(Number((n * 100).toFixed(4)));
}
/** Kuruş → TL als Zahl mit höchstens 2 Nachkommastellen. */
const tl = (k) => Math.round(Number(k)) / 100;
/** Kuruş → "418.80" (Gateway-/iyzico-Format). */
const tlStr = (k) => (Math.round(Number(k)) / 100).toFixed(2);

/** Brutto einer Zeile in Kuruş aus Netto in Kuruş. */
function bruttoKurus(nettoKurus, oran = KDV_ORANI) {
  return Math.round((Math.round(nettoKurus) * (100 + Number(oran))) / 100);
}

/** Eine Zeile: netto (TL) × adet → { netto_kurus, kdv_kurus, tutar_kurus, kdv_orani } */
function satir(nettoTl, adet = 1, oran = KDV_ORANI) {
  const n = kurus(nettoTl) * Math.max(1, Math.trunc(Number(adet) || 1));
  const b = bruttoKurus(n, oran);
  return { netto_kurus: n, kdv_kurus: b - n, tutar_kurus: b, kdv_orani: Number(oran) };
}

/** Brutto in TL zu einem Netto in TL (für Anzeigen/Preislisten). */
const bruttoTl = (nettoTl, oran = KDV_ORANI) => tl(bruttoKurus(kurus(nettoTl), oran));

/**
 * Kopfbeträge einer Bestellung aus ihren Zeilen.
 * satirlar = [{ netto_kurus, kdv_kurus, tutar_kurus }], indirimNettoKurus = Belegrabatt (Kupon, heute 0).
 * → { netto_toplam_kurus, indirim_netto_kurus, matrah_kurus, kdv_kurus, toplam_kurus }
 */
function belge(satirlar, { indirimNettoKurus = 0, oran = KDV_ORANI } = {}) {
  const netto = satirlar.reduce((a, s) => a + s.netto_kurus, 0);
  const ind = Math.max(0, Math.min(Math.round(indirimNettoKurus) || 0, netto));
  const matrah = netto - ind;
  let kdv; let toplam;
  if (ind === 0) {
    toplam = satirlar.reduce((a, s) => a + s.tutar_kurus, 0);
    kdv = toplam - matrah;
  } else {
    kdv = Math.round((matrah * Number(oran)) / 100);
    toplam = matrah + kdv;
  }
  return { netto_toplam_kurus: netto, indirim_netto_kurus: ind, matrah_kurus: matrah, kdv_kurus: kdv, toplam_kurus: toplam };
}

/**
 * Felder für paket_siparisleri einer Ein-Zeilen-Bestellung aus dem Netto-Listenpreis
 * (Ersatz für paketSiparis.tutarlar() bei Netto-Preisen). liste_fiyati/toplam brutto, ara_toplam netto.
 */
function tutarlarNetto(nettoTl, oran = KDV_ORANI, indirimNettoKurus = 0) {
  const s = satir(nettoTl, 1, oran);
  return kopfAusZeilen([s], indirimNettoKurus, oran);
}

/**
 * Kopf-Felder für paket_siparisleri aus Zeilen (Kuruş) + Belegrabatt (Kupon, netto).
 * liste_fiyati = Brutto vor Rabatt, indirim = Brutto-Differenz (Anzeige), ara_toplam = matrah (netto nach Rabatt).
 */
function kopfAusZeilen(satirlar, indirimNettoKurus = 0, oran = KDV_ORANI) {
  const b = belge(satirlar, { indirimNettoKurus, oran });
  const listeBrutto = satirlar.reduce((a, s) => a + s.tutar_kurus, 0);
  return { liste_fiyati: tl(listeBrutto), indirim: tl(listeBrutto - b.toplam_kurus), toplam: tl(b.toplam_kurus), ara_toplam: tl(b.matrah_kurus),
    kdv_orani: Number(oran), kdv_tutari: tl(b.kdv_kurus), netto_toplam: tl(b.netto_toplam_kurus), indirim_netto: tl(b.indirim_netto_kurus),
    matrah: tl(b.matrah_kurus), toplam_kurus: b.toplam_kurus };
}

module.exports = { KDV_ORANI, kurus, tl, tlStr, bruttoKurus, satir, bruttoTl, belge, tutarlarNetto, kopfAusZeilen };
