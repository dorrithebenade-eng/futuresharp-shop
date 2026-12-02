// netlify/functions/stuur-versending-weer.js
//
// Personeel stuur die versendingse-pos (weer) aan die koper, vir 'n
// bestelling wat reeds as gestuur gemerk is (Desember 2026).
//
// WANNEER: die eerste pos het inligting kortgekom (koerier, verwagte
// aflewering), of die koper sê sy het niks ontvang nie.
//
// INVOER (POST, JSON):
//   bestelnommer        verplig
//   verskaffer          opsioneel, bv. "The Courier Guy (Economy)"
//   verwag_van          opsioneel, JJJJ-MM-DD
//   verwag_tot          opsioneel, JJJJ-MM-DD
//   persoonlike_nota    opsioneel, vervang die slotsin (maks 300 karakters)
//
// Velde wat gegee word, word EERS in die rekord geskryf, sodat die paneel,
// My Boeke en die pos een waarheid lees. Elke herversending kom by
// versending.geskiedenis.

const { kry_store } = require("./_blob-store");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { stuur_versending_kennisgewing } = require("./_kennisgewing-versending");

const ISO = /^\d{4}-\d{2}-\d{2}$/;

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Metode nie toegelaat nie" };
  }

  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, "personeel");
  if (!gebruiker) {
    return { statusCode: 403, body: "Geen toegang nie — personeel-rol vereis" };
  }

  let invoer;
  try {
    invoer = JSON.parse(event.body);
  } catch {
    return { statusCode: 400, body: "Ongeldige JSON" };
  }

  const bestelnommer = String(invoer.bestelnommer || "").trim();
  if (!bestelnommer) {
    return { statusCode: 400, body: "Verpligte veld: bestelnommer" };
  }

  const store = kry_store("bestellings");
  const bestelling = await store.get(bestelnommer, { type: "json" });
  if (!bestelling) {
    return { statusCode: 404, body: "Geen bestelling met daardie nommer nie" };
  }
  const versending = bestelling.versending || {};
  if (versending.gestuur !== true) {
    return { statusCode: 400, body: "Die bestelling is nog nie as gestuur gemerk nie" };
  }
  if (versending.afgehaal === true) {
    return { statusCode: 400, body: "'n Afhaalbestelling kry geen versendingse-pos nie" };
  }

  const nou = new Date().toISOString();
  const deur = `personeel:${String(gebruiker.email || "").trim().toLowerCase()}`;

  const bygewerkte_versending = { ...versending };
  if (typeof invoer.verskaffer === "string" && invoer.verskaffer.trim()) {
    bygewerkte_versending.verskaffer = invoer.verskaffer.trim().slice(0, 80);
  }
  if (ISO.test(String(invoer.verwag_van || ""))) bygewerkte_versending.verwag_van = invoer.verwag_van;
  if (ISO.test(String(invoer.verwag_tot || ""))) bygewerkte_versending.verwag_tot = invoer.verwag_tot;

  const bygewerk = { ...bestelling, versending: bygewerkte_versending, bygewerk_op: nou };

  const uitslag = await stuur_versending_kennisgewing(bygewerk, {
    persoonlike_nota: invoer.persoonlike_nota,
  });

  bygewerk.versending = {
    ...bygewerkte_versending,
    laas_gewysig_op: nou,
    laas_gewysig_deur: deur,
    geskiedenis: [
      ...(versending.geskiedenis || []),
      {
        op: nou,
        deur,
        epos_weer_gestuur: true,
        epos_ok: Boolean(uitslag && uitslag.ok),
        verskaffer: bygewerkte_versending.verskaffer || "",
        verwag_van: bygewerkte_versending.verwag_van || null,
        verwag_tot: bygewerkte_versending.verwag_tot || null,
      },
    ],
  };
  await store.setJSON(bestelnommer, bygewerk);

  return {
    statusCode: uitslag && uitslag.ok ? 200 : 502,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ok: Boolean(uitslag && uitslag.ok), fout: (uitslag && uitslag.fout) || null }),
  };
};
