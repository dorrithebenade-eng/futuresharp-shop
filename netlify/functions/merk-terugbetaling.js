// netlify/functions/merk-terugbetaling.js
//
// TERUGBETALING AFGEHANDEL (11 Desember 2026). 'n Bestelling kan 'n
// uitstaande terugbetaling dra (sien skakel-om-na-eboek.js). Wanneer dit
// betaal is, merk personeel dit hier as betaal, met die datum en hoe dit
// betaal is.
//
// Rol: personeel.
//
// POST { bestelnommer, datum?: "JJJJ-MM-DD", wyse: "bank" | "paystack", nota? }
// -> { bestelnommer, terugbetaling }
//
// Raak niks anders aan die bestelling nie. Die joernaal lees nie
// terugbetalings nie; die bankrekonsiliasie koppel die uitbetaling aan die
// bestelling.

const { kry_store } = require("./_blob-store");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

function antwoord(kode, liggaam) {
  return {
    statusCode: kode,
    headers: { "Content-Type": "application/json" },
    body: typeof liggaam === "string" ? JSON.stringify({ fout: liggaam }) : JSON.stringify(liggaam),
  };
}

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") return antwoord(405, "Metode nie toegelaat nie");
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, ["personeel"]);
  if (!gebruiker) return antwoord(403, "Geen toegang nie, personeel-rol vereis");

  let invoer;
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return antwoord(400, "Ongeldige JSON");
  }
  const nr = String(invoer.bestelnommer || "").trim();
  if (!/^FS-\d{4}-\d+$/.test(nr)) return antwoord(400, "Verpligte veld: bestelnommer");
  const wyse = invoer.wyse === "paystack" ? "paystack" : invoer.wyse === "bank" ? "bank" : null;
  if (!wyse) return antwoord(400, "wyse moet 'bank' of 'paystack' wees");

  const store = kry_store("bestellings");
  const b = await store.get(nr, { type: "json" });
  if (!b) return antwoord(404, "Bestelling nie gevind nie");
  if (!b.terugbetaling) return antwoord(409, "Bestelling het geen terugbetaling nie");
  if (b.terugbetaling.status === "betaal") return antwoord(409, "Terugbetaling is reeds as betaal gemerk");

  const nou = new Date().toISOString();
  const datum = DATUM.test(invoer.datum || "") ? invoer.datum : nou.slice(0, 10);
  b.terugbetaling = {
    ...b.terugbetaling,
    status: "betaal",
    betaal_op: datum,
    wyse,
    nota: String(invoer.nota || "").slice(0, 300),
    gemerk_op: nou,
    gemerk_deur: String(gebruiker.email || "").toLowerCase(),
  };
  b.bygewerk_op = nou;
  await store.setJSON(nr, b);
  return antwoord(200, { bestelnommer: nr, terugbetaling: b.terugbetaling });
};
