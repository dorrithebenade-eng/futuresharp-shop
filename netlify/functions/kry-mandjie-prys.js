// netlify/functions/kry-mandjie-prys.js
//
// Publiek. Gee die mandjie se pryse soos die kassa dit sal bereken, voor
// enige koepon: die katalogus se prys per item, en 'n reekspakket waar al
// die boeke van 'n reeks in die mandjie is (sien _reekspakkette.js). Die
// mandjie en die betaalbladsy wys hiermee die regte totaal; begin-betaling.js
// bereken dit self weer, gesaghebbend.
//
// POST { items: [{ produk_slug, formaat, geskenk? }], koepon_kodes?: [..] }
// -> { items: [{ produk_slug, formaat, prys_sent, pakket_prys_sent?, pakket_id? }],
//      pakkette: [...toegepas], oorspronklike_totaal_sent, totaal_sent }

const { kry_store } = require("./_blob-store");
const { kry_aktiewe_pakkette, pas_pakkette_toe_per_groep, bou_wenke } = require("./_reekspakkette");
const { kry_formaat_data } = require("./_harde-kopie-opsies");
const { drukkoste_sent, boekdeel_sent, afleweringskoste_sent, afleweringsopsies_sent, koerier_tarief_sent } = require("./_aflewering");
const { koepon_geld_vir_boek, pas_koepon_toe, sorteer_koepons, skoon_kodes } = require("./_koepon-velde");

// Ook vir die boeke se eie webblaaie (bv. speelslim.futuresharp.co.za).
const KOP = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// KOEPON-VOORSKOU (November 2026): net openbare veldtogkodes (aktief, nie
// verval nie, nie vir een koper of net vir bestaande lesers nie). Die
// werklike afslag word steeds deur begin-betaling.js bereken.
async function kry_openbare_koepons(kodes) {
  if (!kodes.length) return [];
  const store = kry_store("koepons");
  const uit = [];
  for (const kode of kodes.slice(0, 2)) {
    const k = await store.get(kode, { type: "json" });
    if (!k || !k.aktief || k.koper_id_beperking || k.vereis_besit || k.formaat_beperking === "video") continue;
    if (k.verval_op && new Date(k.verval_op) < new Date()) continue;
    if (k.gebruike_tot_dusver >= k.maks_gebruike) continue;
    uit.push(k);
  }
  return sorteer_koepons(uit);
}

// Die basisboek se titel en prys, vir "Voeg Grondslag by" in die mandjie.
async function verryk_wenke(wenke, katalogus) {
  for (const w of wenke) {
    if (w.soort !== "basis") continue;
    const p = await katalogus.get(w.slug, { type: "json" });
    const e = p && p.formate && p.formate.eboek;
    w.titel = p ? p.titel : w.slug;
    w.prys_sent = e && e.beskikbaar ? e.prys_sent : 0;
  }
  return wenke;
}


// HOEVEELHEID (28 November 2026): 'n harde kopie met "aantal" word hier in
// soveel losse items uitgebrei, sodat pryse, drukkoste, verdelings, koepons
// en die koerier se boektelling presies soos by aparte boeke werk.
function brei_aantal_uit(items) {
  const uit = [];
  for (const it of Array.isArray(items) ? items : []) {
    const n = it && it.formaat === "harde_kopie" ? Math.min(100, Math.max(1, Math.round(Number(it.aantal) || 1))) : 1;
    const { aantal, ...rus } = it || {};
    for (let k = 0; k < n; k++) uit.push({ ...rus });
  }
  return uit;
}

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: KOP, body: "" };
  if (event.httpMethod !== "POST") return { statusCode: 405, headers: KOP, body: "Metode nie toegelaat nie" };

  let invoer;
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, headers: KOP, body: "Ongeldige JSON" };
  }
  const ruwe = brei_aantal_uit(Array.isArray(invoer.items) ? invoer.items.slice(0, 50) : []).slice(0, 300);

  try {
    const katalogus = kry_store("katalogus");
    const items = [];
    let koerier_tarief = 0; // die hoogste eie tarief van die harde kopieë
    for (const it of ruwe) {
      const slug = String(it.produk_slug || "").slice(0, 80);
      const formaat = String(it.formaat || "");
      const produk = slug ? await katalogus.get(slug, { type: "json" }) : null;
      const fd = kry_formaat_data(produk, formaat, it.opsie);
      const ok = fd && fd.beskikbaar;
      if (ok && formaat === "harde_kopie") koerier_tarief = Math.max(koerier_tarief, koerier_tarief_sent(produk));
      items.push({
        produk_slug: slug,
        formaat,
        // Harde kopie: die boekdeel hier; die drukkoste kom onderaan by.
        prys_sent: ok ? boekdeel_sent(fd) : 0,
        druk_sent: ok && formaat === "harde_kopie" ? drukkoste_sent(fd) : 0,
        ...(it.geskenk === true ? { geskenk: true } : {}),
      });
    }

    const aktiewe = await kry_aktiewe_pakkette();
    const { per_item, toegepas } = pas_pakkette_toe_per_groep(items, aktiewe);
    const koepons = await kry_openbare_koepons(skoon_kodes(invoer));
    let oorspronklik = 0;
    let totaal = 0;
    let na_koepon = 0;
    const uit = items.map((it, i) => {
      const druk = it.druk_sent || 0;
      oorspronklik += it.prys_sent + druk;
      const p = per_item[i];
      const prys = p ? p.prys_sent : it.prys_sent;
      totaal += prys + druk;
      let met_koepon = prys;
      if (!p || p.koepon_toegelaat) {
        for (const k of koepons) {
          if (!koepon_geld_vir_boek(k, it.produk_slug)) continue;
          if (!(k.formaat_beperking === "albei" || k.formaat_beperking === it.formaat)) continue;
          met_koepon = pas_koepon_toe(k, met_koepon);
        }
      }
      na_koepon += met_koepon + druk;
      const { druk_sent, ...rus } = it;
      const item = { ...rus, prys_sent: it.prys_sent + druk, ...(druk ? { druk_sent: druk } : {}) };
      return p ? { ...item, pakket_id: p.pakket_id, pakket_prys_sent: p.prys_sent + druk } : item;
    });

    return {
      statusCode: 200,
      headers: KOP,
      body: JSON.stringify({
        items: uit,
        pakkette: toegepas,
        wenke: await verryk_wenke(bou_wenke(items, aktiewe), katalogus),
        oorspronklike_totaal_sent: oorspronklik,
        // Koerierkoste vir die harde kopieë (afhaal is R0); nie by totaal_sent in nie.
        harde_kopieë: items.filter((it) => it.formaat === "harde_kopie" && it.prys_sent + (it.druk_sent || 0) > 0).length,
        koerier_sent: afleweringskoste_sent(items.filter((it) => it.formaat === "harde_kopie").length, "koerier", koerier_tarief),
        aflewer_opsies: afleweringsopsies_sent(items.filter((it) => it.formaat === "harde_kopie").length, koerier_tarief),
        totaal_sent: totaal,
        ...(koepons.length ? { koepons: koepons.map((k) => k.kode), totaal_na_koepon_sent: na_koepon, koepon_afslag_sent: totaal - na_koepon } : {}),
      }),
    };
  } catch (fout) {
    console.error("kry-mandjie-prys fout:", fout);
    return { statusCode: 500, headers: KOP, body: "Kon nie die mandjie bereken nie" };
  }
};
