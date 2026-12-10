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
//     Fix 15: bei mehreren Zeilen gleicht belgeAusgleich() die Zeilen-Netto so an, dass matrah = Netto zur Brutto-Summe
//     (Gateway-Regel, KDV auf den Beleg); Zeilen-Brutto bleibt der Shop-Preis.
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

/**
 * Fix 12 (10.12.2026): Zeile aus einem BRUTTOPREIS (inkl. KDV, so steht er seit Fix 12 in super_fiyatlar.brutto_fiyat).
 * tutar = brutto exakt; netto = brutto ÷ (1 + Satz) auf Kuruş gerundet; kdv = tutar − netto.
 * Beispiel 29,00 → netto 24,17, KDV 4,83. Damit kommen 29 / 99 / 349 TL genau so an der Kasse an.
 */
function satirBrutto(bruttoTl, adet = 1, oran = KDV_ORANI) {
  const b = kurus(bruttoTl) * Math.max(1, Math.trunc(Number(adet) || 1));
  const n = nettoAusBrutto(b, oran);
  return { netto_kurus: n, kdv_kurus: b - n, tutar_kurus: b, kdv_orani: Number(oran) };
}
/** Netto (Kuruş) zu Brutto (Kuruş), so gewählt, dass bruttoKurus(netto) wieder genau brutto ergibt (Gateway-Regel je Zeile). */
function nettoAusBrutto(bKurus, oran = KDV_ORANI) {
  const n = Math.round((bKurus * 100) / (100 + Number(oran)));
  for (const x of [n, n - 1, n + 1]) if (bruttoKurus(x, oran) === bKurus) return x;
  return n;
}
/** Lässt sich der Bruttopreis exakt aus einem Netto bilden? (Admin-Prüfung, sonst weicht die Kasse um 1 Kuruş ab) */
const bruttoPasst = (bruttoTl, oran = KDV_ORANI) => bruttoKurus(nettoAusBrutto(kurus(bruttoTl), oran), oran) === kurus(bruttoTl);

/**
 * Fix 15 (10.12.2026, Burak „Ja, angleichen“): Belegausgleich für Sammelbestellungen OHNE Kupon.
 * Das Gateway rechnet die KDV auf den Beleg: netto = Netto zur Brutto-Summe (round(netto × 1,2) = toplam), KDV = toplam − netto.
 * Mit der KDV je Zeile (satirBrutto) kann Σ netto um 1–2 Kuruş davon abweichen (29 + 99 + 29: 130,84 statt 130,83),
 * dann stimmen Netto/KDV der Gateway-Sammelzeile nicht mit der Rechnung überein. Deshalb wird die Differenz hier auf
 * die Zeilen verteilt: je betroffener Zeile 1 Kuruş vom Netto zur KDV (bzw. umgekehrt). Das Brutto jeder Zeile
 * (= Shop-Preis 29 / 99 / 349 …) bleibt unverändert, ebenso die Brutto-Summe. Danach gilt:
 *   Σ Zeilen-netto = Beleg-netto (Gateway), Σ Zeilen-KDV = Beleg-KDV (Gateway), Σ Zeilen-tutar = toplam.
 * Reihenfolge: zuerst die Zeilen, deren Netto beim Runden am stärksten auf- (bzw. ab-)gerundet wurde; bei Gleichstand
 * die hintere Zeile (Rundungsausgleich auf der letzten Position). Brutto-Summe nicht darstellbar (≡ 3 mod 6 Kuruş bei
 * 20 %) → keine Änderung (die Kasse blockiert solche Beträge ohnehin, gateway.odemeBaslat).
 * satirlar = [{ netto_kurus, kdv_kurus, tutar_kurus, ... }] → neue Liste (Kopien), geänderte Zeilen mit ausgleich_kurus (−1/+1 …).
 */
function belgeAusgleich(satirlar, oran = KDV_ORANI) {
  const liste = satirlar.map((s) => ({ ...s }));
  if (liste.length < 2) return liste;
  const toplam = liste.reduce((a, s) => a + s.tutar_kurus, 0);
  const ziel = nettoAusBrutto(toplam, oran);
  if (bruttoKurus(ziel, oran) !== toplam) return liste;
  let d = liste.reduce((a, s) => a + s.netto_kurus, 0) - ziel;
  if (d === 0) return liste;
  const p = 100 + Number(oran);
  // Rundungsrest je Zeile (skaliert, ganzzahlig): > 0 = Netto wurde aufgerundet
  const rest = (s) => s.netto_kurus * p - s.tutar_kurus * 100;
  const idx = liste.map((_, i) => i);
  const schritt = d > 0 ? -1 : 1;
  idx.sort((a, b) => (d > 0 ? rest(liste[b]) - rest(liste[a]) : rest(liste[a]) - rest(liste[b])) || b - a);
  for (let n = 0; d !== 0 && n < 1000; n++) {
    const s = liste[idx[n % idx.length]];
    s.netto_kurus += schritt; s.kdv_kurus -= schritt;
    s.ausgleich_kurus = (s.ausgleich_kurus || 0) + schritt;
    d += schritt;
  }
  return liste;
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

/** Fix 12: wie tutarlarNetto, aber aus dem Bruttopreis (Ein-Zeilen-Bestellung). */
function tutarlarBrutto(bruttoTl, oran = KDV_ORANI, indirimNettoKurus = 0) {
  return kopfAusZeilen([satirBrutto(bruttoTl, 1, oran)], indirimNettoKurus, oran);
}

/**
 * Fix 12, Startaktion: Kopf mit 100 % Belegrabatt. Zeilen bleiben beim Listenpreis (Dokumentation des Normalpreises),
 * matrah = kdv = toplam = 0. Nur für Bestellungen mit kampanya=true.
 */
function kopfKampanya(satirlar, oran = KDV_ORANI) {
  const netto = satirlar.reduce((a, s) => a + s.netto_kurus, 0);
  const liste = satirlar.reduce((a, s) => a + s.tutar_kurus, 0);
  return { liste_fiyati: tl(liste), indirim: tl(liste), toplam: 0, ara_toplam: 0, kdv_orani: Number(oran), kdv_tutari: 0,
    netto_toplam: tl(netto), indirim_netto: tl(netto), matrah: 0, toplam_kurus: 0 };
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

module.exports = { KDV_ORANI, kurus, tl, tlStr, bruttoKurus, satir, satirBrutto, nettoAusBrutto, bruttoPasst, belgeAusgleich, bruttoTl, belge, tutarlarNetto, tutarlarBrutto, kopfKampanya, kopfAusZeilen };
