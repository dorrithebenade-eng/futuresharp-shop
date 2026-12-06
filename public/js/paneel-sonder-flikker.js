// paneel-sonder-flikker.js — die paneelbord verskyn in een keer.
//
// Die kop word in stappe gebou: eers die smal mini-kop uit die HTML, dan die
// groot Admin-banier (admin-kop.js) en die areapille. Die hoofdeel bly
// versteek tot die aanmelding klaar is (paneelbord.js stel dan
// #paneel-hoof se visibility op "visible"). Die kop was intussen sigbaar,
// sodat die blad met elke stap gespring het.
//
// Hierdie lêer hou die kop en die hoofdeel saam versteek. Sodra paneelbord.js
// die hoofdeel wys, wag dit vir die lettertipes (hoogstens 1 sekonde) en twee
// skermverversings, sodat die laaste stukke van die kop hul plek inneem, en
// wys dan alles tegelyk. Ná 6 sekondes word alles in elk geval gewys.
(function () {
  const styl = document.createElement("style");
  styl.id = "paneel-sonder-flikker";
  styl.textContent = "header.mini-kop, #paneel-hoof { visibility: hidden !important; }";
  document.head.appendChild(styl);

  let klaar = false;
  function wys() {
    if (klaar) return;
    klaar = true;
    styl.remove();
  }
  function wys_ná_lettertipes() {
    const lettertipes = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    Promise.race([lettertipes, new Promise((r) => setTimeout(r, 1000))]).then(() => {
      requestAnimationFrame(() => requestAnimationFrame(wys));
    });
  }

  setTimeout(wys, 6000);

  document.addEventListener("DOMContentLoaded", () => {
    const hoof = document.getElementById("paneel-hoof");
    if (!hoof) return wys();
    const is_sigbaar = () => hoof.style.visibility === "visible";
    if (is_sigbaar()) return wys_ná_lettertipes();
    const waarnemer = new MutationObserver(() => {
      if (is_sigbaar()) {
        waarnemer.disconnect();
        wys_ná_lettertipes();
      }
    });
    waarnemer.observe(hoof, { attributes: true, attributeFilter: ["style"] });
  });
})();
