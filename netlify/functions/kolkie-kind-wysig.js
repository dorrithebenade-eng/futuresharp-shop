// Personeel-beskermd — die paneel se Wysig-vorm by KolKie: Kinders.
//
// POST { kid, email?, lang?, gb?, g? }
// Stuur net die velde wat verander het. gb en g mag "" wees om dit leeg te
// maak. Die stoor gebeur in KolKie se databasis (kol_fs_update); KolKie
// valideer self (e-pos, taal af/en, datum JJJJ-MM-DD binne 15 jaar, g m/v/"").

const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { wysig_kind } = require("./_kolkie-app");

const FOUTE = {
  toegang: "Geen toegang tot KolKie nie.",
  "nie gevind": "Hierdie kind bestaan nie meer nie.",
  "ongeldige e-pos": "Die e-posadres is ongeldig.",
  "ongeldige taal": "Kies Afrikaans of Engels.",
  "ongeldige datum": "Die geboortedatum is ongeldig.",
  "datum buite bestek": "Die geboortedatum moet in die afgelope 15 jaar wees.",
  "ongeldige geslag": "Kies seun, dogter of onbekend.",
};

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ fout: "Metode nie toegelaat nie" }) };
  }
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, "personeel");
  if (!gebruiker) {
    return { statusCode: 403, body: JSON.stringify({ fout: "Geen toegang nie — personeel-rol vereis" }) };
  }
  let invoer;
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, body: JSON.stringify({ fout: "Ongeldige JSON" }) };
  }
  const kid = String(invoer.kid || "");
  if (!/^[0-9a-f-]{36}$/i.test(kid)) {
    return { statusCode: 400, body: JSON.stringify({ fout: "Ongeldige kind" }) };
  }
  const velde = {};
  for (const sl of ["email", "lang", "gb", "g"]) {
    if (typeof invoer[sl] === "string") velde[sl] = invoer[sl].trim();
  }
  if (!Object.keys(velde).length) {
    return { statusCode: 400, body: JSON.stringify({ fout: "Niks het verander nie." }) };
  }
  try {
    const r = await wysig_kind(kid, velde);
    if (!r || r.error) {
      const f = (r && r.error) || "onbekend";
      return { statusCode: 400, body: JSON.stringify({ fout: FOUTE[f] || f }) };
    }
    return { statusCode: 200, body: JSON.stringify({ ok: true, kind: r }) };
  } catch (f) {
    return { statusCode: 502, body: JSON.stringify({ fout: f.message || String(f) }) };
  }
};
