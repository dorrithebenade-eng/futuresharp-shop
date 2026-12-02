// netlify/functions/_kennisgewing-versending.js
//
// Laat die KOPER weet sy harde kopie is gestuur.
//
// WAAROM DIT BESTAAN
//
// merk-bestelling-gestuur.js het van die begin af die datum, die wyse, die
// verskaffer, die verwysing en die spoornommer in die rekord gestoor en dan
// gestop. Die koper het niks gehoor nie. Hierdie pos maak dit reg.
//
// IN DIE KOPER SE TAAL (Desember 2026). Die bestelling dra `taal` ("af" of
// "en"), gestel by begin-betaling.js uit die taal waarin die koper die winkel
// gebruik het. Ontbreek dit (ouer bestellings), gaan die pos in Afrikaans.
//
// DIE KOERIER EN DIE NASPOORSKAKEL. versending.verskaffer noem die koerier.
// Is dit leeg, lei ons dit af uit die afleweringsmetode: deur tot deur en
// Pudo word deur The Courier Guy bespreek, PAXI by PEP. By The Courier Guy
// (en Pudo, wat aan hulle behoort) gaan die knoppie direk na hul publieke
// naspoorbladsy, wat sonder aanmelding werk.
//
// VERWAGTE AFLEWERING. Net as personeel dit uitdruklik ingesit het
// (versending.verwag_van / verwag_tot, JJJJ-MM-DD), uit die koerier se eie
// kwotasie. Die stelsel raai nooit self 'n datum nie.
//
// DIT GOOI NOOIT NIE. Die versending is reeds in die rekord geskryf teen die
// tyd dat hierdie funksie loop. stuur_epos() gee { ok, fout } terug.
//
// EEN POS PER BESTELLING, NIE PER BOEK NIE.

const { stuur_epos, ontsnap } = require("./_stuur-epos");

// Die eie domein, nie process.env.URL nie. Sien _kennisgewing-outeur.js.
const WERF_URL = "https://futureshop.futuresharp.co.za";
const TCG_NASPOOR = "https://portal.thecourierguy.co.za/track?ref=";

const TEKS = {
  af: {
    hallo: (n) => (n ? `Hallo ${n}` : "Hallo"),
    getalle: ["", "een", "twee", "drie", "vier", "vyf", "ses", "sewe", "agt", "nege", "tien"],
    boek_een: (titel) => `<b>${titel}</b>`,
    boeke: (getal) => `Jou ${getal} boeke`,
    is_meer: "is",
    is_een: "is",
    afgehaal_deur: (koerier, wanneer) => `${wanneer} deur ${koerier} afgehaal`,
    vandag: "vandag",
    op: (d) => `op ${d}`,
    op_pad_adres: (stad) => (stad ? `en is op pad na jou in ${stad}` : "en is op pad na jou"),
    op_pad_punt: (punt) => (punt ? `en is op pad na ${punt}` : "en is op pad"),
    gestuur_sonder_koerier: (wanneer) => `is ${wanneer} gestuur`,
    bestelnommer: "Bestelnommer",
    koerier: "Koerier",
    spoornommer: "Spoornommer",
    verwag: "Verwagte aflewering",
    of: "of",
    tot: "tot",
    bel: (nr) => `Die koerier kan jou voor aflewering op ${nr} skakel.`,
    punt_sms: "Jy kry 'n SMS met die PIN sodra die pakkie by die kassie of PEP-winkel is.",
    geen_spoor: "Ons het nie 'n spoornommer vir hierdie versending nie.",
    slot: "Dankie vir jou bestelling. Ons hoop jy geniet die boeke.",
    slot_een: "Dankie vir jou bestelling. Ons hoop jy geniet die boek.",
    onderwerp: (nr) => `Jou boeke is op pad — ${nr}`,
    onderwerp_een: (titel, nr) => `${titel} is op pad — ${nr}`,
    opskrif: "Jou boeke is op pad",
    opskrif_een: "Jou boek is op pad",
    knoppie_spoor: "Spoor jou pakkie na",
    knoppie_boeke: "Sien dit in My Boeke",
    datum_lokaal: "af-ZA",
    dae: ["Sondag", "Maandag", "Dinsdag", "Woensdag", "Donderdag", "Vrydag", "Saterdag"],
  },
  en: {
    hallo: (n) => (n ? `Hi ${n}` : "Hi"),
    getalle: ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"],
    boek_een: (titel) => `<b>${titel}</b>`,
    boeke: (getal) => `Your ${getal} books`,
    is_meer: "were",
    is_een: "was",
    afgehaal_deur: (koerier, wanneer) => `collected by ${koerier} ${wanneer}`,
    vandag: "today",
    op: (d) => `on ${d}`,
    op_pad_adres: (stad) => (stad ? `and are on their way to you in ${stad}` : "and are on their way to you"),
    op_pad_punt: (punt) => (punt ? `and are on their way to ${punt}` : "and are on their way"),
    gestuur_sonder_koerier: (wanneer) => `sent ${wanneer}`,
    bestelnommer: "Order number",
    koerier: "Courier",
    spoornommer: "Tracking number",
    verwag: "Expected delivery",
    of: "or",
    tot: "to",
    bel: (nr) => `The courier may phone you on ${nr} before delivery.`,
    punt_sms: "You will receive an SMS with the PIN once the parcel is at the locker or PEP store.",
    geen_spoor: "We do not have a tracking number for this shipment.",
    slot: "Thank you for your order. We hope you enjoy the books.",
    slot_een: "Thank you for your order. We hope you enjoy the book.",
    onderwerp: (nr) => `Your books are on their way — ${nr}`,
    onderwerp_een: (titel, nr) => `${titel} is on its way — ${nr}`,
    opskrif: "Your books are on their way",
    opskrif_een: "Your book is on its way",
    knoppie_spoor: "Track your parcel",
    knoppie_boeke: "See it in My Books",
    datum_lokaal: "en-ZA",
    dae: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  },
};

function kry_taal(bestelling) {
  return bestelling && bestelling.taal === "en" ? "en" : "af";
}

function geldig_iso(iso) {
  const s = String(iso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s + "T00:00:00Z");
  return Number.isNaN(d.getTime()) ? null : d;
}

// "2 Desember 2026" / "2 December 2026".
function datum_lank(iso, T) {
  const d = geldig_iso(iso);
  if (!d) return String(iso || "");
  return d.toLocaleDateString(T.datum_lokaal, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

// "Maandag 7 Desember 2026".
function datum_met_dag(iso, T) {
  const d = geldig_iso(iso);
  if (!d) return "";
  return `${T.dae[d.getUTCDay()]} ${datum_lank(iso, T)}`;
}

// "Maandag 7 of Dinsdag 8 Desember 2026" wanneer twee opeenvolgende dae in
// dieselfde maand val; anders twee volle datums met "tot".
function verwag_teks(van, tot, T) {
  const a = geldig_iso(van);
  const b = geldig_iso(tot);
  if (a && !b) return datum_met_dag(van, T);
  if (!a && b) return datum_met_dag(tot, T);
  if (!a || !b) return "";
  if (a.getTime() === b.getTime()) return datum_met_dag(van, T);
  const een_dag = 24 * 60 * 60 * 1000;
  const selfde_maand = a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  if (selfde_maand && b - a === een_dag) {
    return `${T.dae[a.getUTCDay()]} ${a.getUTCDate()} ${T.of} ${datum_met_dag(tot, T)}`;
  }
  return `${datum_met_dag(van, T)} ${T.tot} ${datum_met_dag(tot, T)}`;
}

// Vandag in Suid-Afrika, JJJJ-MM-DD.
function vandag_sa() {
  return new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// Die koerier se naam. Wat personeel ingesit het, wen; anders volg dit die
// afleweringsmetode.
function koerier_naam(bestelling) {
  const v = String((bestelling.versending && bestelling.versending.verskaffer) || "").trim();
  if (v) return v;
  const metode = bestelling.aflewering && bestelling.aflewering.metode;
  if (metode === "koerier") return "The Courier Guy";
  if (metode === "pudo") return "Pudo (The Courier Guy)";
  if (metode === "paxi_vinnig" || metode === "paxi_stadig") return "PAXI (PEP)";
  return "";
}

function naspoor_url(bestelling, koerier) {
  const spoor = String((bestelling.versending && bestelling.versending.spoornommer) || "").trim();
  if (!spoor) return "";
  if (/courier\s*guy|pudo/i.test(koerier)) return TCG_NASPOOR + encodeURIComponent(spoor);
  return "";
}

// Die eerste naam van die ontvanger, maar net as die koper self die
// ontvanger is. By 'n geskenk is die ontvanger iemand anders.
function voornaam(bestelling) {
  if (bestelling.geskenk) return "";
  const vol = String((bestelling.aflewering && bestelling.aflewering.ontvanger) || "").trim();
  return vol.split(/\s+/)[0] || "";
}

/**
 * @param {object} bestelling  die volledige bestellingsrekord
 * @param {object} [opsies]
 * @param {string} [opsies.persoonlike_nota]  vervang die slotsin (net by 'n
 *                                            handmatige herversending)
 */
async function stuur_versending_kennisgewing(bestelling, opsies = {}) {
  const aan = String(
    (bestelling.koper && bestelling.koper.epos) ||
      (bestelling.kontak_inligting && bestelling.kontak_inligting.epos) ||
      ""
  ).trim();
  if (!aan) return { ok: false, fout: "Geen koper-e-pos" };

  const versending = bestelling.versending || {};
  if (versending.gestuur !== true) {
    return { ok: false, fout: "Nie as gestuur gemerk nie" };
  }

  const titels = (bestelling.items || [])
    .filter((i) => i && i.formaat === "harde_kopie")
    .map((i) => String(i.titel || "").trim())
    .filter(Boolean);
  if (!titels.length) return { ok: false, fout: "Geen harde kopie" };

  const T = TEKS[kry_taal(bestelling)];
  const bestelnommer = String(bestelling.bestelnommer || "").trim();
  const een = titels.length === 1;
  const aflewering = bestelling.aflewering || {};
  const metode = aflewering.metode || "koerier";
  const punt_metode = ["pudo", "paxi_vinnig", "paxi_stadig"].includes(metode);
  const koerier = koerier_naam(bestelling);
  const url = naspoor_url(bestelling, koerier);

  const wanneer =
    versending.gestuur_op && String(versending.gestuur_op).slice(0, 10) !== vandag_sa()
      ? T.op(datum_lank(versending.gestuur_op, T))
      : T.vandag;

  const onderwerp_deel = een
    ? T.boek_een(ontsnap(titels[0]))
    : T.boeke(T.getalle[titels.length] || String(titels.length));
  const werkwoord = een ? T.is_een : T.is_meer;
  const op_pad = punt_metode
    ? T.op_pad_punt(ontsnap(aflewering.punt || ""))
    : T.op_pad_adres(ontsnap(aflewering.stad || ""));
  const op_pad_reg = een ? op_pad.replace(/\bare\b/, "is").replace(/\btheir\b/, "its") : op_pad;

  const hoofsin = koerier
    ? `${onderwerp_deel} ${werkwoord} ${T.afgehaal_deur(ontsnap(koerier.replace(/\s*\([^)]*\)\s*$/, "")), wanneer)} ${op_pad_reg}.`
    : `${onderwerp_deel} ${T.gestuur_sonder_koerier(wanneer)}.`;

  const reels = [T.hallo(ontsnap(voornaam(bestelling))), hoofsin];

  const besonderhede = [`${T.bestelnommer}: <b>${ontsnap(bestelnommer)}</b>`];
  if (koerier) besonderhede.push(`${T.koerier}: ${ontsnap(koerier)}`);
  if (versending.spoornommer) {
    besonderhede.push(`${T.spoornommer}: <b>${ontsnap(versending.spoornommer)}</b>`);
  }
  const verwag = verwag_teks(versending.verwag_van, versending.verwag_tot, T);
  if (verwag) besonderhede.push(`${T.verwag}: <b>${ontsnap(verwag)}</b>`);
  reels.push(besonderhede.join("<br>"));

  if (punt_metode) {
    reels.push(T.punt_sms);
  } else {
    const selfoon = String(aflewering.selfoon || (bestelling.koper && bestelling.koper.selfoonnommer) || "").trim();
    if (selfoon && !bestelling.geskenk) reels.push(T.bel(ontsnap(selfoon)));
  }
  if (!versending.spoornommer) reels.push(T.geen_spoor);

  const nota = String(opsies.persoonlike_nota || "").trim().slice(0, 300);
  reels.push(nota ? ontsnap(nota) : een ? T.slot_een : T.slot);

  const uitslag = await stuur_epos({
    aan,
    onderwerp: een ? T.onderwerp_een(titels[0], bestelnommer) : T.onderwerp(bestelnommer),
    opskrif: een ? T.opskrif_een : T.opskrif,
    reels,
    knoppie: url
      ? { teks: T.knoppie_spoor, url }
      : { teks: T.knoppie_boeke, url: `${WERF_URL}/my-boeke.html` },
  });

  if (!uitslag.ok) {
    console.error(`Versending-kennisgewing vir ${bestelnommer} het misluk:`, uitslag.fout);
  }
  return uitslag;
}

module.exports = { stuur_versending_kennisgewing };
