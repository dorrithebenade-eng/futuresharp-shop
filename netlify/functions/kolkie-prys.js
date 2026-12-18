// Publiek — die prys wat die KolKie-betaalblad wys. KolKie-verkope.
//
// POST { getal?, epos?, koepon_kode? }. Geen profiel nodig nie. Die bedrag
// word hier bereken, met dieselfde reëls as begin-kolkie-betaling.js, sodat
// wat gewys word presies is wat betaal word.

const { kry_instelling, bereken_prys, skoon_epos, MAKS_KINDERS } = require("./_kolkie");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Metode nie toegelaat nie" };
  let invoer = {};
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, body: "Ongeldige JSON" };
  }
  const instelling = await kry_instelling();
  const prys = await bereken_prys(instelling, invoer.getal, invoer.koepon_kode, skoon_epos(invoer.epos), invoer.geen_outo === true);
  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify({ ...prys, maks_kinders: MAKS_KINDERS }),
  };
};
