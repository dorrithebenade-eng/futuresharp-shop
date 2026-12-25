// netlify/functions/voorraad-waarskuwing.js
//
// VOORRAADWAARSKUWING (Desember 2026). Geskeduleer om 12:00 en 16:00
// Suid-Afrikaanse tyd (10:00 en 14:00 UTC, sien netlify.toml).
//
// Stuur 'n opsomming van die eie titels waarvoor betaalde bestellings wag,
// maar daar nie genoeg boeke is nie: nie op die rak nie en ook nie reeds by
// die drukker bestel nie (die koraal-rye in Voorraad). Die pos noem ook wat
// reeds by die drukker bestel is en nog moet aankom.
//
// WIE KRY DIT: die outeurs van die titel, uit die outeurs-store
// (kontak_inligting.epos).
// 'n Gesamentlike boek (Dorrithé en Ignatius) gaan dus na albei; 'n boek van
// een outeur net na daardie outeur. Het 'n outeur geen e-pos nie, gaan sy deel
// na VOORRAAD_WAARSKU_AAN of ADMIN_EPOS. Geen adresse in die kode nie: die
// repo is publiek.
//
// GEEN LEË POS NIE: wie niks kort het nie, kry niks.
//
// KORT PER BESTELLING: die oudste betaalde bestelling kry eerste van die rak,
// dan uit die boeke by die drukker. Die bestellings daarna is kort.

const { kry_store } = require("./_blob-store");
const { bereken_alles } = require("./_voorraad");
const { stuur_epos, ontsnap } = require("./_stuur-epos");

const e = (x) => ontsnap(String(x == null ? "" : x));

async function laai_alles(store_naam) {
  const store = kry_store(store_naam);
  const { blobs } = await store.list();
  return (await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })))).filter(Boolean);
}

// Watter bestellings is kort vir hierdie eenheid?
function kort_bestellings(eenheid) {
  let beskikbaar = Math.max(0, eenheid.op_rak || 0) + (eenheid.by_drukker || 0);
  const uit = [];
  // Toegeken eerste, dan die wat nog op toekenning wag; elk die oudste eerste.
  const oudste = (a, b) => String(a.geskep_op).localeCompare(String(b.geskep_op));
  const res = [
    ...(eenheid.reservasies || []).slice().sort(oudste),
    ...(eenheid.nie_toegeken_lys || []).slice().sort(oudste),
  ];
  for (const r of res) {
    const gedek = Math.min(beskikbaar, r.aantal);
    beskikbaar -= gedek;
    if (r.aantal > gedek) uit.push({ bestelnommer: r.bestelnommer, aantal: r.aantal - gedek });
  }
  return uit;
}

// POUSE (25 Des 2026): Groep 7 is toe tot 4 Januarie 2027. Tot dan gaan geen
// voorraadwaarskuwing uit nie; daar kan in elk geval niks bestel word nie.
// Verwyder hierdie blok gerus ná die datum.
const POUSE_TOT = "2027-01-04T00:00:00+02:00";

exports.handler = async () => {
  if (Date.now() < new Date(POUSE_TOT).getTime()) {
    console.log(`voorraad-waarskuwing: gepouseer tot ${POUSE_TOT}`);
    return { statusCode: 200, body: "gepouseer" };
  }
  const { eenhede } = await bereken_alles();
  const [produkte, outeurs] = await Promise.all([laai_alles("katalogus"), laai_alles("outeurs")]);
  const produk_per_slug = Object.fromEntries(produkte.filter((p) => p && p.slug).map((p) => [p.slug, p]));
  // Die outeur se e-pos staan in kontak_inligting.epos (outeur-portaal).
  const epos_per_outeur = Object.fromEntries(outeurs.map((o) => [
    o.outeur_id,
    String((o.kontak_inligting && o.kontak_inligting.epos) || o.epos || "").trim().toLowerCase(),
  ]));
  const terugval = String(process.env.VOORRAAD_WAARSKU_AAN || process.env.ADMIN_EPOS || "").trim().toLowerCase();

  // Per ontvanger: { kort: [...], op_pad: [...] }
  const per_ontvanger = {};
  const voeg_by = (aan, soort, ry) => {
    if (!aan) return;
    (per_ontvanger[aan] = per_ontvanger[aan] || { kort: [], op_pad: [] })[soort].push(ry);
  };

  for (const eenheid of eenhede) {
    const kort = Math.max(0, (eenheid.gereserveer || 0) + (eenheid.nie_toegeken || 0) - Math.max(0, eenheid.op_rak || 0) - (eenheid.by_drukker || 0));
    const op_pad = eenheid.by_drukker || 0;
    if (!kort && !op_pad) continue;

    const p = produk_per_slug[eenheid.produk_slug];
    const ids = p && Array.isArray(p.outeur_ids) ? p.outeur_ids.filter(Boolean) : [];
    const adresse = [...new Set(ids.map((id) => epos_per_outeur[id] || terugval).filter(Boolean))];
    if (!adresse.length && terugval) adresse.push(terugval);

    for (const aan of adresse) {
      if (kort) voeg_by(aan, "kort", { naam: eenheid.naam, kort, bestellings: kort_bestellings(eenheid) });
      if (op_pad) voeg_by(aan, "op_pad", { naam: eenheid.naam, aantal: op_pad, kwotasies: (eenheid.drukker_lys || []).map((d) => d.kwotasie).filter(Boolean) });
    }
  }

  const werf = process.env.URL || "https://futureshop.futuresharp.co.za";
  const gestuur = [];
  for (const [aan, lys] of Object.entries(per_ontvanger)) {
    if (!lys.kort.length) continue;
    const totaal = lys.kort.reduce((s, r) => s + r.kort, 0);
    const reels = [
      `Hierdie titels het betaalde bestellings, maar nie genoeg boeke op die rak of by die drukker nie. Altesaam <strong>${totaal} ${totaal === 1 ? "boek" : "boeke"}</strong> moet nog bestel word.`,
      `<strong>Nog nie bestel nie</strong><br>` + lys.kort.map((r) =>
        `• ${e(r.naam)}: <strong>${r.kort} kort</strong>` +
        (r.bestellings.length ? ` (${r.bestellings.map((b) => `${e(b.bestelnommer)}${b.aantal > 1 ? ` × ${b.aantal}` : ""}`).join(", ")})` : "")
      ).join("<br>"),
    ];
    if (lys.op_pad.length) {
      reels.push(`<strong>Reeds by die drukker, nog nie ontvang nie</strong><br>` + lys.op_pad.map((r) =>
        `• ${e(r.naam)}: ${r.aantal}${r.kwotasies.length ? ` (${r.kwotasies.map(e).join(", ")})` : ""}`
      ).join("<br>"));
    }
    const uitslag = await stuur_epos({
      aan,
      onderwerp: `Voorraad: ${totaal} ${totaal === 1 ? "boek" : "boeke"} nog nie by die drukker bestel nie`,
      opskrif: "Boeke wat kort is",
      reels,
      knoppie: { teks: "Maak Voorraad oop", url: `${werf}/paneelbord.html` },
    });
    gestuur.push(`${aan}: ${uitslag && uitslag.ok ? "gestuur" : "nie gestuur nie"}`);
  }

  console.log("voorraad-waarskuwing:", gestuur.length ? gestuur.join("; ") : "niks kort nie");
  return { statusCode: 200, body: gestuur.join("\n") || "niks kort nie" };
};
