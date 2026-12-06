// paneel-voorraad.js — die "Voorraad"-oortjie (Desember 2026).
//
// Wys per voorraad-eenheid (Dorrithé en Ignatius se eie boeke) die voorraad op
// hande, wat vir betaalde bestellings gereserveer is, wat beskikbaar is en wat
// herbestel moet word. Die berekening gebeur bediener-kant
// (netlify/functions/_voorraad.js).
//
// Transaksies: drie knoppies bo-aan maak elk 'n eie paneel oop:
//   Voorraadontvangs    datum, faktuurnommer, hoeveelheid per titel (+)
//   Voorraadopname      datum, getelde hoeveelheid per titel (vervang saldo)
//   Voorraadaanpassing  datum, rede, hoeveelheid per titel (+ of −)
// Die hooftabel self is net vir lees; net die herbestelvlak word daar gestel.
//
// kry_outorisasie_kop() kom van paneelbord.js.

(function () {
  const AFDELING = "voorraad";
  let EENHEDE = [];
  let SOORT = null; // oop transaksiepaneel: "ontvang" | "telling" | "aanpassing" | null
  const OOP_GESKIEDENIS = new Set();
  let KEUSE = "alle"; // watter rekening gewys word: "alle" of 'n rekeningnaam
  const TOE_GROEPE = new Set(); // rekeninge wat toegevou is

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
  const getal = (n) => (n == null ? "–" : String(n));
  // Groepe volg die rekening wat die drukker betaal: Future Sharp vir boeke
  // van Dorrithé en Ignatius saam, die outeur self vir 'n boek van een outeur.
  const REKENING_NAAM = (rek) => (rek === "Future Sharp" ? "Future Sharp se rekening (gesamentlike boeke)" : `${rek} se rekening`);
  const GROEP_NAAM = (r) => REKENING_NAAM(r.rekening || "Onbekend");

  const SOORTE = {
    ontvang: {
      titel: "Voorraadontvangs",
      hulp: "Boeke ontvang van die drukker. Tik die hoeveelheid per titel volgens die faktuur in.",
      kolom: "Ontvang",
      min: "1",
    },
    telling: {
      titel: "Voorraadopname",
      hulp: "Getelde hoeveelheid per titel. Die opname vervang die stelsel se saldo. Laat titels wat nie getel is nie, leeg.",
      kolom: "Getel",
      min: "0",
    },
    aanpassing: {
      titel: "Voorraadaanpassing",
      hulp: "Regstelling sonder 'n ontvangs of opname, bv. −1 vir 'n beskadigde of afgeskryfde boek. Gee die rede in die nota.",
      kolom: "+ / −",
      min: "",
    },
  };

  function bou_skelet() {
    const afd = document.querySelector(`[data-afdeling-inhoud="${AFDELING}"]`);
    if (!afd || afd.dataset.gebou) return;
    afd.dataset.gebou = "1";
    afd.innerHTML = `
      <h2 class="paneel-afdeling-titel">Voorraad</h2>
      <div class="vr-aksies">
        <button type="button" class="kaart-aksie" data-soort="ontvang">Voorraadontvangs</button>
        <button type="button" class="kaart-aksie" data-soort="telling">Voorraadopname</button>
        <button type="button" class="kaart-aksie" data-soort="aanpassing">Voorraadaanpassing</button>
        <button type="button" class="terug-skakel vr-bestellys-knoppie" id="vr-bestellys-knoppie">Herbestellys</button>
      </div>
      <div id="vr-keuse" class="vr-keuse" role="group" aria-label="Outeur"></div>
      <div class="vr-bo-reel">
        <p id="vr-opsomming" class="vr-opsomming"></p>
        <ul class="vr-sleutel">
          <li><span class="vr-sleutel-kol vr-stand-kort"></span>Kort</li>
          <li><span class="vr-sleutel-kol vr-stand-gedek"></span>Gedek</li>
          <li><span class="vr-sleutel-kol vr-stand-voorraad"></span>Voorraad, geen bestellings nie</li>
        </ul>
      </div>
      <p id="vr-status" class="vr-status" role="status"></p>

      <div id="vr-bestellys" class="vr-paneel" hidden>
        <h3 class="vr-paneel-titel">Herbestellys</h3>
        <p class="vr-paneel-hulp">Een bestelling per rekening wat die drukker betaal.</p>
        <div id="vr-bestellys-inhoud"></div>
        <div class="vr-knoppies">
          <button type="button" id="vr-bestellys-sluit" class="terug-skakel">Sluit</button>
        </div>
      </div>

      <form id="vr-transaksie" class="vr-paneel" autocomplete="off" hidden>
        <h3 class="vr-paneel-titel" id="vr-transaksie-titel"></h3>
        <p class="vr-paneel-hulp" id="vr-transaksie-hulp"></p>
        <div class="vr-velde">
          <label class="vr-veld"><span>Datum</span><input type="date" id="vr-datum" class="veld-invoer" required></label>
          <label class="vr-veld" id="vr-faktuur-veld"><span>Faktuurnommer</span><input type="text" id="vr-faktuur" class="veld-invoer" maxlength="60"></label>
          <label class="vr-veld vr-veld-breed"><span id="vr-nota-etiket">Nota</span><input type="text" id="vr-nota" class="veld-invoer" maxlength="200"></label>
        </div>
        <table class="vr-invoer-tabel">
          <thead><tr><th>Titel</th><th class="vr-r">Op hande</th><th class="vr-r" id="vr-invoer-kop"></th></tr></thead>
          <tbody id="vr-invoer-lyf"></tbody>
        </table>
        <div class="vr-knoppies">
          <button type="submit" id="vr-boek" class="kaart-aksie">Boek</button>
          <button type="button" id="vr-kanselleer" class="terug-skakel">Kanselleer</button>
        </div>
      </form>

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
          </tr></thead>
          <tbody id="vr-lyf"><tr><td colspan="7" class="stelsel-boodskap">Word gelaai …</td></tr></tbody>
        </table>
      </div>
      <p class="paneel-hulp-teks vr-voetnota">Op hande = laaste voorraadopname + ontvangs − uitgereik (bestellings afgehandel ná die opname) ± aanpassings. Gereserveer = betaalde bestellings, nog nie uitgereik nie. Herbestel = gereserveer + herbestelvlak − op hande. Onbetaalde bestellings word nie gereserveer nie.</p>`;

    afd.querySelectorAll(".vr-aksies [data-soort]").forEach((k) => k.addEventListener("click", () => open_transaksie(k.dataset.soort)));
    $("#vr-kanselleer").addEventListener("click", sluit_transaksie);
    $("#vr-transaksie").addEventListener("submit", boek_transaksie);
    $("#vr-bestellys-knoppie").addEventListener("click", wys_bestellys);
    $("#vr-bestellys-sluit").addEventListener("click", () => ($("#vr-bestellys").hidden = true));
    $("#vr-bestellys-inhoud").addEventListener("click", async (g) => {
      const k = g.target.closest(".vr-kopieer");
      if (!k) return;
      const teks = k.closest(".vr-bestellys-blok").querySelector("textarea");
      try {
        await navigator.clipboard.writeText(teks.value);
        k.textContent = "Gekopieer";
      } catch {
        teks.select();
      }
    });
    $("#vr-keuse").addEventListener("click", (g) => {
      const k = g.target.closest("[data-keuse]");
      if (!k) return;
      KEUSE = k.dataset.keuse;
      teken();
    });
    $("#vr-lyf").addEventListener("change", hanteer_herbestelvlak);
    $("#vr-lyf").addEventListener("click", hanteer_klik);
  }

  // ---------- Transaksiepaneel ----------

  function open_transaksie(soort) {
    SOORT = soort;
    const s = SOORTE[soort];
    $("#vr-bestellys").hidden = true;
    $("#vr-transaksie-titel").textContent = s.titel;
    $("#vr-transaksie-hulp").textContent = s.hulp;
    $("#vr-invoer-kop").textContent = s.kolom;
    $("#vr-faktuur-veld").hidden = soort !== "ontvang";
    $("#vr-nota-etiket").textContent = soort === "aanpassing" ? "Rede" : "Nota";
    $("#vr-nota").required = soort === "aanpassing";
    $("#vr-datum").value = vandag();
    $("#vr-faktuur").value = "";
    $("#vr-nota").value = "";
    $("#vr-boek").textContent = `Boek ${s.titel.toLowerCase()}`;
    teken_invoer();
    document.querySelectorAll(".vr-aksies [data-soort]").forEach((k) => k.classList.toggle("vr-aktief", k.dataset.soort === soort));
    $("#vr-transaksie").hidden = false;
    $("#vr-transaksie").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function sluit_transaksie() {
    SOORT = null;
    $("#vr-transaksie").hidden = true;
    document.querySelectorAll(".vr-aksies [data-soort]").forEach((k) => k.classList.remove("vr-aktief"));
  }

  function teken_invoer() {
    if (!SOORT) return;
    const s = SOORTE[SOORT];
    let groep = null;
    const rye = [];
    for (const r of EENHEDE.filter((x) => (x.aktief || x.getel) && (KEUSE === "alle" || (x.rekening || "Onbekend") === KEUSE))) {
      const g = GROEP_NAAM(r);
      if (g !== groep) {
        groep = g;
        rye.push(`<tr class="vr-groep"><td colspan="3">${e(g)}</td></tr>`);
      }
      rye.push(`<tr>
        <td><span class="vr-titel-naam">${e(r.titel)}</span>${r.item_naam ? `<span class="vr-titel-item">${e(r.item_naam)}</span>` : ""}</td>
        <td class="vr-r" data-l="Op hande">${r.getel ? getal(r.op_rak) : "–"}</td>
        <td class="vr-r" data-l="${e(s.kolom)}"><input type="number" class="veld-invoer vr-invoer" step="1" ${s.min ? `min="${s.min}"` : ""} inputmode="numeric" data-sleutel="${e(r.sleutel)}" aria-label="${e(s.kolom)}: ${e(r.naam)}"></td>
      </tr>`);
    }
    $("#vr-invoer-lyf").innerHTML = rye.join("");
  }

  async function boek_transaksie(gebeurtenis) {
    gebeurtenis.preventDefault();
    const status = $("#vr-status");
    const rye = [...document.querySelectorAll("#vr-invoer-lyf .vr-invoer")]
      .filter((i) => i.value.trim() !== "")
      .map((i) => ({ sleutel: i.dataset.sleutel, aantal: Number(i.value) }));
    if (!rye.length) {
      status.textContent = "Geen hoeveelhede ingetik nie.";
      return;
    }
    const knoppie = $("#vr-boek");
    knoppie.disabled = true;
    const soort = SOORT;
    try {
      await pos({
        aksie: "bewegings",
        soort,
        datum: $("#vr-datum").value,
        faktuur: soort === "ontvang" ? $("#vr-faktuur").value : "",
        nota: $("#vr-nota").value,
        rye,
      });
      status.textContent = `${SOORTE[soort].titel} geboek: ${rye.length} ${rye.length === 1 ? "titel" : "titels"}.`;
      sluit_transaksie();
      await laai();
    } catch (fout) {
      status.textContent = "Kon nie boek nie: " + (fout.message || fout);
    } finally {
      knoppie.disabled = false;
    }
  }

  // ---------- Hooftabel ----------

  // Nul in liggrys, sodat die getalle wat saak maak uitstaan.
  function nul(v) {
    return Number(v) === 0 ? `<span class="vr-nul">0</span>` : getal(v);
  }

  function bou_ry(r) {
    const kort = r.beskikbaar != null && r.beskikbaar < 0;
    const oop = OOP_GESKIEDENIS.has(r.sleutel);
    const reservasies = r.reservasies.map((x) => `${x.bestelnommer} (${x.aantal})`).join(", ");
    const onbetaal = r.onbetaal_lys.map((x) => `${x.bestelnommer} (${x.aantal})`).join(", ");
    // Kleur van die ry: koraal = bestellings sonder genoeg voorraad; teal =
    // bestellings, voorraad dek dit; goud = voorraad sonder bestellings.
    const op_hande = r.op_rak || 0;
    const stand = r.gereserveer > 0
      ? (op_hande >= r.gereserveer ? "vr-stand-gedek" : "vr-stand-kort")
      : (op_hande > 0 ? "vr-stand-voorraad" : "");
    return `
      <tr class="${stand} ${r.aktief ? "" : "vr-onaktief"}">
        <td class="vr-titel">
          <button type="button" class="vr-geskiedenis-knoppie vr-titel-knoppie" data-sleutel="${e(r.sleutel)}" aria-expanded="${oop}" title="${oop ? "Versteek transaksies" : "Wys transaksies"}">${e(r.titel)}${r.item_naam ? ` · <span class="vr-titel-item">${e(r.item_naam)}</span>` : ""}</button>${r.aktief ? "" : ` <span class="vr-merk">onaktief</span>`}
        </td>
        <td class="vr-r" data-l="Op hande">${r.getel ? nul(r.op_rak) : `<span class="vr-nul" title="Nog geen voorraadopname nie">–</span>`}</td>
        <td class="vr-r" data-l="Gereserveer" title="${e(reservasies)}">${nul(r.gereserveer)}</td>
        <td class="vr-r vr-vet ${kort ? "vr-kort" : ""}" data-l="Beskikbaar">${r.beskikbaar == null ? `<span class="vr-nul">–</span>` : nul(r.beskikbaar)}</td>
        <td class="vr-r" data-l="Onbetaal" title="${e(onbetaal)}">${nul(r.onbetaal)}</td>
        <td class="vr-r" data-l="Herbestelvlak"><input type="number" class="veld-invoer vr-herbestelvlak" min="0" step="1" inputmode="numeric" value="${r.minimum || ""}" placeholder="0" data-sleutel="${e(r.sleutel)}" aria-label="Herbestelvlak vir ${e(r.naam)}"></td>
        <td class="vr-r ${r.bestel > 0 ? "vr-kort" : ""}" data-l="Herbestel">${nul(r.bestel)}</td>
      </tr>
      ${oop ? bou_geskiedenis(r) : ""}`;
  }

  const SOORT_NAAM = { ontvang: "Voorraadontvangs", telling: "Voorraadopname", aanpassing: "Voorraadaanpassing" };

  function bou_geskiedenis(r) {
    const lyne = [
      ...r.bewegings.map((b) => ({
        op: (b.datum && String(b.op || "").slice(0, 10) !== b.datum) ? b.datum + (b.soort === "telling" ? "T23:59:59.999Z" : "T00:00:00.000Z") : b.op,
        teks: `${datum_vertoon(b.datum)} · ${SOORT_NAAM[b.soort] || b.soort}: ${b.soort === "telling" ? "" : b.aantal > 0 ? "+" : ""}${b.aantal}${b.faktuur ? ` · faktuur ${e(b.faktuur)}` : ""}${b.nota ? ` · ${e(b.nota)}` : ""}`,
        skrap: `<button type="button" class="vr-skrap" data-sleutel="${e(r.sleutel)}" data-id="${e(b.id)}">Skrap</button>`,
      })),
      ...r.gelewer.map((g) => ({ op: g.op, teks: `${datum_vertoon(g.op)} · Uitgereik ${e(g.bestelnommer)}: −${g.aantal}`, skrap: "" })),
    ].sort((a, b) => String(b.op).localeCompare(String(a.op)));
    const inhoud = lyne.length
      ? `<ul class="vr-geskiedenis">${lyne.map((l) => `<li><span>${l.teks}</span>${l.skrap}</li>`).join("")}</ul>`
      : `<p class="vr-grys">Geen transaksies nie.</p>`;
    return `<tr class="vr-geskiedenis-ry"><td colspan="7">${inhoud}</td></tr>`;
  }

  function teken() {
    const lyf = $("#vr-lyf");
    if (!EENHEDE.length) {
      lyf.innerHTML = `<tr><td colspan="7" class="stelsel-boodskap">Geen eie titels met harde kopieë in die katalogus nie.</td></tr>`;
      $("#vr-opsomming").innerHTML = "";
      return;
    }
    // Keuse: alle outeurs, of een rekening (gesamentlik of 'n enkele outeur).
    const rekeninge = [...new Set(EENHEDE.map((r) => r.rekening || "Onbekend"))];
    if (KEUSE !== "alle" && !rekeninge.includes(KEUSE)) KEUSE = "alle";
    const keuse_naam = (rek) => (rek === "Future Sharp" ? "Gesamentlik (Future Sharp)" : rek);
    $("#vr-keuse").innerHTML = [
      `<button type="button" class="vr-pil${KEUSE === "alle" ? " vr-pil-aan" : ""}" data-keuse="alle">Alle outeurs</button>`,
      ...rekeninge.map((rek) => `<button type="button" class="vr-pil${KEUSE === rek ? " vr-pil-aan" : ""}" data-keuse="${e(rek)}">${e(keuse_naam(rek))}</button>`),
    ].join("");

    const sigbaar = EENHEDE.filter((r) => KEUSE === "alle" || (r.rekening || "Onbekend") === KEUSE);
    const groepe = {};
    for (const r of sigbaar) (groepe[r.rekening || "Onbekend"] = groepe[r.rekening || "Onbekend"] || []).push(r);
    const html = [];
    for (const [rek, rye] of Object.entries(groepe)) {
      const toe = TOE_GROEPE.has(rek);
      const kort = rye.filter((r) => r.bestel > 0).length;
      const op_hande = rye.reduce((s, r) => s + (r.op_rak || 0), 0);
      html.push(`<tr class="vr-groep"><td colspan="7">
        <button type="button" class="vr-groep-knoppie" data-groep="${e(rek)}" aria-expanded="${!toe}">
          <span class="vr-groep-pyl">${toe ? "▸" : "▾"}</span>
          <span class="vr-groep-naam">${e(REKENING_NAAM(rek))}</span>
          <span class="vr-groep-som">${rye.length} ${rye.length === 1 ? "titel" : "titels"} · ${op_hande} op hande${kort ? ` · <b class="vr-kort">${kort} te herbestel</b>` : ""}</span>
        </button>
      </td></tr>`);
      if (!toe) rye.forEach((r) => html.push(bou_ry(r)));
    }
    lyf.innerHTML = html.join("");

    const som = (f) => sigbaar.reduce((s, r) => s + (Number(f(r)) || 0), 0);
    const te_herbestel = sigbaar.filter((r) => r.bestel > 0).length;
    const sonder_opname = sigbaar.filter((r) => !r.getel && r.aktief).length;
    $("#vr-opsomming").innerHTML = [
      `<b>${som((r) => r.op_rak)}</b> op hande`,
      `<b>${som((r) => r.gereserveer)}</b> gereserveer`,
      `<b class="${te_herbestel ? "vr-kort" : ""}">${te_herbestel}</b> ${te_herbestel === 1 ? "titel" : "titels"} te herbestel`,
      `<b>${som((r) => r.onbetaal)}</b> onbetaal`,
      ...(sonder_opname ? [`<b>${sonder_opname}</b> sonder voorraadopname`] : []),
    ].map((x) => `<span>${x}</span>`).join(" · ");
  }

  async function laai() {
    bou_skelet();
    try {
      const resp = await fetch("/.netlify/functions/kry-voorraad", { headers: kry_outorisasie_kop() });
      if (!resp.ok) throw new Error(await resp.text());
      const data = await resp.json();
      EENHEDE = data.eenhede || [];
      teken();
      teken_invoer();
    } catch (fout) {
      console.error("Kon nie die voorraad laai nie:", fout);
      $("#vr-lyf").innerHTML = `<tr><td colspan="7" class="stelsel-boodskap">Kon nie die voorraad laai nie. Probeer weer.</td></tr>`;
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

  async function hanteer_herbestelvlak(gebeurtenis) {
    const inv = gebeurtenis.target;
    if (!inv.classList.contains("vr-herbestelvlak")) return;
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
    if (k.classList.contains("vr-groep-knoppie")) {
      const g = k.dataset.groep;
      TOE_GROEPE.has(g) ? TOE_GROEPE.delete(g) : TOE_GROEPE.add(g);
      teken();
      return;
    }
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
    sluit_transaksie();
    const per_rekening = {};
    for (const r of EENHEDE.filter((x) => x.bestel > 0 && (KEUSE === "alle" || (x.rekening || "Onbekend") === KEUSE))) {
      (per_rekening[r.rekening || "Onbekend"] = per_rekening[r.rekening || "Onbekend"] || []).push(r);
    }
    const rekeninge = Object.keys(per_rekening);
    $("#vr-bestellys-inhoud").innerHTML = rekeninge.length
      ? rekeninge.map((rek) => {
          const rye = per_rekening[rek];
          const teks = [
            `Herbestelling, ${datum_vertoon(vandag())}`,
            `Rekening: ${rek === "Future Sharp" ? "Future Sharp NPC" : rek}`,
            "",
            ...rye.map((r) => `${r.naam}: ${r.bestel}`),
          ].join("\n");
          return `<div class="vr-bestellys-blok">
            <h4>${e(REKENING_NAAM(rek))}</h4>
            <textarea class="veld-invoer" rows="${Math.min(14, rye.length + 4)}" readonly>${e(teks)}</textarea>
            <button type="button" class="kaart-aksie vr-kopieer">Kopieer</button>
          </div>`;
        }).join("")
      : `<p class="vr-grys">Geen titels onder die herbestelvlak nie.</p>`;
    $("#vr-bestellys").hidden = false;
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(`.paneel-kieslys-item[data-afdeling="${AFDELING}"]`).forEach((b) => b.addEventListener("click", laai));
  });
})();
