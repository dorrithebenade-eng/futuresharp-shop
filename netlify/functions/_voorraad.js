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
//
// DIE BEREKENING (niks word by 'n bestelling self gestoor nie)
//   Op die rak = die laaste telling
//              + ontvangs en aanpassings ná daardie telling
//              - harde kopieë in bestellings wat ná die telling as
//                afgehandel gemerk is.
//   Gereserveer = harde kopieë in betaalde bestellings wat nog nie
//                 afgehandel is nie.
//   Beskikbaar = op die rak - gereserveer.
//   Bestel = gereserveer + minimum - op die rak (nooit minder as 0 nie).
//   Onbetaal = harde kopieë in bestellings wat "Wag vir betaling" is. Dit
//              tel nie mee nie, want die meeste verval.
//
// 'n Eenheid sonder enige beweging is "nie getel nie": die rak is onbekend
// en afleweringe word nie afgetrek nie.

const { kry_store } = require("./_blob-store");

const STORE = "voorraad";
const SLEUTEL = "register";
const SOORTE = ["telling", "ontvang", "aanpassing"];

async function laai_register() {
  const store = kry_store(STORE);
  const r = await store.get(SLEUTEL, { type: "json" });
  return r && typeof r === "object" && r.eenhede ? r : { eenhede: {} };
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
  const [register, produkte, bestellings, items] = await Promise.all([
    laai_register(),
    laai_alles("katalogus"),
    laai_alles("bestellings"),
    laai_alles("fisiese_items"),
  ]);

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
        reservasies: [], onbetaal_lys: [], gelewer_lys: [],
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
    for (const [sleutel, aantal] of Object.entries(per_eenheid)) {
      const e = kry_eenheid(sleutel);
      if (!e) continue;
      if (b.status === "Nuut" && op) e.gelewer_lys.push({ bestelnommer: b.bestelnommer, aantal, op });
      else if (b.status === "Nuut") e.reservasies.push({ bestelnommer: b.bestelnommer, aantal, geskep_op: b.geskep_op });
      else if (b.status === "Wag vir betaling") e.onbetaal_lys.push({ bestelnommer: b.bestelnommer, aantal, geskep_op: b.geskep_op });
    }
  }

  // Die register daaroor.
  const uit = [];
  for (const e of Object.values(eenhede)) {
    const reg = register.eenhede[e.sleutel] || {};
    const bewegings = (Array.isArray(reg.bewegings) ? reg.bewegings : []).slice().sort((a, b) => effektief_op(a).localeCompare(effektief_op(b)));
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
    const onbetaal = e.onbetaal_lys.reduce((s, r) => s + r.aantal, 0);
    const minimum = Math.max(0, Math.round(Number(reg.minimum) || 0));
    const rak_vir_som = op_rak == null ? 0 : op_rak;
    const vertoon = e.aktief || gereserveer > 0 || onbetaal > 0 || getel;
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
      onbetaal,
      beskikbaar: op_rak == null ? null : op_rak - gereserveer,
      minimum,
      bestel: Math.max(0, gereserveer + minimum - rak_vir_som),
      reservasies: e.reservasies,
      onbetaal_lys: e.onbetaal_lys,
      gelewer: e.gelewer_lys.filter((g) => g.afgetrek),
      bewegings,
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
  return uit;
}

module.exports = { SOORTE, laai_register, stoor_register, bereken_voorraad, geldige_sleutel };
