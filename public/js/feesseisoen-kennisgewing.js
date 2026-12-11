// public/js/feesseisoen-kennisgewing.js
//
// FEESSEISOEN (Desember 2026): die drukker is van 15 Desember 2026 tot
// 4 Januarie 2027 gesluit. Hierdie kennisgewing verskyn net waar 'n harde
// kopie ter sprake is: by die harde kopie op die boekblad, en by die
// afleweringsafdeling op die betaalblad. Die e-boeke word nie geraak nie.
//
// Die kennisgewing verdwyn vanself op 4 Januarie 2027; daar is niks om dan
// af te skakel nie. Die bladsye bou hul inhoud ná laai, dus wag 'n
// MutationObserver vir die regte element.

(function () {
  var TOT = new Date("2027-01-04T00:00:00+02:00");
  if (Date.now() >= TOT.getTime()) return;

  var KLAS = "feesseisoen-nota";

  function bou() {
    var p = document.createElement("p");
    p.className = KLAS;
    p.setAttribute("role", "note");
    p.textContent = t("feesseisoen_drukker_nota");
    return p;
  }

  function plaas() {
    // Boekblad: ná die harde kopie se ry.
    var hk = document.getElementById("voeg-by-mandjie-harde_kopie");
    var ry = hk && hk.closest(".produk-formaat-ry");
    if (ry && !(ry.nextElementSibling && ry.nextElementSibling.classList.contains(KLAS))) {
      ry.insertAdjacentElement("afterend", bou());
    }
    // Betaalblad: bo-aan die afleweringsafdeling, ná die nota.
    var metodes = document.querySelector(".vb-afdeling .aflewer-metodes");
    var afd = metodes && metodes.closest(".vb-afdeling");
    if (afd && !afd.querySelector("." + KLAS)) {
      afd.insertBefore(bou(), metodes);
    }
  }

  var styl = document.createElement("style");
  styl.textContent =
    "." + KLAS + "{margin:10px 0 14px;padding:12px 14px;border-radius:10px;" +
    "background:#fff6e0;border:1px solid #f0d48a;color:#5a4410;font-size:14px;line-height:1.5}" +
    "." + KLAS + "::before{content:'\\1F384  '}";
  document.head.appendChild(styl);

  plaas();
  new MutationObserver(plaas).observe(document.body, { childList: true, subtree: true });
})();
