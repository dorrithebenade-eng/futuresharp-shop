// paneel-paklys.js — PAKLYS PER BESTELLING (Desember 2026).
//
// Elke bestelkaart met harde kopieë kry 'n knoppie "Paklys". Dit maak 'n
// eenvoudige blad oop om te druk en met die hand af te tik: die bestelnommer,
// vir wie, die soort versending, en elke boek op sy eie reël met 'n blokkie.
// Twee eksemplare van dieselfde boek is twee reëls. 'n Stel word uitgebrei
// na sy dele (item.pak_lys, bv. "1 × Leesboek (B5 · sagteband)").
// Geen pryse en geen e-boeke nie.
//
// HOE DIT INHAAK: omhul bou_bestelling_kaart() en sit die knoppie in die
// kaart se kop. Die bestelling self kom uit ALLE_BESTELLINGS
// (paneel-bestellings.js). MOET NA paneel-bestellings.js GELAAI WORD.

(function () {
  if (typeof bou_bestelling_kaart !== "function") return;

  const e = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const METODE = {
    koerier: "Koerier, deur tot deur",
    pudo: "Pudo-kassie",
    paxi_vinnig: "PAXI by PEP, 3 tot 5 werksdae",
    paxi_stadig: "PAXI by PEP, 7 tot 9 werksdae",
    afhaal: "Afhaal in Pretoria",
  };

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
          const naam = m ? m[2] : String(deel);
          for (let n = 0; n < aantal; n++) rye.push(`${i.titel} · ${naam}`);
        }
      } else {
        rye.push(i.opsie_naam ? `${i.titel} · ${i.opsie_naam}` : i.titel);
      }
    }
    return rye;
  }

  function versending(b) {
    const a = b.aflewering || {};
    const soort = METODE[a.metode] || "Aflewering nie gekies nie";
    if (a.metode === "koerier") {
      const adres = [a.straat, a.stad, a.provinsie, a.poskode].filter(Boolean).join(", ");
      return `${soort}: ${a.ontvanger || ""}${adres ? `, ${adres}` : ""}`;
    }
    if (a.punt) return `${soort}: ${a.punt}${a.ontvanger ? ` · vir ${a.ontvanger}` : ""}`;
    return soort;
  }

  function bou_blad(b) {
    const a = b.aflewering || {};
    const vir = a.ontvanger || (b.koper && b.koper.epos) || "";
    const rye = boekreëls(b);
    return `<!DOCTYPE html><html lang="af"><head><meta charset="utf-8">
<title>Paklys ${e(b.bestelnommer)}</title>
<style>
  @page { size: A4; margin: 15mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1d1d1b; margin: 0; font-size: 14px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  p { margin: 0 0 4px; }
  .geskenk { font-weight: bold; margin-top: 6px; }
  ul { list-style: none; padding: 0; margin: 16px 0 0; border-top: 1px solid #999; }
  li { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-bottom: 1px solid #ccc; }
  .blok { width: 16px; height: 16px; border: 2px solid #1d1d1b; border-radius: 2px; flex: none; }
</style></head><body>
<h1>${e(b.bestelnommer)}</h1>
<p>Vir: ${e(vir)}</p>
<p>Versending: ${e(versending(b))}</p>
${a.geskenk ? `<p class="geskenk">Geskenk: geen prys of faktuur in die pakkie nie</p>` : ""}
<ul>${rye.map((r) => `<li><span class="blok"></span>${e(r)}</li>`).join("")}</ul>
<script>window.onload = function () { window.print(); };<\/script>
</body></html>`;
  }

  function open_paklys(nr) {
    const lys = typeof ALLE_BESTELLINGS !== "undefined" && Array.isArray(ALLE_BESTELLINGS) ? ALLE_BESTELLINGS : [];
    const b = lys.find((x) => x.bestelnommer === nr);
    if (!b) return;
    const venster = window.open("", "_blank");
    if (!venster) {
      alert("Die blaaier het die paklys geblokkeer. Laat opspringvensters vir hierdie werf toe.");
      return;
    }
    venster.document.open();
    venster.document.write(bou_blad(b));
    venster.document.close();
  }

  const oorspronklik = bou_bestelling_kaart;
  bou_bestelling_kaart = function (b) {
    const html = oorspronklik(b);
    if (!b || !b.bevat_harde_kopie) return html;
    const knoppie = `<button type="button" class="terug-skakel paneel-paklys-knoppie" data-paklys="${e(b.bestelnommer)}">Paklys</button>`;
    return html.replace(/(<span class="paneel-status-merker[^"]*">[^<]*<\/span>)/, `$1 ${knoppie}`);
  };

  document.addEventListener("click", (g) => {
    const k = g.target.closest("[data-paklys]");
    if (!k) return;
    open_paklys(k.dataset.paklys);
  });
})();
