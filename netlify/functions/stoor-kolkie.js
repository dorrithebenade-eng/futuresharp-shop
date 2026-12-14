// Personeel-beskermd — stoor die KolKie-instelling uit die paneel.
//
// Die velde word een vir een gebou (geen ...invoer nie). Bedrae kom in sent.
// Die verdeling se aandele moet saam 100% wees; dit is aandele van wat ná die
// Paystack-fooi en hosting oorbly (sien _kolkie.js).

const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { kry_instelling, stoor_instelling, kry_vennote } = require("./_kolkie");

const fout = (b) => ({ statusCode: 400, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fout: b }) });
const datum = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) ? String(s) : "");

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Metode nie toegelaat nie" };
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, "personeel");
  if (!gebruiker) return { statusCode: 403, body: "Geen toegang nie — personeel-rol vereis" };

  let invoer;
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return fout("Ongeldige JSON");
  }
  const huidig = await kry_instelling();

  const prys_sent = Math.round(Number(invoer.prys_sent));
  if (!Number.isFinite(prys_sent) || prys_sent < 1000) return fout("Die prys moet ten minste R10,00 wees");

  const a = invoer.aanbod || {};
  const aanbod = {
    aktief: a.aktief === true,
    prys_sent: Math.round(Number(a.prys_sent) || 0),
    van: datum(a.van),
    tot: datum(a.tot),
    beskrywing_af: String(a.beskrywing_af || "").trim().slice(0, 60) || "Afslag",
    beskrywing_en: String(a.beskrywing_en || "").trim().slice(0, 60) || "Discount",
  };
  if (aanbod.aktief) {
    if (!(aanbod.prys_sent > 0 && aanbod.prys_sent < prys_sent)) return fout("Die aanbodprys moet laer as die prys wees");
    if (aanbod.van && aanbod.tot && aanbod.tot < aanbod.van) return fout("Die einddatum van die aanbod is voor die begindatum");
  }

  const hosting_pct = Number(invoer.hosting_pct);
  if (!(hosting_pct >= 0 && hosting_pct <= 50)) return fout("Hosting moet tussen 0% en 50% wees");

  const vennote = await kry_vennote();
  const verdeling = (Array.isArray(invoer.verdeling) ? invoer.verdeling : [])
    .map((r) => ({ vennoot_id: String(r.vennoot_id || ""), aandeel_pct: Math.round(Number(r.aandeel_pct) * 100) / 100 }))
    .filter((r) => r.vennoot_id && r.aandeel_pct > 0);
  if (verdeling.some((r) => !vennote.find((v) => v.vennoot_id === r.vennoot_id))) return fout("Onbekende vennoot in die verdeling");
  const som = verdeling.reduce((s, r) => s + r.aandeel_pct, 0);
  if (verdeling.length && Math.abs(som - 100) > 0.01) return fout(`Die aandele is saam ${som.toLocaleString("af-ZA")}%; dit moet 100% wees`);

  const ontvangspunt = String(invoer.ontvangspunt || "").trim();
  if (ontvangspunt && !/^https:\/\/[^\s]+$/.test(ontvangspunt)) return fout("Die ontvangspunt moet met https:// begin");

  const nuut = {
    ...huidig,
    prys_sent,
    aanbod,
    hosting_pct,
    verdeling,
    ontvangspunt,
    toetsmodus: invoer.toetsmodus === true,
    bygewerk_op: new Date().toISOString(),
    bygewerk_deur: gebruiker.email,
  };
  await stoor_instelling(nuut);
  return { statusCode: 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ok: true, instelling: nuut }) };
};
