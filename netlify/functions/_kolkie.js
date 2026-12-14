// KolKie-verkope (Desember 2026) — die gedeelde reëls.
//
// KolKie is Future Sharp se app vir getalbegrip (kolkie.futuresharp.co.za).
// Die app stuur die ouer na Future Shop se eie betaalblad (/kolkie) met 'n
// skakel wat die kind se KolKie-verwysing, die ouer se e-pos en die taal dra.
// Future Shop neem die betaling deur Paystack en roep daarna KolKie se
// ontvangspunt met Betaal. KolKie stoor self geen kaart- of bankbesonderhede.
//
// HIERDIE LÊER IS DIE ENIGSTE PLEK VIR DIE REËLS. Die betaalblad, die
// betaling, die webhook, die paneel en die terugroep lees almal hiervandaan,
// sodat die prys wat die ouer sien en die bedrag wat Paystack vra nooit van
// mekaar kan verskil nie.
//
// Stores:
//   kolkie               "instelling": prys, aanbod, verdeling, ontvangspunt
//   kolkie-bestellings   een rekord per betaalpoging (KOL-JJJJMMDD-XXXXX)
//   kolkie-verwysings    een rekord per KolKie-verwysing: is dit reeds betaal?
//
// Geen geheime hier nie: die gedeelde sleutel vir die terugroep is die
// omgewingsveranderlike KOLKIE_GEHEIM.

const { kry_store } = require("./_blob-store");
const { kry_minimum_hoofrekening_sent } = require("./_paystack-koste");
const { stuur_epos } = require("./_stuur-epos");

const PUBLIEKE_WERF = "https://futureshop.futuresharp.co.za";
const KOLKIE_APP = "https://kolkie.futuresharp.co.za/";
const INSTELLING_SLEUTEL = "instelling";

// ─────────────────────────────────────────────────────────────────────────
// INSTELLING

function verstek_instelling() {
  return {
    prys_sent: 80000,
    aanbod: {
      aktief: false,
      prys_sent: 0,
      van: "", // JJJJ-MM-DD, ingesluit
      tot: "", // JJJJ-MM-DD, ingesluit
      beskrywing_af: "Bekendstellingsafslag",
      beskrywing_en: "Launch discount",
    },
    hosting_pct: 2.5,
    // [{ vennoot_id, aandeel_pct }]. Leeg = Dorrithé en Ignatius gelyk,
    // op naam uit die vennote-register (sien los_verdeling_op).
    verdeling: [],
    ontvangspunt: "",
    toetsmodus: true,
  };
}

async function kry_instelling() {
  const verstek = verstek_instelling();
  try {
    const gestoor = await kry_store("kolkie").get(INSTELLING_SLEUTEL, { type: "json" });
    if (gestoor && typeof gestoor === "object") {
      return { ...verstek, ...gestoor, aanbod: { ...verstek.aanbod, ...(gestoor.aanbod || {}) } };
    }
  } catch (fout) {
    console.error("KolKie: kon nie die instelling lees nie:", fout);
  }
  return verstek;
}

async function stoor_instelling(instelling) {
  await kry_store("kolkie").setJSON(INSTELLING_SLEUTEL, instelling);
}

// Die vennote (direkteure) met hul subrekeninge.
async function kry_vennote() {
  const store = kry_store("vennote");
  const { blobs } = await store.list();
  return (await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })))).filter(Boolean);
}

// Die verdeling soos dit geld: die gestoorde lys, of die verstek (Dorrithé en
// Ignatius, elk 50% van wat ná die fooi en hosting oorbly).
async function los_verdeling_op(instelling, vennote) {
  const lys = vennote || (await kry_vennote());
  if (Array.isArray(instelling.verdeling) && instelling.verdeling.length) {
    return instelling.verdeling
      .map((r) => {
        const v = lys.find((x) => x.vennoot_id === r.vennoot_id);
        return v ? { vennoot_id: v.vennoot_id, naam: v.naam, subrekening_kode: v.subrekening_kode || "", aandeel_pct: Number(r.aandeel_pct) || 0 } : null;
      })
      .filter(Boolean);
  }
  const vind = (patroon) => lys.find((x) => x && x.naam && patroon.test(String(x.naam)));
  const gekies = [vind(/dorrith/i), vind(/ignatius/i)].filter(Boolean);
  return gekies.map((v) => ({ vennoot_id: v.vennoot_id, naam: v.naam, subrekening_kode: v.subrekening_kode || "", aandeel_pct: 100 / gekies.length }));
}

// ─────────────────────────────────────────────────────────────────────────
// DATUMS

// Vandag in Suid-Afrika (UTC+2), as JJJJ-MM-DD.
function vandag_sa() {
  return new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function datum_jjjj(iso) {
  const d = new Date(new Date(iso).getTime() + 2 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10).replace(/-/g, "/");
}

// ─────────────────────────────────────────────────────────────────────────
// PRYS

function aanbod_geld(instelling, op_dag) {
  const a = instelling.aanbod || {};
  if (!a.aktief) return false;
  const prys = Math.round(Number(a.prys_sent) || 0);
  if (!(prys >= 0 && prys < instelling.prys_sent)) return false;
  const dag = op_dag || vandag_sa();
  if (a.van && dag < a.van) return false;
  if (a.tot && dag > a.tot) return false;
  return true;
}

// Toets 'n koepon vir KolKie. Gee { koepon } of { fout_kode }.
// Net koepons met formaat_beperking "kolkie" geld; die boeke en talks
// aanvaar so 'n koepon nooit, en andersom.
async function toets_kolkie_koepon(kode_rou, verwysing) {
  const kode = String(kode_rou || "").trim().toUpperCase();
  if (!kode) return { fout_kode: "ONBEKEND" };
  const koepon = await kry_store("koepons").get(kode, { type: "json" });
  if (!koepon) return { fout_kode: "ONBEKEND" };
  if (!koepon.aktief) return { fout_kode: "ONAKTIEF" };
  if (koepon.verval_op && new Date(koepon.verval_op) < new Date()) return { fout_kode: "VERVAL" };
  if ((koepon.gebruike_tot_dusver || 0) >= koepon.maks_gebruike) return { fout_kode: "VOLGEBRUIK" };
  if (koepon.formaat_beperking !== "kolkie") return { fout_kode: "GEEN_TOEPASSING" };
  if (verwysing && (koepon.gebruike_geskiedenis || []).some((g) => g.verwysing === verwysing)) {
    return { fout_kode: "REEDS_GEBRUIK" };
  }
  return { koepon };
}

function koepon_afslag(koepon, prys_sent) {
  if (!koepon) return 0;
  if (koepon.tipe === "gratis") return prys_sent;
  if (koepon.afslag_tipe === "vaste_bedrag") return Math.min(prys_sent, Math.round(koepon.afslag_waarde));
  return Math.min(prys_sent, Math.round((prys_sent * koepon.afslag_waarde) / 100));
}

// Die volledige prysberekening. Gee altyd die ontleding terug wat die
// betaalblad wys; met 'n ongeldige koepon is koepon_fout gestel en tel die
// koepon nie.
async function bereken_prys(instelling, koepon_kode, verwysing) {
  const lys_prys_sent = Math.round(instelling.prys_sent);
  const aanbod = aanbod_geld(instelling);
  const na_aanbod_sent = aanbod ? Math.round(instelling.aanbod.prys_sent) : lys_prys_sent;
  let koepon = null;
  let koepon_fout = null;
  if (koepon_kode) {
    const k = await toets_kolkie_koepon(koepon_kode, verwysing);
    if (k.fout_kode) koepon_fout = k.fout_kode;
    else koepon = k.koepon;
  }
  const koepon_afslag_sent = koepon_afslag(koepon, na_aanbod_sent);
  return {
    lys_prys_sent,
    aanbod: aanbod
      ? {
          afslag_sent: lys_prys_sent - na_aanbod_sent,
          beskrywing_af: instelling.aanbod.beskrywing_af || "Afslag",
          beskrywing_en: instelling.aanbod.beskrywing_en || "Discount",
          tot: instelling.aanbod.tot || "",
        }
      : null,
    koepon: koepon ? { kode: koepon.kode, afslag_sent: koepon_afslag_sent } : null,
    koepon_fout,
    bedrag_sent: Math.max(0, na_aanbod_sent - koepon_afslag_sent),
  };
}

// ─────────────────────────────────────────────────────────────────────────
// VERDELING
//
// Eers die Paystack-fooi as voorsiening (die minimum wat die hoofrekening
// behou, sien _paystack-koste.js), dan hosting as 'n persentasie van wat
// oorbly, dan die vennote se aandele van die res. Wat deur afronding
// oorbly, bly in die hoofrekening. Die bedrae word by die betaling bereken
// en in die bestelling gevries.

function bereken_verdeling(bedrag_sent, hosting_pct, ontvangers) {
  const voorsiening_sent = Math.min(bedrag_sent, kry_minimum_hoofrekening_sent(bedrag_sent));
  const na_fooi_sent = bedrag_sent - voorsiening_sent;
  const hosting_sent = Math.round((na_fooi_sent * (Number(hosting_pct) || 0)) / 100);
  const res_sent = na_fooi_sent - hosting_sent;
  const dele = (ontvangers || []).map((o) => ({
    vennoot_id: o.vennoot_id,
    naam: o.naam,
    subrekening_kode: o.subrekening_kode || "",
    aandeel_pct: o.aandeel_pct,
    bedrag_sent: Math.floor((res_sent * (Number(o.aandeel_pct) || 0)) / 100),
  }));
  return { bedrag_sent, voorsiening_sent, na_fooi_sent, hosting_sent, dele };
}

// Paystack Split (persentasie, Future Sharp dra die fooi). Persentasies word
// afgerond na onder, sodat die hoofrekening nooit minder kry as bereken nie.
async function skep_split(bestelnommer, dele, bedrag_sent) {
  const per_kode = {};
  for (const d of dele) {
    if (!d.subrekening_kode || d.bedrag_sent <= 0) continue;
    per_kode[d.subrekening_kode] = (per_kode[d.subrekening_kode] || 0) + d.bedrag_sent;
  }
  const kodes = Object.keys(per_kode);
  if (!kodes.length) return { split_code: null, split_fout: null, per_kode: {} };
  try {
    const resp = await fetch("https://api.paystack.co/split", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `KolKie ${bestelnommer}`,
        type: "percentage",
        currency: "ZAR",
        subaccounts: kodes.map((kode) => ({
          subaccount: kode,
          share: Math.floor((per_kode[kode] / bedrag_sent) * 10000) / 100,
        })),
        bearer_type: "account",
      }),
    });
    const data = await resp.json();
    if (!resp.ok || !data.status) {
      console.error(`KolKie: kon nie split skep nie vir ${bestelnommer}; val terug op hoofrekening:`, data);
      return { split_code: null, split_fout: (data && data.message) || "Onbekende Paystack-fout", per_kode };
    }
    return { split_code: data.data.split_code, split_fout: null, per_kode };
  } catch (fout) {
    console.error(`KolKie: split-fout vir ${bestelnommer}; val terug op hoofrekening:`, fout);
    return { split_code: null, split_fout: fout.message, per_kode };
  }
}

// ─────────────────────────────────────────────────────────────────────────
// INVOER

function skoon_verwysing(v) {
  const s = String(v || "").trim();
  return /^[A-Za-z0-9_-]{4,64}$/.test(s) ? s : null;
}

function skoon_epos(e) {
  const s = String(e || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 200 ? s : null;
}

function skoon_taal(t) {
  return String(t || "").toLowerCase() === "en" ? "en" : "af";
}

function maak_bestelnommer() {
  const d = vandag_sa().replace(/-/g, "");
  const karakters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let agter = "";
  for (let i = 0; i < 5; i++) agter += karakters[Math.floor(Math.random() * karakters.length)];
  return `KOL-${d}-${agter}`;
}

// Is hierdie verwysing reeds betaal?
async function verwysing_betaal(verwysing) {
  const r = await kry_store("kolkie-verwysings").get(verwysing, { type: "json" });
  return r && r.status === "Betaal" ? r : null;
}

// ─────────────────────────────────────────────────────────────────────────
// TERUGROEP NA KOLKIE

async function stuur_terugroep(bestelling, instelling_in) {
  const instelling = instelling_in || (await kry_instelling());
  const nou = new Date().toISOString();
  const adres = String(instelling.ontvangspunt || "").trim();
  if (!adres) return { stand: "geen_adres", op: nou };
  if (!process.env.KOLKIE_GEHEIM) return { stand: "geen_sleutel", op: nou };

  const liggaam = {
    geheim: process.env.KOLKIE_GEHEIM,
    verwysing: bestelling.verwysing,
    status: "Betaal",
    faktuurnommer: bestelling.bestelnommer,
    bedrag_sent: bestelling.bedrag_sent,
    kode: bestelling.koepon ? bestelling.koepon.kode : "",
    betaaldatum: datum_jjjj(bestelling.betaal_op || nou),
    // Die huidige toetsmodus geld, ook by 'n herstuur; net die paneel se
    // toetsterugroep (toets_vas) is altyd 'n toets.
    toets: !!(bestelling.toets_vas || instelling.toetsmodus),
  };
  try {
    const beheer = new AbortController();
    const tydhouer = setTimeout(() => beheer.abort(), 10000);
    const resp = await fetch(adres, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(liggaam),
      redirect: "follow",
      signal: beheer.signal,
    });
    clearTimeout(tydhouer);
    const teks = (await resp.text().catch(() => "")).slice(0, 300);
    return { stand: resp.ok ? "gestuur" : "misluk", op: nou, http: resp.status, antwoord: teks, toets: liggaam.toets };
  } catch (fout) {
    return { stand: "misluk", op: nou, fout: String((fout && fout.message) || fout).slice(0, 300), toets: liggaam.toets };
  }
}

// ─────────────────────────────────────────────────────────────────────────
// E-POS AAN DIE OUER

function rand(sent, taal) {
  const s = (Number(sent || 0) / 100).toFixed(2);
  return "R" + (taal === "en" ? s : s.replace(".", ","));
}

function bou_epos(bestelling) {
  const en = bestelling.taal === "en";
  const r = (s) => rand(s, bestelling.taal);
  const datum = datum_jjjj(bestelling.betaal_op);
  const kwitansie = [
    `${en ? "Order number" : "Bestelnommer"}: <b>${bestelling.bestelnommer}</b>`,
    `${en ? "Date" : "Datum"}: ${datum}`,
    `${en ? "Product" : "Produk"}: ${en ? "KolKie, full programme (one child)" : "KolKie, volledige program (een kind)"}`,
    `${en ? "KolKie reference" : "KolKie-verwysing"}: ${bestelling.verwysing}`,
    `${en ? "Price" : "Prys"}: ${r(bestelling.lys_prys_sent)}`,
  ];
  if (bestelling.aanbod) {
    kwitansie.push(`${en ? bestelling.aanbod.beskrywing_en : bestelling.aanbod.beskrywing_af}: −${r(bestelling.aanbod.afslag_sent)}`);
  }
  if (bestelling.koepon) {
    kwitansie.push(`${en ? "Coupon" : "Koepon"} ${bestelling.koepon.kode}: −${r(bestelling.koepon.afslag_sent)}`);
  }
  kwitansie.push(`${en ? "Amount paid" : "Bedrag betaal"}: <b>${r(bestelling.bedrag_sent)}</b>`);
  kwitansie.push(
    bestelling.bedrag_sent > 0
      ? en ? "Payment method: instant EFT or card, through Paystack" : "Betaalmetode: onmiddellike EFT of kaart, deur Paystack"
      : en ? "Payment method: coupon" : "Betaalmetode: koepon"
  );

  return {
    onderwerp: en ? `KolKie: payment received (${bestelling.bestelnommer})` : `KolKie: betaling ontvang (${bestelling.bestelnommer})`,
    opskrif: en ? "Payment received" : "Betaling ontvang",
    reels: [
      en
        ? `Your payment for KolKie has been received. The KolKie profile with reference <b>${bestelling.verwysing}</b> has been activated.`
        : `U betaling vir KolKie is ontvang. Die KolKie-profiel met verwysing <b>${bestelling.verwysing}</b> is geaktiveer.`,
      `<b>${en ? "Receipt" : "Kwitansie"}</b><br>${kwitansie.join("<br>")}`,
      en
        ? "Received by Future Sharp NPC (registration number 2024/117444/08). This is a one-off payment; there is no subscription."
        : "Ontvang deur Future Sharp NPC (registrasienommer 2024/117444/08). Dit is 'n eenmalige betaling; daar is geen intekening nie.",
    ],
    knoppie: { teks: en ? "Go to KolKie" : "Gaan na KolKie", url: KOLKIE_APP },
  };
}

async function stuur_ouer_epos(bestelling) {
  const e = bou_epos(bestelling);
  return stuur_epos({ aan: bestelling.epos, merk: "kolkie", ...e });
}

// ─────────────────────────────────────────────────────────────────────────
// VOLTOOI 'N BESTELLING
//
// Drie paaie kom hier uit: die Paystack-webhook (die gesaghebbende een),
// bevestig-kolkie-betaling.js (die ouer kom terug voordat die webhook gevuur
// het) en die R0-pad in begin-kolkie-betaling.js. Idempotent: 'n tweede
// oproep vir 'n betaalde bestelling doen niks.

async function merk_koepon_gebruik(kode, bestelling) {
  const store = kry_store("koepons");
  const koepon = await store.get(kode, { type: "json" });
  if (!koepon) return;
  if ((koepon.gebruike_geskiedenis || []).some((g) => g.bestelnommer === bestelling.bestelnommer)) return;
  await store.setJSON(kode, {
    ...koepon,
    gebruike_tot_dusver: (koepon.gebruike_tot_dusver || 0) + 1,
    gebruike_geskiedenis: [
      ...(koepon.gebruike_geskiedenis || []),
      { produk_slug: "kolkie", verwysing: bestelling.verwysing, bestelnommer: bestelling.bestelnommer, gebruik_op: new Date().toISOString() },
    ],
  });
}

async function voltooi_kolkie_bestelling(bestelnommer, paystack_data) {
  const store = kry_store("kolkie-bestellings");
  const bestelling = await store.get(bestelnommer, { type: "json" });
  if (!bestelling) return { ok: false, rede: "onbekende_bestelling" };
  if (bestelling.status === "Betaal") return { ok: true, reeds: true };

  const nou = new Date().toISOString();
  if (paystack_data) {
    const bedrag = Number(paystack_data.amount);
    if (bedrag !== bestelling.bedrag_sent || String(paystack_data.currency || "ZAR").toUpperCase() !== "ZAR") {
      await store.setJSON(bestelnommer, {
        ...bestelling,
        status: "Bedrag klop nie",
        paystack: { ...bestelling.paystack, ontvang_sent: bedrag, geldeenheid: paystack_data.currency, gemerk_op: nou },
      });
      console.error(`KolKie ${bestelnommer}: Paystack-bedrag ${bedrag} klop nie met ${bestelling.bedrag_sent} nie`);
      return { ok: false, rede: "bedrag_klop_nie" };
    }
  }

  let betaal = {
    ...bestelling,
    status: "Betaal",
    betaal_op: nou,
    paystack: paystack_data
      ? { ...bestelling.paystack, geverifieer: true, referensie: paystack_data.reference || null, transaksie_id: paystack_data.id || null, kanaal: paystack_data.channel || null }
      : bestelling.paystack,
  };
  await store.setJSON(bestelnommer, betaal);
  await kry_store("kolkie-verwysings").setJSON(bestelling.verwysing, {
    verwysing: bestelling.verwysing,
    status: "Betaal",
    bestelnommer,
    betaal_op: nou,
  });

  if (bestelling.koepon && bestelling.koepon.kode) {
    try {
      await merk_koepon_gebruik(bestelling.koepon.kode, bestelling);
    } catch (fout) {
      console.error(`KolKie ${bestelnommer}: kon nie koepongebruik aanteken nie:`, fout);
    }
  }

  // Die terugroep en die e-pos mag die betaling nooit ongedaan maak nie.
  let terugroep = null;
  try {
    terugroep = await stuur_terugroep(betaal);
  } catch (fout) {
    terugroep = { stand: "misluk", op: new Date().toISOString(), fout: String(fout && fout.message) };
  }
  let epos = null;
  try {
    epos = await stuur_ouer_epos(betaal);
  } catch (fout) {
    epos = { ok: false, fout: String(fout && fout.message) };
  }
  betaal = { ...betaal, terugroep, terugroep_geskiedenis: [terugroep], epos_gestuur: !!(epos && epos.ok) };
  await store.setJSON(bestelnommer, betaal);
  return { ok: true };
}

async function hanteer_kolkie_betaling(data) {
  const bestelnommer = data.metadata && data.metadata.kolkie_bestelnommer;
  const uitslag = await voltooi_kolkie_bestelling(bestelnommer, data);
  if (!uitslag.ok && uitslag.rede === "onbekende_bestelling") {
    console.error(`KolKie-webhook: geen bestelling ${bestelnommer} nie`);
  }
  return { statusCode: 200, body: "KolKie-betaling verwerk" };
}

module.exports = {
  PUBLIEKE_WERF,
  verstek_instelling,
  kry_instelling,
  stoor_instelling,
  kry_vennote,
  los_verdeling_op,
  bereken_prys,
  bereken_verdeling,
  skep_split,
  skoon_verwysing,
  skoon_epos,
  skoon_taal,
  maak_bestelnommer,
  verwysing_betaal,
  stuur_terugroep,
  bou_epos,
  voltooi_kolkie_bestelling,
  hanteer_kolkie_betaling,
};
