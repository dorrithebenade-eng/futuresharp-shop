// Personeel — stuur 'n voorbeeld van die KolKie-e-pos by 20 (die einde van
// die gratis bekendstelling) aan 'n personeellid, sodat die bewoording
// nagegaan kan word voordat 'n ouer dit kry. Geen regte koepon word geskep nie.
//
// POST in JSON: { aan?, naam?, taal?: "af"|"en", bron?: "deel"|null }
// aan is verstek die aangemelde personeellid se e-posadres.

const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { stuur_epos } = require("./_stuur-epos");
const { skoon_epos } = require("./_kolkie");
const { bou_proef_pos } = require("./_kolkie-proef");

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Metode nie toegelaat nie" };
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, "personeel");
  if (!gebruiker) return { statusCode: 403, body: JSON.stringify({ fout: "Geen toegang" }) };

  let invoer = {};
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, body: JSON.stringify({ fout: "Ongeldige JSON" }) };
  }
  const aan = skoon_epos(invoer.aan || gebruiker.email);
  if (!aan) return { statusCode: 400, body: JSON.stringify({ fout: "Ongeldige e-posadres" }) };

  const kind = {
    nickname: String(invoer.naam || "Animé").slice(0, 20),
    email: aan,
    lang: invoer.taal === "en" ? "en" : "af",
    report: null,
    bron: invoer.bron === "deel" ? "deel" : null,
    dae: 3,
    antwoorde: 480,
    reg: 422,
  };
  const koepon = { kode: "KK25-VOORBEELD", verval_op: new Date(Date.now() + 7 * 86400 * 1000).toISOString() };
  const pos = await bou_proef_pos(kind, koepon);
  const r = await stuur_epos({ aan, merk: "kolkie", antwoord_aan: "kolkie@futuresharp.co.za", taal: kind.lang, ...pos, onderwerp: "[Voorbeeld] " + pos.onderwerp });
  return { statusCode: r.ok ? 200 : 502, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ok: r.ok, aan, fout: r.fout || null, aanhangsel: !!pos.aanhegsels }) };
};
