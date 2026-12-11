// netlify/functions/maak-bestelling-geskenk.js
//
// BESTELLING NA GESKENK (11 Desember 2026). 'n Koper het e-boeke vir haarself
// gekoop en vra ná die betaling dat dit 'n geskenk vir iemand anders moet
// wees. Hierdie funksie merk die e-boeke op 'n betaalde bestelling as
// geskenk-items en skep die eenmalige geskenkkode, presies soos
// _geskenke.js dit by 'n geskenkaankoop doen.
//
// Rol: personeel.
//
// POST { bestelnommer, aan?, van?, boodskap?, stuur_aan? }
//   aan, van, boodskap: soos op die betaalblad (sien _geskenke.js).
//   stuur_aan: "koper" (verstek) stuur die geskenkbewys aan die koper;
//              'n e-posadres stuur dit direk aan daardie adres;
//              "niemand" stuur geen e-pos nie (herstuur later op die paneel).
// -> { bestelnommer, kode, items, gestuur_aan }
//
// GEVOLG
// - Die koper verloor toegang tot hierdie e-boeke in haar eie leeskamer:
//   is_eie_item() slaan geskenk-items oor.
// - Die verkoop, die geld en die verdeling bly net so. Die ontvanger kry die
//   boeke as 'n R0-bestelling wanneer sy die kode by geskenk.html inlos.
// - Weier as die bestelling reeds 'n geskenkkode het, of geen e-boeke het nie.

const { kry_store } = require("./_blob-store");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { maak_kode, lees_geskenk, stoor_geskenk, stuur_geskenkbewys, skoon_geskenk_besonderhede } = require("./_geskenke");

function antwoord(kode, liggaam) {
  return {
    statusCode: kode,
    headers: { "Content-Type": "application/json" },
    body: typeof liggaam === "string" ? JSON.stringify({ fout: liggaam }) : JSON.stringify(liggaam),
  };
}

const EPOS = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") return antwoord(405, "Metode nie toegelaat nie");
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, ["personeel"]);
  if (!gebruiker) return antwoord(403, "Geen toegang nie, personeel-rol vereis");

  let invoer;
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return antwoord(400, "Ongeldige JSON");
  }
  const nr = String(invoer.bestelnommer || "").trim();
  if (!/^FS-\d{4}-\d+$/.test(nr)) return antwoord(400, "Verpligte veld: bestelnommer");

  const stuur = String(invoer.stuur_aan || "koper").trim();
  if (stuur !== "koper" && stuur !== "niemand" && !EPOS.test(stuur)) return antwoord(400, "Ongeldige stuur_aan");

  const store = kry_store("bestellings");
  const b = await store.get(nr, { type: "json" });
  if (!b) return antwoord(404, "Bestelling nie gevind nie");
  if (b.status !== "Nuut" || !b.paystack || !b.paystack.geverifieer) return antwoord(409, "Bestelling is nie betaal nie");
  if (b.geskenk_kode) return antwoord(409, `Bestelling het reeds geskenkkode ${b.geskenk_kode}`);

  const items = Array.isArray(b.items) ? b.items : [];
  const eboeke = items.filter((i) => i.formaat === "eboek" && !i.via_geskenk);
  if (!eboeke.length) return antwoord(409, "Bestelling het geen e-boeke nie");

  let kode = maak_kode();
  for (let poging = 0; poging < 5 && (await lees_geskenk(kode)); poging++) kode = maak_kode();

  const besonderhede = skoon_geskenk_besonderhede({ aan: invoer.aan, van: invoer.van, boodskap: invoer.boodskap });
  const nou = new Date().toISOString();
  const rekord = {
    kode,
    bestelnommer: nr,
    geskep_op: nou,
    koper: { id: (b.koper && b.koper.netlify_identity_id) || null, epos: (b.koper && b.koper.epos) || "" },
    ...besonderhede,
    items: eboeke.map((i) => ({ produk_slug: i.produk_slug, titel: i.titel, formaat: i.formaat })),
    ontvang: null,
    na_betaling_omgeskakel: { op: nou, deur: String(gebruiker.email || "").toLowerCase() },
  };
  await stoor_geskenk(rekord);

  b.items = items.map((i) => (i.formaat === "eboek" && !i.via_geskenk ? { ...i, geskenk: true } : i));
  b.geskenk = besonderhede;
  b.geskenk_kode = kode;
  b.wysigings = Array.isArray(b.wysigings) ? b.wysigings : [];
  b.wysigings.push({ op: nou, deur: rekord.na_betaling_omgeskakel.deur, aksie: "eboeke_na_geskenk", kode, stuur_aan: stuur });
  b.bygewerk_op = nou;
  await store.setJSON(nr, b);

  let gestuur_aan = null;
  if (stuur !== "niemand") {
    const uitslag = stuur === "koper"
      ? await stuur_geskenkbewys(rekord)
      : await stuur_geskenkbewys(rekord, stuur, { ontvanger: true });
    gestuur_aan = uitslag && uitslag.ok ? (stuur === "koper" ? rekord.koper.epos : stuur) : null;
  }

  return antwoord(200, { bestelnommer: nr, kode, items: rekord.items.map((i) => i.titel), gestuur_aan });
};
