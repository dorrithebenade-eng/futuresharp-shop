// paneel-handbestelling.js
//
// HANDBESTELLINGS (9 Desember 2026, sien skep-handbestelling.js). Op die kaart
// van 'n handbestelling wat nog nie betaal is nie: 'n datum en die knoppie
// "Merk betaal". Die geld gaan direk aan die outeur; Future Sharp se joernaal
// boek niks nie.
//
// HOE DIT INHAAK: omhul bou_bestelling_kaart(). MOET NA paneel-paklys.js
// GELAAI WORD.

(function () {
  if (typeof bou_bestelling_kaart !== "function" || typeof pas_bestellings_filter_toe !== "function") return;

  const e = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const alle = () => (typeof ALLE_BESTELLINGS !== "undefined" && Array.isArray(ALLE_BESTELLINGS) ? ALLE_BESTELLINGS : []);
  const vandag = () => {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };

  const oorspronklike_kaart = bou_bestelling_kaart;
  bou_bestelling_kaart = function (b) {
    const html = oorspronklike_kaart(b);
    if (!b || !b.paystack || !b.paystack.buite_winkel || b.paystack.geverifieer) return html;
    const nr = e(b.bestelnommer);
    const balk = `<div class="hb-betaal" data-hb="${nr}">
      <label class="hb-datum">Betaal op <input type="date" class="veld-invoer" value="${vandag()}"></label>
      <button type="button" class="kaart-aksie hb-knoppie" data-hb-betaal="${nr}">Merk betaal</button>
      <span class="hb-status" role="status"></span>
    </div>`;
    return html.replace(/(Handbestelling buite die winkel:[^<]*<\/p>)/, `$1${balk}`);
  };

  document.addEventListener("click", async (g) => {
    const k = g.target.closest("[data-hb-betaal]");
    if (!k) return;
    const nr = k.dataset.hbBetaal;
    const houer = k.closest(".hb-betaal");
    const betaal_op = (houer.querySelector('input[type="date"]').value || "").slice(0, 10);
    const status = houer.querySelector(".hb-status");
    k.disabled = true;
    status.textContent = "";
    try {
      const kop = await Promise.resolve(kry_outorisasie_kop());
      const resp = await fetch("/.netlify/functions/skep-handbestelling", {
        method: "POST",
        headers: { ...kop, "Content-Type": "application/json" },
        body: JSON.stringify({ aksie: "betaal", bestelnommer: nr, betaal_op }),
      });
      if (!resp.ok) throw new Error(await resp.text());
      const b = alle().find((x) => x.bestelnommer === nr);
      if (b) b.paystack = { ...b.paystack, geverifieer: true, geverifieer_op: `${betaal_op}T10:00:00.000Z`, bedrag_bevestig_sent: b.totaal_sent };
      pas_bestellings_filter_toe();
    } catch (fout) {
      status.textContent = "Kon nie merk nie: " + (fout.message || fout);
      k.disabled = false;
    }
  });

  const styl = document.createElement("style");
  styl.textContent = `
    .hb-betaal { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 6px 0 10px; }
    .hb-datum { font-size: 13px; color: var(--grys-teks, #6E6A63); display: flex; align-items: center; gap: 6px; }
    .hb-datum .veld-invoer { height: 36px; margin: 0; width: auto; }
    .hb-betaal .kaart-aksie { margin: 0; }
    .hb-status { font-size: 13px; color: var(--koraal, #E8553D); }
  `;
  document.head.appendChild(styl);
})();
