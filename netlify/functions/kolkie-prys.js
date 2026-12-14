// Publiek — die prys wat die KolKie-betaalblad wys. KolKie-verkope.
//
// POST { verwysing?, koepon_kode? }. Geen profiel nodig nie: die ouer kom
// van die KolKie-app af. Die bedrag word hier bereken, met dieselfde reëls as
// begin-kolkie-betaling.js, sodat wat gewys word presies is wat betaal word.

const { kry_instelling, bereken_prys, skoon_verwysing, verwysing_betaal } = require("./_kolkie");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Metode nie toegelaat nie" };
  let invoer = {};
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, body: "Ongeldige JSON" };
  }
  const verwysing = skoon_verwysing(invoer.verwysing);
  const instelling = await kry_instelling();
  const prys = await bereken_prys(instelling, invoer.koepon_kode, verwysing);
  const reeds = verwysing ? await verwysing_betaal(verwysing) : null;
  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify({ ...prys, reeds_betaal: !!reeds }),
  };
};
