// netlify/functions/ken-voorraad-toe.js
//
// VOORRAAD TOEKEN (9 Desember 2026). Dorrithé besluit self watter bestelling
// boeke uit die voorraad kry. Tot dan tel 'n betaalde bestelling op die
// Voorraad-blad as "Nie toegeken" en nie as "Gereserveer" nie (sien
// _voorraad.js).
//
// Rol: personeel of bestellings, soos die res van Bestellings.
//
// POST { bestelnommer, toegeken: true|false }
// -> { bestelnommer, voorraad_toegeken: { op, deur } | null }
//
// Raak niks anders aan die bestelling nie.

const { kry_store } = require("./_blob-store");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Metode nie toegelaat nie" };
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, ["personeel", "bestellings"]);
  if (!gebruiker) return { statusCode: 403, body: "Geen toegang nie, personeel- of bestellings-rol vereis" };

  let invoer;
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, body: "Ongeldige JSON" };
  }
  const nr = String(invoer.bestelnommer || "").trim();
  if (!/^FS-\d{4}-\d+$/.test(nr)) return { statusCode: 400, body: "Verpligte veld: bestelnommer" };

  const store = kry_store("bestellings");
  const b = await store.get(nr, { type: "json" });
  if (!b) return { statusCode: 404, body: "Bestelling nie gevind nie" };
  if (!b.bevat_harde_kopie) return { statusCode: 400, body: "Hierdie bestelling het geen harde kopie nie" };

  const nou = new Date().toISOString();
  b.voorraad_toegeken = invoer.toegeken === true
    ? { op: nou, deur: String(gebruiker.email || "").toLowerCase() }
    : null;
  b.bygewerk_op = nou;
  await store.setJSON(nr, b);

  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bestelnommer: nr, voorraad_toegeken: b.voorraad_toegeken }),
  };
};
