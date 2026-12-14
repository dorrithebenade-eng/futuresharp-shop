// KolKie-verkope (Desember 2026) — die gedeelde reëls.
//
// KolKie is Future Sharp se app vir getalbegrip (kolkie.futuresharp.co.za).
//
// EERS BETAAL, DAN REGISTREER (besluit Dorrithé, 14 Desember 2026).
// Die ouer (of onderwyser) betaal op Future Shop se betaalblad (/kolkie) vir
// een of meer kinders. Ná betaling skep Future Shop 'n AKTIVERINGSKODE met
// soveel PLEKKE as kinders. Die bevestigingsblad en die e-pos dra 'n knoppie
// "Registreer jou kind" wat KolKie se registrasie oopmaak met die kode, die
// e-pos en die taal reeds ingevul. KolKie vra Future Shop (kolkie-kode.js) of
// die kode geldig is en merk 'n plek as gebruik wanneer 'n kind registreer.
// 'n Skool se klaskode is dieselfde ding met meer plekke.
//
// HIERDIE LÊER IS DIE ENIGSTE PLEK VIR DIE REËLS. Die betaalblad, die
// betaling, die webhook, die paneel en KolKie se kontrolepunt lees almal
// hiervandaan.
//
// Stores:
//   kolkie               "instelling": prys, aanbod, verdeling
//   kolkie-bestellings   een rekord per betaalpoging (KOL-JJJJMMDD-XXXXXXXX)
//   kolkie-kodes         een rekord per aktiveringskode (KK-XXXX-XXXX)
//
// Geen geheime hier nie: KolKie se gedeelde sleutel is die
// omgewingsveranderlike KOLKIE_GEHEIM.

const { kry_store } = require("./_blob-store");
const { kry_minimum_hoofrekening_sent } = require("./_paystack-koste");
const { stuur_epos } = require("./_stuur-epos");

const PUBLIEKE_WERF = "https://futureshop.futuresharp.co.za";
const KOLKIE_APP = "https://kolkie.futuresharp.co.za/";
const INSTELLING_SLEUTEL = "instelling";
const MAKS_KINDERS = 200;
const KARAKTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

// ─────────────────────────────────────────────────────────────────────────
// INSTELLING

function verstek_instelling() {
  return {
    prys_sent: 80000, // per kind
    aanbod: {
      aktief: false,
      prys_sent: 0, // per kind
      van: "", // JJJJ-MM-DD, ingesluit
      tot: "", // JJJJ-MM-DD, ingesluit
      beskrywing_af: "Bekendstellingsafslag",
      beskrywing_en: "Launch discount",
    },
    hosting_pct: 2.5,
    // [{ vennoot_id, aandeel_pct }]. Leeg = Dorrithé en Ignatius gelyk.
    verdeling: [],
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

async function kry_vennote() {
  const store = kry_store("vennote");
  const { blobs } = await store.list();
  return (await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })))).filter(Boolean);
}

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
  if (!(prys > 0 && prys < instelling.prys_sent)) return false;
  const dag = op_dag || vandag_sa();
  if (a.van && dag < a.van) return false;
  if (a.tot && dag > a.tot) return false;
  return true;
}

// Net koepons met formaat_beperking "kolkie" geld; die boeke en talks
// aanvaar so 'n koepon nooit, en andersom. Een keer per e-posadres.
async function toets_kolkie_koepon(kode_rou, epos) {
  const kode = String(kode_rou || "").trim().toUpperCase();
  if (!kode) return { fout_kode: "ONBEKEND" };
  const koepon = await kry_store("koepons").get(kode, { type: "json" });
  if (!koepon) return { fout_kode: "ONBEKEND" };
  if (!koepon.aktief) return { fout_kode: "ONAKTIEF" };
  if (koepon.verval_op && new Date(koepon.verval_op) < new Date()) return { fout_kode: "VERVAL" };
  if ((koepon.gebruike_tot_dusver || 0) >= koepon.maks_gebruike) return { fout_kode: "VOLGEBRUIK" };
  if (koepon.formaat_beperking !== "kolkie") return { fout_kode: "GEEN_TOEPASSING" };
  // Persoonlike koepon (proef-e-pos): geld net vir die gesin se eie e-posadres.
  if (koepon.epos_beperking && (!epos || koepon.epos_beperking !== epos)) return { fout_kode: "ANDER_EPOS" };
  if (epos && (koepon.gebruike_geskiedenis || []).some((g) => g.epos === epos)) return { fout_kode: "REEDS_GEBRUIK" };
  return { koepon };
}

// 'n Persentasie geld op die hele bedrag; 'n vaste bedrag een keer per
// bestelling; 'n gratis-koepon maak die hele bestelling gratis.
function koepon_afslag(koepon, bedrag_sent) {
  if (!koepon) return 0;
  if (koepon.tipe === "gratis") return bedrag_sent;
  if (koepon.afslag_tipe === "vaste_bedrag") return Math.min(bedrag_sent, Math.round(koepon.afslag_waarde));
  return Math.min(bedrag_sent, Math.round((bedrag_sent * koepon.afslag_waarde) / 100));
}

function skoon_getal(g) {
  const n = Math.floor(Number(g) || 1);
  return Math.min(Math.max(n, 1), MAKS_KINDERS);
}

async function bereken_prys(instelling, getal_in, koepon_kode, epos) {
  const getal = skoon_getal(getal_in);
  const per_kind_sent = Math.round(instelling.prys_sent);
  const aanbod = aanbod_geld(instelling);
  const per_kind_na_aanbod = aanbod ? Math.round(instelling.aanbod.prys_sent) : per_kind_sent;
  const lys_prys_sent = per_kind_sent * getal;
  const na_aanbod_sent = per_kind_na_aanbod * getal;
  let koepon = null;
  let koepon_fout = null;
  if (koepon_kode) {
    const k = await toets_kolkie_koepon(koepon_kode, epos);
    if (k.fout_kode) koepon_fout = k.fout_kode;
    else koepon = k.koepon;
  }
  const koepon_afslag_sent = koepon_afslag(koepon, na_aanbod_sent);
  return {
    getal,
    per_kind_sent,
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
// oorbly, dan die vennote se aandele van die res. Afronding bly in die
// hoofrekening. Die bedrae word by die betaling bereken en gevries.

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
// INVOER EN NOMMERS

function skoon_epos(e) {
  const s = String(e || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 200 ? s : null;
}

function skoon_taal(t) {
  return String(t || "").toLowerCase() === "en" ? "en" : "af";
}

function lukraak(n) {
  let s = "";
  for (let i = 0; i < n; i++) s += KARAKTERS[Math.floor(Math.random() * KARAKTERS.length)];
  return s;
}

function maak_bestelnommer() {
  return `KOL-${vandag_sa().replace(/-/g, "")}-${lukraak(8)}`;
}

function skoon_kode(k) {
  const s = String(k || "").trim().toUpperCase().replace(/\s+/g, "");
  return /^KK-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(s) ? s : null;
}

// ─────────────────────────────────────────────────────────────────────────
// AKTIVERINGSKODES

async function skep_kode({ plekke, epos, taal, bestelnommer, bron, nota, deur }) {
  const store = kry_store("kolkie-kodes");
  let kode;
  let pogings = 0;
  do {
    kode = `KK-${lukraak(4)}-${lukraak(4)}`;
    pogings++;
  } while ((await store.get(kode, { type: "json" })) && pogings < 8);
  const rekord = {
    kode,
    plekke: skoon_getal(plekke),
    gebruik: [],
    epos: epos || "",
    taal: taal || "af",
    bestelnommer: bestelnommer || null,
    bron: bron || "betaling",
    nota: nota || "",
    aktief: true,
    geskep_op: new Date().toISOString(),
    geskep_deur: deur || "stelsel",
  };
  await store.setJSON(kode, rekord);
  return rekord;
}

function kode_stand(rekord) {
  const gebruik = (rekord.gebruik || []).length;
  return { plekke: rekord.plekke, gebruik, oor: Math.max(0, rekord.plekke - gebruik) };
}

function registreer_skakel(kode, epos, taal) {
  const q = new URLSearchParams({ kode, taal: taal || "af" });
  if (epos) q.set("epos", epos);
  return `${KOLKIE_APP}?${q.toString()}`;
}

// ─────────────────────────────────────────────────────────────────────────
// E-POS AAN DIE KOPER

function rand(sent, taal) {
  const s = (Number(sent || 0) / 100).toFixed(2);
  return "R" + (taal === "en" ? s : s.replace(".", ","));
}

function bou_epos(bestelling) {
  const en = bestelling.taal === "en";
  const r = (s) => rand(s, bestelling.taal);
  const meer = bestelling.getal > 1;
  const produk = en
    ? `KolKie, full programme (${bestelling.getal} ${meer ? "children" : "child"})`
    : `KolKie, volledige program (${bestelling.getal} ${meer ? "kinders" : "kind"})`;
  const kwitansie = [
    `${en ? "Order number" : "Bestelnommer"}: <b>${bestelling.bestelnommer}</b>`,
    `${en ? "Date" : "Datum"}: ${datum_jjjj(bestelling.betaal_op)}`,
    `${en ? "Product" : "Produk"}: ${produk}`,
    `${en ? "Price" : "Prys"}: ${r(bestelling.lys_prys_sent)}${meer ? ` (${bestelling.getal} × ${r(bestelling.per_kind_sent)})` : ""}`,
  ];
  if (bestelling.aanbod) kwitansie.push(`${en ? bestelling.aanbod.beskrywing_en : bestelling.aanbod.beskrywing_af}: −${r(bestelling.aanbod.afslag_sent)}`);
  if (bestelling.koepon) kwitansie.push(`${en ? "Coupon" : "Koepon"} ${bestelling.koepon.kode}: −${r(bestelling.koepon.afslag_sent)}`);
  kwitansie.push(`${en ? "Amount paid" : "Bedrag betaal"}: <b>${r(bestelling.bedrag_sent)}</b>`);
  kwitansie.push(
    bestelling.bedrag_sent > 0
      ? en ? "Payment method: instant EFT or card, through Paystack" : "Betaalmetode: onmiddellike EFT of kaart, deur Paystack"
      : en ? "Payment method: coupon" : "Betaalmetode: koepon"
  );

  const kode_reel = meer
    ? en
      ? `Activation code: <b>${bestelling.kode}</b> (valid for ${bestelling.getal} children). Use the button below for each child, or give the code to whoever registers the child.`
      : `Aktiveringskode: <b>${bestelling.kode}</b> (geldig vir ${bestelling.getal} kinders). Gebruik die knoppie hieronder vir elke kind, of gee die kode aan wie die kind registreer.`
    : en
      ? `Activation code: <b>${bestelling.kode}</b>. The button below opens KolKie's registration with the code already filled in.`
      : `Aktiveringskode: <b>${bestelling.kode}</b>. Die knoppie hieronder maak KolKie se registrasie oop met die kode reeds ingevul.`;

  const gratis = !(bestelling.bedrag_sent > 0);
  return {
    onderwerp: gratis
      ? en ? `KolKie: order received (${bestelling.bestelnommer})` : `KolKie: bestelling ontvang (${bestelling.bestelnommer})`
      : en ? `KolKie: payment received (${bestelling.bestelnommer})` : `KolKie: betaling ontvang (${bestelling.bestelnommer})`,
    opskrif: gratis ? (en ? "Order received" : "Bestelling ontvang") : en ? "Payment received" : "Betaling ontvang",
    reels: [
      gratis
        ? en ? "Your order for KolKie has been received. No payment is required." : "U bestelling vir KolKie is ontvang. Geen betaling is nodig nie."
        : en ? "Your payment for KolKie has been received." : "U betaling vir KolKie is ontvang.",
      kode_reel,
      `<b>${gratis ? (en ? "Order" : "Bestelling") : en ? "Receipt" : "Kwitansie"}</b><br>${kwitansie.join("<br>")}`,
      gratis
        ? en ? "Issued by Future Sharp NPC (registration number 2024/117444/08)." : "Uitgereik deur Future Sharp NPC (registrasienommer 2024/117444/08)."
        : en
          ? "Received by Future Sharp NPC (registration number 2024/117444/08). This is a one-off payment; there is no subscription."
          : "Ontvang deur Future Sharp NPC (registrasienommer 2024/117444/08). Dit is 'n eenmalige betaling; daar is geen intekening nie.",
    ],
    knoppie: {
      teks: en ? (meer ? "Register a child" : "Register your child") : meer ? "Registreer 'n kind" : "Registreer jou kind",
      url: registreer_skakel(bestelling.kode, bestelling.epos, bestelling.taal),
      na: 1,
    },
  };
}

async function stuur_koper_epos(bestelling) {
  const e = bou_epos(bestelling);
  return stuur_epos({ aan: bestelling.epos, merk: "kolkie", ...e });
}

// ─────────────────────────────────────────────────────────────────────────
// VOLTOOI 'N BESTELLING
//
// Drie paaie: die Paystack-webhook (gesaghebbend), bevestig-kolkie-betaling.js
// (die koper kom terug voor die webhook) en die R0-pad. Idempotent.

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
      { produk_slug: "kolkie", epos: bestelling.epos, bestelnommer: bestelling.bestelnommer, gebruik_op: new Date().toISOString() },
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

  // Merk eers betaal (sonder kode), sodat 'n gelyktydige tweede oproep
  // hierbo stop; dan die kode.
  let betaal = {
    ...bestelling,
    status: "Betaal",
    betaal_op: nou,
    paystack: paystack_data
      ? { ...bestelling.paystack, geverifieer: true, referensie: paystack_data.reference || null, transaksie_id: paystack_data.id || null, kanaal: paystack_data.channel || null }
      : bestelling.paystack,
  };
  await store.setJSON(bestelnommer, betaal);

  const kode = await skep_kode({ plekke: bestelling.getal, epos: bestelling.epos, taal: bestelling.taal, bestelnommer, bron: "betaling" });
  betaal = { ...betaal, kode: kode.kode };
  await store.setJSON(bestelnommer, betaal);

  if (bestelling.koepon && bestelling.koepon.kode) {
    try {
      await merk_koepon_gebruik(bestelling.koepon.kode, bestelling);
    } catch (fout) {
      console.error(`KolKie ${bestelnommer}: kon nie koepongebruik aanteken nie:`, fout);
    }
  }

  let epos = null;
  try {
    epos = await stuur_koper_epos(betaal);
  } catch (fout) {
    epos = { ok: false, fout: String(fout && fout.message) };
  }
  betaal = { ...betaal, epos_gestuur: !!(epos && epos.ok) };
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
  MAKS_KINDERS,
  verstek_instelling,
  kry_instelling,
  stoor_instelling,
  kry_vennote,
  los_verdeling_op,
  bereken_prys,
  bereken_verdeling,
  skep_split,
  skoon_epos,
  skoon_taal,
  skoon_getal,
  skoon_kode,
  maak_bestelnommer,
  skep_kode,
  kode_stand,
  registreer_skakel,
  bou_epos,
  stuur_koper_epos,
  voltooi_kolkie_bestelling,
  hanteer_kolkie_betaling,
};
