// paneel-paklys.js — PAKLYSTE (Desember 2026).
//
// Om met die hand af te tik terwyl die boeke gepak word. Elke paklys is 'n
// blok met 'n raam: die bestelnommer, die betaaldatum, vir wie, die soort
// versending, en elke boek op sy eie reël met 'n blokkie. Twee eksemplare van
// dieselfde boek is twee reëls; 'n stel word in sy dele opgedeel
// (item.pak_lys, bv. "1 × Leesboek (B5 · sagteband)"). Geen pryse en geen
// e-boeke nie. Twee blokke langs mekaar op A4, so veel as wat op 'n blad pas.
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
    return `<section class="pak">
      <div class="kop"><span class="nr">${e(b.bestelnommer)}</span><span class="dat">Betaal ${e(datum(b.geskep_op))}</span></div>
      <table class="besonderhede">
        <tr><th>Vir</th><td>${e(vir(b))}</td></tr>
        <tr><th>Versending</th><td>${e(versending(b))}</td></tr>
      </table>
      ${a.geskenk ? `<p class="geskenk">Geskenk: geen prys of faktuur in die pakkie nie</p>` : ""}
      <ul>${boekreëls(b).map((r) => `<li><span class="blok"></span><span>${e(r)}</span></li>`).join("")}</ul>
      <div class="voet"><span>Gepak deur</span><span>Datum</span></div>
    </section>`;
  }

  function bou_blad(bestellings) {
    return `<!DOCTYPE html><html lang="af"><head><meta charset="utf-8">
<title>Paklyste ${e(datum(new Date().toISOString()))}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1d1d1b; margin: 0; font-size: 13px; }
  @media screen { body { padding: 12mm; } }
  .pak { display: inline-block; vertical-align: top; width: calc(50% - 6mm); margin: 0 0 6mm; border: 1.5px solid #1d1d1b;
         border-radius: 5px; padding: 4mm 4.5mm; break-inside: avoid; page-break-inside: avoid; }
  .pak:nth-of-type(odd) { margin-right: 6mm; }
  .kop { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1.5px solid #1d1d1b; padding-bottom: 2mm; margin-bottom: 2mm; }
  .nr { font-size: 16px; font-weight: bold; }
  .dat { font-size: 11px; color: #555; }
  .besonderhede { border-collapse: collapse; width: 100%; }
  .besonderhede th { text-align: left; font-weight: normal; color: #555; width: 22mm; vertical-align: top; padding: 0.5mm 0; }
  .besonderhede td { padding: 0.5mm 0; }
  .geskenk { font-weight: bold; margin: 1.5mm 0 0; }
  ul { list-style: none; padding: 0; margin: 3mm 0 0; }
  li { display: flex; gap: 3mm; align-items: flex-start; padding: 2mm 0; border-top: 1px solid #ccc; line-height: 1.3; }
  .blok { width: 4mm; height: 4mm; border: 1.6px solid #1d1d1b; border-radius: 1px; flex: none; margin-top: 0.3mm; }
  .voet { display: flex; gap: 4mm; margin-top: 3mm; font-size: 11px; color: #555; }
  .voet span { flex: 1; border-bottom: 1px solid #999; padding-bottom: 4mm; }
</style></head><body>
${bestellings.map(bou_blok).join("")}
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
    if (!b || !b.bevat_harde_kopie) return html;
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
