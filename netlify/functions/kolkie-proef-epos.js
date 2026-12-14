// Geskeduleer (elke uur, sien netlify.toml) — die KolKie-proef.
//
// Nuwe KolKie-profiele speel gratis tot by 20 (Dorrithé, 14 Desember 2026).
// Sodra 'n kind tot 20 geleer het, kry die ouer EEN e-pos met:
//   - die kind se vordering,
//   - 'n skakel na die betaalblad om KolKie oop te sluit,
//   - 'n persoonlike koepon van 25% wat 14 dae geldig is.
//
// Die koepon is per gesin: dit is aan die ouer se e-posadres gebind
// (epos_beperking), word een keer gebruik, en 'n tweede kind van dieselfde
// ouer kry dieselfde kode solank dit nog geldig en ongebruik is.
// Net vir ouers (Dorrithé, 14 Desember 2026); skole kry nie hierdie koepon nie.
//
// Geen pos tussen 20:00 en 07:00 SA-tyd nie; die kind wag dan tot die oggend.
// KolKie se databasis merk elke profiel ná die pos (kol_fs_trial_mark), so
// niemand kry die pos twee keer nie.

const crypto = require("crypto");
const { kry_store } = require("./_blob-store");
const { stuur_epos } = require("./_stuur-epos");
const { skoon_epos } = require("./_kolkie");
const { bou_proef_pos } = require("./_kolkie-proef");
const { proef_tou, merk_proef } = require("./_kolkie-app");

const { AFSLAG_PCT } = require("./_kolkie-proef");
const GELDIG_DAE = 14;
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function maak_kode() {
  const b = crypto.randomBytes(6);
  return "KK25-" + Array.from(b, (x) => LETTERS[x % LETTERS.length]).join("");
}

// Die laaste dag waarop die koepon geld, 23:59:59 SA-tyd.
function verval_datum() {
  const sa = new Date(Date.now() + 2 * 3600 * 1000 + GELDIG_DAE * 86400 * 1000);
  const d = sa.toISOString().slice(0, 10);
  return { iso: new Date(`${d}T23:59:59+02:00`).toISOString(), vertoon: d.replace(/-/g, "/") };
}

async function kry_gesin_koepon(epos) {
  const proef = kry_store("kolkie-proef");
  const koepons = kry_store("koepons");
  const vorige = await proef.get(epos, { type: "json" });
  if (vorige && vorige.kode) {
    const k = await koepons.get(vorige.kode, { type: "json" });
    if (k && k.aktief && (k.gebruike_tot_dusver || 0) < k.maks_gebruike && new Date(k.verval_op) > new Date()) {
      return { kode: k.kode, verval_op: k.verval_op };
    }
  }
  let kode;
  for (let i = 0; i < 5; i++) {
    kode = maak_kode();
    if (!(await koepons.get(kode, { type: "json" }))) break;
  }
  const v = verval_datum();
  await koepons.setJSON(kode, {
    kode,
    tipe: "afslag",
    afslag_tipe: "persentasie",
    afslag_waarde: AFSLAG_PCT,
    produk_slug: null,
    produk_slugs: [],
    formaat_beperking: "kolkie",
    koper_id_beperking: null,
    epos_beperking: epos,
    maks_gebruike: 1,
    gebruike_tot_dusver: 0,
    gebruike_geskiedenis: [],
    verval_op: v.iso,
    aktief: true,
    outeur_id: null,
    spreker_id: null,
    nota: `KolKie-proef: persoonlike ${AFSLAG_PCT}% vir ${epos}`,
    soort: "veldtog",
    vereis_besit: false,
    geskep_deur: "kolkie-proef-epos",
    geskep_op: new Date().toISOString(),
  });
  await proef.setJSON(epos, { kode, vertoon: v.vertoon, geskep_op: new Date().toISOString() });
  return { kode, verval_op: v.iso };
}

exports.handler = async () => {
  const uur_sa = (new Date().getUTCHours() + 2) % 24;
  if (uur_sa < 7 || uur_sa >= 20) return { statusCode: 200, body: "Stil ure" };

  let tou;
  try {
    tou = await proef_tou();
  } catch (f) {
    console.error("kolkie-proef-epos: tou", f.message);
    return { statusCode: 502, body: "KolKie onbereikbaar" };
  }
  if (!Array.isArray(tou)) {
    console.error("kolkie-proef-epos: tou", JSON.stringify(tou));
    return { statusCode: 502, body: "Onverwagte antwoord" };
  }

  let gestuur = 0;
  for (const p of tou.slice(0, 50)) {
    const epos = skoon_epos(p.email);
    if (!epos) continue;
    try {
      const koepon = await kry_gesin_koepon(epos);
      const pos = await bou_proef_pos({ ...p, email: epos }, koepon);
      const r = await stuur_epos({ aan: epos, merk: "kolkie", antwoord_aan: "kolkie@futuresharp.co.za", ...pos });
      if (!r.ok) {
        console.error(`kolkie-proef-epos: ${p.nickname}`, r.fout);
        continue;
      }
      await merk_proef(p.id, koepon.kode);
      gestuur++;
    } catch (f) {
      console.error(`kolkie-proef-epos: ${p.nickname}`, f.message);
    }
  }
  console.log(`kolkie-proef-epos: ${gestuur} van ${tou.length} gestuur`);
  return { statusCode: 200, body: `${gestuur} gestuur` };
};
