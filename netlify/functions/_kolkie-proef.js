// KolKie: die e-pos aan 'n ouer wanneer die kind die getalle tot 20 bemeester
// het (die einde van die gratis bekendstelling). Bewoording goedgekeur deur
// Dorrithé, 14 Desember 2026. Gebruik deur kolkie-proef-epos.js (geskeduleer)
// en kolkie-proef-toets.js (personeel stuur 'n voorbeeld aan hulself).
//
// Die gids vir ouers word as PDF aangeheg. Die PDF leef by die KolKie-app
// (gids.pdf en gids-en.pdf) en word elke keer vars afgelaai, sodat ouers altyd
// die nuutste weergawe kry. REËL: as gids.html in die KolKie-app verander,
// moet gids.pdf en gids-en.pdf opnuut gemaak word (_gereedskap/maak-gids-pdf.py
// in die kolletjies-repo).

const crypto = require("crypto");
const { kry_store } = require("./_blob-store");
const { stuur_epos } = require("./_stuur-epos");
const { kry_instelling, PUBLIEKE_WERF, skoon_epos } = require("./_kolkie");
const { merk_proef } = require("./_kolkie-app");

const AFSLAG_PCT = 25;
// Die gratis bekendstelling eindig op 31 Januarie 2027 (Dorrithé, 15 Desember
// 2026). Vanaf 1 Februarie 2027 00:00 SA-tyd val die deelparagraaf en die
// datum in die e-pos outomaties weg, want vriende kan dan nie meer gratis speel
// nie. Die koepon self bly vir kinders wat voor die datum geregistreer het.
const GRATIS_EINDE = Date.parse("2027-02-01T00:00:00+02:00");
const gratis_oop = () => Date.now() < GRATIS_EINDE;
const GELDIG_DAE = 7;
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


const APP = "https://kolkie.futuresharp.co.za";
const DEEL_SKAKEL = "https://kolkie.co.za/deel";

function rand_heel(sent) {
  const r = sent / 100;
  return "R" + (Number.isInteger(r) ? String(r) : r.toFixed(2).replace(".", ","));
}

function datum_sa(iso) {
  const d = new Date(new Date(iso).getTime() + 2 * 3600 * 1000);
  return d.toISOString().slice(0, 10).replace(/-/g, "/");
}

async function kry_gids(en) {
  try {
    const r = await fetch(`${APP}/${en ? "gids-en.pdf" : "gids.pdf"}`);
    if (!r.ok) return null;
    const b = Buffer.from(await r.arrayBuffer());
    if (b.length < 1000 || b.length > 6 * 1024 * 1024) return null;
    return { filename: en ? "KolKie - guide for parents.pdf" : "KolKie - gids vir ouers.pdf", content: b, contentType: "application/pdf" };
  } catch {
    return null;
  }
}

// kind: { nickname, email, lang, report, bron, dae, antwoorde, reg }
// koepon: { kode, verval_op }
async function bou_proef_pos(kind, koepon) {
  const en = kind.lang === "en";
  const n = kind.nickname;
  const instelling = await kry_instelling();
  const vol_sent = instelling.prys_sent;
  const na_sent = Math.round((vol_sent * (100 - AFSLAG_PCT)) / 100);
  const vol = rand_heel(vol_sent);
  const na = rand_heel(na_sent);
  const tot = datum_sa(koepon.verval_op);
  const q = new URLSearchParams({ epos: kind.email, taal: en ? "en" : "af", koepon: koepon.kode });
  if (kind.report) q.set("verslag", kind.report);
  const betaal = `${PUBLIEKE_WERF}/kolkie?${q}`;
  const verslag = kind.report ? `${APP}/verslag.html#${kind.report}` : null;
  const wa_teks = en
    ? `Our child is learning to see numbers with KolKie. Until 31 January 2027 your child can play free up to number 20: ${DEEL_SKAKEL}`
    : `Ons kind leer getalle raaksien met KolKie. Tot en met 31 Januarie 2027 kan jou kind gratis tot by getal 20 speel: ${DEEL_SKAKEL}`;
  const wa = `https://wa.me/?text=${encodeURIComponent(wa_teks)}`;

  const opening =
    kind.bron === "deel"
      ? en
        ? `You received a link to KolKie from a friend. With that link ${n} could play the first part of the programme, up to 20, so that you could see for yourself how KolKie works.`
        : `Jy het van 'n vriend of vriendin 'n skakel na KolKie ontvang. Met daardie skakel kon ${n} die eerste deel van die program, tot by 20, speel, sodat julle self kan sien hoe KolKie werk.`
      : en
        ? `You recently registered ${n} with KolKie. The first part of the programme, up to 20, lets you see for yourself how KolKie works.`
        : `Jy het onlangs vir ${n} by KolKie geregistreer. Die eerste deel van die program, tot by 20, gee julle die geleentheid om self te sien hoe KolKie werk.`;

  const dae = Number(kind.dae) || 0;
  const antw = Number(kind.antwoorde) || 0;
  const pct = antw ? Math.round((100 * (Number(kind.reg) || 0)) / antw) : 0;
  const verslag_skakel = verslag ? ` <a href="${verslag}">${en ? "See the report" : "Sien die verslag"}</a>` : "";
  const vordering =
    dae && antw
      ? en
        ? `Over a period of ${dae} ${dae === 1 ? "day" : "days"} ${n} answered ${antw} dot cards in KolKie, ${pct}% of them correctly, and mastered all the numbers from 1 to 20. ${n} kept at it beautifully. The full progress is in ${n}'s report.${verslag_skakel}`
        : `Oor 'n tydperk van ${dae} ${dae === 1 ? "dag" : "dae"} het ${n} ${antw} kolletjieskaarte in KolKie beantwoord, waarvan ${pct}% reg, en al die getalle van 1 tot 20 bemeester. ${n} het mooi volgehou. Die volledige vordering is in ${n} se verslag.${verslag_skakel}`
      : en
        ? `${n} has mastered all the numbers from 1 to 20 in KolKie and kept at it beautifully. The full progress is in ${n}'s report.${verslag_skakel}`
        : `${n} het al die getalle van 1 tot 20 in KolKie bemeester en mooi volgehou. Die volledige vordering is in ${n} se verslag.${verslag_skakel}`;

  const reels = [
    en ? "Dear parent" : "Beste ouer",
    opening,
    vordering,
    en
      ? `With the full programme you give ${n} the opportunity to develop number sense further, all the way to 100, and so lay a solid foundation on which Mathematics later builds. If ${n} has enjoyed it so far and you see its value, we would like to make it easier for you to carry on. You receive ${AFSLAG_PCT}% off, so the full programme costs ${na} instead of ${vol}, once-off and without a subscription.`
      : `Met die volledige program gee julle vir ${n} die geleentheid om getalbegrip verder te ontwikkel tot by 100, en so 'n stewige grondslag te lê waarop Wiskunde later voortbou. As ${n} dit tot dusver geniet het en julle die waarde daarvan sien, maak ons dit graag vir julle makliker om verder te gaan. Julle kry ${AFSLAG_PCT}% afslag, sodat die volledige program ${na} kos in plaas van ${vol}, eenmalig en sonder intekening.`,
    en
      ? `<b>Coupon: ${koepon.kode}</b>, valid for ${GELDIG_DAE} days, until ${tot}`
      : `<b>Koepon: ${koepon.kode}</b>, geldig vir ${GELDIG_DAE} dae, tot ${tot}`,
    en
      ? `The coupon is already filled in on the payment page. After payment you receive an activation code, and ${n} carries on exactly where ${n} stopped. The progress stays saved, also if you decide later.`
      : `Die koepon is reeds op die betaalblad ingevul. Ná betaling kry jy 'n aktiveringskode, en ${n} speel net daar verder waar ${n} gestop het. Die vordering bly gestoor, ook as julle eers later besluit.`,
    gratis_oop()
      ? en
        ? `Do you know other parents whose children would enjoy KolKie? Feel free to send this link to friends and colleagues: <a href="${DEEL_SKAKEL}">kolkie.co.za/deel</a> or <a href="${wa}">share it on WhatsApp</a>. Until 31 January 2027 their children can play free up to number 20, and when they reach 20, they receive the same discount.`
        : `Ken jy ander ouers wie se kinders KolKie sal geniet? Stuur gerus hierdie skakel aan vriende en kollegas: <a href="${DEEL_SKAKEL}">kolkie.co.za/deel</a> of <a href="${wa}">deel dit op WhatsApp</a>. Tot en met 31 Januarie 2027 kan hulle kinders gratis tot by getal 20 speel, en wanneer hulle by 20 kom, kry hulle dieselfde afslag.`
      : null,
    "GIDS",
    en
      ? "Warm regards<br>Dorrithé Labuschagne, educational psychologist<br>Prof. Ignatius Gous<br>KolKie, a Future Sharp product"
      : "Hartlike groete<br>Dorrithé Labuschagne, opvoedkundige sielkundige<br>Prof. Ignatius Gous<br>KolKie, 'n Future Sharp-produk",
    en
      ? "<i>If you would rather not receive offers like this, reply to this email with the word Stop.</i>"
      : "<i>As jy nie sulke aanbiedinge wil ontvang nie, antwoord op hierdie e-pos met die woord Stop.</i>",
  ];

  const gids = await kry_gids(en);
  const gids_reel = gids
    ? en
      ? "The latest version of our guide on how KolKie works is attached to this email."
      : "Die nuutste weergawe van ons inligtingstuk oor hoe KolKie werk, is by hierdie e-pos aangeheg."
    : en
      ? `You can read our guide on how KolKie works here: <a href="${APP}/gids.html?lang=en">How KolKie works</a>.`
      : `Ons inligtingstuk oor hoe KolKie werk, is hier: <a href="${APP}/gids.html">So werk KolKie</a>.`;
  const lys = reels.map((r) => (r === "GIDS" ? gids_reel : r)).filter((r) => r !== null);

  return {
    onderwerp: en ? `${n} has mastered 1 to 20 in KolKie` : `${n} het 1 tot 20 in KolKie bemeester`,
    opskrif: en ? `${n} has mastered 1 to 20` : `${n} het 1 tot 20 bemeester`,
    reels: lys,
    knoppie: { teks: en ? `Carry on with KolKie for ${na}` : `Gaan verder met KolKie vir ${na}`, url: betaal, na: 4 },
    aanhegsels: gids ? [gids] : undefined,
  };
}

// Skep (of hergebruik) die gesin se koepon, stuur die e-pos en merk die
// profiel in KolKie se databasis. p kom uit kol_fs_trial_queue.
async function stuur_proef_vir(p) {
  const epos = skoon_epos(p.email);
  if (!epos) return { ok: false, fout: "epos" };
  const koepon = await kry_gesin_koepon(epos);
  const pos = await bou_proef_pos({ ...p, email: epos }, koepon);
  const r = await stuur_epos({ aan: epos, merk: "kolkie", antwoord_aan: "kolkie@futuresharp.co.za", taal: p.lang === "en" ? "en" : "af", ...pos });
  if (!r.ok) return { ok: false, fout: r.fout, kode: koepon.kode };
  await merk_proef(p.id, koepon.kode);
  return { ok: true, kode: koepon.kode };
}

module.exports = { AFSLAG_PCT, bou_proef_pos, stuur_proef_vir, kry_gesin_koepon };
