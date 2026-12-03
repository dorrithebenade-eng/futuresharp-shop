// netlify/functions/wysig-verdeling.js
//
// Verander die verdeling van 'n UITGEREIKTE faktuur wat met die hand betaal
// word en nog nie betaal is nie (3 Desember 2026). Rol: boekhouding.
//
// HOEKOM DIT HIER MAG, EN NÊRENS ANDERS NIE
//
// Die verdeling word by uitreiking vasgelê, omdat Paystack by 'n gewone
// faktuur die geld volgens daardie verdeling versprei. By 'n handmatige
// faktuur is daar geen Paystack-transaksie en geen split nie: die verdeling
// sê net wie julle self uitbetaal en hoe dit in die boeke staan. Die
// uitbetalings ontstaan eers by teken-betaling-aan.js, uit die vasgelegde
// verdeling. Solank die faktuur nie betaal is nie, het niks nog gebeur nie.
//
// WAT NIE VERANDER NIE: die reëls se beskrywing, aantal en prys, die totaal,
// die nommer, die kliënt. Die dokument wat die kliënt het, bly waar. Geen
// e-pos gaan uit nie.
//
// WAT WEL VERANDER: per reël die verdeling, die soort (inkomste of koste),
// die kategorie en die hosting. Daarna word die verdeling met dieselfde som
// as by uitreiking opnuut vasgelê (_verdeling-vries.js). Die vorige vasgelegde
// verdeling gaan in die geskiedenis, sodat dit altyd te sien is wat verander
// het.
//
// INVOER (POST, JSON):
//   sleutel  die faktuur se sleutel
//   reels    [{ verdeling, soort, kategorie_id, hosting_pct }], een per reël,
//            in dieselfde volgorde as die faktuur se reëls

const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const {
  kry_fakture_store,
  is_konsep_sleutel,
  sleutel_na_nommer,
  voeg_geskiedenis_by,
} = require("./_fakture");
const { vries_verdeling } = require("./_verdeling-vries");

// Dieselfde reëls as stoor-faktuur.js se lees_reels en lees_verdeling.
const REEL_SOORTE = ["verkoop", "koste"];
const RY_TIPES = ["pct", "vas"];

function sent(waarde) {
  const getal = Number(waarde);
  if (!Number.isFinite(getal) || getal < 0) return 0;
  return Math.round(getal);
}

function teks(waarde, maks) {
  const skoon = String(waarde == null ? "" : waarde).trim();
  return maks ? skoon.slice(0, maks) : skoon;
}

function lees_verdeling(rou) {
  if (!Array.isArray(rou)) return [];
  return rou
    .slice(0, 40)
    .map((v) => {
      const item = v || {};
      const tipe = RY_TIPES.includes(item.tipe) ? item.tipe : "pct";
      let waarde;
      if (tipe === "pct") {
        const getal = Number(item.waarde);
        waarde = Number.isFinite(getal) ? Math.min(100, Math.max(0, getal)) : 0;
      } else {
        waarde = sent(item.waarde);
      }
      return { ontvanger: teks(item.ontvanger, 200), tipe, waarde };
    })
    // 'n Leë ry (geen ontvanger en geen bedrag) is 'n ry wat bygevoeg en nooit
    // ingevul is nie. Hy sou niks doen nie, maar hy hoort nie op die rekord nie.
    .filter((v) => v.ontvanger || v.waarde > 0);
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

  const sleutel = teks(invoer && invoer.sleutel);
  if (!sleutel || is_konsep_sleutel(sleutel) || !sleutel_na_nommer(sleutel)) {
    return { statusCode: 400, body: "Ongeldige sleutel" };
  }

  const store = kry_fakture_store();
  const rekord = await store.get(sleutel, { type: "json" });
  if (!rekord) {
    return { statusCode: 404, body: "Geen faktuur met daardie nommer nie" };
  }

  // ── Net 'n uitgereikte, handmatige, onbetaalde faktuur ────────────────────
  if (rekord.handmatig !== true) {
    return {
      statusCode: 409,
      body: "Die verdeling van 'n faktuur wat deur die betaalskakel betaal word, word nie ná uitreiking verander nie.",
    };
  }
  if (rekord.stand !== "gestuur") {
    return {
      statusCode: 409,
      body: "Net 'n uitgereikte faktuur wat nog nie betaal is nie, se verdeling kan verander.",
    };
  }
  if (Array.isArray(rekord.uitbetalings) && rekord.uitbetalings.length) {
    return {
      statusCode: 409,
      body: "Daar is reeds 'n betaling op hierdie faktuur aangeteken.",
    };
  }

  const reels = Array.isArray(rekord.reels) ? rekord.reels : [];
  const nuut = Array.isArray(invoer.reels) ? invoer.reels : [];
  if (nuut.length !== reels.length) {
    return { statusCode: 400, body: "Die aantal reëls stem nie ooreen met die faktuur nie." };
  }

  // Net die verdelingsvelde word oorgeneem. Die bedrae van die reëls bly soos
  // uitgereik.
  const nuwe_reels = reels.map((r, ix) => {
    const item = nuut[ix] || {};
    const hosting = Number(item.hosting_pct);
    return {
      ...r,
      soort: REEL_SOORTE.includes(item.soort) ? item.soort : r.soort,
      kategorie_id: item.kategorie_id === undefined ? r.kategorie_id : teks(item.kategorie_id, 60),
      hosting_pct: Number.isFinite(hosting) ? Math.min(100, Math.max(0, hosting)) : r.hosting_pct,
      verdeling: lees_verdeling(item.verdeling),
    };
  });

  const bygewerk = { ...rekord, reels: nuwe_reels };
  const vries = await vries_verdeling(bygewerk, new Date().toISOString());
  if (vries.fout) return vries.fout;

  const wie = teks(gebruiker.email).toLowerCase();
  const vorige = rekord.verdeling_gevries || null;
  bygewerk.verdeling_gevries = vries.verdeling_gevries;
  bygewerk.bygewerk_op = new Date().toISOString();

  // DIE VORIGE VERDELING GAAN IN DIE GESKIEDENIS, as 'n opsomming wat 'n mens
  // kan lees: wie wat sou kry.
  const opsom = (g) =>
    g && Array.isArray(g.rye)
      ? g.rye.map((r) => `${r.naam} R${(r.bedrag_sent / 100).toFixed(2)}`).join("; ") || "geen ontvangers"
      : "geen";
  voeg_geskiedenis_by(
    bygewerk,
    "verdeling_gewysig",
    wie,
    `Voorheen: ${opsom(vorige)}. Nou: ${opsom(vries.verdeling_gevries)}.`
  );
  if (!Array.isArray(bygewerk.vorige_verdelings)) bygewerk.vorige_verdelings = [];
  if (vorige) bygewerk.vorige_verdelings.push({ ...vorige, vervang_op: bygewerk.bygewerk_op, vervang_deur: wie });

  await store.setJSON(sleutel, bygewerk);

  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ok: true, verdeling_gevries: bygewerk.verdeling_gevries }),
  };
};
