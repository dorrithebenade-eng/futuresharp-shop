// Personeel-beskermd — alles vir die paneel se KolKie-afdeling.
// Die instelling, die vennote (vir die verdeling), die KolKie-koepons en die
// verkope (nuutste eerste).

const { kry_store } = require("./_blob-store");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { kry_instelling, kry_vennote, los_verdeling_op } = require("./_kolkie");

exports.handler = async (event, context) => {
  if (event.httpMethod !== "GET") return { statusCode: 405, body: "Metode nie toegelaat nie" };
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, "personeel");
  if (!gebruiker) return { statusCode: 403, body: "Geen toegang nie — personeel-rol vereis" };

  const instelling = await kry_instelling();
  const vennote = await kry_vennote();
  const verdeling = await los_verdeling_op(instelling, vennote);

  const bstore = kry_store("kolkie-bestellings");
  const { blobs } = await bstore.list();
  const bestellings = (await Promise.all(blobs.map((b) => bstore.get(b.key, { type: "json" }))))
    .filter(Boolean)
    .sort((a, b) => String(b.geskep_op).localeCompare(String(a.geskep_op)))
    .slice(0, 300)
    .map((b) => ({
      bestelnommer: b.bestelnommer,
      verwysing: b.verwysing,
      epos: b.epos,
      taal: b.taal,
      bedrag_sent: b.bedrag_sent,
      lys_prys_sent: b.lys_prys_sent,
      koepon: b.koepon || null,
      status: b.status,
      toets: !!b.toets,
      geskep_op: b.geskep_op,
      betaal_op: b.betaal_op || null,
      split_fout: b.split_fout || null,
      terugroep: b.terugroep || null,
      epos_gestuur: b.epos_gestuur === true,
    }));

  const kstore = kry_store("koepons");
  const klys = await kstore.list();
  const koepons = (await Promise.all(klys.blobs.map((b) => kstore.get(b.key, { type: "json" }))))
    .filter((k) => k && k.formaat_beperking === "kolkie")
    .map((k) => ({
      kode: k.kode,
      tipe: k.tipe,
      afslag_tipe: k.afslag_tipe,
      afslag_waarde: k.afslag_waarde,
      maks_gebruike: k.maks_gebruike,
      gebruike_tot_dusver: k.gebruike_tot_dusver || 0,
      verval_op: k.verval_op || null,
      aktief: !!k.aktief,
    }));

  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify({
      instelling,
      verdeling,
      vennote: vennote.map((v) => ({ vennoot_id: v.vennoot_id, naam: v.naam, het_subrekening: !!v.subrekening_kode })),
      sleutel_gestel: !!process.env.KOLKIE_GEHEIM,
      bestellings,
      koepons,
    }),
  };
};
