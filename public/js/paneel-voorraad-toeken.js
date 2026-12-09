// paneel-voorraad-toeken.js
//
// VOORRAAD TOEKEN (9 Desember 2026, sien ken-voorraad-toe.js). Op die kaart
// van 'n betaalde, oop bestelling met harde kopieë vervang dit die ou reël
// "Drukwerk: Nog nie geplaas nie" (die opgeskorte drukker-op-aanvraag-vloei)
// met "Voorraad: Nie toegeken nie" en die knoppie "Ken voorraad toe", of
// "Toegeken JJJJ/MM/DD" met "Hef op". By ander bestellings val die
// Drukwerk-reël bloot weg.
//
// STAND PER BOEK (9 Des 2026): onder die reël 'n blokkie met waar elke boek
// vandaan kom (op die rak, by die drukker, of nog te bestel), uit
// kry-voorraad.js se per_bestelling. Bo-aan: Kan nou gepak word, Wag vir die
// drukker, of Kan nie uitgevoer word nie.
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
  // Die stand per bestelling, een keer gelaai en weer ná elke toekenning.
  let STAND = null;
  let STAND_BESIG = false;
  async function laai_stand() {
    if (STAND_BESIG) return;
    STAND_BESIG = true;
    try {
      const kop = await Promise.resolve(kry_outorisasie_kop());
      const resp = await fetch("/.netlify/functions/kry-voorraad", { headers: kop });
      if (!resp.ok) throw new Error(await resp.text());
      STAND = (await resp.json()).per_bestelling || {};
      pas_bestellings_filter_toe();
    } catch (fout) {
      console.error("Kon nie die voorraadstand laai nie:", fout);
      STAND = STAND || {};
    } finally {
      STAND_BESIG = false;
    }
  }

  function stand_blok(b) {
    if (!STAND) return `<div class="vt-blok vt-blok-laai">Voorraadstand word gelaai …</div>`;
    const rye = STAND[b.bestelnommer];
    if (!rye || !rye.length) return "";
    const kort = rye.some((r) => r.kort > 0);
    const wag = rye.some((r) => r.drukker > 0);
    const [klas, opskrif] = kort
      ? ["vt-blok-kort", "Kan nie uitgevoer word nie: boeke moet nog bestel word"]
      : wag
      ? ["vt-blok-wag", "Wag vir die drukker"]
      : ["vt-blok-gereed", "Kan nou gepak word"];
    const merk = (r) => [
      r.rak ? `<span class="vt-merk vt-merk-rak">✓ ${r.rak} op die rak</span>` : "",
      r.drukker ? `<span class="vt-merk vt-merk-drukker">⏳ ${r.drukker} by drukker${r.kwotasies.length ? ` (${e(r.kwotasies.join(", "))})` : ""}</span>` : "",
      r.kort ? `<span class="vt-merk vt-merk-kort">✗ ${r.kort} moet nog bestel word</span>` : "",
    ].join("");
    return `<div class="vt-blok ${klas}">
      <div class="vt-blok-kop">${opskrif}</div>
      <ul class="vt-boeke">${rye.map((r) => `<li><span class="vt-boek">${e(r.naam)}</span><span class="vt-merke">${merk(r)}</span></li>`).join("")}</ul>
    </div>`;
  }

  // Net betaalde bestellings kry voorraad: 'n handbestelling wat nog nie
  // betaal is nie, kry eers die knoppie ná "Merk betaal".
  const oop = (b) => b && b.status === "Nuut" && b.bevat_harde_kopie && !(b.versending && b.versending.gestuur === true)
    && !(b.paystack && b.paystack.buite_winkel && !b.paystack.geverifieer);

  function reël(b) {
    const nr = e(b.bestelnommer);
    const t = b.voorraad_toegeken;
    return `<div class="vt-houer"><div class="paneel-bestelling-drukker vt-reël">
      <span class="vt-stand">📚 Voorraad: ${t ? `<b class="vt-toe">✓ Toegeken ${e(datum(t.op))}</b>` : `<b class="vt-nie">Nie toegeken nie</b>`}</span>
      ${t
        ? `<button type="button" class="terug-skakel" data-vt="${nr}" data-vt-toe="0">Hef op</button>`
        : `<button type="button" class="kaart-aksie vt-knoppie" data-vt="${nr}" data-vt-toe="1">Ken voorraad toe</button>`}
      <span class="vt-status" role="status"></span>
    </div>${stand_blok(b)}</div>`;
  }

  const oorspronklike_kaart = bou_bestelling_kaart;
  bou_bestelling_kaart = function (b) {
    const html = oorspronklike_kaart(b);
    if (!b || !b.bevat_harde_kopie) return html;
    if (STAND === null && oop(b)) setTimeout(laai_stand, 0);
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
      laai_stand();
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
    .vt-blok { margin: 8px 0 10px; border: 1px solid #EDEBE6; border-left: 4px solid #C4C4C0; border-radius: 8px; padding: 10px 14px; background: #FAFAF8; }
    .vt-blok-laai { color: var(--grys-teks, #6E6A63); font-size: 13px; }
    .vt-blok-gereed { border-left-color: var(--teal, #3A8679); background: #F3F9F7; }
    .vt-blok-wag { border-left-color: var(--amber, #F1BD43); background: #FFFBF0; }
    .vt-blok-kort { border-left-color: var(--koraal, #E8553D); background: #FEF4F1; }
    .vt-blok-kop { font-weight: 600; font-size: 14px; margin: 0 0 6px; }
    .vt-blok-gereed .vt-blok-kop { color: var(--teal, #3A8679); }
    .vt-blok-wag .vt-blok-kop { color: #A16A00; }
    .vt-blok-kort .vt-blok-kop { color: var(--koraal, #E8553D); }
    .vt-boeke { list-style: none; margin: 0; padding: 0; }
    .vt-boeke li { display: flex; justify-content: space-between; align-items: center; gap: 6px 12px; flex-wrap: wrap; padding: 5px 0; border-top: 1px solid rgba(0,0,0,0.06); font-size: 13.5px; }
    .vt-boeke li:first-child { border-top: 0; }
    .vt-boek { flex: 1 1 240px; min-width: 0; }
    .vt-merke { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
    .vt-merk { font-size: 12.5px; font-weight: 600; border-radius: 999px; padding: 2px 10px; white-space: nowrap; }
    .vt-merk-rak { background: #E8F4F1; color: #2E6E63; }
    .vt-merk-drukker { background: #FDF5DF; color: #8A5A00; }
    .vt-merk-kort { background: #FDECE7; color: #B83A24; }
    @media (max-width: 640px) {
      .vt-merke { justify-content: flex-start; }
      .vt-boek { flex-basis: 100%; }
    }
  `;
  document.head.appendChild(styl);
})();
