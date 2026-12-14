// Publiek — die KolKie-betaalblad vra die gesin se persoonlike koepon.
//
// POST in JSON: { verslag: "<profiel se verslag-token>" }
//
// 'n Ouer wat van die kind se slotskerm af kom, wag nie vir die uurlikse
// e-pos nie: as die kind tot 20 geleer het en die proef-e-pos nog nie
// uitgegaan het nie, word die koepon nou geskep en die e-pos nou gestuur
// (dieselfde as kolkie-proef-epos.js). Andersins: { kode: null }, en die
// betaalblad pas die koepon self toe volgens die e-posadres (bereken_prys).
//
// Antwoord: { kode: "KK25-XXXXXX" } of { kode: null }

const { skoon_verslag } = require("./_kolkie");
const { proef_tou } = require("./_kolkie-app");
const { stuur_proef_vir } = require("./_kolkie-proef");

const json = (s, d) => ({ statusCode: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(d) });

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { kode: null });
  let invoer = {};
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { kode: null });
  }
  const verslag = skoon_verslag(invoer.verslag);
  if (!verslag) return json(400, { kode: null });
  try {
    const tou = await proef_tou();
    const p = Array.isArray(tou) ? tou.find((x) => String(x.report || "").toLowerCase() === verslag) : null;
    if (!p) return json(200, { kode: null });
    const r = await stuur_proef_vir(p);
    return json(200, { kode: r.kode || null });
  } catch (f) {
    console.error("kolkie-proef-nou:", f.message);
    return json(200, { kode: null });
  }
};
