// Personeel-beskermd: skryf na die voorraadregister (sien _voorraad.js).
//
// Aksies (POST, JSON):
//   { aksie: "bewegings", soort, datum, faktuur, nota, rye: [{ sleutel, aantal }] }
//       soort: telling | ontvang | aanpassing | proef. Een inskrywing per ry.
//   { aksie: "minimum", sleutel, minimum }
//   { aksie: "skrap", sleutel, id }     haal een inskrywing weg (tikfout)
//
// Drukbestellings (Desember 2026, sien _voorraad.js):
//   { aksie: "drukbestelling", id?, dokument: { soort, nommer, datum,
//       rekening_nr, klant, totaal_sent }, proef, nota,
//       reels: [{ kode, beskrywing, afdeling, aantal, eenheidsprys_sent,
//                 bedrag_sent, sleutel|null }] }
//       Sonder id: 'n nuwe drukbestelling. Met id: die dokument hoort by 'n
//       bestaande een (gewoonlik die faktuur by sy kwotasie); die reëls word
//       vervang, want die faktuur is wat gehef is.
//       GD-kodes word onthou: { kode: sleutel }.
//   { aksie: "drukbestelling_betaal", id, betaal }
//   { aksie: "drukbestelling_ontvang", id, datum, nota, rye: [{ sleutel, aantal }] }
//       Boek 'n ontvangs (of proefboeke) teen die drukbestelling.
//   { aksie: "drukbestelling_sluit", id, gesluit }   die res kom nie / heropen
//   { aksie: "drukbestelling_skrap", id }   net as niks daarvan ontvang is nie
//   'n Reël se sleutel is 'n winkeltitel, "nv:<id>" (nie vir verkoop nie), of
//   "nv-nuut" met naam: dan word 'n nuwe nie-vir-verkoop-item gemaak.
//
// Nie vir verkoop nie (9 Des 2026):
//   { aksie: "nie_verkoop", datum, nota, rye: [{ id | naam, aantal }] }
//       + of -; 'n ry met naam en sonder id maak 'n nuwe item.
//   { aksie: "nie_verkoop_skrap", item, id }   haal een inskrywing weg

const crypto = require("crypto");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { SOORTE, laai_register, stoor_register, geldige_sleutel, ontvang_per_drukbestelling } = require("./_voorraad");

const kort = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
const heel = (v) => {
  const g = Math.round(Number(v));
  return Number.isFinite(g) ? g : null;
};
const is_gd_kode = (k) => /^GD\d{2,8}$/i.test(String(k || "").trim());
const is_nv = (s) => /^nv:[a-f0-9]{12}$/.test(String(s || ""));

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
  const nuwe_nv = (naam) => {
    const id = crypto.randomBytes(6).toString("hex");
    register.nie_verkoop[id] = { id, naam: kort(naam, 120) || "Sonder naam", geskep_op: new Date().toISOString(), bewegings: [] };
    return id;
  };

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
      if ((soort === "aanpassing" || soort === "proef") && aantal === 0) continue;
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

  // ---------- Drukbestellings ----------

  if (invoer.aksie === "drukbestelling") {
    const dok = invoer.dokument || {};
    const soort = dok.soort === "faktuur" ? "faktuur" : "kwotasie";
    const nommer = kort(dok.nommer, 40);
    if (!nommer) return antwoord(400, "Dokumentnommer ontbreek");
    const datum = geldige_datum(dok.datum) || new Date().toISOString().slice(0, 10);
    const rye = Array.isArray(invoer.reels) ? invoer.reels.slice(0, 200) : [];
    const reels = [];
    for (const r of rye) {
      if (!r) continue;
      let sleutel = r.sleutel ? String(r.sleutel) : null;
      if (sleutel === "nv-nuut") {
        if (!kort(r.naam, 120)) return antwoord(400, "Gee die nuwe item 'n naam");
      } else if (sleutel && is_nv(sleutel)) {
        if (!register.nie_verkoop[sleutel.slice(3)]) return antwoord(400, "Onbekende item (nie vir verkoop nie)");
      } else if (sleutel && !geldige_sleutel(sleutel)) return antwoord(400, "Ongeldige voorraad-eenheid");
      const aantal = heel(r.aantal);
      if (aantal == null || aantal < 0 || aantal > 100000) return antwoord(400, "Ongeldige hoeveelheid");
      reels.push({
        kode: kort(r.kode, 30),
        beskrywing: kort(r.beskrywing, 160),
        afdeling: kort(r.afdeling, 120),
        aantal,
        eenheidsprys_sent: heel(r.eenheidsprys_sent),
        bedrag_sent: heel(r.bedrag_sent),
        sleutel,
        naam: sleutel === "nv-nuut" ? kort(r.naam, 120) : undefined,
      });
    }
    if (!reels.some((r) => r.sleutel && r.aantal > 0)) return antwoord(400, "Koppel minstens een reël aan 'n titel");

    // Dieselfde dokument mag nie twee keer inkom nie.
    const reeds = Object.values(register.drukbestellings).find((d) =>
      d.id !== invoer.id && (soort === "faktuur" ? d.faktuur === nommer : d.kwotasie === nommer));
    if (reeds) return antwoord(409, `${nommer} is reeds aangeteken`);

    const op = new Date().toISOString();
    let d;
    if (invoer.id) {
      d = register.drukbestellings[invoer.id];
      if (!d) return antwoord(404, "Drukkerbestelling nie gevind nie");
    } else {
      const id = crypto.randomBytes(6).toString("hex");
      d = register.drukbestellings[id] = { id, geskep_op: op, deur, betaal: false, gesluit: false, kwotasie: "", faktuur: "" };
    }
    if (soort === "faktuur") {
      d.faktuur = nommer;
      d.faktuur_datum = datum;
      // 'n Belastingfaktuur kom ná betaling.
      if (!d.betaal) { d.betaal = true; d.betaal_op = op; }
    } else {
      d.kwotasie = nommer;
      d.kwotasie_datum = datum;
    }
    d.rekening_nr = kort(dok.rekening_nr, 20) || d.rekening_nr || "";
    d.klant = kort(dok.klant, 80) || d.klant || "";
    if (heel(dok.totaal_sent) != null) d.totaal_sent = heel(dok.totaal_sent);
    d.proef = false;
    // Nuwe nie-vir-verkoop-items; twee reëls met dieselfde naam deel een item.
    const nuut_per_naam = {};
    for (const r of reels) {
      if (r.sleutel !== "nv-nuut") continue;
      const k = r.naam.toLowerCase();
      const bestaande = Object.values(register.nie_verkoop).find((it) => it.naam.toLowerCase() === k);
      nuut_per_naam[k] = nuut_per_naam[k] || (bestaande ? bestaande.id : nuwe_nv(r.naam));
      r.sleutel = `nv:${nuut_per_naam[k]}`;
      delete r.naam;
    }
    for (const r of reels) if (r.naam === undefined) delete r.naam;
    if (invoer.nota != null) d.nota = kort(invoer.nota, 200);
    d.reels = reels;
    d.bygewerk_op = op;

    for (const r of reels) {
      if (r.sleutel && is_gd_kode(r.kode)) register.kodes[r.kode.toUpperCase()] = r.sleutel;
    }
    await stoor_register(register);
    return antwoord(200, { ok: true, id: d.id });
  }

  const druk = invoer.id ? register.drukbestellings[invoer.id] : null;
  const druk_aksies = ["drukbestelling_betaal", "drukbestelling_ontvang", "drukbestelling_sluit", "drukbestelling_skrap"];
  if (druk_aksies.includes(invoer.aksie) && !druk) return antwoord(404, "Drukkerbestelling nie gevind nie");

  if (invoer.aksie === "drukbestelling_betaal") {
    druk.betaal = !!invoer.betaal;
    druk.betaal_op = druk.betaal ? new Date().toISOString() : null;
    await stoor_register(register);
    return antwoord(200, { ok: true });
  }

  if (invoer.aksie === "drukbestelling_sluit") {
    druk.gesluit = !!invoer.gesluit;
    druk.gesluit_op = druk.gesluit ? new Date().toISOString() : null;
    await stoor_register(register);
    return antwoord(200, { ok: true });
  }

  if (invoer.aksie === "drukbestelling_skrap") {
    const ontv = ontvang_per_drukbestelling(register)[druk.id] || {};
    if (Object.values(ontv).some((n) => n !== 0)) {
      return antwoord(409, "Daar is reeds boeke teen hierdie drukkerbestelling ontvang. Skrap eers die ontvangs, of sluit die bestelling.");
    }
    delete register.drukbestellings[druk.id];
    await stoor_register(register);
    return antwoord(200, { ok: true });
  }

  if (invoer.aksie === "drukbestelling_ontvang") {
    const datum = geldige_datum(invoer.datum);
    if (!datum) return antwoord(400, "Ongeldige datum — verwag JJJJ-MM-DD");
    const toegelaat = new Set((druk.reels || []).filter((r) => r.sleutel).map((r) => r.sleutel));
    const geldig = [];
    for (const r of Array.isArray(invoer.rye) ? invoer.rye.slice(0, 200) : []) {
      if (!r || !toegelaat.has(r.sleutel)) continue;
      const aantal = heel(r.aantal);
      if (aantal == null || aantal <= 0) continue;
      if (aantal > 100000) return antwoord(400, "Getal te groot");
      geldig.push({ sleutel: r.sleutel, aantal });
    }
    if (!geldig.length) return antwoord(400, "Geen hoeveelhede om te ontvang nie");
    const op = new Date().toISOString();
    for (const r of geldig) {
      const doel = is_nv(r.sleutel) ? register.nie_verkoop[r.sleutel.slice(3)] : eenheid(r.sleutel);
      if (!doel) continue;
      doel.bewegings.push({
        id: crypto.randomBytes(6).toString("hex"),
        soort: is_nv(r.sleutel) ? "ontvang" : druk.proef ? "proef" : "ontvang",
        aantal: r.aantal,
        datum,
        faktuur: druk.faktuur || druk.kwotasie || "",
        drukbestelling: druk.id,
        nota: kort(invoer.nota, 200),
        op,
        deur,
      });
    }
    await stoor_register(register);
    return antwoord(200, { ok: true, gestoor: geldig.length });
  }

  // ---------- Nie vir verkoop nie ----------

  if (invoer.aksie === "nie_verkoop") {
    const datum = geldige_datum(invoer.datum);
    if (!datum) return antwoord(400, "Ongeldige datum — verwag JJJJ-MM-DD");
    const geldig = [];
    for (const r of Array.isArray(invoer.rye) ? invoer.rye.slice(0, 200) : []) {
      if (!r) continue;
      const aantal = heel(r.aantal);
      if (aantal == null || aantal === 0) continue;
      if (Math.abs(aantal) > 100000) return antwoord(400, "Getal te groot");
      if (r.id) {
        if (!register.nie_verkoop[r.id]) return antwoord(400, "Onbekende item");
        geldig.push({ id: r.id, aantal });
      } else if (kort(r.naam, 120)) {
        geldig.push({ naam: kort(r.naam, 120), aantal });
      }
    }
    if (!geldig.length) return antwoord(400, "Geen getalle om te stoor nie");
    const op = new Date().toISOString();
    for (const r of geldig) {
      const id = r.id || nuwe_nv(r.naam);
      register.nie_verkoop[id].bewegings.push({
        id: crypto.randomBytes(6).toString("hex"),
        soort: r.id ? "aanpassing" : "begin",
        aantal: r.aantal,
        datum,
        nota: kort(invoer.nota, 200),
        op,
        deur,
      });
    }
    await stoor_register(register);
    return antwoord(200, { ok: true, gestoor: geldig.length });
  }

  if (invoer.aksie === "nie_verkoop_skrap") {
    const it = register.nie_verkoop[invoer.item];
    const voor = it ? it.bewegings.length : 0;
    if (it) it.bewegings = it.bewegings.filter((b) => b.id !== invoer.id);
    if (!it || it.bewegings.length === voor) return antwoord(404, "Inskrywing nie gevind nie");
    await stoor_register(register);
    return antwoord(200, { ok: true });
  }

  return antwoord(400, "Onbekende aksie");
};
