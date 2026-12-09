// _voorraad.js — VOORRAAD VAN HARDE KOPIEË (Desember 2026).
//
// Wat Future Sharp self in voorraad hou (Dorrithé en Ignatius se boeke), per
// voorraad-eenheid, en wat by die drukker bestel moet word.
//
// VOORRAAD-EENHEID
//   'n Harde kopie sonder opsies:  sleutel = produk-slug
//   'n Harde kopie met opsies:     sleutel = produk-slug~item_id, een per
//     fisiese item in die opsies (sien _harde-kopie-opsies.js). Die
//     Afrikaanse en Engelse boek verwys na dieselfde item_id, maar is nie
//     dieselfde voorraad nie; daarom staan die slug voor.
//
// DIE REGISTER (store "voorraad", sleutel "register")
//   { eenhede: { [sleutel]: { minimum, bewegings: [ {
//       id, soort, aantal, datum, faktuur, nota, op, deur } ] } } }
//   soort: "telling"   die getal op die rak, absoluut, op daardie oomblik
//          "ontvang"   van die drukker ontvang (+)
//          "aanpassing" met die hand reggestel (+ of -)
//          "proef"     proefboeke (+ of -): in voorraad, maar NIE vir
//                      verkoop nie. Hulle raak nooit die rak se getal nie.
//   'n Ontvangs teen 'n drukbestelling dra ook drukbestelling: <id>.
//
// DRUKBESTELLINGS (Desember 2026), in dieselfde register:
//   drukbestellings: { [id]: { id, kwotasie, kwotasie_datum, faktuur,
//     faktuur_datum, rekening_nr, klant, totaal_sent, proef, betaal,
//     betaal_op, gesluit, gesluit_op, nota, geskep_op, deur,
//     reels: [{ kode, beskrywing, afdeling, aantal, eenheidsprys_sent,
//               bedrag_sent, sleutel|null }] } }
//   'n Drukbestelling tel as bestel sodra die kwotasie ontvang is (besluit
//   9 Des 2026). Die belastingfaktuur merk dit net betaal. Wat ontvang is,
//   word NIE op die reël gestoor nie: dit is die som van die ontvangs-
//   bewegings met daardie drukbestelling se id. Een bron, dus kan 'n
//   geskrapte ontvangs nie 'n verkeerde getal agterlaat nie.
//   Gesluit = die res kom nie (die drukker het minder gelewer); die
//   uitstaande getal tel dan nie meer nie.
//   kodes: { [drukkerkode]: sleutel } — Groep 7 se vaste produkkode (GD2157)
//   per voorraad-eenheid, een keer gekoppel en daarna self herken.
//
// NIE VIR VERKOOP NIE (9 Des 2026), ook in die register:
//   nie_verkoop: { [id]: { id, naam, geskep_op, bewegings: [{ id, soort,
//     aantal, datum, nota, op, deur, drukbestelling? }] } }
//   Boeke wat nie in die winkel is nie: die Speel-Slim-kleurboeke, proef-
//   kopieë. Hulle is NIE dieselfde produk as 'n winkeltitel nie (kleur teenoor
//   grayscale), dus het hulle hul eie items en raak hulle nooit die winkel-
//   voorraad nie. 'n Drukkerbestelling se reël kan na so 'n item verwys met
//   sleutel "nv:<id>"; dit tel dan nie by "By drukker" nie.
//
// DIE BEREKENING (niks word by 'n bestelling self gestoor nie)
//   Op die rak = die laaste telling
//              + ontvangs en aanpassings ná daardie telling
//              - harde kopieë in bestellings wat ná die telling as
//                afgehandel gemerk is.
//   Gereserveer = harde kopieë in betaalde bestellings wat nog nie
//                 afgehandel is nie.
//   Beskikbaar = op die rak - gereserveer.
//   By drukker = bestel in oop drukbestellings (nie proef nie) - ontvang.
//   Bestel = gereserveer + minimum - op die rak - by drukker (nooit minder
//            as 0 nie).
//   Proefboeke = die som van die proef-bewegings.
//   Onbetaal = harde kopieë in bestellings wat "Wag vir betaling" is. Dit
//              tel nie mee nie, want die meeste verval.
//
// 'n Eenheid sonder enige beweging is "nie getel nie": die rak is onbekend
// en afleweringe word nie afgetrek nie.

const { kry_store } = require("./_blob-store");

const STORE = "voorraad";
const SLEUTEL = "register";
const SOORTE = ["telling", "ontvang", "aanpassing", "proef"];

async function laai_register() {
  const store = kry_store(STORE);
  const r = await store.get(SLEUTEL, { type: "json" });
  const reg = r && typeof r === "object" && r.eenhede ? r : { eenhede: {} };
  if (!reg.drukbestellings || typeof reg.drukbestellings !== "object") reg.drukbestellings = {};
  if (!reg.kodes || typeof reg.kodes !== "object") reg.kodes = {};
  if (!reg.nie_verkoop || typeof reg.nie_verkoop !== "object") reg.nie_verkoop = {};
  return reg;
}

// Wat van elke drukbestelling ontvang is, per eenheid: { [id]: { [sleutel]: n } }
function ontvang_per_drukbestelling(register) {
  const uit = {};
  for (const [sleutel, e] of Object.entries(register.eenhede || {})) {
    for (const bw of (e && e.bewegings) || []) {
      if (!bw.drukbestelling || (bw.soort !== "ontvang" && bw.soort !== "proef")) continue;
      const per = (uit[bw.drukbestelling] = uit[bw.drukbestelling] || {});
      per[sleutel] = (per[sleutel] || 0) + (Number(bw.aantal) || 0);
    }
  }
  for (const [id, item] of Object.entries(register.nie_verkoop || {})) {
    for (const bw of (item && item.bewegings) || []) {
      if (!bw.drukbestelling) continue;
      const per = (uit[bw.drukbestelling] = uit[bw.drukbestelling] || {});
      per[`nv:${id}`] = (per[`nv:${id}`] || 0) + (Number(bw.aantal) || 0);
    }
  }
  return uit;
}

// Een drukbestelling met per reël wat ontvang en uitstaande is. 'n Eenheid
// wat op twee reëls staan, word saam getel en dan in volgorde toegeken.
function verryk_drukbestelling(d, ontvang) {
  const per = Object.assign({}, ontvang[d.id] || {});
  const reels = (d.reels || []).map((r) => {
    let ontv = 0;
    if (r.sleutel) {
      ontv = Math.min(Number(r.aantal) || 0, per[r.sleutel] || 0);
      per[r.sleutel] = (per[r.sleutel] || 0) - ontv;
    }
    const uitstaande = r.sleutel && !d.gesluit ? Math.max(0, (Number(r.aantal) || 0) - ontv) : 0;
    return Object.assign({}, r, { ontvang: ontv, uitstaande });
  });
  const boeke = reels.filter((r) => r.sleutel);
  const bestel = boeke.reduce((s, r) => s + (Number(r.aantal) || 0), 0);
  const ontv = boeke.reduce((s, r) => s + r.ontvang, 0);
  let stand = "bestel";
  if (d.gesluit) stand = "gesluit";
  else if (bestel > 0 && ontv >= bestel) stand = "ontvang";
  else if (ontv > 0) stand = "gedeeltelik";
  return Object.assign({}, d, { reels, stand, bestel_totaal: bestel, ontvang_totaal: ontv });
}

async function stoor_register(register) {
  const store = kry_store(STORE);
  register.bygewerk_op = new Date().toISOString();
  await store.setJSON(SLEUTEL, register);
}

async function laai_alles(storenaam) {
  const store = kry_store(storenaam);
  const { blobs } = await store.list();
  const uit = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })));
  return uit.filter(Boolean);
}

function geldige_sleutel(s) {
  return typeof s === "string" && s.length <= 140 && /^[A-Za-z0-9_-]+(~[A-Za-z0-9_-]+)?$/.test(s);
}

function hk_van(produk) {
  return (produk && produk.formate && produk.formate.harde_kopie) || null;
}

// Net boeke wat Future Sharp self in voorraad hou: Dorrithé en Ignatius se
// boeke, alleen of saam. Hulle is die enigste harde kopieë met drukkoste in
// die katalogus ("Net by eie voorraad ... Laat leeg by ander outeurs se
// boeke"), op die boek self of op een van sy opsies. Ander outeurs reël hul
// eie druk en aflewering en verskyn dus nie in die voorraad nie.
function is_eie_voorraad(produk) {
  const hk = hk_van(produk);
  if (!hk) return false;
  if (Array.isArray(hk.opsies) && hk.opsies.length) {
    return hk.opsies.some((o) => Math.round(Number(o.drukkoste_sent) || 0) > 0);
  }
  return Math.round(Number(hk.prys_sent) || 0) > 0 && Math.round(Number(hk.drukkoste_sent) || 0) > 0;
}

// Die eenhede van een produk: [{ sleutel, naam, item_id|null }]
function eenhede_van_produk(produk, item_name) {
  const hk = hk_van(produk);
  if (!hk) return [];
  if (Array.isArray(hk.opsies) && hk.opsies.length) {
    const gesien = new Set();
    const uit = [];
    for (const o of hk.opsies) {
      for (const it of o.items || []) {
        if (!it || !it.item_id || gesien.has(it.item_id)) continue;
        gesien.add(it.item_id);
        uit.push({ sleutel: `${produk.slug}~${it.item_id}`, item_id: it.item_id, item_naam: item_name[it.item_id] || it.item_id });
      }
    }
    return uit;
  }
  return [{ sleutel: produk.slug, item_id: null, item_naam: null }];
}

// Wie betaal die drukker? 'n Boek met meer as een outeur (Dorrithé en
// Ignatius saam) word op Future Sharp se rekening bestel; 'n boek met een
// outeur op daardie outeur s'n.
function rekening_van(produk) {
  if (!produk) return "Onbekend";
  const ids = Array.isArray(produk.outeur_ids) ? produk.outeur_ids.filter(Boolean) : [];
  if (ids.length > 1) return "Future Sharp";
  return String(produk.outeur || "").trim() || "Onbekend";
}

// Wat een bestelling-item van die rak neem: [{ sleutel, aantal }]
function eenhede_van_item(item, produkte_per_slug) {
  if (!item || item.formaat !== "harde_kopie" || item.via_geskenk) return [];
  const produk = produkte_per_slug[item.produk_slug];
  const hk = hk_van(produk);
  if (item.opsie && hk && Array.isArray(hk.opsies)) {
    const opsie = hk.opsies.find((o) => o.sleutel === item.opsie);
    if (opsie && Array.isArray(opsie.items) && opsie.items.length) {
      return opsie.items.map((it) => ({ sleutel: `${item.produk_slug}~${it.item_id}`, aantal: Math.max(1, Number(it.aantal) || 1) }));
    }
  }
  return [{ sleutel: item.produk_slug, aantal: 1 }];
}

// Die oomblik waarop 'n beweging geld. 'n Transaksie kan agterna geboek
// word (byvoorbeeld 'n ontvangs van 17 November wat op 6 Desember
// aangeteken word), dus tel die transaksiedatum, nie die boekingstyd nie.
// Op dieselfde dag as die boeking geld die boekingstyd. Op 'n vroeër dag
// geld 'n ontvangs of aanpassing vanaf die begin van die dag en 'n
// telling aan die einde van die dag.
function effektief_op(bw) {
  const op = String(bw.op || "");
  const datum = String(bw.datum || "").replace(/\//g, "-");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum) || op.slice(0, 10) === datum) return op;
  return datum + (bw.soort === "telling" ? "T23:59:59.999Z" : "T00:00:00.000Z");
}

// Wanneer is die bestelling as afgehandel gemerk? Die laaste
// versending-inskrywing met gestuur = waar, anders laas_gewysig_op.
function afgehandel_op(b) {
  const v = b && b.versending;
  if (!v || !v.gestuur) return null;
  const geskiedenis = Array.isArray(v.geskiedenis) ? v.geskiedenis : [];
  for (let i = geskiedenis.length - 1; i >= 0; i--) {
    if (geskiedenis[i] && geskiedenis[i].gestuur && geskiedenis[i].op) return geskiedenis[i].op;
  }
  return v.laas_gewysig_op || (v.gestuur_op ? `${v.gestuur_op}T12:00:00.000Z` : null);
}

async function bereken_voorraad() {
  return (await bereken_alles()).eenhede;
}

async function bereken_alles() {
  const [register, produkte, bestellings, items] = await Promise.all([
    laai_register(),
    laai_alles("katalogus"),
    laai_alles("bestellings"),
    laai_alles("fisiese_items"),
  ]);

  const ontvang = ontvang_per_drukbestelling(register);
  const drukbestellings = Object.values(register.drukbestellings).map((d) => verryk_drukbestelling(d, ontvang));
  const by_drukker = {}; // sleutel -> [{ id, kwotasie, uitstaande }]
  for (const d of drukbestellings) {
    if (d.proef || d.gesluit) continue;
    for (const r of d.reels) {
      if (!r.sleutel || r.uitstaande <= 0 || String(r.sleutel).startsWith("nv:")) continue;
      (by_drukker[r.sleutel] = by_drukker[r.sleutel] || []).push({ id: d.id, kwotasie: d.kwotasie || d.faktuur, uitstaande: r.uitstaande });
    }
  }

  const item_name = {};
  for (const it of items) item_name[it.item_id] = it.formaat ? `${it.naam} (${it.formaat})` : it.naam;

  const produkte_per_slug = {};
  for (const p of produkte) if (p && p.slug) produkte_per_slug[p.slug] = p;

  // Die eenhede uit die katalogus.
  const eenhede = {};
  for (const p of produkte) {
    if (!is_eie_voorraad(p)) continue;
    for (const e of eenhede_van_produk(p, item_name)) {
      eenhede[e.sleutel] = {
        sleutel: e.sleutel,
        produk_slug: p.slug,
        titel: p.titel || p.slug,
        item_naam: e.item_naam,
        reeks: (p.reeks && p.reeks.reeks_slug) || "",
        volgorde: (p.reeks && p.reeks.volgorde_in_reeks) || 999,
        taal: p.taal || "",
        rekening: rekening_van(p),
        aktief: p.aktief !== false && (hk_van(p).beskikbaar !== false),
        reservasies: [],
        nie_toegeken_lys: [],
        onbetaal_lys: [],
        gelewer_lys: [],
      };
    }
  }
  const kry_eenheid = (sleutel) => {
    if (!eenhede[sleutel]) {
      // 'n Bestelling vir 'n boek wat nie eie voorraad is nie (ander outeur).
      if (!is_eie_voorraad(produkte_per_slug[sleutel.split("~")[0]])) return null;
      const [slug, item_id] = sleutel.split("~");
      const p = produkte_per_slug[slug];
      eenhede[sleutel] = {
        sleutel, produk_slug: slug, titel: (p && p.titel) || slug,
        item_naam: item_id ? item_name[item_id] || item_id : null,
        reeks: "", volgorde: 999, taal: "", rekening: rekening_van(p), aktief: false,
        reservasies: [], nie_toegeken_lys: [], onbetaal_lys: [], gelewer_lys: [],
      };
    }
    return eenhede[sleutel];
  };

  // Bestellings.
  for (const b of bestellings) {
    if (!b || !b.bevat_harde_kopie || !Array.isArray(b.items)) continue;
    const per_eenheid = {};
    for (const item of b.items) {
      for (const { sleutel, aantal } of eenhede_van_item(item, produkte_per_slug)) {
        per_eenheid[sleutel] = (per_eenheid[sleutel] || 0) + aantal;
      }
    }
    const op = afgehandel_op(b);
    // 'n Handbestelling wat nog nie betaal is nie, tel as onbetaal: 'n boek is
    // eers gereserveer as dit betaal en toegeken is (9 Des 2026).
    const onbetaalde_hand = !!(b.paystack && b.paystack.buite_winkel && !b.paystack.geverifieer);
    for (const [sleutel, aantal] of Object.entries(per_eenheid)) {
      const e = kry_eenheid(sleutel);
      if (!e) continue;
      if (onbetaalde_hand && !op) e.onbetaal_lys.push({ bestelnommer: b.bestelnommer, aantal, geskep_op: b.geskep_op });
      else if (b.status === "Nuut" && op) e.gelewer_lys.push({ bestelnommer: b.bestelnommer, aantal, op });
      // TOEKENNING (9 Des 2026): net 'n bestelling waaraan Dorrithé self
      // voorraad toegeken het, is gereserveer. Die res wag op haar besluit.
      else if (b.status === "Nuut" && b.voorraad_toegeken) e.reservasies.push({ bestelnommer: b.bestelnommer, aantal, geskep_op: b.geskep_op, toegeken_op: b.voorraad_toegeken.op });
      else if (b.status === "Nuut") e.nie_toegeken_lys.push({ bestelnommer: b.bestelnommer, aantal, geskep_op: b.geskep_op });
      else if (b.status === "Wag vir betaling") e.onbetaal_lys.push({ bestelnommer: b.bestelnommer, aantal, geskep_op: b.geskep_op });
    }
  }

  // 'n Eenheid wat net by die drukker of as proefboek bestaan, moet ook wys.
  for (const sleutel of new Set([...Object.keys(by_drukker), ...Object.keys(register.eenhede)])) kry_eenheid(sleutel);

  // Die register daaroor.
  const uit = [];
  for (const e of Object.values(eenhede)) {
    const reg = register.eenhede[e.sleutel] || {};
    const alle_bewegings = (Array.isArray(reg.bewegings) ? reg.bewegings : []).slice().sort((a, b) => effektief_op(a).localeCompare(effektief_op(b)));
    // Proefboeke staan apart: hulle raak nooit die rak se getal nie.
    const proefboeke = alle_bewegings.filter((b) => b.soort === "proef").reduce((s, b) => s + (Number(b.aantal) || 0), 0);
    const bewegings = alle_bewegings.filter((b) => b.soort !== "proef");
    const getel = bewegings.length > 0;
    let op_rak = null;
    let basis_op = null;
    if (getel) {
      let begin = 0;
      for (let i = bewegings.length - 1; i >= 0; i--) {
        if (bewegings[i].soort === "telling") { begin = i; break; }
      }
      const eerste = bewegings[begin];
      basis_op = effektief_op(eerste);
      op_rak = eerste.soort === "telling" ? Number(eerste.aantal) || 0 : 0;
      const vanaf = eerste.soort === "telling" ? begin + 1 : begin;
      for (let i = vanaf; i < bewegings.length; i++) {
        const bw = bewegings[i];
        if (bw.soort === "ontvang" || bw.soort === "aanpassing") op_rak += Number(bw.aantal) || 0;
      }
      for (const g of e.gelewer_lys) {
        if (String(g.op) > String(basis_op)) { op_rak -= g.aantal; g.afgetrek = true; }
      }
    }
    const gereserveer = e.reservasies.reduce((s, r) => s + r.aantal, 0);
    const nie_toegeken = e.nie_toegeken_lys.reduce((s, r) => s + r.aantal, 0);
    const onbetaal = e.onbetaal_lys.reduce((s, r) => s + r.aantal, 0);
    const minimum = Math.max(0, Math.round(Number(reg.minimum) || 0));
    const rak_vir_som = op_rak == null ? 0 : op_rak;
    const drukker_lys = by_drukker[e.sleutel] || [];
    const by_drukker_som = drukker_lys.reduce((s, d) => s + d.uitstaande, 0);
    const vertoon = e.aktief || gereserveer > 0 || nie_toegeken > 0 || onbetaal > 0 || getel || by_drukker_som > 0 || proefboeke !== 0;
    if (!vertoon) continue;
    uit.push({
      sleutel: e.sleutel,
      produk_slug: e.produk_slug,
      naam: e.item_naam ? `${e.titel}: ${e.item_naam}` : e.titel,
      titel: e.titel,
      item_naam: e.item_naam,
      reeks: e.reeks,
      volgorde: e.volgorde,
      taal: e.taal,
      rekening: e.rekening,
      aktief: e.aktief,
      getel,
      op_rak,
      gereserveer,
      nie_toegeken,
      onbetaal,
      beskikbaar: op_rak == null ? null : op_rak - gereserveer,
      minimum,
      by_drukker: by_drukker_som,
      drukker_lys,
      proefboeke,
      // Herbestel tel ook die betaalde bestellings wat nog nie toegeken is nie.
      bestel: Math.max(0, gereserveer + nie_toegeken + minimum - rak_vir_som - by_drukker_som),
      reservasies: e.reservasies,
      nie_toegeken_lys: e.nie_toegeken_lys,
      onbetaal_lys: e.onbetaal_lys,
      gelewer: e.gelewer_lys.filter((g) => g.afgetrek),
      bewegings: alle_bewegings,
    });
  }

  uit.sort((a, b) =>
    (a.rekening === "Future Sharp" ? 0 : 1) - (b.rekening === "Future Sharp" ? 0 : 1) ||
    a.rekening.localeCompare(b.rekening, "af") ||
    (a.reeks || "~").localeCompare(b.reeks || "~", "af") ||
    (a.taal || "").localeCompare(b.taal || "") ||
    a.volgorde - b.volgorde ||
    a.naam.localeCompare(b.naam, "af")
  );
  // Drukbestellings: oop eerste, dan die nuutste.
  drukbestellings.sort((a, b) =>
    ((a.stand === "ontvang" || a.stand === "gesluit") ? 1 : 0) - ((b.stand === "ontvang" || b.stand === "gesluit") ? 1 : 0) ||
    String(b.kwotasie_datum || b.faktuur_datum || "").localeCompare(String(a.kwotasie_datum || a.faktuur_datum || ""))
  );
  const nie_verkoop = Object.values(register.nie_verkoop)
    .map((it) => {
      const bewegings = (it.bewegings || []).slice().sort((a, b) => effektief_op(a).localeCompare(effektief_op(b)));
      return { id: it.id, naam: it.naam, aantal: bewegings.reduce((s, b) => s + (Number(b.aantal) || 0), 0), bewegings };
    })
    .filter((it) => it.bewegings.length || Object.values(register.drukbestellings).some((d) => (d.reels || []).some((r) => r.sleutel === `nv:${it.id}`)))
    .sort((a, b) => a.naam.localeCompare(b.naam, "af"));
  // STAND PER BESTELLING (9 Des 2026). Waar elke boek van 'n oop, betaalde
  // bestelling vandaan kom: die rak, die drukker, of nog te bestel.
  // VOLGORDE (besluit Dorrithé): toegekende bestellings eerste, dan die wat
  // nog nie toegeken is nie, elk die oudste eerste.
  //   Rondte 1: die eerste bestelling wat VOLLEDIG uit die rak afgehandel kan
  //             word, kry sy boeke eerste; so ook die volgende, ensovoorts.
  //   Rondte 2: wat op die rak oorbly, gaan in volgorde na die res; daarna die
  //             drukker se boeke; wat dan nog kort, moet bestel word.
  const per_bestelling = {};
  const oudste = (a, b) => String(a.geskep_op).localeCompare(String(b.geskep_op));
  const rak_oor = {};
  const drukker_oor = {};
  const kwotasies_van = {};
  const naam_van = {};
  const bestellings_lyne = {}; // nr -> { toegeken, geskep_op, lyne: [{ sleutel, aantal }] }
  for (const e of uit) {
    rak_oor[e.sleutel] = Math.max(0, e.op_rak || 0);
    drukker_oor[e.sleutel] = e.by_drukker || 0;
    kwotasies_van[e.sleutel] = (e.drukker_lys || []).map((d) => d.kwotasie).filter(Boolean);
    naam_van[e.sleutel] = e.naam;
    for (const [lys, toegeken] of [[e.reservasies, true], [e.nie_toegeken_lys, false]]) {
      for (const r of lys) {
        const b = (bestellings_lyne[r.bestelnommer] = bestellings_lyne[r.bestelnommer] || { toegeken, geskep_op: r.geskep_op, lyne: [] });
        b.lyne.push({ sleutel: e.sleutel, aantal: r.aantal });
      }
    }
  }
  const volgorde = Object.entries(bestellings_lyne)
    .sort(([, a], [, b]) => (a.toegeken === b.toegeken ? 0 : a.toegeken ? -1 : 1) || oudste(a, b));
  const toewysing = {}; // nr -> { sleutel: { rak, drukker, kort } }
  // Rondte 1: volledig uit die rak.
  for (const [nr, b] of volgorde) {
    if (!b.lyne.every((l) => l.aantal <= rak_oor[l.sleutel])) continue;
    toewysing[nr] = {};
    for (const l of b.lyne) {
      rak_oor[l.sleutel] -= l.aantal;
      toewysing[nr][l.sleutel] = { rak: l.aantal, drukker: 0, kort: 0 };
    }
  }
  // Rondte 2: die res.
  for (const [nr, b] of volgorde) {
    if (toewysing[nr]) continue;
    toewysing[nr] = {};
    for (const l of b.lyne) {
      let oor = l.aantal;
      const van_rak = Math.min(rak_oor[l.sleutel], oor); rak_oor[l.sleutel] -= van_rak; oor -= van_rak;
      const van_drukker = Math.min(drukker_oor[l.sleutel], oor); drukker_oor[l.sleutel] -= van_drukker; oor -= van_drukker;
      toewysing[nr][l.sleutel] = { rak: van_rak, drukker: van_drukker, kort: oor };
    }
  }
  for (const [nr, b] of volgorde) {
    per_bestelling[nr] = b.lyne.map((l) => {
      const t = toewysing[nr][l.sleutel];
      return {
        sleutel: l.sleutel, naam: naam_van[l.sleutel], aantal: l.aantal,
        rak: t.rak, drukker: t.drukker, kort: t.kort, kwotasies: t.drukker ? kwotasies_van[l.sleutel] : [],
      };
    });
  }

  return { eenhede: uit, drukbestellings, kodes: register.kodes, nie_verkoop, per_bestelling };
}

module.exports = { SOORTE, laai_register, stoor_register, bereken_voorraad, bereken_alles, geldige_sleutel, ontvang_per_drukbestelling };
