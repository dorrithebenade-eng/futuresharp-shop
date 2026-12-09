// netlify/functions/skep-handbestelling.js
//
// HANDBESTELLING (9 Desember 2026): 'n bestelling buite die winkel. Die
// koper het die outeur persoonlik betaal (of gaan nog), en die boek is
// afgehaal of word nog afgehaal. Daar is geen Paystack-transaksie nie.
//
// Rol: personeel.
//
// POST { aksie: "skep", koper: { naam, epos, selfoonnommer? },
//        items: [{ produk_slug, opsie?, prys_sent }],
//        betaal: true|false, betaal_op?: "JJJJ-MM-DD",
//        afgehaal_op?: "JJJJ-MM-DD", nota? }
//   -> { bestelnommer }
// POST { aksie: "betaal", bestelnommer, betaal_op?: "JJJJ-MM-DD" }
//   -> { bestelnommer }
//
// WAT DIE STELSEL DAARMEE DOEN
//   - paystack.buite_winkel = true. Die geld het Future Sharp se bank nie
//     bereik nie, dus boek die joernaal (kontantbasis) niks nie, en die
//     outeur se staat wys die verkoop sonder 'n deel uit die winkel.
//   - status "Nuut". Met afgehaal_op is dit afgehandel (versending.gestuur,
//     wyse "afhaal") en word dit op daardie datum van die voorraad afgetrek.
//     Sonder afgehaal_op hou die voorraad die boek as gereserveer.
//   - Onbetaal: paystack.geverifieer = false. Geen mandjie-herinnering nie
//     (dit geld net vir "Wag vir betaling"), en geen inkomste nie.
//   - Geen e-pos aan die koper of die outeur nie.

const { kry_store } = require("./_blob-store");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

function antwoord(kode, liggaam) {
  return {
    statusCode: kode,
    headers: { "Content-Type": "application/json" },
    body: typeof liggaam === "string" ? JSON.stringify({ fout: liggaam }) : JSON.stringify(liggaam),
  };
}

// Middag SA-tyd op die gegewe dag, as ISO.
function dag_iso(datum) {
  return `${datum}T10:00:00.000Z`;
}

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") return antwoord(405, "Metode nie toegelaat nie");
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, ["personeel"]);
  if (!gebruiker) return antwoord(403, "Geen toegang nie, personeel-rol vereis");

  let invoer;
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return antwoord(400, "Ongeldige JSON");
  }

  const deur = String(gebruiker.email || "").toLowerCase();
  const nou = new Date().toISOString();
  const store = kry_store("bestellings");

  // --- Merk 'n bestaande handbestelling as betaal ---
  if (invoer.aksie === "betaal") {
    const nr = String(invoer.bestelnommer || "").trim();
    const b = nr ? await store.get(nr, { type: "json" }) : null;
    if (!b || !b.paystack || !b.paystack.buite_winkel) return antwoord(404, "Handbestelling nie gevind nie");
    const betaal_op = DATUM.test(invoer.betaal_op || "") ? dag_iso(invoer.betaal_op) : nou;
    b.paystack = { ...b.paystack, geverifieer: true, geverifieer_op: betaal_op, bedrag_bevestig_sent: b.totaal_sent, betaal_gemerk_deur: deur };
    b.bygewerk_op = nou;
    await store.setJSON(nr, b);
    return antwoord(200, { bestelnommer: nr });
  }

  if (invoer.aksie !== "skep") return antwoord(400, "Onbekende aksie");

  const koper = invoer.koper || {};
  const epos = String(koper.epos || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(epos)) return antwoord(400, "Ongeldige e-posadres");
  const items_in = Array.isArray(invoer.items) ? invoer.items : [];
  if (!items_in.length) return antwoord(400, "Geen items nie");
  const betaal = invoer.betaal === true;
  if (invoer.betaal_op && !DATUM.test(invoer.betaal_op)) return antwoord(400, "Ongeldige betaaldatum");
  if (invoer.afgehaal_op && !DATUM.test(invoer.afgehaal_op)) return antwoord(400, "Ongeldige afhaaldatum");

  // Items uit die katalogus, soos begin-betaling.js dit bou.
  const katalogus = kry_store("katalogus");
  const items = [];
  for (const it of items_in) {
    const produk = await katalogus.get(String(it.produk_slug || ""), { type: "json" });
    if (!produk) return antwoord(400, `Onbekende produk: ${it.produk_slug}`);
    const hk = produk.formate && produk.formate.harde_kopie;
    if (!hk) return antwoord(400, `${produk.titel} het geen harde kopie nie`);
    const prys_sent = Math.round(Number(it.prys_sent));
    if (!(prys_sent >= 0)) return antwoord(400, "Ongeldige prys");
    const item = { produk_slug: produk.slug, titel: produk.titel, formaat: "harde_kopie", prys_sent };
    if (it.opsie) {
      const opsie = (hk.opsies || []).find((o) => o.sleutel === it.opsie);
      if (!opsie) return antwoord(400, `Onbekende opsie ${it.opsie} by ${produk.titel}`);
      item.opsie = opsie.sleutel;
      item.opsie_naam = opsie.naam;
    }
    items.push(item);
  }
  const totaal_sent = items.reduce((s, i) => s + i.prys_sent, 0);

  // 'n Bestelnommer in die winkel se patroon wat nog nie bestaan nie.
  const jaar = nou.slice(0, 4);
  let bestelnommer = "";
  for (let i = 0; i < 20 && !bestelnommer; i++) {
    const kandidaat = `FS-${jaar}-${Math.floor(100000 + Math.random() * 900000)}`;
    if (!(await store.get(kandidaat, { type: "json" }))) bestelnommer = kandidaat;
  }
  if (!bestelnommer) return antwoord(500, "Kon nie 'n bestelnommer kry nie");

  const geskep_op = invoer.afgehaal_op ? dag_iso(invoer.afgehaal_op) : nou;
  const betaal_op = betaal ? (invoer.betaal_op ? dag_iso(invoer.betaal_op) : geskep_op) : null;

  const bestelling = {
    bestelnommer,
    geskep_op,
    bygewerk_op: nou,
    koper: {
      naam: String(koper.naam || "").trim().slice(0, 120),
      epos,
      selfoonnommer: String(koper.selfoonnommer || "").trim().slice(0, 30),
      netlify_identity_id: null,
    },
    items,
    totaal_sent,
    hosting_totaal_sent: 0,
    bevat_harde_kopie: true,
    aflewering: { metode: "afhaal" },
    afleweringskoste_sent: 0,
    verdeling: null,
    split_code: null,
    split_fout: null,
    koepon_toegepas: null,
    koepons_toegepas: [],
    reekspakkette_toegepas: [],
    geskenk: null,
    drukker: { bestelling_geplaas: false, geplaas_op: null, nota: "" },
    paystack: {
      referensie: null,
      geverifieer: betaal,
      geverifieer_op: betaal_op,
      bedrag_bevestig_sent: betaal ? totaal_sent : 0,
      buite_winkel: true,
      betaal_aan: "outeur persoonlik",
    },
    handbestelling: { geskep_deur: deur, geskep_op: nou, nota: String(invoer.nota || "").trim().slice(0, 300) },
    taal: "af",
    status: "Nuut",
    status_geskiedenis: [{ status: "Nuut", op: geskep_op }],
  };

  if (invoer.afgehaal_op) {
    const op = dag_iso(invoer.afgehaal_op);
    bestelling.versending = {
      gestuur: true,
      gestuur_op: invoer.afgehaal_op,
      wyse: "afhaal",
      verskaffer: "",
      verskaffer_verwysing: "",
      spoornommer: "",
      laas_gewysig_op: op,
      laas_gewysig_deur: deur,
      geskiedenis: [{ op, deur, gestuur: true, gestuur_op: invoer.afgehaal_op, wyse: "afhaal", verskaffer: "", verskaffer_verwysing: "", spoornommer: "" }],
    };
    // Klaar afgehaal: geen paklys nodig nie.
    bestelling.paklys = { gedruk_op: op, deur, nie_nodig: true };
  }

  await store.setJSON(bestelnommer, bestelling);
  return antwoord(200, { bestelnommer });
};
