// ════════════════════════════════════════════════════════════════════════════
//  Begriffe, die auf Kap-Beni-Flächen (Vitrin/Slider, später weitere Texte) nicht
//  vorkommen dürfen (Burak 02.12.2026). Kap Beni ist nur die Plattform: keine
//  güvence/güvenli ödeme/Treuhand/Kargo takibi, keine Zahlung über die Plattform
//  (taksit, cüzdan), keine Vorabprüfung („incelenir“), kein „Hemen Al“, keine alte
//  Marke „Sattım Gitti“, keine unbelegten Größenangaben („milyon“, „en büyük“).
//  Dieselbe Liste steht im Frontend in components/kb/KbHero.tsx (YASAKLI) —
//  bei Änderungen beide Stellen anpassen.
// ════════════════════════════════════════════════════════════════════════════
const YASAKLI = [
  ['güven', /g[üu]ven/i],            // güvence, güvenli, güvende
  ['cüzdan', /c[üu]zdan/i],
  ['taksit', /taksit/i],
  ['Sattım Gitti', /satt[ıi]m\s*gitti/i],
  ['milyon', /milyon/i],
  ['en büyük', /en\s+b[üu]y[üu]k/i],
  ['Hemen Al', /hemen\s+al\b/i],
  ['ödeme', /[öo]deme/i],             // güvenli ödeme, ödeme koruması …
  ['kargo takibi', /kargo\s+takib/i],
  ['Treuhand / emanet', /treuhand|emanet\s+hesab/i],
  ['incelenir', /incelen/i],          // „ilan incelenir“, „incelendikten sonra“
  ['selfie', /selfie|[öo]z[çc]ekim/i],
  // D3: unbelegte Preis-/Spar-Werbung (hero_slider 2 und 7)
  ['en iyi fiyat', /en\s+iyi\s+fiyat/i],
  ['tasarruf', /tasarruf/i],
];

/** Liefert die gefundenen Begriffe (leer = erlaubt). */
function yasakliBul(...metinler) {
  const t = metinler.filter(Boolean).join(' ');
  return YASAKLI.filter(([, re]) => re.test(t)).map(([ad]) => ad);
}

module.exports = { yasakliBul, YASAKLI };
