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

  const SOORT_NAAM = { ontvang: "Ontvang van drukker", telling: "Telling", aanpassing: "Aanpassing" };
  const GROEP_NAAM = (e) => e.reeks ? e.reeks.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Ander boeke";

  function bou_skelet() {
    const afd = document.querySelector(`[data-afdeling-inhoud="${AFDELING}"]`);
    if (!afd || afd.dataset.gebou) return;
    afd.dataset.gebou = "1";
    afd.innerHTML = `
      <div class="paneel-afdeling-kop">
        <h2 class="paneel-afdeling-titel">Voorraad</h2>
        <button type="button" id="vr-bestellys-knoppie" class="kaart-aksie">Maak bestellys vir die drukker</button>
      </div>
      <p class="paneel-hulp-teks">Op die rak: die laaste telling, plus wat ontvang is, min wat ná die telling as afgehandel gemerk is. Uitgehou: betaalde bestellings wat nog nie afgehandel is nie. Bestel: uitgehou plus die minimum, min wat op die rak is. Onbetaal tel nie mee nie.</p>
      <div id="vr-opsomming" class="vr-opsomming"></div>

      <div id="vr-bestellys" class="vr-bestellys" hidden>
        <label class="veld-etiket" for="vr-bestellys-teks">Bestellys</label>
        <textarea id="vr-bestellys-teks" class="veld-invoer" rows="10" readonly></textarea>
        <div class="vr-knoppies">
          <button type="button" id="vr-bestellys-kopieer" class="kaart-aksie">Kopieer</button>
          <button type="button" id="vr-bestellys-sluit" class="terug-skakel">Sluit</button>
        </div>
      </div>

      <form id="vr-vorm" class="vr-vorm" autocomplete="off">
        <div class="vr-vorm-velde">
          <label class="vr-veld"><span>Inskrywing</span>
            <select id="vr-soort" class="veld-invoer">
              <option value="ontvang">Ontvang van drukker</option>
              <option value="telling">Telling (getal op die rak)</option>
              <option value="aanpassing">Aanpassing (+ of −)</option>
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
              <th class="vr-r">Op die rak</th>
              <th class="vr-r">Uitgehou</th>
              <th class="vr-r">Beskikbaar</th>
              <th class="vr-r">Onbetaal</th>
              <th class="vr-r">Minimum</th>
              <th class="vr-r">Bestel</th>
              <th class="vr-r" id="vr-invoer-kop">Ontvang</th>
            </tr></thead>
            <tbody id="vr-lyf"><tr><td colspan="8" class="stelsel-boodskap">Word gelaai …</td></tr></tbody>
          </table>
        </div>
        <div class="vr-knoppies">
          <button type="submit" id="vr-stoor" class="kaart-aksie">Stoor inskrywing</button>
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
    const etiket = { ontvang: "Ontvang", telling: "Getel", aanpassing: "+ / −" }[soort];
    $("#vr-invoer-kop").textContent = etiket;
    document.querySelectorAll(".vr-invoer-sel").forEach((td) => (td.dataset.l = etiket));
    $("#vr-vorm-hulp").textContent = {
      ontvang: "Tik die getal per titel in soos op die drukker se faktuur. Die rak gaan soveel op.",
      telling: "Tik die getal in wat nou fisies op die rak is. Dit word die nuwe beginpunt; afleweringe daarna word afgetrek.",
      aanpassing: "Tik 'n getal met + of − in, bv. −1 vir 'n beskadigde boek of 'n proefboek wat weggegee is.",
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
            <button type="button" class="vr-geskiedenis-knoppie terug-skakel" data-sleutel="${e(r.sleutel)}">${geskiedenis_oop ? "Versteek geskiedenis" : "Geskiedenis"}</button>
          </span>
        </td>
        <td class="vr-r" data-l="Op die rak">${r.getel ? getal(r.op_rak) : `<span class="vr-grys">nie getel</span>`}</td>
        <td class="vr-r" data-l="Uitgehou" title="${reservasies}">${r.gereserveer}</td>
        <td class="vr-r ${kort ? "vr-kort" : ""}" data-l="Beskikbaar">${getal(r.beskikbaar)}</td>
        <td class="vr-r vr-grys" data-l="Onbetaal" title="${onbetaal}">${r.onbetaal || "0"}</td>
        <td class="vr-r" data-l="Minimum"><input type="number" class="veld-invoer vr-minimum" min="0" step="1" inputmode="numeric" value="${r.minimum || ""}" data-sleutel="${e(r.sleutel)}" aria-label="Minimum vir ${e(r.naam)}"></td>
        <td class="vr-r ${r.bestel > 0 ? "vr-kort" : ""}" data-l="Bestel">${r.bestel}</td>
        <td class="vr-r vr-invoer-sel" data-l="${e({ ontvang: "Ontvang", telling: "Getel", aanpassing: "+ / −" }[($("#vr-soort") || {}).value] || "Ontvang")}"><input type="number" class="veld-invoer vr-invoer" step="1" inputmode="numeric" data-sleutel="${e(r.sleutel)}" aria-label="Getal vir ${e(r.naam)}"></td>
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
      ...r.gelewer.map((g) => ({ op: g.op, teks: `${datum_vertoon(g.op)} · Afgehandel ${e(g.bestelnommer)}: −${g.aantal}`, skrap: "" })),
    ].sort((a, b) => String(b.op).localeCompare(String(a.op)));
    const inhoud = lyne.length
      ? `<ul class="vr-geskiedenis">${lyne.map((l) => `<li>${l.teks} ${l.skrap}</li>`).join("")}</ul>`
      : `<p class="vr-grys">Nog geen inskrywings nie.</p>`;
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
      <div><b>${som((r) => r.op_rak)}</b><span>boeke op die rak</span></div>
      <div><b>${som((r) => r.gereserveer)}</b><span>uitgehou vir betaalde bestellings</span></div>
      <div><b class="${kort_titels ? "vr-kort" : ""}">${kort_titels}</b><span>titels om te bestel</span></div>
      <div><b>${som((r) => r.onbetaal)}</b><span>in onbetaalde bestellings</span></div>
      ${nie_getel ? `<div><b>${nie_getel}</b><span>titels nog nie getel nie</span></div>` : ""}`;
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
      status.textContent = "Tik eers 'n getal by minstens een titel in.";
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
      status.textContent = `${SOORT_NAAM[soort]} gestoor vir ${rye.length} ${rye.length === 1 ? "titel" : "titels"}.`;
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
      status.textContent = "Minimum gestoor.";
      teken();
    } catch (fout) {
      status.textContent = "Kon nie die minimum stoor nie: " + (fout.message || fout);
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
      ? [`Bestelling vir die drukker, ${datum_vertoon(vandag())}`, "", ...rye.map((r) => `${r.naam}: ${r.bestel}`)].join("\n")
      : "Niks hoef nou bestel te word nie.";
    $("#vr-bestellys-teks").value = teks;
    $("#vr-bestellys-kopieer").textContent = "Kopieer";
    $("#vr-bestellys").hidden = false;
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(`.paneel-kieslys-item[data-afdeling="${AFDELING}"]`).forEach((b) => b.addEventListener("click", laai));
  });
})();
