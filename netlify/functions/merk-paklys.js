// netlify/functions/merk-paklys.js
//
// Merk dat die paklys van een of meer bestellings gedruk is (Desember 2026).
// Rol: personeel of bestellings, soos die res van Bestellings.
//
// POST { bestelnommers: ["FS-2026-...", ...] }
// -> { paklys: { "FS-2026-...": { gedruk_op, deur } } }
//
// Raak NIKS anders aan die bestelling nie: net bestelling.paklys word
// gestel. 'n Paklys wat weer gedruk word, kry die nuwe datum.

const { kry_store } = require("./_blob-store");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Metode nie toegelaat nie" };
  }
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, ["personeel", "bestellings"]);
  if (!gebruiker) {
    return { statusCode: 403, body: "Geen toegang nie — personeel- of bestellings-rol vereis" };
  }

  let invoer;
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, body: "Ongeldige JSON" };
  }
  const nommers = [...new Set((Array.isArray(invoer.bestelnommers) ? invoer.bestelnommers : [])
    .map((n) => String(n || "").trim())
    .filter((n) => /^FS-\d{4}-\d+$/.test(n)))].slice(0, 200);
  if (!nommers.length) {
    return { statusCode: 400, body: "Verpligte veld: bestelnommers" };
  }

  const store = kry_store("bestellings");
  const deur = (gebruiker.email || gebruiker.epos || "").toLowerCase();
  const gedruk_op = new Date().toISOString();
  const paklys = {};
  for (const nr of nommers) {
    const b = await store.get(nr, { type: "json" });
    if (!b || !b.bevat_harde_kopie) continue;
    b.paklys = { gedruk_op, deur };
    b.bygewerk_op = gedruk_op;
    await store.setJSON(nr, b);
    paklys[nr] = b.paklys;
  }

  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ paklys }),
  };
};
