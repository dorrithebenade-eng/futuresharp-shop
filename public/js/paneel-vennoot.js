// public/js/paneel-vennoot.js
//
// Beperk die paneelbord vir 'n vennoot (direkteur) tot SLEGS twee
// afdelings: Dokumente en die Verdeling-rekenaar. Lees-alleen — geen
// oplaai, geen skrap.
//
// WAAROM 'N APARTE LÊER: paneelbord.js, paneel-kieslys.js en dokumente.js
// werk almal reeds. Hierdie beperking is 'n laag bo-op hulle, nie 'n
// wysiging aan hulle nie. paneelbord.js roep net paneel_vennoot_beperk()
// aan wanneer 'n vennoot aanmeld.
//
// WAAROM DIE VERBERGING MET CSS GEBEUR EN NIE MET JAVASCRIPT NIE:
// dokumente.js bou sy lys asinkroon, en elke ry kry 'n Skrap-knoppie.
// Sou ons hulle met JavaScript verwyder, moes ons die lys dophou en ná
// elke herteken weer skoonmaak. 'n CSS-reël onder body.vennoot-modus geld
// outomaties vir elke knoppie wat later bygekom het.
//
// DIT IS NIE DIE SEKURITEIT NIE. 'n Verborge knoppie kan in die blaaier
// sigbaar gemaak word. Die werklike grens sit bediener-kant:
//   kry-dokumente.js    → ["personeel", "vennoot"]
//   laai-dokument-op.js → "personeel" alleen
//   skrap-dokument.js   → "personeel" alleen
// 'n Vennoot wat die Skrap-knoppie sigbaar maak en klik, kry 403.

const VENNOOT_AFDELINGS = ["dokumente", "verdeling-rekenaar"];

// ROLLE WAT 'N AFDELING BYVOEG (8 Des 2026). Elke rol is 'n area van
// toegang, nie 'n persoon nie. Die bediener dwing dit af:
//   bestellings → kry-alle-bestellings, wysig-bestelling-drukker,
//                 merk-afgehandel-personeel, kry-alle-produkte, kry-outeurs
//                 (laasgenoemde net id, naam en subrekeningkode)
//   voorraad    → kry-voorraad, stoor-voorraad
// skrap-bestelling.js bly personeel alleen; die Skrap-knoppie word hier
// onder met CSS versteek.
const EKSTRA_AFDELINGS = {
  bestellings: "bestellings",
  voorraad: "voorraad",
};

function paneel_vennoot_beperk(rolle) {
  rolle = Array.isArray(rolle) ? rolle : [];
  document.body.classList.add("vennoot-modus");

  // Dokumente en die Verdeling-rekenaar is die vennoot s'n. Iemand met net
  // bestellings of voorraad kry hulle nie.
  const toegelaat = rolle.includes("vennoot") ? VENNOOT_AFDELINGS.slice() : [];
  Object.keys(EKSTRA_AFDELINGS).forEach((rol) => {
    if (rolle.includes(rol)) toegelaat.push(EKSTRA_AFDELINGS[rol]);
  });

  // DIE TELLERS BLY, DIE HERSTEL-KNOPPIE GAAN.
  //
  // 'n Vennoot sien die vier winkeltellers — kry-statistieke.js laat hom
  // toe. Maar die ↺ langs Totaal skryf, en herstel-statistiek.js bly
  // personeel alleen. 'n Sigbare knoppie wat altyd 403 gee, lyk soos 'n
  // stukkende stelsel.
  //
  // Verwyder en nie versteek nie, om dieselfde rede as die kieslys-items:
  // die blok word een keer gebou en verander nie weer nie.
  ["statistiek-herstel-totaal", "fst-statistiek-herstel-totaal"].forEach((id) => {
    const herstel = document.getElementById(id);
    if (herstel) herstel.remove();
  });

  // Verwyder die kieslys-items wat nie geld nie heeltemal uit die DOM.
  // CSS sou hulle net versteek; hier is dit skoner, want die kieslys word
  // een keer gebou en verander nie weer nie.
  document.querySelectorAll(".paneel-kieslys-item").forEach((knoppie) => {
    const afdeling = knoppie.getAttribute("data-afdeling");
    if (!toegelaat.includes(afdeling)) knoppie.remove();
  });

  // Die eerste toegelate afdeling word die begin-afdeling (Dokumente vir 'n
  // vennoot). paneel-kieslys.js het by DOMContentLoaded reeds Katalogus
  // gewys — dié aanroep vervang dit.
  // 'n Klik eerder as net wys: Voorraad laai eers sy data wanneer sy
  // kieslys-item geklik word.
  const eerste = toegelaat.length
    ? document.querySelector(`.paneel-kieslys-item[data-afdeling="${toegelaat[0]}"]`)
    : null;
  if (eerste) {
    eerste.click();
  } else if (toegelaat.length && typeof paneel_kieslys_wys_afdeling === "function") {
    paneel_kieslys_wys_afdeling(toegelaat[0]);
  }
}

// Nie 'n module nie — paneelbord.js roep dit direk aan.
window.paneel_vennoot_beperk = paneel_vennoot_beperk;
