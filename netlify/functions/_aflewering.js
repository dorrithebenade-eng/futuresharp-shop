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
//    koerier R90 vir 1 tot 2 boeke, R100 vir 3 tot 4, R120 vir 5 tot 7,
//    R150 vir 8 tot 10, R170 vir 11 tot 20, R200 vir 21 tot 45, R250 vir 46
//    tot 75 en R5 per boek bo 75 (28 November 2026). Afhaal in Pretoria is R0; die tyd en plek gaan per e-pos.
//    'n Boek kan sy eie koeriertarief hê (formate.harde_kopie.koerier_sent,
//    November 2026, bv. R120 vir "Ek het jou by jou naam geroep"). Die
//    bestelling gebruik dan die hoogste tarief van die boeke daarin vir die
//    eerste trap; die volgende trap skuif ewe veel op.
//    LET WEL: bestelling.versending is reeds die rekord van die versending
//    self (gestuur, spoornommer). Die keuse en die bedrag leef daarom by
//    aflewering.metode en afleweringskoste_sent.

// Trappe volgens gewig (28 November 2026), gegrond op The Courier Guy se
// Economy Road-klasse en ongeveer 320 g per boek: 1-2 boeke R90, 3-4 R100,
// 5-7 R120, 8-10 R150, 11-20 R170, 21-45 R200, 46-75 R250, en bo 75 boeke
// R5 per ekstra boek. Een pakkie per bestelling.
const KOERIER_TRAPPE = [
  { tot: 2, sent: 9000 },
  { tot: 4, sent: 10000 },
  { tot: 7, sent: 12000 },
  { tot: 10, sent: 15000 },
  { tot: 20, sent: 17000 },
  { tot: 45, sent: 20000 },
  { tot: Infinity, sent: 25000 },
];
const EKSTRA_BO = 75; // bo soveel boeke: EKSTRA_PER_BOEK_SENT per ekstra boek
const EKSTRA_PER_BOEK_SENT = 500;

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

// Die boek se eie koeriertarief (0 = die standaard).
function koerier_tarief_sent(produk) {
  const hk = produk && produk.formate && produk.formate.harde_kopie;
  return Math.max(0, Math.round(Number(hk && hk.koerier_sent) || 0));
}

function afleweringskoste_sent(getal_harde_kopieë, metode, tarief_sent) {
  const n = Math.max(0, Math.round(Number(getal_harde_kopieë) || 0));
  if (!n || skoon_metode(metode) === "afhaal") return 0;
  const ekstra = Math.max(0, Math.round(Number(tarief_sent) || 0) - KOERIER_TRAPPE[0].sent);
  return KOERIER_TRAPPE.find((t) => n <= t.tot).sent + ekstra + Math.max(0, n - EKSTRA_BO) * EKSTRA_PER_BOEK_SENT;
}

module.exports = { KOERIER_TRAPPE, drukkoste_sent, boekdeel_sent, skoon_metode, afleweringskoste_sent, koerier_tarief_sent };
