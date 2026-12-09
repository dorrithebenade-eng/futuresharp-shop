// paneel-onthou-afdeling.js — die paneelbord onthou waar jy was (Desember 2026).
//
// Herlaai het altyd na die verstekafdeling (Katalogus) teruggespring, ook as
// jy by Bestellings of Voorraad besig was. Hierdie lêer onthou die laaste
// afdeling in sessionStorage. Dit bly oor 'n herlaai heen, maar net in
// dieselfde blaaier-oortjie: 'n nuwe oortjie begin steeds by Katalogus.
//
// Ná 'n herlaai wag dit tot die aanmelding klaar is (paneelbord.js maak dan
// #paneel-hoof sigbaar) en klik dan self op die onthoude afdeling se
// kieslysknoppie. Dit klik, en roep nie net paneel_kieslys_wys_afdeling() nie,
// sodat die afdeling se eie laaier (bv. paneel-voorraad.js) ook loop.
//
// Dit doen niks nie as die URL 'n eie bestemming het (#my-leeskamer, of 'n
// aanmeld-token in die hash), of as die knoppie vir hierdie gebruiker
// versteek is (sy rol sien dit nie).

(function () {
  const SLEUTEL = "future_shop_paneel_afdeling";

  function lees() {
    try { return sessionStorage.getItem(SLEUTEL); } catch { return null; }
  }
  function stoor(afdeling) {
    try { sessionStorage.setItem(SLEUTEL, afdeling); } catch {}
  }

  // Onthou elke keuse.
  document.addEventListener("click", (g) => {
    const k = g.target.closest(".paneel-kieslys-item[data-afdeling]");
    if (k) stoor(k.getAttribute("data-afdeling"));
  }, true);

  function is_versteek(el) {
    for (let x = el; x && x.id !== "paneel-sy-kieslys"; x = x.parentElement) {
      if (x.hidden || getComputedStyle(x).display === "none") return true;
    }
    return false;
  }

  function herstel() {
    const afdeling = lees();
    if (!afdeling || afdeling === "katalogus") return;
    if (window.location.hash) return;
    // Net as die aanmelding geslaag het (paneelbord.js wys dan #paneel-inhoud).
    const inhoud = document.getElementById("paneel-inhoud");
    if (!inhoud || inhoud.style.display === "none") return;
    const knoppie = document.querySelector(`.paneel-kieslys-item[data-afdeling="${CSS.escape(afdeling)}"]`);
    if (!knoppie || is_versteek(knoppie)) return;
    knoppie.click();
  }

  document.addEventListener("DOMContentLoaded", () => {
    const hoof = document.getElementById("paneel-hoof");
    if (!hoof) return;
    const sigbaar = () => hoof.style.visibility === "visible";
    // Die rolle wys of versteek die kieslysknoppies saam met die aanmelding;
    // wag dus 'n oomblik ná sigbaar voor die keuse herstel word.
    const begin = () => setTimeout(herstel, 50);
    if (sigbaar()) return begin();
    const waarnemer = new MutationObserver(() => {
      if (sigbaar()) {
        waarnemer.disconnect();
        begin();
      }
    });
    waarnemer.observe(hoof, { attributes: true, attributeFilter: ["style"] });
  });
})();
