// ════════════════════════════════════════════════════════════════════════════
//  Ländercodes für die Kimlik-Kontrolle (Sitzung 26, NFC für alle eMRTD nach ICAO 9303).
//  Die MRZ nennt den Ausstellerstaat mit drei Buchstaben (ISO 3166-1 alpha-3, ICAO Doc 9303
//  Teil 3, dazu ICAO-Sondercodes wie „D“ für Deutschland), die Zertifikate (DSC/CSCA) mit zwei
//  Buchstaben (C=…). Diese Tabelle verbindet beide, damit der Server prüfen kann, dass das
//  Dokument vom selben Staat signiert wurde, den die MRZ nennt.
// ════════════════════════════════════════════════════════════════════════════

const ISO = `AFG:AF ALA:AX ALB:AL DZA:DZ ASM:AS AND:AD AGO:AO AIA:AI ATA:AQ ATG:AG ARG:AR ARM:AM ABW:AW AUS:AU
AUT:AT AZE:AZ BHS:BS BHR:BH BGD:BD BRB:BB BLR:BY BEL:BE BLZ:BZ BEN:BJ BMU:BM BTN:BT BOL:BO BES:BQ BIH:BA
BWA:BW BVT:BV BRA:BR IOT:IO BRN:BN BGR:BG BFA:BF BDI:BI CPV:CV KHM:KH CMR:CM CAN:CA CYM:KY CAF:CF TCD:TD
CHL:CL CHN:CN CXR:CX CCK:CC COL:CO COM:KM COG:CG COD:CD COK:CK CRI:CR CIV:CI HRV:HR CUB:CU CUW:CW CYP:CY
CZE:CZ DNK:DK DJI:DJ DMA:DM DOM:DO ECU:EC EGY:EG SLV:SV GNQ:GQ ERI:ER EST:EE SWZ:SZ ETH:ET FLK:FK FRO:FO
FJI:FJ FIN:FI FRA:FR GUF:GF PYF:PF ATF:TF GAB:GA GMB:GM GEO:GE DEU:DE GHA:GH GIB:GI GRC:GR GRL:GL GRD:GD
GLP:GP GUM:GU GTM:GT GGY:GG GIN:GN GNB:GW GUY:GY HTI:HT HMD:HM VAT:VA HND:HN HKG:HK HUN:HU ISL:IS IND:IN
IDN:ID IRN:IR IRQ:IQ IRL:IE IMN:IM ISR:IL ITA:IT JAM:JM JPN:JP JEY:JE JOR:JO KAZ:KZ KEN:KE KIR:KI PRK:KP
KOR:KR KWT:KW KGZ:KG LAO:LA LVA:LV LBN:LB LSO:LS LBR:LR LBY:LY LIE:LI LTU:LT LUX:LU MAC:MO MDG:MG MWI:MW
MYS:MY MDV:MV MLI:ML MLT:MT MHL:MH MTQ:MQ MRT:MR MUS:MU MYT:YT MEX:MX FSM:FM MDA:MD MCO:MC MNG:MN MNE:ME
MSR:MS MAR:MA MOZ:MZ MMR:MM NAM:NA NRU:NR NPL:NP NLD:NL NCL:NC NZL:NZ NIC:NI NER:NE NGA:NG NIU:NU NFK:NF
MKD:MK MNP:MP NOR:NO OMN:OM PAK:PK PLW:PW PSE:PS PAN:PA PNG:PG PRY:PY PER:PE PHL:PH PCN:PN POL:PL PRT:PT
PRI:PR QAT:QA REU:RE ROU:RO RUS:RU RWA:RW BLM:BL SHN:SH KNA:KN LCA:LC MAF:MF SPM:PM VCT:VC WSM:WS SMR:SM
STP:ST SAU:SA SEN:SN SRB:RS SYC:SC SLE:SL SGP:SG SXM:SX SVK:SK SVN:SI SLB:SB SOM:SO ZAF:ZA SGS:GS SSD:SS
ESP:ES LKA:LK SDN:SD SUR:SR SJM:SJ SWE:SE CHE:CH SYR:SY TWN:TW TJK:TJ TZA:TZ THA:TH TLS:TL TGO:TG TKL:TK
TON:TO TTO:TT TUN:TN TUR:TR TKM:TM TCA:TC TUV:TV UGA:UG UKR:UA ARE:AE GBR:GB USA:US UMI:UM URY:UY UZB:UZ
VUT:VU VEN:VE VNM:VN VGB:VG VIR:VI WLF:WF ESH:EH YEM:YE ZMB:ZM ZWE:ZW`;

// ICAO-Sondercodes (Doc 9303 Teil 3, 5): Deutschland „D“, Kosovo „RKS“, britische Sonderpässe,
// EU-Laissez-passer, Vereinte Nationen. Kosovo führt in den Zertifikaten C=KS (BSI-Masterliste).
const SONDER = { D: 'DE', RKS: 'KS', GBD: 'GB', GBN: 'GB', GBO: 'GB', GBP: 'GB', GBS: 'GB', EUE: 'EU', UNO: 'UN', UNA: 'UN', UNK: 'UN' };

const A3_A2 = Object.fromEntries(ISO.split(/\s+/).filter(Boolean).map((p) => p.split(':')));
Object.assign(A3_A2, SONDER);

/** MRZ-Ländercode („TUR“, „D<<“, „D“) → zwei Buchstaben („TR“, „DE“) oder null, wenn unbekannt. */
function a2(mrzKod) {
  const k = String(mrzKod || '').replace(/[^A-Z]/gi, '').toUpperCase();
  return A3_A2[k] || null;
}

// Ländernamen auf Türkisch für die Admin-Anzeige (Node bringt volle ICU-Daten mit)
let _ad = null;
/** „DE“ → „Almanya“ (Rückfall: Code selbst). */
function ulkeAdi(kod2, dil = 'tr') {
  try {
    if (!_ad || _ad.dil !== dil) _ad = { dil, f: new Intl.DisplayNames([dil], { type: 'region' }) };
    // Kosovo führt in Zertifikaten C=KS, Intl kennt nur den Benutzercode XK
    const k = String(kod2 || '').toUpperCase();
    const n = _ad.f.of(k === 'KS' ? 'XK' : k);
    return n && n !== kod2 ? n : String(kod2 || '');
  } catch { return String(kod2 || ''); }
}

module.exports = { a2, ulkeAdi, A3_A2 };
