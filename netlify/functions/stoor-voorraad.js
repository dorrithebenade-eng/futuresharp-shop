// Personeel-beskermd: skryf na die voorraadregister (sien _voorraad.js).
//
// Aksies (POST, JSON):
//   { aksie: "bewegings", soort, datum, faktuur, nota, rye: [{ sleutel, aantal }] }
//       soort: telling | ontvang | aanpassing. Een inskrywing per ry.
//   { aksie: "minimum", sleutel, minimum }
//   { aksie: "skrap", sleutel, id }     haal een inskrywing weg (tikfout)

const crypto = require("crypto");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { SOORTE, laai_register, stoor_register, geldige_sleutel } = require("./_voorraad");

function geldige_datum(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ""))) return null;
  const d = new Date(`${s}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : s;
}

function antwoord(kode, liggaam) {
  return typeof liggaam === "string"
    ? { statusCode: kode, body: liggaam }
    : { statusCode: kode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(liggaam) };
}

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") return antwoord(405, "Metode nie toegelaat nie");
  // ROL "voorraad" (8 Des 2026): Ignatius kry Voorraad sonder personeel.
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, ["personeel", "voorraad"]);
  if (!gebruiker) return antwoord(403, "Geen toegang nie — personeel- of voorraad-rol vereis");

  let invoer;
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return antwoord(400, "Ongeldige JSON");
  }

  const deur = String(gebruiker.email || "").trim().toLowerCase();
  const register = await laai_register();
  const eenheid = (sleutel) => (register.eenhede[sleutel] = register.eenhede[sleutel] || { minimum: 0, bewegings: [] });

  if (invoer.aksie === "bewegings") {
    const soort = String(invoer.soort || "");
    if (!SOORTE.includes(soort)) return antwoord(400, "Ongeldige soort");
    const datum = geldige_datum(invoer.datum);
    if (!datum) return antwoord(400, "Ongeldige datum — verwag JJJJ-MM-DD");
    const rye = Array.isArray(invoer.rye) ? invoer.rye.slice(0, 300) : [];
    const geldig = [];
    for (const r of rye) {
      if (!r || !geldige_sleutel(r.sleutel)) return antwoord(400, "Ongeldige voorraad-eenheid");
      const aantal = Math.round(Number(r.aantal));
      if (!Number.isFinite(aantal)) continue;
      if (soort === "telling" && aantal < 0) return antwoord(400, "'n Telling kan nie negatief wees nie");
      if (soort === "ontvang" && aantal <= 0) continue;
      if (soort === "aanpassing" && aantal === 0) continue;
      if (Math.abs(aantal) > 100000) return antwoord(400, "Getal te groot");
      geldig.push({ sleutel: r.sleutel, aantal });
    }
    if (!geldig.length) return antwoord(400, "Geen getalle om te stoor nie");
    const op = new Date().toISOString();
    for (const r of geldig) {
      eenheid(r.sleutel).bewegings.push({
        id: crypto.randomBytes(6).toString("hex"),
        soort,
        aantal: r.aantal,
        datum,
        faktuur: String(invoer.faktuur || "").trim().slice(0, 60),
        nota: String(invoer.nota || "").trim().slice(0, 200),
        op,
        deur,
      });
    }
    await stoor_register(register);
    return antwoord(200, { ok: true, gestoor: geldig.length });
  }

  if (invoer.aksie === "minimum") {
    if (!geldige_sleutel(invoer.sleutel)) return antwoord(400, "Ongeldige voorraad-eenheid");
    const minimum = Math.round(Number(invoer.minimum));
    if (!Number.isFinite(minimum) || minimum < 0 || minimum > 100000) return antwoord(400, "Ongeldige minimum");
    eenheid(invoer.sleutel).minimum = minimum;
    await stoor_register(register);
    return antwoord(200, { ok: true });
  }

  if (invoer.aksie === "skrap") {
    if (!geldige_sleutel(invoer.sleutel)) return antwoord(400, "Ongeldige voorraad-eenheid");
    const e = register.eenhede[invoer.sleutel];
    const voor = e ? e.bewegings.length : 0;
    if (e) e.bewegings = e.bewegings.filter((b) => b.id !== invoer.id);
    if (!e || e.bewegings.length === voor) return antwoord(404, "Inskrywing nie gevind nie");
    await stoor_register(register);
    return antwoord(200, { ok: true });
  }

  return antwoord(400, "Onbekende aksie");
};
