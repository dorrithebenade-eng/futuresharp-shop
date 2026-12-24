// paneel-bestellings-voorraad.js — VOORRAADSTATUS OP DIE BESTELKAARTE (Desember 2026).
//
// Vir betaalde bestellings wat nog nie afgehandel is nie en Dorrithé en
// Ignatius se eie boeke bevat, wys elke bestelkaart:
//   1. 'n etiket in die kop: Gereed om te stuur | Wag vir drukker |
//      Nog nie bestel nie (die boek wat die verste van gereed is);
//   2. per boek waar die boeke vandaan kom: uit voorraad, wag vir die
//      drukker (met die drukker se verwysing en datum), of nog nie bestel nie.
//
// Die toedeling gebeur bediener-kant (netlify/functions/_voorraad.js,
// per_bestelling): die oudste bestelling kry eerste van die rak, dan uit die
// oop drukkerbestellings.
//
// Bevat die bestelling net eie boeke, vervang hierdie blok die ou
// "Drukwerk: geplaas / nog nie geplaas nie"-reël, want die stelsel weet dit
// nou self. Bestellings met ander outeurs se harde kopieë hou daardie reël.
//
// HOE DIT INHAAK: omhul bou_bestelling_kaart(). MOET NA
// paneel-bestellings-koste.js GELAAI WORD.

(function () {
  if (typeof bou_bestelling_kaart !== "function") return;

  const GELDIG_MS = 30000;
  let PER_BESTELLING = null;
  let GELAAI_OP = 0;
  let BESIG = false;

  const e = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const datum = (s) => String(s || "").replace(/-/g, "/");

  const ETIKET = {
    gereed: { teks: "Gereed om te stuur", klas: "bv-gereed" },
    wag: { teks: "Wag vir drukker", klas: "bv-wag" },
    nie_bestel: { teks: "Nog nie bestel nie", klas: "bv-nie" },
  };

  function laai() {
    if (BESIG || (PER_BESTELLING && Date.now() - GELAAI_OP < GELDIG_MS)) return;
    if (typeof kry_outorisasie_kop !== "function") return;
    BESIG = true;
    Promise.resolve(kry_outorisasie_kop())
      .then((kop) => fetch("/.netlify/functions/kry-voorraad", { headers: kop }))
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((data) => {
        PER_BESTELLING = data.per_bestelling || {};
        GELAAI_OP = Date.now();
        if (typeof pas_bestellings_filter_toe === "function") pas_bestellings_filter_toe();
      })
      .catch((fout) => console.error("Kon nie die voorraadstatus laai nie:", fout))
      .finally(() => (BESIG = false));
  }

  function ry_status(r) {
    const dele = [];
    if (r.uit_voorraad) dele.push({ klas: "bv-gereed", teks: "Uit voorraad", aantal: r.uit_voorraad });
    for (const w of r.wag || []) {
      dele.push({ klas: "bv-wag", teks: `Wag vir drukker · ${w.verwysing}, bestel ${datum(w.datum)}`, aantal: w.aantal });
    }
    if (r.nie_bestel) dele.push({ klas: "bv-nie", teks: "Nog nie bestel nie", aantal: r.nie_bestel });
    // Een bron: net die status. Meer as een: elke deel met sy getal.
    if (dele.length === 1) return `<span class="${dele[0].klas}">${e(dele[0].teks)}</span>`;
    return dele.map((d) => `<span class="${d.klas}">${d.aantal} ${e(d.teks.charAt(0).toLowerCase() + d.teks.slice(1))}</span>`).join(" · ");
  }

  function bou_blok(pb) {
    const et = ETIKET[pb.status] || ETIKET.gereed;
    return `
      <div class="bv-voorraad">
        <p class="bv-titel">Voorraad: <span class="bv-etiket ${et.klas}">${et.teks}</span></p>
        <ul class="bv-lys">${pb.rye.map((r) => `<li><span>${e(r.naam)} × ${r.aantal}</span><span class="bv-status">${ry_status(r)}</span></li>`).join("")}</ul>
      </div>`;
  }

  const oorspronklik = bou_bestelling_kaart;
  bou_bestelling_kaart = function (b) {
    let html = oorspronklik(b);
    if (!b || !b.bevat_harde_kopie || b.status !== "Nuut") return html;
    laai();
    const pb = PER_BESTELLING && PER_BESTELLING[b.bestelnommer];
    if (!pb) return html;
    const et = ETIKET[pb.status] || ETIKET.gereed;
    // Etiket in die kop, langs die betaalstatus.
    html = html.replace(/(<span class="paneel-status-merker[^"]*">[^<]*<\/span>)/, `$1 <span class="bv-etiket ${et.klas}">${et.teks}</span>`);
    const blok = bou_blok(pb);
    const drukker = /<div class="paneel-bestelling-drukker">[\s\S]*?<\/div>/;
    if (pb.alles_eie && drukker.test(html)) return html.replace(drukker, blok);
    return html.replace(/<\/ul>/, `</ul>${blok}`);
  };
})();
