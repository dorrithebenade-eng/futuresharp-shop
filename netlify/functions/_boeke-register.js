// netlify/functions/_boeke-register.js
//
// Die Boeke-register in die boekhouding (Desember 2026): die Speel-Slim- en
// Play-Smart-boeke, Afrikaans en Engels, met die prys waarteen hulle op 'n
// faktuur gaan.
//
// DIE VOLLE PRYS KOM LEWENDIG UIT DIE WINKEL. Verander die winkel se prys,
// verander die register saam. Wat die boekhouding self besit, is net die
// AFSLAG per boek en per formaat, en die prys van die volle reeks. Dit word
// in die "boeke-register"-store gestoor en verander net wanneer personeel dit
// in die register verander. Die winkel se koepons word nooit aangeraak nie.
//
// VERSTEK. Het 'n boek nog geen gestoorde afslag nie, neem die register die
// winkel se huidige aanbod oor (die koepon in die reekspakket se `aanbod`).
// Die eerste stoor vries dit; daarna besluit die boekhouding self.
//
// DIE FOKUS-REEKS IS DOELBEWUS UIT (besluit 2 Desember 2026).
//
// AFSLAG NET OP DIE BOEKDEEL. By 'n harde kopie bly die drukkoste heel,
// presies soos die winkel dit doen (boekdeel_sent in _aflewering.js).

const { kry_store } = require("./_blob-store");
const { lees_pakkette } = require("./_reekspakkette");
const { drukkoste_sent } = require("./_aflewering");

const STORE = "boeke-register";
const SLEUTEL = "register";
const PAKKET_IDS = ["speel-slim-reeks", "play-smart-reeks"];

function is_register_boek(slug) {
  const s = String(slug || "").toLowerCase();
  return /^(speel-slim|play-smart)/.test(s) && !/fokus|focus/.test(s);
}

// Volgorde: Grondslag eerste, dan ouderdom, dan Nuwe Baba.
function volgorde(slug, titel) {
  const s = String(slug || "").toLowerCase();
  if (/grondslag|foundation/.test(s)) return 0;
  if (/baba|baby/.test(s)) return 99;
  const t = String(titel || "");
  if (/geboorte tot 1|birth to 1/i.test(t)) return 1;
  const m = t.match(/(\d)\s*(tot|to)\s*(\d)/i);
  if (m) return 1 + Number(m[1]);
  return 50;
}

async function lees_register() {
  return (await kry_store(STORE).get(SLEUTEL, { type: "json" })) || { boeke: {}, pakkette: {} };
}

async function skryf_register(rekord) {
  await kry_store(STORE).setJSON(SLEUTEL, rekord);
}

async function lees_produkte() {
  const store = kry_store("katalogus");
  const { blobs } = await store.list();
  const uit = [];
  for (const { key } of blobs) {
    if (!is_register_boek(key)) continue;
    const r = await store.get(key, { type: "json" });
    if (r && is_register_boek(r.slug)) uit.push(r);
  }
  return uit;
}

// Die winkel se huidige veldtogkoepons (soos SPEELSLIM en PLAYSMART): aktief,
// nie verval nie, vir spesifieke boeke, vir enige koper.
async function aktiewe_veldtog_koepons() {
  const nou = new Date();
  const store = kry_store("koepons");
  const { blobs } = await store.list();
  const uit = [];
  for (const { key } of blobs) {
    const k = await store.get(key, { type: "json" });
    if (!k || k.aktief === false || k.tipe === "gratis") continue;
    if (k.verval_op && new Date(k.verval_op) <= nou) continue;
    if (!["vaste_bedrag", "persentasie"].includes(k.afslag_tipe)) continue;
    if (k.soort && k.soort !== "veldtog") continue;
    if (k.koper_id_beperking || k.vereis_besit) continue;
    if (!Array.isArray(k.produk_slugs) || !k.produk_slugs.length) continue;
    uit.push(k);
  }
  return uit;
}

// Die grootste enkele veldtogafslag op die boek. Die koper tik een
// veldtogkode in; die register stapel nie verskeie kodes op mekaar nie.
function winkel_afslag(koepons, slug, boekdeel) {
  let beste = 0;
  for (const k of koepons) {
    if (!k.produk_slugs.includes(slug)) continue;
    const af = k.afslag_tipe === "vaste_bedrag"
      ? Math.min(boekdeel, k.afslag_waarde)
      : Math.round((boekdeel * k.afslag_waarde) / 100);
    if (af > beste) beste = af;
  }
  return beste;
}

function formaat_pryse(formaat, gestoor, verstek) {
  if (!formaat || !(formaat.prys_sent > 0)) return null;
  const volle = Math.round(formaat.prys_sent);
  const druk = drukkoste_sent(formaat);
  const boekdeel = Math.max(0, volle - druk);
  const afslag = Math.min(boekdeel, Math.max(0, Math.round(
    Number.isFinite(gestoor) ? gestoor : verstek(boekdeel)
  )));
  return { volle_sent: volle, druk_sent: druk, afslag_sent: afslag, prys_sent: volle - afslag };
}

async function bou_register() {
  const [produkte, alle_pakkette, gestoor, koepons] = await Promise.all([
    lees_produkte(), lees_pakkette(), lees_register(), aktiewe_veldtog_koepons(),
  ]);
  const per_slug = new Map(produkte.map((p) => [p.slug, p]));

  const boeke = produkte
    .map((p) => {
      const g = (gestoor.boeke || {})[p.slug] || {};
      const f = p.formate || {};
      return {
        slug: p.slug,
        titel: p.titel,
        taal: p.taal === "en" ? "en" : "af",
        volgorde: volgorde(p.slug, p.titel),
        eboek: formaat_pryse(f.eboek, g.eboek_afslag_sent, (bd) => winkel_afslag(koepons, p.slug, bd)),
        harde_kopie: formaat_pryse(f.harde_kopie, g.hk_afslag_sent, (bd) => winkel_afslag(koepons, p.slug, bd)),
      };
    })
    .filter((b) => b.eboek || b.harde_kopie)
    .sort((a, b) => (a.taal === b.taal ? 0 : a.taal === "af" ? -1 : 1) || a.volgorde - b.volgorde);

  const pakkette = alle_pakkette
    .filter((p) => p && PAKKET_IDS.includes(p.id))
    .map((p) => {
      const g = (gestoor.pakkette || {})[p.id] || {};
      // Drukkoste van die hele reeks: die som van elke boek s'n.
      const druk = (p.slugs || []).reduce((som, slug) => {
        const pr = per_slug.get(slug);
        return som + (pr && pr.formate ? drukkoste_sent(pr.formate.harde_kopie) : 0);
      }, 0);
      // Die winkel se aanbod op die reeks, soos reekspakkette.js dit bereken:
      // die koepon op elke boek se deel van die reeksprys.
      let verstek_e = p.prys_sent;
      if (p.koepon_toegelaat === true) {
        const n = (p.slugs || []).length || 1;
        const basis = Math.floor(p.prys_sent / n);
        const dele = Array.from({ length: n }, (_, i) => basis + (i < p.prys_sent - basis * n ? 1 : 0));
        for (const k of koepons) {
          if (!(p.slugs || []).every((slug) => k.produk_slugs.includes(slug))) continue;
          const prys = dele.reduce((som, d) => som + (k.afslag_tipe === "vaste_bedrag"
            ? Math.max(0, d - k.afslag_waarde)
            : Math.max(0, d - Math.round((d * k.afslag_waarde) / 100))), 0);
          if (prys < verstek_e) verstek_e = prys;
        }
      }
      const e_prys = Number.isFinite(g.eboek_prys_sent) ? g.eboek_prys_sent : verstek_e;
      const hk_prys = Number.isFinite(g.hk_prys_sent) ? g.hk_prys_sent : verstek_e + druk;
      return {
        id: p.id,
        taal: p.id.startsWith("play") ? "en" : "af",
        naam: p.id.startsWith("play") ? (p.naam_en || p.id) : (p.naam_af || p.id),
        aantal: (p.slugs || []).length,
        eboek: { volle_sent: p.prys_sent, prys_sent: e_prys },
        harde_kopie: { volle_sent: p.prys_sent + druk, druk_sent: druk, prys_sent: hk_prys },
      };
    });

  return { boeke, pakkette, gestoor: Boolean(gestoor.bygewerk_op), bygewerk_op: gestoor.bygewerk_op || null };
}

module.exports = { bou_register, lees_register, skryf_register, is_register_boek, PAKKET_IDS };
