// netlify/functions/_aflewering.js
//
// HARDE KOPIEË OP BESTELLING (November 2026).
//
// 1. Drukkoste. 'n Harde kopie se prys in die katalogus is die boek se deel
//    plus die drukkoste (formate.harde_kopie.drukkoste_sent, tans R85). Die
//    koper sien een prys. Afslag (reekspakkette, koepons) en die verdeling
//    aan die outeurs en hosting geld net op die boek se deel; die drukkoste
//    bly altyd vol en bly in Future Sharp se hoofrekening.
//
// 2. Aflewering. Een keer per bestelling, volgens die getal harde kopieë:
//    koerier R150 vir 1 tot 5 boeke, R155 vir 6 tot 15, R220 vir 16 tot 30,
//    R265 vir 31 tot 45, R370 vir 46 tot 65 en R6 per boek bo 65
//    (1 Desember 2026, volgens The Courier Guy se tariefkaart). Afhaal in Pretoria is R0; die tyd en plek gaan per e-pos.
//    'n Boek kan sy eie koeriertarief hê (formate.harde_kopie.koerier_sent,
//    November 2026, bv. R120 vir "Ek het jou by jou naam geroep"). Die
//    bestelling gebruik dan die hoogste tarief van die boeke daarin vir die
//    eerste trap; die volgende trap skuif ewe veel op.
//    LET WEL: bestelling.versending is reeds die rekord van die versending
//    self (gestuur, spoornommer). Die keuse en die bedrag leef daarom by
//    aflewering.metode en afleweringskoste_sent.

// Trappe volgens gewig (1 Desember 2026), gegrond op The Courier Guy se
// tariefkaart (Economy, deur tot deur, BTW en brandstof ingesluit) en
// ongeveer 0,3 kg per boek plus die boks. Die winkel weet nie of die koper in
// 'n groot stad of 'n kleiner dorp woon nie, en reken daarom op die duurste
// geval (streek): 1-5 boeke R150, 6-15 R155, 16-30 R220, 31-45 R265, 46-65
// R370, en bo 65 boeke R6 per ekstra boek. Een pakkie per bestelling.
const KOERIER_TRAPPE = [
  { tot: 5, sent: 15000 },
  { tot: 15, sent: 15500 },
  { tot: 30, sent: 22000 },
  { tot: 45, sent: 26500 },
  { tot: Infinity, sent: 37000 },
];
const EKSTRA_BO = 65; // bo soveel boeke: EKSTRA_PER_BOEK_SENT per ekstra boek
const EKSTRA_PER_BOEK_SENT = 600;

function drukkoste_sent(formaat_data) {
  const d = Math.round(Number(formaat_data && formaat_data.drukkoste_sent) || 0);
  if (d <= 0) return 0;
  return Math.min(d, Math.round(Number(formaat_data.prys_sent) || 0));
}

function boekdeel_sent(formaat_data) {
  return Math.max(0, Math.round(Number(formaat_data && formaat_data.prys_sent) || 0) - drukkoste_sent(formaat_data));
}

function skoon_metode(m) {
  return m === "afhaal" ? "afhaal" : "koerier";
}

// Die boek se eie koeriertarief, of die standaard eerste trap as hy geen eie
// tarief het nie. Die bestelling neem die hoogste: 'n gemengde bestelling met
// 'n gewone boek in betaal dus nooit minder as die standaard nie.
function koerier_tarief_sent(produk) {
  const hk = produk && produk.formate && produk.formate.harde_kopie;
  const eie = Math.max(0, Math.round(Number(hk && hk.koerier_sent) || 0));
  return eie > 0 ? eie : KOERIER_TRAPPE[0].sent;
}

function afleweringskoste_sent(getal_harde_kopieë, metode, tarief_sent) {
  const n = Math.max(0, Math.round(Number(getal_harde_kopieë) || 0));
  if (!n || skoon_metode(metode) === "afhaal") return 0;
  // 'n Eie tarief vervang die eerste trap, ook as dit laer is (bv. R120 vir
  // "Ek het jou by jou naam geroep", wat op byjounaam.co.za as "tot by jou
  // deur" gewys word); die volgende trappe skuif ewe veel.
  const eie = Math.round(Number(tarief_sent) || 0);
  const ekstra = eie > 0 ? eie - KOERIER_TRAPPE[0].sent : 0;
  return KOERIER_TRAPPE.find((t) => n <= t.tot).sent + ekstra + Math.max(0, n - EKSTRA_BO) * EKSTRA_PER_BOEK_SENT;
}

module.exports = { KOERIER_TRAPPE, drukkoste_sent, boekdeel_sent, skoon_metode, afleweringskoste_sent, koerier_tarief_sent };
