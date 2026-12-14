// Personeel-beskermd — skep of wysig 'n KolKie-aktiveringskode uit die paneel.
//
// Vir kodes buite die betaalblad: 'n skool wat met 'n faktuur betaal het,
// toetsers, of 'n kode om KolKie se kontrolepunt mee te toets.
//
// POST { plekke, epos?, taal?, nota? }            skep 'n nuwe kode
// POST { kode, plekke?, aktief? }                  wysig: plekke by of af, aan/af

const { kry_store } = require("./_blob-store");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { skep_kode, skoon_kode, skoon_epos, skoon_taal, skoon_getal } = require("./_kolkie");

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

  if (invoer.kode) {
    const kode = skoon_kode(invoer.kode);
    const store = kry_store("kolkie-kodes");
    const rekord = kode ? await store.get(kode, { type: "json" }) : null;
    if (!rekord) return json(404, { fout: "Geen sodanige kode nie" });
    const nuut = { ...rekord };
    if (invoer.plekke != null) {
      const plekke = skoon_getal(invoer.plekke);
      if (plekke < (rekord.gebruik || []).length) return json(400, { fout: "Minder plekke as wat reeds gebruik is" });
      nuut.plekke = plekke;
    }
    if (typeof invoer.aktief === "boolean") nuut.aktief = invoer.aktief;
    nuut.bygewerk_op = new Date().toISOString();
    nuut.bygewerk_deur = gebruiker.email;
    await store.setJSON(kode, nuut);
    return json(200, { kode: nuut });
  }

  const epos = invoer.epos ? skoon_epos(invoer.epos) : "";
  if (invoer.epos && !epos) return json(400, { fout: "Ongeldige e-posadres" });
  const rekord = await skep_kode({
    plekke: invoer.plekke,
    epos,
    taal: skoon_taal(invoer.taal),
    bron: "hand",
    nota: String(invoer.nota || "").trim().slice(0, 200),
    deur: gebruiker.email,
  });
  return json(200, { kode: rekord });
};
