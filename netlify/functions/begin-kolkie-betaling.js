// Publiek — begin die betaling vir KolKie. KolKie-verkope (Desember 2026).
//
// POST { verwysing, epos, taal, koepon_kode? }
//
// Apart van begin-betaling.js (die boeke) en begin-talk-betaling.js (talks),
// sodat geeneen se betaalvloei geraak word nie. Dieselfde beginsels:
//   - die prys en die verdeling word BEDIENER-KANT bereken (_kolkie.js);
//   - 'n Paystack Split word op die vlug geskep (Future Sharp dra die fooi);
//     misluk dit, gaan die betaling na die hoofrekening en word dit aangeteken;
//   - 'n bedrag van R0 (ná 'n koepon) word sonder Paystack voltooi.
//
// Geen profiel nodig nie: die verwysing is KolKie se lukrake kode vir die
// kind se profiel, nie die kind se naam nie. 'n Verwysing wat reeds betaal
// is, word nie weer gehef nie.

const {
  PUBLIEKE_WERF,
  kry_instelling,
  bereken_prys,
  los_verdeling_op,
  bereken_verdeling,
  skep_split,
  skoon_verwysing,
  skoon_epos,
  skoon_taal,
  maak_bestelnommer,
  verwysing_betaal,
  voltooi_kolkie_bestelling,
} = require("./_kolkie");
const { kry_store } = require("./_blob-store");

const json = (status, data) => ({
  statusCode: status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  body: JSON.stringify(data),
});

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Metode nie toegelaat nie" };
  let invoer;
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { fout_kode: "ONGELDIG" });
  }

  const verwysing = skoon_verwysing(invoer.verwysing);
  const epos = skoon_epos(invoer.epos);
  const taal = skoon_taal(invoer.taal);
  if (!verwysing) return json(400, { fout_kode: "GEEN_VERWYSING" });
  if (!epos) return json(400, { fout_kode: "GEEN_EPOS" });

  if (await verwysing_betaal(verwysing)) return json(200, { reeds_betaal: true });

  const instelling = await kry_instelling();
  const prys = await bereken_prys(instelling, invoer.koepon_kode, verwysing);
  if (invoer.koepon_kode && prys.koepon_fout) return json(400, { fout_kode: prys.koepon_fout });

  const bestelnommer = maak_bestelnommer();
  const nou = new Date().toISOString();
  const ontvangers = await los_verdeling_op(instelling);
  const verdeling = bereken_verdeling(prys.bedrag_sent, instelling.hosting_pct, ontvangers);

  const bestelling = {
    bestelnommer,
    verwysing,
    epos,
    taal,
    lys_prys_sent: prys.lys_prys_sent,
    aanbod: prys.aanbod,
    koepon: prys.koepon,
    bedrag_sent: prys.bedrag_sent,
    hosting_pct: Number(instelling.hosting_pct) || 0,
    verdeling,
    toets: !!instelling.toetsmodus,
    split_code: null,
    split_fout: null,
    paystack: { verwysing: bestelnommer, geverifieer: false },
    status: "Wag vir betaling",
    geskep_op: nou,
  };
  const store = kry_store("kolkie-bestellings");

  // R0: geen Paystack nie. Alles wat die webhook sou doen, gebeur hier.
  if (prys.bedrag_sent === 0) {
    await store.setJSON(bestelnommer, { ...bestelling, gratis: true });
    await voltooi_kolkie_bestelling(bestelnommer, null);
    return json(200, { gratis: true, bestelnommer });
  }

  const { split_code, split_fout, per_kode } = await skep_split(bestelnommer, verdeling.dele, prys.bedrag_sent);
  await store.setJSON(bestelnommer, { ...bestelling, split_code, split_fout, verdeling_per_subrekening: per_kode });

  const terug = `${PUBLIEKE_WERF}/kolkie?verwysing=${encodeURIComponent(verwysing)}&epos=${encodeURIComponent(epos)}&taal=${taal}`;
  const liggaam = {
    email: epos,
    amount: prys.bedrag_sent,
    reference: bestelnommer,
    currency: "ZAR",
    callback_url: `${PUBLIEKE_WERF}/kolkie?bestelnommer=${encodeURIComponent(bestelnommer)}&taal=${taal}`,
    metadata: { kolkie_bestelnommer: bestelnommer, kolkie_verwysing: verwysing, cancel_action: terug },
  };
  if (split_code) liggaam.split_code = split_code;

  try {
    const resp = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(liggaam),
    });
    const data = await resp.json();
    if (!resp.ok || !data.status) {
      console.error(`KolKie: Paystack-inisiëring het misluk vir ${bestelnommer}:`, data);
      return json(502, { fout_kode: "PAYSTACK" });
    }
    return json(200, { authorization_url: data.data.authorization_url, bestelnommer });
  } catch (fout) {
    console.error(`KolKie: fout tydens Paystack-inisiëring vir ${bestelnommer}:`, fout);
    return json(500, { fout_kode: "PAYSTACK" });
  }
};
