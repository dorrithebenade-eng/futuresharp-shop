// paneel-voorraad-toeken.js
//
// VOORRAAD TOEKEN (9 Desember 2026, sien ken-voorraad-toe.js). Op die kaart
// van 'n betaalde, oop bestelling met harde kopieë vervang dit die ou reël
// "Drukwerk: Nog nie geplaas nie" (die opgeskorte drukker-op-aanvraag-vloei)
// met "Voorraad: Nie toegeken nie" en die knoppie "Ken voorraad toe", of
// "Toegeken JJJJ/MM/DD" met "Hef op". By ander bestellings val die
// Drukwerk-reël bloot weg.
//
// HOE DIT INHAAK: omhul bou_bestelling_kaart(). MOET NA paneel-handbestelling.js
// GELAAI WORD.

(function () {
  if (typeof bou_bestelling_kaart !== "function" || typeof pas_bestellings_filter_toe !== "function") return;

  const e = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const alle = () => (typeof ALLE_BESTELLINGS !== "undefined" && Array.isArray(ALLE_BESTELLINGS) ? ALLE_BESTELLINGS : []);
  const datum = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`;
  };
  const oop = (b) => b && b.status === "Nuut" && b.bevat_harde_kopie && !(b.versending && b.versending.gestuur === true);

  function reël(b) {
    const nr = e(b.bestelnommer);
    const t = b.voorraad_toegeken;
    return `<div class="paneel-bestelling-drukker vt-reël">
      <span class="vt-stand">📚 Voorraad: ${t ? `<b class="vt-toe">✓ Toegeken ${e(datum(t.op))}</b>` : `<b class="vt-nie">Nie toegeken nie</b>`}</span>
      ${t
        ? `<button type="button" class="terug-skakel" data-vt="${nr}" data-vt-toe="0">Hef op</button>`
        : `<button type="button" class="kaart-aksie vt-knoppie" data-vt="${nr}" data-vt-toe="1">Ken voorraad toe</button>`}
      <span class="vt-status" role="status"></span>
    </div>`;
  }

  const oorspronklike_kaart = bou_bestelling_kaart;
  bou_bestelling_kaart = function (b) {
    const html = oorspronklike_kaart(b);
    if (!b || !b.bevat_harde_kopie) return html;
    const sjabloon = document.createElement("template");
    sjabloon.innerHTML = html;
    const ou = sjabloon.content.querySelector(".paneel-bestelling-drukker");
    if (!ou) return html;
    if (oop(b)) ou.outerHTML = reël(b);
    else ou.remove();
    return sjabloon.innerHTML;
  };

  document.addEventListener("click", async (g) => {
    const k = g.target.closest("[data-vt]");
    if (!k) return;
    const nr = k.dataset.vt;
    const toegeken = k.dataset.vtToe === "1";
    const status = k.parentElement.querySelector(".vt-status");
    k.disabled = true;
    if (status) status.textContent = "";
    try {
      const kop = await Promise.resolve(kry_outorisasie_kop());
      const resp = await fetch("/.netlify/functions/ken-voorraad-toe", {
        method: "POST",
        headers: { ...kop, "Content-Type": "application/json" },
        body: JSON.stringify({ bestelnommer: nr, toegeken }),
      });
      if (!resp.ok) throw new Error(await resp.text());
      const { voorraad_toegeken } = await resp.json();
      const b = alle().find((x) => x.bestelnommer === nr);
      if (b) b.voorraad_toegeken = voorraad_toegeken;
      pas_bestellings_filter_toe();
    } catch (fout) {
      if (status) status.textContent = "Kon nie stoor nie: " + (fout.message || fout);
      k.disabled = false;
    }
  });

  const styl = document.createElement("style");
  styl.textContent = `
    .vt-reël { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    .vt-reël .kaart-aksie { margin: 0; }
    .vt-toe { color: var(--teal, #3A8679); }
    .vt-nie { color: var(--koraal, #E8553D); }
    .vt-status { flex-basis: 100%; font-size: 13px; color: var(--koraal, #E8553D); }
    .vt-status:empty { display: none; }
  `;
  document.head.appendChild(styl);
})();
