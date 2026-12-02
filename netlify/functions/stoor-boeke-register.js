// netlify/functions/stoor-boeke-register.js
//
// Stoor die boekhouding se afslag per boek en per formaat, en die prys van
// die volle reeks. Rol: boekhouding.
//
// INVOER (POST, JSON):
//   boeke:    { <slug>: { eboek_afslag_sent, hk_afslag_sent } }
//   pakkette: { <id>:   { eboek_prys_sent,   hk_prys_sent } }
//
// Bedrae in sent, heelgetalle, nie negatief nie. Onbekende boeke en
// pakkette word weggegooi. Die volle register word vervang: wat die vorm
// stuur, is die nuwe waarheid.

const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { bou_register, skryf_register, is_register_boek, PAKKET_IDS } = require("./_boeke-register");

function sent(waarde) {
  const n = Math.round(Number(waarde));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Metode nie toegelaat nie" };
  }
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, ["boekhouding"]);
  if (!gebruiker) {
    return { statusCode: 403, body: "Geen toegang tot Boekhouding nie" };
  }

  let invoer;
  try {
    invoer = JSON.parse(event.body);
  } catch {
    return { statusCode: 400, body: "Ongeldige JSON" };
  }

  const boeke = {};
  for (const [slug, w] of Object.entries((invoer && invoer.boeke) || {})) {
    if (!is_register_boek(slug) || !w || typeof w !== "object") continue;
    const e = sent(w.eboek_afslag_sent);
    const h = sent(w.hk_afslag_sent);
    boeke[slug] = {
      ...(e !== null ? { eboek_afslag_sent: e } : {}),
      ...(h !== null ? { hk_afslag_sent: h } : {}),
    };
  }

  const pakkette = {};
  for (const [id, w] of Object.entries((invoer && invoer.pakkette) || {})) {
    if (!PAKKET_IDS.includes(id) || !w || typeof w !== "object") continue;
    const e = sent(w.eboek_prys_sent);
    const h = sent(w.hk_prys_sent);
    pakkette[id] = {
      ...(e !== null ? { eboek_prys_sent: e } : {}),
      ...(h !== null ? { hk_prys_sent: h } : {}),
    };
  }

  await skryf_register({
    boeke,
    pakkette,
    bygewerk_op: new Date().toISOString(),
    bygewerk_deur: String(gebruiker.email || "").trim().toLowerCase(),
  });

  const register = await bou_register();
  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(register),
  };
};
