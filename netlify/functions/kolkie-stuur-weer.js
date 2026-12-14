// Personeel-beskermd — stuur die terugroep na KolKie (weer).
//
// POST { bestelnommer }  stuur die Betaal-terugroep vir 'n betaalde bestelling
//                        weer, bv. ná 'n mislukte poging.
// POST { toets: true }   stuur 'n toetsterugroep (verwysing KK-TOETS,
//                        toets = true) sonder 'n betaling, sodat KolKie sy
//                        ontvangspunt kan nagaan sonder 'n regte profiel.

const { kry_store } = require("./_blob-store");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { kry_instelling, stuur_terugroep } = require("./_kolkie");

const json = (s, d) => ({ statusCode: s, headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) });

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Metode nie toegelaat nie" };
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, "personeel");
  if (!gebruiker) return { statusCode: 403, body: "Geen toegang nie — personeel-rol vereis" };

  let invoer = {};
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { fout: "Ongeldige JSON" });
  }
  const instelling = await kry_instelling();

  if (invoer.toets === true) {
    const uitslag = await stuur_terugroep(
      { verwysing: "KK-TOETS", bestelnommer: "KOL-TOETS", bedrag_sent: 0, koepon: null, betaal_op: new Date().toISOString(), toets_vas: true },
      instelling
    );
    return json(200, { terugroep: uitslag });
  }

  const bestelnommer = String(invoer.bestelnommer || "").trim();
  const store = kry_store("kolkie-bestellings");
  const bestelling = bestelnommer ? await store.get(bestelnommer, { type: "json" }) : null;
  if (!bestelling) return json(404, { fout: "Geen sodanige bestelling nie" });
  if (bestelling.status !== "Betaal") return json(400, { fout: "Die bestelling is nog nie betaal nie" });

  const uitslag = await stuur_terugroep(bestelling, instelling);
  await store.setJSON(bestelnommer, {
    ...bestelling,
    terugroep: uitslag,
    terugroep_geskiedenis: [...(bestelling.terugroep_geskiedenis || []), { ...uitslag, deur: gebruiker.email }],
  });
  return json(200, { terugroep: uitslag });
};
