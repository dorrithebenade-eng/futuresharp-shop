// paneel-bestellings-koste.js — KOSTEAFBREKING PER BESTELLING (Desember 2026).
//
// Voeg by elke bestellingkaart in die paneelbord:
//   1. die afleweringsfooi as 'n eie lyn by die items;
//   2. 'n oopklapblok "Kosteafbreking" met (a) hoe elke item se prys
//      opgebou is (lysprys, afslag, drukkoste, boekdeel) en (b) waarheen die
//      bedrag gaan (verdelings per persoon, drukkoste, aflewering,
//      Paystack-fooi, hosting, en wat in die hoofrekening oorbly).
//
// Alles kom uit wat reeds op die bestelling gestoor is (begin-betaling.js):
//   items[].prys_sent, oorspronklike_prys_sent, druk_sent, koepon_kodes,
//   reekspakket_id; verdeling { ACCT_: sent }; druk_en_aflewering_na;
//   hosting_totaal_sent; afleweringskoste_sent; aflewering.metode.
// Die Paystack-fooi word nie gestoor nie en word hier beraam soos in
// netlify/functions/_paystack-koste.js: (2,9% + R1) plus 15% BTW.
//
// HOE DIT INHAAK: omhul die globale bou_bestelling_kaart() van
// paneel-bestellings.js. MOET NA paneel-bestellings.js GELAAI WORD.

(function () {
  if (typeof bou_bestelling_kaart !== "function") return;

  const METODE_NAAM = {
    koerier: "Koerier na die deur",
    pudo: "Pudo-kassie",
    paxi_vinnig: "PAXI by PEP (3-5 werksdae)",
    paxi_stadig: "PAXI by PEP (7-9 werksdae)",
    afhaal: "Afhaal in Pretoria",
  };

  let NAME = null; // ACCT_ -> naam
  let NAME_BESIG = false;
  const OOP = new Set();

  const e = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rand = (sent) => {
    const n = Math.round(Number(sent) || 0);
    const teken = n < 0 ? "−" : "";
    const [heel, sent2] = (Math.abs(n) / 100).toFixed(2).split(".");
    return `${teken}R${heel.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${sent2}`;
  };
  const fooi_sent = (totaal) => (totaal > 0 ? Math.round((0.029 * totaal + 100) * 1.15) : 0);

  function laai_name() {
    if (NAME || NAME_BESIG || typeof bou_subrekening_naam_opsoek !== "function") return;
    NAME_BESIG = true;
    bou_subrekening_naam_opsoek()
      .then((o) => {
        NAME = o || {};
        if (typeof pas_bestellings_filter_toe === "function") pas_bestellings_filter_toe();
      })
      .catch(() => (NAME = {}))
      .finally(() => (NAME_BESIG = false));
  }

  function aflewering_teks(b) {
    const a = b.aflewering || {};
    const naam = METODE_NAAM[a.metode] || "Aflewering";
    const getal = (b.items || []).filter((i) => i.formaat === "harde_kopie").length;
    return `Aflewering: ${naam}${getal ? ` (${getal} ${getal === 1 ? "boek" : "boeke"})` : ""}`;
  }

  function bou_koste(b) {
    const items = b.items || [];
    const totaal = Math.round(Number(b.totaal_sent) || 0);
    const aflewering = Math.round(Number(b.afleweringskoste_sent) || 0);
    const pakkette = {};
    (b.reekspakkette_toegepas || []).forEach((p) => (pakkette[p.pakket_id] = p.naam_af || p.naam || "reekspakket"));

    // (a) Hoe die prys bereken is.
    let s_lys = 0, s_afslag = 0, s_druk = 0, s_deel = 0;
    const item_rye = items.map((i) => {
      const prys = Math.round(Number(i.prys_sent) || 0);
      const lys = Math.round(Number(i.oorspronklike_prys_sent) || prys);
      const druk = Math.round(Number(i.druk_sent) || 0);
      const afslag = prys - lys;
      const deel = prys - druk;
      s_lys += lys; s_afslag += afslag; s_druk += druk; s_deel += deel;
      const rede = [
        ...(i.koepon_kodes || (i.koepon_kode ? [i.koepon_kode] : [])),
        ...(i.reekspakket_id ? [pakkette[i.reekspakket_id] || "reekspakket"] : []),
      ].join(" + ");
      const formaat = i.formaat === "harde_kopie" ? (i.opsie_naam || "harde kopie") : i.formaat === "leen" ? "leen" : "e-boek";
      return `<tr>
        <td>${e(i.titel)} <span class="bk-grys">(${e(formaat)})</span>${rede ? `<br><span class="bk-grys">Afslag: ${e(rede)}</span>` : ""}</td>
        <td class="bk-r">${rand(lys)}</td><td class="bk-r">${afslag ? rand(afslag) : "–"}</td>
        <td class="bk-r">${druk ? rand(druk) : "–"}</td><td class="bk-r">${rand(deel)}</td></tr>`;
    });
    if (aflewering) {
      item_rye.push(`<tr><td>${e(aflewering_teks(b))}</td><td class="bk-r">${rand(aflewering)}</td><td class="bk-r">–</td><td class="bk-r">–</td><td class="bk-r">–</td></tr>`);
    }
    const tabel_a = `
      <table class="bk-tabel bk-breed">
        <thead><tr><th>Item</th><th class="bk-r">Lysprys</th><th class="bk-r">Afslag</th><th class="bk-r">Drukkoste</th><th class="bk-r">Boekdeel</th></tr></thead>
        <tbody>${item_rye.join("")}</tbody>
        <tfoot><tr><td>Totaal</td><td class="bk-r">${rand(s_lys + aflewering)}</td><td class="bk-r">${s_afslag ? rand(s_afslag) : "–"}</td><td class="bk-r">${rand(s_druk)}</td><td class="bk-r">${rand(s_deel)}</td></tr></tfoot>
      </table>`;

    // (b) Waarheen die bedrag gaan.
    const verdeling = b.verdeling || {};
    const na_outeur = b.druk_en_aflewering_na || {};
    let s_verdeling = 0, druk_na_ander = 0, aflewering_na_ander = 0;
    const naam = (kode) => (NAME && NAME[kode]) || kode;
    const verdeling_rye = Object.entries(verdeling).map(([kode, sent]) => {
      s_verdeling += sent;
      const x = na_outeur[kode] || {};
      const druk = Math.round(Number(x.druk_sent) || 0);
      const afl = Math.round(Number(x.aflewering_sent) || 0);
      druk_na_ander += druk;
      aflewering_na_ander += afl;
      const deel = sent - druk - afl;
      const uitleg = druk || afl ? `<br><span class="bk-grys">Boekdeel ${rand(deel)}${druk ? ` · drukkoste ${rand(druk)}` : ""}${afl ? ` · aflewering ${rand(afl)}` : ""}</span>` : "";
      return `<tr><td>${e(naam(kode))} (verdeling)${uitleg}</td><td class="bk-r">${rand(sent)}</td></tr>`;
    });
    const druk_fs = s_druk - druk_na_ander;
    const aflewering_fs = aflewering - aflewering_na_ander;
    const fooi = b.paystack && b.paystack.gratis_via_koepon ? 0 : fooi_sent(totaal);
    const hosting = Math.round(Number(b.hosting_totaal_sent) || 0);
    const oor = totaal - s_verdeling - druk_fs - aflewering_fs - fooi - hosting;

    const tabel_b = `
      <table class="bk-tabel">
        <tbody>
          ${verdeling_rye.join("")}
          ${druk_fs ? `<tr><td>Drukkoste (bly in die hoofrekening, vir die drukker)</td><td class="bk-r">${rand(druk_fs)}</td></tr>` : ""}
          ${aflewering_fs ? `<tr><td>Aflewering (bly in die hoofrekening, vir die koerier)</td><td class="bk-r">${rand(aflewering_fs)}</td></tr>` : ""}
          <tr><td>Paystack-fooi (beraam: 2,9% + R1, plus BTW)</td><td class="bk-r">${rand(fooi)}</td></tr>
          <tr><td>Hosting</td><td class="bk-r">${rand(hosting)}</td></tr>
          <tr><td>Oor in die hoofrekening ná alles</td><td class="bk-r ${oor < 0 ? "bk-negatief" : ""}">${rand(oor)}</td></tr>
        </tbody>
        <tfoot><tr><td>Koper het betaal</td><td class="bk-r">${rand(totaal)}</td></tr></tfoot>
      </table>
      ${b.split_fout ? `<p class="bk-waarskuwing">Die verdeling het nie by Paystack deurgegaan nie. Die volle bedrag is in die hoofrekening, en die verdelings hierbo is nog verskuldig.</p>` : ""}`;

    const oop = OOP.has(b.bestelnommer);
    return `
      <details class="bk-koste" data-bestelnommer="${e(b.bestelnommer)}"${oop ? " open" : ""}>
        <summary>Kosteafbreking</summary>
        <div class="bk-binne">
          <div><h4>Hoe die prys bereken is</h4><div class="bk-rol">${tabel_a}</div></div>
          <div><h4>Waarheen die ${rand(totaal)} gaan</h4><div class="bk-rol">${tabel_b}</div></div>
        </div>
      </details>`;
  }

  const oorspronklik = bou_bestelling_kaart;
  bou_bestelling_kaart = function (b) {
    let html = oorspronklik(b);
    if (!b || !Array.isArray(b.items)) return html;
    laai_name();
    const aflewering = Math.round(Number(b.afleweringskoste_sent) || 0);
    if (aflewering > 0) {
      html = html.replace(
        /<\/ul>/,
        `<li>${e(aflewering_teks(b))} — ${typeof formateer_prys_sent_bestelling === "function" ? formateer_prys_sent_bestelling(aflewering) : rand(aflewering)}</li></ul>`
      );
    }
    const i = html.lastIndexOf("</div>");
    return i < 0 ? html + bou_koste(b) : html.slice(0, i) + bou_koste(b) + html.slice(i);
  };

  // Onthou watter blokke oop is, sodat 'n herteken hulle nie toeslaan nie.
  document.addEventListener(
    "toggle",
    (g) => {
      const d = g.target;
      if (!(d instanceof HTMLDetailsElement) || !d.classList.contains("bk-koste")) return;
      d.open ? OOP.add(d.dataset.bestelnommer) : OOP.delete(d.dataset.bestelnommer);
    },
    true
  );
})();
