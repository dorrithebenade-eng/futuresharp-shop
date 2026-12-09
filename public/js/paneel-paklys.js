// paneel-paklys.js — PAKLYSTE (Desember 2026).
//
// Om met die hand af te tik terwyl die boeke gepak word. Elke paklys is 'n
// blok met 'n raam: die bestelnommer, die betaaldatum, vir wie, die soort
// versending, en elke boek op sy eie reël met 'n blokkie. Twee eksemplare van
// dieselfde boek is twee reëls; 'n stel word in sy dele opgedeel
// (item.pak_lys, bv. "1 × Leesboek (B5 · sagteband)"). Geen pryse en geen
// e-boeke nie. Die bestellings volg onder mekaar oor die volle breedte van
// A4, elk 'n blok wat nie oor 'n bladsy breek nie.
//
// TWEE KNOPPIES
//   - Bo-aan Bestellings: "Druk nuwe paklyste (n)" druk al die betaalde,
//     nog nie afgehandelde harde-kopie-bestellings waarvan die paklys nog nie
//     gedruk is nie.
//   - Op elke kaart: "Paklys", of ná die druk 'n merk "Paklys gedruk
//     JJJJ/MM/DD" en "Druk weer".
// Gedruk = die drukvenster is oopgemaak. Die stelsel stoor dit op die
// bestelling (bestelling.paklys = { gedruk_op, deur }, merk-paklys.js).
//
// HOE DIT INHAAK: omhul bou_bestelling_kaart() en pas_bestellings_filter_toe().
// MOET NA paneel-bestellings.js, -afhandel.js en -koste.js GELAAI WORD.

(function () {
  if (typeof bou_bestelling_kaart !== "function" || typeof pas_bestellings_filter_toe !== "function") return;

  const e = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const datum = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`;
  };
  const alle = () => (typeof ALLE_BESTELLINGS !== "undefined" && Array.isArray(ALLE_BESTELLINGS) ? ALLE_BESTELLINGS : []);

  const METODE = {
    koerier: "Koerier, deur tot deur",
    pudo: "Pudo-kassie",
    paxi_vinnig: "PAXI by PEP, 3 tot 5 werksdae",
    paxi_stadig: "PAXI by PEP, 7 tot 9 werksdae",
    afhaal: "Afhaal in Pretoria",
  };

  // Betaal, harde kopie, nog nie afgehandel nie, paklys nog nie gedruk nie.
  const is_nuut_om_te_pak = (b) =>
    b && b.status === "Nuut" && b.bevat_harde_kopie && !(b.versending && b.versending.gestuur === true) && !b.paklys;

  // Een reël per fisiese boek.
  function boekreëls(b) {
    const rye = [];
    for (const i of b.items || []) {
      if (!i || i.formaat !== "harde_kopie") continue;
      const dele = Array.isArray(i.pak_lys) ? i.pak_lys : [];
      if (dele.length) {
        for (const deel of dele) {
          const m = String(deel).match(/^\s*(\d+)\s*[×x]\s*(.+)$/);
          const aantal = m ? Math.max(1, Number(m[1])) : 1;
          for (let n = 0; n < aantal; n++) rye.push(`${i.titel} · ${m ? m[2] : deel}`);
        }
      } else {
        rye.push(i.opsie_naam ? `${i.titel} · ${i.opsie_naam}` : i.titel);
      }
    }
    return rye;
  }

  function versending(b) {
    const a = b.aflewering || {};
    const soort = METODE[a.metode] || "Nie gekies nie";
    if (a.metode === "koerier") {
      const adres = [a.straat, a.stad, a.provinsie, a.poskode].filter(Boolean).join(", ");
      return adres ? `${soort}: ${adres}` : soort;
    }
    return a.punt ? `${soort}: ${a.punt}` : soort;
  }

  function vir(b) {
    const a = b.aflewering || {};
    if (a.ontvanger) return a.ontvanger + (a.selfoon ? ` · ${a.selfoon}` : "");
    const k = b.koper || {};
    return [k.epos, k.selfoonnommer].filter(Boolean).join(" · ");
  }

  function bou_blok(b) {
    const a = b.aflewering || {};
    const rye = boekreëls(b);
    return `<section class="pak">
      <div class="kop">
        <span class="nr">${e(b.bestelnommer)}</span>
        <span class="soort">${e(versending(b))}</span>
        <span class="dat">Betaal ${e(datum(b.geskep_op))}</span>
      </div>
      <div class="vir"><span>Vir:</span> ${e(vir(b))}${a.geskenk ? `<strong class="geskenk">Geskenk: geen prys of faktuur in die pakkie nie</strong>` : ""}</div>
      <table class="boeke">
        ${rye.map((r, i) => `<tr><td class="blokkol"><span class="blok"></span></td><td class="nommer">${i + 1}</td><td>${e(r)}</td></tr>`).join("")}
      </table>
      <div class="voet">
        <span>${rye.length} ${rye.length === 1 ? "boek" : "boeke"}</span>
        <span class="lyn">Gepak deur</span>
        <span class="lyn kort">Datum</span>
      </div>
    </section>`;
  }

  function bou_blad(bestellings) {
    const vandag = datum(new Date().toISOString());
    const boeke = bestellings.reduce((s, b) => s + boekreëls(b).length, 0);
    return `<!DOCTYPE html><html lang="af"><head><meta charset="utf-8">
<title>Paklyste ${e(vandag)}</title>
<style>
  /* KANTLYNE (9 Des 2026): nie via @page nie. As die drukvenster se
     kantlyne op "Geen" staan, ignoreer Chrome @page se kantlyne en loop die
     druk tot op die rand. Die kante kom dus van die body se padding, en bo en
     onder van 'n tabel se thead/tfoot, wat Chrome op elke bladsy herhaal. */
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1d1d1b; margin: 0; padding: 0 20mm; font-size: 11pt; }
  @media screen { body { max-width: 210mm; margin: 0 auto; } }
  .rand { width: 100%; border-collapse: collapse; }
  .rand > thead > tr > td, .rand > tfoot > tr > td, .rand > tbody > tr > td { padding: 0; }
  .rand-bo { height: 20mm; }
  .rand-onder { height: 22mm; }
  .bladkop { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #1d1d1b; padding-bottom: 3mm; margin-bottom: 5mm; }
  .bladkop h1 { font-size: 15pt; margin: 0; }
  .bladkop span { font-size: 9.5pt; color: #555; }
  .pak { border: 1px solid #1d1d1b; margin: 0 0 5mm; break-inside: avoid; page-break-inside: avoid; }
  .kop { display: flex; gap: 6mm; align-items: baseline; background: #eeeeec; padding: 2.2mm 3.5mm; border-bottom: 1px solid #1d1d1b;
         -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .nr { font-size: 12pt; font-weight: bold; white-space: nowrap; }
  .soort { flex: 1; font-weight: bold; }
  .dat { font-size: 9.5pt; color: #444; white-space: nowrap; }
  .vir { padding: 2mm 3.5mm; font-size: 10pt; border-bottom: 1px solid #ccc; }
  .vir span { color: #555; }
  .geskenk { display: block; margin-top: 1mm; }
  .boeke { width: 100%; border-collapse: collapse; }
  .boeke td { padding: 1.8mm 3.5mm 1.8mm 0; border-bottom: 1px solid #ddd; vertical-align: middle; line-height: 1.25; }
  .boeke tr:last-child td { border-bottom: 0; }
  .blokkol { width: 11mm; padding-left: 3.5mm !important; }
  .blok { display: block; width: 4.2mm; height: 4.2mm; border: 1.5px solid #1d1d1b; }
  .nommer { width: 7mm; color: #777; font-size: 9.5pt; }
  .voet { display: flex; gap: 8mm; align-items: flex-end; padding: 2.5mm 3.5mm 3mm; border-top: 1px solid #1d1d1b; font-size: 9.5pt; color: #444; }
  .voet span:first-child { flex: 1; }
  .lyn { width: 55mm; border-bottom: 1px solid #777; padding-bottom: 4mm; }
  .lyn.kort { width: 32mm; }
</style></head><body>
<table class="rand"><thead><tr><td><div class="rand-bo"></div></td></tr></thead><tfoot><tr><td><div class="rand-onder"></div></td></tr></tfoot><tbody><tr><td>
<div class="bladkop"><h1>Paklyste</h1><span>Future Shop · ${e(vandag)} · ${bestellings.length} ${bestellings.length === 1 ? "bestelling" : "bestellings"}, ${boeke} ${boeke === 1 ? "boek" : "boeke"}</span></div>
${bestellings.map(bou_blok).join("")}
</td></tr></tbody></table>
<script>window.onload = function () { window.print(); };<\/script>
</body></html>`;
  }

  async function druk(bestellings) {
    if (!bestellings.length) return;
    const venster = window.open("", "_blank");
    if (!venster) {
      alert("Die blaaier het die paklys geblokkeer. Laat opspringvensters vir hierdie werf toe.");
      return;
    }
    venster.document.open();
    venster.document.write(bou_blad(bestellings));
    venster.document.close();
    try {
      const kop = await Promise.resolve(kry_outorisasie_kop());
      const resp = await fetch("/.netlify/functions/merk-paklys", {
        method: "POST",
        headers: { ...kop, "Content-Type": "application/json" },
        body: JSON.stringify({ bestelnommers: bestellings.map((b) => b.bestelnommer) }),
      });
      if (!resp.ok) throw new Error(await resp.text());
      const { paklys } = await resp.json();
      for (const b of alle()) if (paklys[b.bestelnommer]) b.paklys = paklys[b.bestelnommer];
      pas_bestellings_filter_toe();
    } catch (fout) {
      console.error("Kon nie die paklys as gedruk merk nie:", fout);
    }
  }

  // Knoppie of merk op elke kaart.
  const oorspronklike_kaart = bou_bestelling_kaart;
  bou_bestelling_kaart = function (b) {
    const html = oorspronklike_kaart(b);
    // Handbestelling wat reeds afgehaal is: geen paklys nodig nie.
    if (!b || !b.bevat_harde_kopie || (b.paklys && b.paklys.nie_nodig)) return html;
    const nr = e(b.bestelnommer);
    const merk = b.paklys
      ? `<span class="paklys-merk">✓ Paklys gedruk ${e(datum(b.paklys.gedruk_op))}</span> <button type="button" class="terug-skakel paklys-knoppie" data-paklys="${nr}">Druk weer</button>`
      : `<button type="button" class="terug-skakel paklys-knoppie" data-paklys="${nr}">Paklys</button>`;
    return html.replace(/(<span class="paneel-status-merker[^"]*">[^<]*<\/span>)/, `$1 ${merk}`);
  };

  // Knoppie bo-aan die lys.
  const oorspronklike_filter = pas_bestellings_filter_toe;
  pas_bestellings_filter_toe = function () {
    const r = oorspronklike_filter.apply(this, arguments);
    const lys = document.getElementById("paneel-bestellings-lys");
    if (lys) {
      let balk = document.getElementById("paklys-balk");
      if (!balk) {
        balk = document.createElement("div");
        balk.id = "paklys-balk";
        balk.className = "paklys-balk";
        lys.parentNode.insertBefore(balk, lys);
      }
      const n = alle().filter(is_nuut_om_te_pak).length;
      balk.innerHTML = n
        ? `<button type="button" class="kaart-aksie" data-paklys-nuut="1">Druk nuwe paklyste (${n})</button>`
        : `<span class="paklys-merk">Alle paklyste is gedruk.</span>`;
    }
    return r;
  };

  document.addEventListener("click", (g) => {
    if (g.target.closest("[data-paklys-nuut]")) {
      druk(alle().filter(is_nuut_om_te_pak).sort((a, b) => String(a.geskep_op).localeCompare(String(b.geskep_op))));
      return;
    }
    const k = g.target.closest("[data-paklys]");
    if (!k) return;
    const b = alle().find((x) => x.bestelnommer === k.dataset.paklys);
    if (b) druk([b]);
  });

  // Klein styl vir die merk en die balk.
  const styl = document.createElement("style");
  styl.textContent = ".paklys-merk{color:#2A7F72;font-size:13px;font-weight:600;white-space:nowrap}.paklys-balk{margin:0 0 12px}";
  document.head.appendChild(styl);
})();
