// paneel-voorraad.js — die "Voorraad"-oortjie (Desember 2026).
//
// Wys per voorraad-eenheid wat op die rak is, wat vir betaalde bestellings
// uitgehou word, wat beskikbaar is en wat by die drukker bestel moet word.
// Die berekening gebeur bediener-kant (netlify/functions/_voorraad.js).
//
// Een vorm dek drie soorte inskrywings: ontvang van die drukker, 'n telling
// (die getal wat werklik op die rak is) en 'n aanpassing. Die getalle word per
// ry in die tabel ingetik en saam gestoor.
//
// kry_outorisasie_kop() kom van paneelbord.js.

(function () {
  const AFDELING = "voorraad";
  let EENHEDE = [];
  let OOP_GESKIEDENIS = new Set();

  const e = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (s) => document.querySelector(s);

  function vandag() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function datum_vertoon(s) {
    if (!s) return "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.replace(/-/g, "/");
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`;
  }
  function getal(n) {
    return n == null ? "–" : String(n);
  }

  const SOORT_NAAM = { ontvang: "Voorraadontvangs", telling: "Voorraadopname", aanpassing: "Voorraadaanpassing" };
  const GROEP_NAAM = (e) => e.reeks ? e.reeks.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Ander titels";

  function bou_skelet() {
    const afd = document.querySelector(`[data-afdeling-inhoud="${AFDELING}"]`);
    if (!afd || afd.dataset.gebou) return;
    afd.dataset.gebou = "1";
    afd.innerHTML = `
      <div class="paneel-afdeling-kop">
        <h2 class="paneel-afdeling-titel">Voorraad</h2>
        <button type="button" id="vr-bestellys-knoppie" class="kaart-aksie">Herbestellys</button>
      </div>
      <p class="paneel-hulp-teks">Voorraad op hande = laaste voorraadopname + ontvangs − uitgereik (bestellings afgehandel ná die opname). Gereserveer = betaalde bestellings, nog nie uitgereik nie. Herbestel = gereserveer + herbestelvlak − voorraad op hande. Onbetaalde bestellings word nie gereserveer nie.</p>
      <div id="vr-opsomming" class="vr-opsomming"></div>

      <div id="vr-bestellys" class="vr-bestellys" hidden>
        <label class="veld-etiket" for="vr-bestellys-teks">Herbestellys</label>
        <textarea id="vr-bestellys-teks" class="veld-invoer" rows="10" readonly></textarea>
        <div class="vr-knoppies">
          <button type="button" id="vr-bestellys-kopieer" class="kaart-aksie">Kopieer</button>
          <button type="button" id="vr-bestellys-sluit" class="terug-skakel">Sluit</button>
        </div>
      </div>

      <form id="vr-vorm" class="vr-vorm" autocomplete="off">
        <div class="vr-vorm-velde">
          <label class="vr-veld"><span>Transaksie</span>
            <select id="vr-soort" class="veld-invoer">
              <option value="ontvang">Voorraadontvangs</option>
              <option value="telling">Voorraadopname</option>
              <option value="aanpassing">Voorraadaanpassing (+ / −)</option>
            </select>
          </label>
          <label class="vr-veld"><span>Datum</span><input type="date" id="vr-datum" class="veld-invoer"></label>
          <label class="vr-veld"><span>Faktuurnommer</span><input type="text" id="vr-faktuur" class="veld-invoer" maxlength="60"></label>
          <label class="vr-veld vr-veld-breed"><span>Nota</span><input type="text" id="vr-nota" class="veld-invoer" maxlength="200"></label>
        </div>
        <p class="paneel-hulp-teks vr-vorm-hulp" id="vr-vorm-hulp"></p>
        <div class="vr-tabel-houer">
          <table class="vr-tabel">
            <thead><tr>
              <th>Titel (harde kopie)</th>
              <th class="vr-r">Op hande</th>
              <th class="vr-r">Gereserveer</th>
              <th class="vr-r">Beskikbaar</th>
              <th class="vr-r">Onbetaal</th>
              <th class="vr-r">Herbestelvlak</th>
              <th class="vr-r">Herbestel</th>
              <th class="vr-r" id="vr-invoer-kop">Ontvang</th>
            </tr></thead>
            <tbody id="vr-lyf"><tr><td colspan="8" class="stelsel-boodskap">Word gelaai …</td></tr></tbody>
          </table>
        </div>
        <div class="vr-knoppies">
          <button type="submit" id="vr-stoor" class="kaart-aksie">Boek transaksie</button>
          <span id="vr-status" class="vr-status" role="status"></span>
        </div>
      </form>`;

    $("#vr-datum").value = vandag();
    $("#vr-soort").addEventListener("change", werk_vorm_by);
    $("#vr-vorm").addEventListener("submit", stoor_bewegings);
    $("#vr-bestellys-knoppie").addEventListener("click", wys_bestellys);
    $("#vr-bestellys-sluit").addEventListener("click", () => ($("#vr-bestellys").hidden = true));
    $("#vr-bestellys-kopieer").addEventListener("click", async () => {
      const teks = $("#vr-bestellys-teks");
      try {
        await navigator.clipboard.writeText(teks.value);
        $("#vr-bestellys-kopieer").textContent = "Gekopieer";
      } catch {
        teks.select();
      }
    });
    $("#vr-lyf").addEventListener("change", hanteer_minimum);
    $("#vr-lyf").addEventListener("click", hanteer_klik);
    werk_vorm_by();
  }

  function werk_vorm_by() {
    const soort = $("#vr-soort").value;
    const etiket = { ontvang: "Ontvang", telling: "Getel", aanpassing: "Aanpassing" }[soort];
    $("#vr-invoer-kop").textContent = etiket;
    document.querySelectorAll(".vr-invoer-sel").forEach((td) => (td.dataset.l = etiket));
    $("#vr-vorm-hulp").textContent = {
      ontvang: "Hoeveelheid per titel volgens die drukker se faktuur.",
      telling: "Getelde hoeveelheid per titel. Die opname vervang die vorige saldo.",
      aanpassing: "Positief of negatief, bv. −1 vir beskadigde of afgeskryfde voorraad.",
    }[soort];
    $("#vr-faktuur").disabled = soort !== "ontvang";
    document.querySelectorAll(".vr-invoer").forEach((i) => {
      i.min = soort === "aanpassing" ? "" : "0";
    });
  }

  function bou_ry(r) {
    const kort = r.beskikbaar != null && r.beskikbaar < 0;
    const geskiedenis_oop = OOP_GESKIEDENIS.has(r.sleutel);
    const reservasies = r.reservasies.map((x) => `${e(x.bestelnommer)} (${x.aantal})`).join(", ");
    const onbetaal = r.onbetaal_lys.map((x) => `${e(x.bestelnommer)} (${x.aantal})`).join(", ");
    return `
      <tr class="${r.aktief ? "" : "vr-onaktief"}">
        <td class="vr-titel">
          <span class="vr-titel-naam">${e(r.titel)}</span>
          ${r.item_naam ? `<span class="vr-titel-item">${e(r.item_naam)}</span>` : ""}
          <span class="vr-titel-onder">
            ${r.aktief ? "" : `<span class="vr-merk">onaktief</span>`}
            <button type="button" class="vr-geskiedenis-knoppie terug-skakel" data-sleutel="${e(r.sleutel)}">${geskiedenis_oop ? "Versteek" : "Transaksies"}</button>
          </span>
        </td>
        <td class="vr-r" data-l="Op hande">${r.getel ? getal(r.op_rak) : `<span class="vr-grys">geen opname</span>`}</td>
        <td class="vr-r" data-l="Gereserveer" title="${reservasies}">${r.gereserveer}</td>
        <td class="vr-r ${kort ? "vr-kort" : ""}" data-l="Beskikbaar">${getal(r.beskikbaar)}</td>
        <td class="vr-r vr-grys" data-l="Onbetaal" title="${onbetaal}">${r.onbetaal || "0"}</td>
        <td class="vr-r" data-l="Herbestelvlak"><input type="number" class="veld-invoer vr-minimum" min="0" step="1" inputmode="numeric" value="${r.minimum || ""}" data-sleutel="${e(r.sleutel)}" aria-label="Herbestelvlak vir ${e(r.naam)}"></td>
        <td class="vr-r ${r.bestel > 0 ? "vr-kort" : ""}" data-l="Herbestel">${r.bestel}</td>
        <td class="vr-r vr-invoer-sel" data-l="${e({ ontvang: "Ontvang", telling: "Getel", aanpassing: "Aanpassing" }[($("#vr-soort") || {}).value] || "Ontvang")}"><input type="number" class="veld-invoer vr-invoer" step="1" inputmode="numeric" data-sleutel="${e(r.sleutel)}" aria-label="Getal vir ${e(r.naam)}"></td>
      </tr>
      ${geskiedenis_oop ? bou_geskiedenis(r) : ""}`;
  }

  function bou_geskiedenis(r) {
    const lyne = [
      ...r.bewegings.map((b) => ({
        op: b.op,
        teks: `${datum_vertoon(b.datum)} · ${SOORT_NAAM[b.soort] || b.soort}: ${b.soort === "telling" ? "" : b.aantal > 0 ? "+" : ""}${b.aantal}${b.faktuur ? ` · faktuur ${e(b.faktuur)}` : ""}${b.nota ? ` · ${e(b.nota)}` : ""}`,
        skrap: `<button type="button" class="terug-skakel vr-skrap" data-sleutel="${e(r.sleutel)}" data-id="${e(b.id)}">Skrap</button>`,
      })),
      ...r.gelewer.map((g) => ({ op: g.op, teks: `${datum_vertoon(g.op)} · Uitgereik ${e(g.bestelnommer)}: −${g.aantal}`, skrap: "" })),
    ].sort((a, b) => String(b.op).localeCompare(String(a.op)));
    const inhoud = lyne.length
      ? `<ul class="vr-geskiedenis">${lyne.map((l) => `<li>${l.teks} ${l.skrap}</li>`).join("")}</ul>`
      : `<p class="vr-grys">Geen transaksies nie.</p>`;
    return `<tr class="vr-geskiedenis-ry"><td colspan="8">${inhoud}</td></tr>`;
  }

  function teken() {
    const lyf = $("#vr-lyf");
    if (!EENHEDE.length) {
      lyf.innerHTML = `<tr><td colspan="8" class="stelsel-boodskap">Geen harde kopieë in die katalogus nie.</td></tr>`;
      $("#vr-opsomming").innerHTML = "";
      return;
    }
    // Getalle wat reeds ingetik is, bly staan wanneer die tabel herteken word.
    const ingetik = {};
    document.querySelectorAll(".vr-invoer").forEach((i) => {
      if (i.value.trim() !== "") ingetik[i.dataset.sleutel] = i.value;
    });
    let groep = null;
    const html = [];
    for (const r of EENHEDE) {
      const g = GROEP_NAAM(r);
      if (g !== groep) {
        groep = g;
        html.push(`<tr class="vr-groep"><td colspan="8">${e(g)}</td></tr>`);
      }
      html.push(bou_ry(r));
    }
    lyf.innerHTML = html.join("");
    document.querySelectorAll(".vr-invoer").forEach((i) => {
      if (ingetik[i.dataset.sleutel] != null) i.value = ingetik[i.dataset.sleutel];
    });
    werk_vorm_by();

    const som = (f) => EENHEDE.reduce((s, r) => s + (Number(f(r)) || 0), 0);
    const kort_titels = EENHEDE.filter((r) => r.bestel > 0).length;
    const nie_getel = EENHEDE.filter((r) => !r.getel && r.aktief).length;
    $("#vr-opsomming").innerHTML = `
      <div><b>${som((r) => r.op_rak)}</b><span>eenhede op hande</span></div>
      <div><b>${som((r) => r.gereserveer)}</b><span>eenhede gereserveer</span></div>
      <div><b class="${kort_titels ? "vr-kort" : ""}">${kort_titels}</b><span>titels te herbestel</span></div>
      <div><b>${som((r) => r.onbetaal)}</b><span>eenhede in onbetaalde bestellings</span></div>
      ${nie_getel ? `<div><b>${nie_getel}</b><span>titels sonder voorraadopname</span></div>` : ""}`;
  }

  async function laai() {
    bou_skelet();
    const lyf = $("#vr-lyf");
    try {
      const resp = await fetch("/.netlify/functions/kry-voorraad", { headers: kry_outorisasie_kop() });
      if (!resp.ok) throw new Error(await resp.text());
      const data = await resp.json();
      EENHEDE = data.eenhede || [];
      teken();
    } catch (fout) {
      console.error("Kon nie die voorraad laai nie:", fout);
      lyf.innerHTML = `<tr><td colspan="8" class="stelsel-boodskap">Kon nie die voorraad laai nie. Probeer weer.</td></tr>`;
    }
  }

  async function pos(liggaam) {
    const resp = await fetch("/.netlify/functions/stoor-voorraad", {
      method: "POST",
      headers: { ...kry_outorisasie_kop(), "Content-Type": "application/json" },
      body: JSON.stringify(liggaam),
    });
    if (!resp.ok) throw new Error(await resp.text());
    return resp.json();
  }

  async function stoor_bewegings(gebeurtenis) {
    gebeurtenis.preventDefault();
    const status = $("#vr-status");
    const soort = $("#vr-soort").value;
    const rye = [...document.querySelectorAll(".vr-invoer")]
      .filter((i) => i.value.trim() !== "")
      .map((i) => ({ sleutel: i.dataset.sleutel, aantal: Number(i.value) }));
    if (!rye.length) {
      status.textContent = "Geen hoeveelhede ingetik nie.";
      return;
    }
    const knoppie = $("#vr-stoor");
    knoppie.disabled = true;
    status.textContent = "Word gestoor …";
    try {
      await pos({
        aksie: "bewegings",
        soort,
        datum: $("#vr-datum").value,
        faktuur: $("#vr-faktuur").value,
        nota: $("#vr-nota").value,
        rye,
      });
      $("#vr-faktuur").value = "";
      $("#vr-nota").value = "";
      document.querySelectorAll(".vr-invoer").forEach((i) => (i.value = ""));
      status.textContent = `${SOORT_NAAM[soort]} geboek: ${rye.length} ${rye.length === 1 ? "titel" : "titels"}.`;
      await laai();
    } catch (fout) {
      status.textContent = "Kon nie stoor nie: " + (fout.message || fout);
    } finally {
      knoppie.disabled = false;
    }
  }

  async function hanteer_minimum(gebeurtenis) {
    const inv = gebeurtenis.target;
    if (!inv.classList.contains("vr-minimum")) return;
    const status = $("#vr-status");
    try {
      await pos({ aksie: "minimum", sleutel: inv.dataset.sleutel, minimum: Number(inv.value || 0) });
      const r = EENHEDE.find((x) => x.sleutel === inv.dataset.sleutel);
      if (r) {
        r.minimum = Math.max(0, Math.round(Number(inv.value || 0)));
        r.bestel = Math.max(0, r.gereserveer + r.minimum - (r.op_rak || 0));
      }
      status.textContent = "Herbestelvlak gestoor.";
      teken();
    } catch (fout) {
      status.textContent = "Kon nie die herbestelvlak stoor nie: " + (fout.message || fout);
    }
  }

  async function hanteer_klik(gebeurtenis) {
    const k = gebeurtenis.target.closest("button");
    if (!k) return;
    if (k.classList.contains("vr-geskiedenis-knoppie")) {
      const s = k.dataset.sleutel;
      OOP_GESKIEDENIS.has(s) ? OOP_GESKIEDENIS.delete(s) : OOP_GESKIEDENIS.add(s);
      teken();
      return;
    }
    if (k.classList.contains("vr-skrap")) {
      if (!k.dataset.bevestig) {
        k.dataset.bevestig = "1";
        k.textContent = "Bevestig skrap";
        return;
      }
      k.disabled = true;
      try {
        await pos({ aksie: "skrap", sleutel: k.dataset.sleutel, id: k.dataset.id });
        await laai();
      } catch (fout) {
        $("#vr-status").textContent = "Kon nie skrap nie: " + (fout.message || fout);
        k.disabled = false;
      }
    }
  }

  function wys_bestellys() {
    const rye = EENHEDE.filter((r) => r.bestel > 0);
    const teks = rye.length
      ? [`Herbestelling, ${datum_vertoon(vandag())}`, "", ...rye.map((r) => `${r.naam}: ${r.bestel}`)].join("\n")
      : "Geen titels onder die herbestelvlak nie.";
    $("#vr-bestellys-teks").value = teks;
    $("#vr-bestellys-kopieer").textContent = "Kopieer";
    $("#vr-bestellys").hidden = false;
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(`.paneel-kieslys-item[data-afdeling="${AFDELING}"]`).forEach((b) => b.addEventListener("click", laai));
  });
})();
