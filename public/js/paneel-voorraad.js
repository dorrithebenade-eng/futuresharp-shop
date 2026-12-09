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
// DRIE KNOPPIES (9 Des 2026): Drukker (bestel, ontvang, herbestellys),
// Voorraadopname, en Aanpassing (winkelvoorraad of nie vir verkoop nie).
// TOEKENNING (9 Des 2026): Gereserveer tel net bestellings waaraan Dorrithé
// self voorraad toegeken het (paneel-voorraad-toeken.js). Die kolom "Nie
// toegeken" wys die res. Herbestel tel albei.
// AANPASSING-KNOPPIE VERWYDER (9 Des 2026): op Dorrithé se versoek. Regstellings
// gaan deur Voorraadopname. Die kode vir aanpassings bly, sodat ou aanpassings
// steeds in die berekening en geskiedenis tel.
// NIE VIR VERKOOP NIE is 'n eie lys onder die tabel: die Speel-Slim-
// kleurboeke en proefkopieë is nie dieselfde produk as 'n winkeltitel nie.
// Die hooftabel self is net vir lees; net die herbestelvlak word daar gestel.
//
// DRUKBESTELLINGS (Desember 2026). Die Groep 7-kwotasie se PDF word opgelaai
// en in die blaaier gelees (drukker-groep7.js, pdf.js). Die reëls word aan
// voorraad-eenhede gekoppel; Groep 7 se GD-kodes word onthou. Vanaf die
// kwotasie tel die boeke as "By drukker" en word hulle van Herbestel
// afgetrek. Die belastingfaktuur word by sy kwotasie gehang en merk dit
// betaal. Ontvangs word teen die drukbestelling geboek, ook gedeeltelik.
//
// kry_outorisasie_kop() kom van paneelbord.js.

(function () {
  const AFDELING = "voorraad";
  let EENHEDE = [];
  let SOORT = null; // oop transaksiepaneel: "ontvang" | "telling" | "aanpassing" | null
  let AANPAS_NV = false; // Aanpassing: false = winkelvoorraad, true = nie vir verkoop nie
  let NV = []; // nie-vir-verkoop-items
  const OOP_NV = new Set();
  let DRUK = []; // drukbestellings, soos kry-voorraad hulle verryk
  let KODES = {}; // drukkerkode -> sleutel
  let GELEES = null; // die laaste opgelaaide dokument, nog nie gestoor nie
  let OOP_ONTVANG = null; // id van die drukbestelling waarvan die ontvangsvorm oop is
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
  const NV_HULP = "Boeke wat nie in die winkel is nie, soos die Speel-Slim-kleurboeke en proefkopieë. Hulle raak nooit die winkelvoorraad nie. Tik + of − by 'n bestaande item, of gee 'n nuwe item 'n naam en 'n begingetal.";

  const rand = (sent) => sent == null ? "" : "R " + (Number(sent) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, " ").replace(".", ",");

  function bou_skelet() {
    const afd = document.querySelector(`[data-afdeling-inhoud="${AFDELING}"]`);
    if (!afd || afd.dataset.gebou) return;
    afd.dataset.gebou = "1";
    afd.innerHTML = `
      <h2 class="paneel-afdeling-titel">Voorraad</h2>
      <div class="vr-aksies">
        <button type="button" class="kaart-aksie vr-druk-pil" id="vr-druk-knoppie">Drukker</button>
        <button type="button" class="kaart-aksie" data-soort="telling">Voorraadopname</button>
      </div>
      <p class="vr-aksies-hulp"><b>Drukker:</b> wat om te bestel, kwotasies en ontvangs · <b>Voorraadopname:</b> tel die rak</p>
      <div id="vr-keuse" class="vr-keuse" role="group" aria-label="Outeur"></div>
      <div class="vr-bo-reel">
        <div id="vr-opsomming" class="vr-opsomming"></div>
        <ul class="vr-sleutel">
          <li class="vr-sleutel-kop">Kleur van die ry:</li>
          <li><span class="vr-sleutel-kol vr-stand-kort"></span>Tekort</li>
          <li><span class="vr-sleutel-kol vr-stand-gedek"></span>Voldoende voorraad</li>
          <li><span class="vr-sleutel-kol vr-stand-voorraad"></span>Voorraad, geen bestellings</li>
        </ul>
      </div>
      <p id="vr-status" class="vr-status" role="status"></p>

      <div id="vr-druk" class="vr-paneel" hidden>
        <h3 class="vr-paneel-titel">Drukker</h3>
        <h4 class="vr-druk-opskrif">Om te bestel</h4>
        <p class="vr-paneel-hulp">Wat nog bestel moet word ná wat reeds by die drukker is. Een lys per rekening wat die drukker betaal.</p>
        <div id="vr-bestellys-inhoud"></div>
        <h4 class="vr-druk-opskrif">Drukkerbestellings</h4>
        <p class="vr-paneel-hulp">Laai die drukker se kwotasie op sodra jy dit ontvang. Vanaf daardie oomblik tel die boeke as by die drukker en word hulle van Herbestel afgetrek. Laai die belastingfaktuur later op; dit word by sy kwotasie gehang en merk dit betaal.</p>
        <label class="vr-druk-oplaai">
          <span class="kaart-aksie">Laai kwotasie of faktuur op (PDF)</span>
          <input type="file" id="vr-druk-lêer" accept="application/pdf" hidden>
        </label>
        <p id="vr-druk-status" class="vr-status" role="status"></p>
        <form id="vr-druk-vorm" class="vr-druk-vorm" autocomplete="off" hidden></form>
        <div id="vr-druk-lys"></div>
        <div class="vr-knoppies">
          <button type="button" id="vr-druk-sluit" class="terug-skakel">Sluit</button>
          <button type="button" id="vr-ontvang-los" class="terug-skakel">Ontvangs sonder drukkerbestelling</button>
        </div>
      </div>

      <form id="vr-transaksie" class="vr-paneel" autocomplete="off" hidden>
        <h3 class="vr-paneel-titel" id="vr-transaksie-titel"></h3>
        <div id="vr-aanpas-keuse" class="vr-keuse" role="group" aria-label="Watter voorraad" hidden>
          <button type="button" class="vr-pil" data-nv="0">Winkelvoorraad</button>
          <button type="button" class="vr-pil" data-nv="1">Nie vir verkoop nie</button>
        </div>
        <p class="vr-paneel-hulp" id="vr-transaksie-hulp"></p>
        <div class="vr-velde">
          <label class="vr-veld"><span>Datum</span><input type="date" id="vr-datum" class="veld-invoer" required></label>
          <label class="vr-veld" id="vr-faktuur-veld"><span>Faktuurnommer</span><input type="text" id="vr-faktuur" class="veld-invoer" maxlength="60"></label>
          <label class="vr-veld vr-veld-breed"><span id="vr-nota-etiket">Nota</span><input type="text" id="vr-nota" class="veld-invoer" maxlength="200"></label>
        </div>
        <table class="vr-invoer-tabel">
          <thead><tr><th id="vr-invoer-kop-titel">Titel</th><th class="vr-r" id="vr-invoer-kop-stand">In voorraad</th><th class="vr-r" id="vr-invoer-kop"></th></tr></thead>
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
            <th class="vr-r">In voorraad</th>
            <th class="vr-r">Gereserveer</th>
            <th class="vr-r">Nie toegeken</th>
            <th class="vr-r">Beskikbaar</th>
            <th class="vr-r">Onbetaal</th>
            <th class="vr-r">By drukker</th>
            <th class="vr-r">Herbestelvlak</th>
            <th class="vr-r">Herbestel</th>
          </tr></thead>
          <tbody id="vr-lyf"><tr><td colspan="9" class="stelsel-boodskap">Word gelaai …</td></tr></tbody>
        </table>
      </div>
      <div id="vr-nv" class="vr-nv"></div>
      <p class="paneel-hulp-teks vr-voetnota">In voorraad = laaste voorraadopname + ontvangs − uitgereik (bestellings afgehandel ná die opname) ± aanpassings. Gereserveer = betaalde bestellings waaraan jy voorraad toegeken het, nog nie uitgereik nie. Nie toegeken = betaalde bestellings wat op jou besluit wag; ken toe onder Bestellings. Beskikbaar = in voorraad − gereserveer. By drukker = bestel in oop drukkerbestellings, nog nie ontvang nie. Herbestel = gereserveer + nie toegeken + herbestelvlak − in voorraad − by drukker. Onbetaalde bestellings word nie gereserveer nie. Boeke nie vir verkoop nie staan in hul eie lys en tel nie by In voorraad nie.</p>`;

    afd.querySelectorAll(".vr-aksies [data-soort]").forEach((k) => k.addEventListener("click", () => open_transaksie(k.dataset.soort)));
    $("#vr-kanselleer").addEventListener("click", sluit_transaksie);
    $("#vr-transaksie").addEventListener("submit", boek_transaksie);
    $("#vr-ontvang-los").addEventListener("click", () => open_transaksie("ontvang"));
    $("#vr-aanpas-keuse").addEventListener("click", (g) => {
      const k = g.target.closest("[data-nv]");
      if (!k) return;
      AANPAS_NV = k.dataset.nv === "1";
      open_transaksie("aanpassing", true);
    });
    $("#vr-nv").addEventListener("click", hanteer_nv_klik);
    $("#vr-druk-knoppie").addEventListener("click", wys_druk);
    $("#vr-druk-sluit").addEventListener("click", () => ($("#vr-druk").hidden = true));
    $("#vr-druk-lêer").addEventListener("change", lees_dokument);
    $("#vr-druk-vorm").addEventListener("submit", stoor_dokument);
    $("#vr-druk-vorm").addEventListener("click", (g) => {
      if (g.target.closest("#vr-dv-kanselleer")) sluit_dokument();
    });
    $("#vr-druk-vorm").addEventListener("change", (g) => {
      if (g.target.id === "vr-dv-hoort" || g.target.classList.contains("vr-dv-eenheid")) teken_dokument_vorm(true);
    });
    $("#vr-druk-lys").addEventListener("click", hanteer_druk_klik);
    $("#vr-druk-lys").addEventListener("submit", boek_druk_ontvang);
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
      // Die Drukker-venster volg die gekose outeur (9 Des 2026).
      if (!$("#vr-druk").hidden) teken_bestellys();
    });
    $("#vr-lyf").addEventListener("change", hanteer_herbestelvlak);
    $("#vr-lyf").addEventListener("click", hanteer_klik);
  }

  // ---------- Transaksiepaneel ----------

  function open_transaksie(soort, hou_keuse) {
    SOORT = soort;
    if (soort !== "aanpassing" || !hou_keuse) AANPAS_NV = false;
    const s = SOORTE[soort];
    $("#vr-druk").hidden = true;
    $("#vr-transaksie-titel").textContent = s.titel;
    $("#vr-transaksie-hulp").textContent = soort === "aanpassing" && AANPAS_NV ? NV_HULP : s.hulp;
    $("#vr-aanpas-keuse").hidden = soort !== "aanpassing";
    document.querySelectorAll("#vr-aanpas-keuse [data-nv]").forEach((k) => k.classList.toggle("vr-pil-aan", (k.dataset.nv === "1") === AANPAS_NV));
    $("#vr-invoer-kop").textContent = s.kolom;
    $("#vr-faktuur-veld").hidden = soort !== "ontvang";
    $("#vr-nota-etiket").textContent = soort === "aanpassing" && !AANPAS_NV ? "Rede" : "Nota";
    if (soort === "ontvang") {
      $("#vr-transaksie-hulp").textContent = s.hulp + " Ontvangs teen 'n drukkerbestelling boek jy eerder onder Drukkerbestellings, sodat die uitstaande getal saam afneem.";
    }
    $("#vr-nota").required = soort === "aanpassing" && !AANPAS_NV;
    $("#vr-datum").value = vandag();
    $("#vr-faktuur").value = "";
    $("#vr-nota").value = "";
    $("#vr-boek").textContent = soort === "aanpassing" && AANPAS_NV ? "Boek" : `Boek ${s.titel.toLowerCase()}`;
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
    const nv = SOORT === "aanpassing" && AANPAS_NV;
    $("#vr-invoer-kop-titel").textContent = nv ? "Item" : "Titel";
    $("#vr-invoer-kop-stand").textContent = nv ? "Aantal" : "In voorraad";
    if (nv) {
      $("#vr-invoer-lyf").innerHTML = [
        ...NV.map((it) => `<tr>
          <td><span class="vr-titel-naam">${e(it.naam)}</span></td>
          <td class="vr-r" data-l="Aantal">${it.aantal}</td>
          <td class="vr-r" data-l="+ / −"><input type="number" class="veld-invoer vr-invoer" step="1" inputmode="numeric" data-nv-id="${e(it.id)}" aria-label="+ of − vir ${e(it.naam)}"></td>
        </tr>`),
        `<tr class="vr-groep"><td colspan="3">Nuwe item</td></tr>`,
        ...[0, 1, 2].map(() => `<tr>
          <td><input type="text" class="veld-invoer vr-nv-naam" maxlength="120" placeholder="bv. Speel-Slim kleur, Afrikaans (Boek 1)"></td>
          <td class="vr-r"></td>
          <td class="vr-r" data-l="Aantal"><input type="number" class="veld-invoer vr-invoer vr-nv-nuut" step="1" inputmode="numeric" aria-label="Begingetal"></td>
        </tr>`),
      ].join("");
      return;
    }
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
        <td class="vr-r" data-l="In voorraad">${r.getel ? getal(r.op_rak) : "–"}</td>
        <td class="vr-r" data-l="${e(s.kolom)}"><input type="number" class="veld-invoer vr-invoer" step="1" ${s.min ? `min="${s.min}"` : ""} inputmode="numeric" data-sleutel="${e(r.sleutel)}" aria-label="${e(s.kolom)}: ${e(r.naam)}"></td>
      </tr>`);
    }
    $("#vr-invoer-lyf").innerHTML = rye.join("");
  }

  async function boek_transaksie(gebeurtenis) {
    gebeurtenis.preventDefault();
    const status = $("#vr-status");
    if (SOORT === "aanpassing" && AANPAS_NV) {
      const rye = [
        ...[...document.querySelectorAll("#vr-invoer-lyf [data-nv-id]")].filter((i) => i.value.trim() !== "")
          .map((i) => ({ id: i.dataset.nvId, aantal: Number(i.value) })),
        ...[...document.querySelectorAll("#vr-invoer-lyf .vr-nv-nuut")].map((i) => ({
          naam: i.closest("tr").querySelector(".vr-nv-naam").value.trim(), aantal: Number(i.value),
        })).filter((r) => r.naam && r.aantal),
      ];
      if (!rye.length) { status.textContent = "Geen hoeveelhede ingetik nie."; return; }
      const knoppie = $("#vr-boek");
      knoppie.disabled = true;
      try {
        await pos({ aksie: "nie_verkoop", datum: $("#vr-datum").value, nota: $("#vr-nota").value, rye });
        status.textContent = `Nie vir verkoop nie: ${rye.length} ${rye.length === 1 ? "item" : "items"} geboek.`;
        sluit_transaksie();
        await laai();
      } catch (fout) {
        status.textContent = "Kon nie boek nie: " + (fout.message || fout);
      } finally {
        knoppie.disabled = false;
      }
      return;
    }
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

  // 'n Getal groter as 0 is 'n knoppie wat dieselfde uitvou as die titel:
  // daar staan die bestelnommers en drukkerbestellings agter die getal.
  // ('n title-wenk alleen werk nie op 'n foon nie en is maklik om te mis.)
  function oopmaak(r, v) {
    if (!(Number(v) > 0)) return nul(v);
    return `<button type="button" class="vr-geskiedenis-knoppie vr-getal-knoppie" data-sleutel="${e(r.sleutel)}" title="Wys die bestellings">${v}</button>`;
  }

  function bou_ry(r) {
    const kort = r.beskikbaar != null && r.beskikbaar < 0;
    const oop = OOP_GESKIEDENIS.has(r.sleutel);
    const reservasies = r.reservasies.map((x) => `${x.bestelnommer} (${x.aantal})`).join(", ");
    const onbetaal = r.onbetaal_lys.map((x) => `${x.bestelnommer} (${x.aantal})`).join(", ");
    const drukker = (r.drukker_lys || []).map((x) => `${x.kwotasie} (${x.uitstaande})`).join(", ");
    // Kleur van die ry: koraal = bestellings sonder genoeg voorraad; teal =
    // bestellings, voorraad dek dit; goud = voorraad sonder bestellings.
    const op_hande = r.op_rak || 0;
    const in_bestellings = r.gereserveer + (r.nie_toegeken || 0);
    const stand = in_bestellings > 0
      ? (op_hande >= in_bestellings ? "vr-stand-gedek" : "vr-stand-kort")
      : (op_hande > 0 ? "vr-stand-voorraad" : "");
    return `
      <tr class="${stand} ${r.aktief ? "" : "vr-onaktief"}">
        <td class="vr-titel">
          <button type="button" class="vr-geskiedenis-knoppie vr-titel-knoppie" data-sleutel="${e(r.sleutel)}" aria-expanded="${oop}" title="${oop ? "Versteek transaksies" : "Wys transaksies"}">${e(r.titel)}${r.item_naam ? ` · <span class="vr-titel-item">${e(r.item_naam)}</span>` : ""}</button>${r.taal ? ` <span class="vr-merk vr-taal">${e({ af: "Afrikaans", en: "Engels" }[r.taal] || r.taal)}</span>` : ""}${r.aktief ? "" : ` <span class="vr-merk">onaktief</span>`}
        </td>
        <td class="vr-r" data-l="In voorraad">${r.getel ? nul(r.op_rak) : `<span class="vr-nul" title="Nog geen voorraadopname nie">–</span>`}</td>
        <td class="vr-r" data-l="Gereserveer" title="${e(reservasies)}">${oopmaak(r, r.gereserveer)}</td>
        <td class="vr-r ${r.nie_toegeken > 0 ? "vr-kort" : ""}" data-l="Nie toegeken" title="${e((r.nie_toegeken_lys || []).map((x) => `${x.bestelnommer} (${x.aantal})`).join(", "))}">${oopmaak(r, r.nie_toegeken || 0)}</td>
        <td class="vr-r vr-vet ${kort ? "vr-kort" : ""}" data-l="Beskikbaar">${r.beskikbaar == null ? `<span class="vr-nul">–</span>` : nul(r.beskikbaar)}</td>
        <td class="vr-r" data-l="Onbetaal" title="${e(onbetaal)}">${oopmaak(r, r.onbetaal)}</td>
        <td class="vr-r" data-l="By drukker" title="${e(drukker)}">${oopmaak(r, r.by_drukker || 0)}</td>
        <td class="vr-r" data-l="Herbestelvlak"><input type="number" class="veld-invoer vr-herbestelvlak" min="0" step="1" inputmode="numeric" value="${r.minimum || ""}" placeholder="0" data-sleutel="${e(r.sleutel)}" aria-label="Herbestelvlak vir ${e(r.naam)}"></td>
        <td class="vr-r ${r.bestel > 0 ? "vr-kort" : ""}" data-l="Herbestel">${nul(r.bestel)}</td>
      </tr>
      ${oop ? bou_geskiedenis(r) : ""}`;
  }

  const SOORT_NAAM = { ontvang: "Voorraadontvangs", telling: "Voorraadopname", aanpassing: "Voorraadaanpassing", proef: "Proefboeke" };

  function bou_geskiedenis(r) {
    const lyne = [
      ...r.bewegings.map((b) => ({
        op: (b.datum && String(b.op || "").slice(0, 10) !== b.datum) ? b.datum + (b.soort === "telling" ? "T23:59:59.999Z" : "T00:00:00.000Z") : b.op,
        teks: `${datum_vertoon(b.datum)} · ${SOORT_NAAM[b.soort] || b.soort}: ${b.soort === "telling" ? "" : b.aantal > 0 ? "+" : ""}${b.aantal}${b.faktuur ? ` · faktuur ${e(b.faktuur)}` : ""}${b.nota ? ` · ${e(b.nota)}` : ""}`,
        skrap: `<button type="button" class="vr-skrap" data-sleutel="${e(r.sleutel)}" data-id="${e(b.id)}">Skrap</button>`,
      })),
      ...r.gelewer.map((g) => ({ op: g.op, teks: `${datum_vertoon(g.op)} · Uitgereik ${e(g.bestelnommer)}: −${g.aantal}`, skrap: "" })),
    ].sort((a, b) => String(b.op).localeCompare(String(a.op)));
    const besonderhede = [
      ...((r.nie_toegeken_lys || []).length ? [`<b>Nie toegeken</b> (betaal, wag op jou besluit): ${r.nie_toegeken_lys.map((x) => `${e(x.bestelnommer)} (${x.aantal}) · ${datum_vertoon(x.geskep_op)}`).join("; ")}`] : []),
      ...(r.reservasies.length ? [`<b>Gereserveer</b> (voorraad toegeken, nog nie afgehandel nie): ${r.reservasies.map((x) => `${e(x.bestelnommer)} (${x.aantal}) · ${datum_vertoon(x.geskep_op)}`).join("; ")}`] : []),
      ...(r.onbetaal_lys.length ? [`<b>Onbetaal</b> (wag vir betaling): ${r.onbetaal_lys.map((x) => `${e(x.bestelnommer)} (${x.aantal}) · ${datum_vertoon(x.geskep_op)}`).join("; ")}`] : []),
      ...((r.drukker_lys || []).length ? [`<b>By drukker</b>: ${r.drukker_lys.map((x) => `${e(x.kwotasie)} (${x.uitstaande})`).join("; ")}`] : []),
    ];
    const inhoud = (besonderhede.length ? `<ul class="vr-geskiedenis vr-besonderhede">${besonderhede.map((t) => `<li><span>${t}</span></li>`).join("")}</ul>` : "") +
      (lyne.length
        ? `<ul class="vr-geskiedenis">${lyne.map((l) => `<li><span>${l.teks}</span>${l.skrap}</li>`).join("")}</ul>`
        : `<p class="vr-grys">Geen transaksies nie.</p>`);
    return `<tr class="vr-geskiedenis-ry"><td colspan="9">${inhoud}</td></tr>`;
  }

  function teken() {
    const lyf = $("#vr-lyf");
    if (!EENHEDE.length) {
      lyf.innerHTML = `<tr><td colspan="9" class="stelsel-boodskap">Geen eie titels met harde kopieë in die katalogus nie.</td></tr>`;
      $("#vr-opsomming").innerHTML = "";
      return;
    }
    // Keuse: alle outeurs, of een rekening (gesamentlik of 'n enkele outeur).
    const rekeninge = [...new Set(EENHEDE.map((r) => r.rekening || "Onbekend"))];
    if (KEUSE !== "alle" && !rekeninge.includes(KEUSE)) KEUSE = "alle";
    const keuse_naam = (rek) => (rek === "Future Sharp" ? "Gesamentlik (Future Sharp)" : rek);
    $("#vr-keuse").innerHTML = [
      `<span class="vr-keuse-etiket">Wys:</span>`,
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
      html.push(`<tr class="vr-groep"><td colspan="9">
        <button type="button" class="vr-groep-knoppie" data-groep="${e(rek)}" aria-expanded="${!toe}">
          <span class="vr-groep-pyl">${toe ? "▸" : "▾"}</span>
          <span class="vr-groep-naam">${e(REKENING_NAAM(rek))}</span>
          <span class="vr-groep-som">${rye.length} ${rye.length === 1 ? "titel" : "titels"} · ${op_hande} in voorraad${kort ? ` · <b class="vr-kort">${kort} te herbestel</b>` : ""}</span>
        </button>
      </td></tr>`);
      if (!toe) rye.forEach((r) => html.push(bou_ry(r)));
    }
    lyf.innerHTML = html.join("");

    const som = (f) => sigbaar.reduce((s, r) => s + (Number(f(r)) || 0), 0);
    const te_herbestel = sigbaar.filter((r) => r.bestel > 0).length;
    const sonder_opname = sigbaar.filter((r) => !r.getel && r.aktief).length;
    // Elke getal met sy eie etiket en eenheid: boeke of titels.
    const teël = (getal, etiket, klas = "") => `<div class="vr-teël ${klas}"><b>${getal}</b><span>${etiket}</span></div>`;
    $("#vr-opsomming").innerHTML = [
      teël(som((r) => r.op_rak), "boeke in voorraad"),
      teël(som((r) => r.gereserveer), "boeke toegeken aan bestellings"),
      teël(som((r) => r.nie_toegeken), "boeke in betaalde bestellings, nog nie toegeken nie", som((r) => r.nie_toegeken) ? "vr-teël-kort" : ""),
      teël(som((r) => r.onbetaal), "boeke in bestellings wat op betaling wag"),
      teël(som((r) => r.by_drukker), "boeke by die drukker, nog nie ontvang nie"),
      teël(te_herbestel, te_herbestel === 1 ? "titel om te herbestel" : "titels om te herbestel", te_herbestel ? "vr-teël-kort" : ""),
      ...(sonder_opname ? [teël(sonder_opname, sonder_opname === 1 ? "titel nog nooit getel nie" : "titels nog nooit getel nie")] : []),
    ].join("");
  }

  async function laai() {
    bou_skelet();
    try {
      const resp = await fetch("/.netlify/functions/kry-voorraad", { headers: kry_outorisasie_kop() });
      if (!resp.ok) throw new Error(await resp.text());
      const data = await resp.json();
      EENHEDE = data.eenhede || [];
      DRUK = data.drukbestellings || [];
      KODES = data.kodes || {};
      NV = data.nie_verkoop || [];
      teken_nv();
      teken_bestellys();
      teken();
      teken_invoer();
      if (!$("#vr-druk").hidden) teken_druk_lys();
    } catch (fout) {
      console.error("Kon nie die voorraad laai nie:", fout);
      $("#vr-lyf").innerHTML = `<tr><td colspan="9" class="stelsel-boodskap">Kon nie die voorraad laai nie. Probeer weer.</td></tr>`;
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
        r.bestel = Math.max(0, r.gereserveer + (r.nie_toegeken || 0) + r.minimum - (r.op_rak || 0) - (r.by_drukker || 0));
      }
      status.textContent = "Herbestelvlak gestoor.";
      if (!$("#vr-druk").hidden) teken_bestellys();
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

  function teken_bestellys() {
    if (!$("#vr-bestellys-inhoud")) return;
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
      : `<p class="vr-grys">Niks om te bestel nie.</p>`;
  }

  // ---------- Nie vir verkoop nie ----------

  function teken_nv() {
    const houer = $("#vr-nv");
    if (!houer) return;
    if (!NV.length) {
      houer.innerHTML = `<h3 class="vr-nv-titel">Nie vir verkoop nie</h3><p class="vr-grys">Nog niks nie. Koppel 'n reël van 'n drukkerbestelling hieraan.</p>`;
      return;
    }
    const NAAM = { begin: "Begin", aanpassing: "Aanpassing", ontvang: "Ontvang van drukker" };
    houer.innerHTML = `<h3 class="vr-nv-titel">Nie vir verkoop nie</h3>
      <p class="vr-grys">Kleurboeke, proefkopieë en ander boeke wat nie in die winkel is nie. Hulle tel nie by die winkelvoorraad nie.</p>
      <table class="vr-invoer-tabel vr-nv-tabel">
        <thead><tr><th>Item</th><th class="vr-r">Aantal</th></tr></thead>
        <tbody>${NV.map((it) => `<tr>
          <td><button type="button" class="vr-titel-knoppie" data-nv-oop="${e(it.id)}">${e(it.naam)}</button></td>
          <td class="vr-r" data-l="Aantal">${nul(it.aantal)}</td>
        </tr>${OOP_NV.has(it.id) ? `<tr class="vr-geskiedenis-ry"><td colspan="2"><ul class="vr-geskiedenis">${it.bewegings.slice().reverse().map((b) =>
          `<li><span>${datum_vertoon(b.datum)} · ${NAAM[b.soort] || b.soort}: ${b.aantal > 0 ? "+" : ""}${b.aantal}${b.nota ? ` · ${e(b.nota)}` : ""}</span>
            <button type="button" class="vr-skrap" data-nv-item="${e(it.id)}" data-id="${e(b.id)}">Skrap</button></li>`).join("") || "<li>Geen transaksies nie.</li>"}</ul></td></tr>` : ""}`).join("")}</tbody>
      </table>`;
  }

  async function hanteer_nv_klik(g) {
    const oop = g.target.closest("[data-nv-oop]");
    if (oop) {
      const id = oop.dataset.nvOop;
      OOP_NV.has(id) ? OOP_NV.delete(id) : OOP_NV.add(id);
      teken_nv();
      return;
    }
    const k = g.target.closest(".vr-skrap[data-nv-item]");
    if (!k) return;
    if (!k.dataset.bevestig) { k.dataset.bevestig = "1"; k.textContent = "Bevestig skrap"; return; }
    k.disabled = true;
    try {
      await pos({ aksie: "nie_verkoop_skrap", item: k.dataset.nvItem, id: k.dataset.id });
      await laai();
    } catch (fout) {
      $("#vr-status").textContent = "Kon nie skrap nie: " + (fout.message || fout);
      k.disabled = false;
    }
  }

  // ---------- Drukbestellings ----------

  function wys_druk() {
    sluit_transaksie();
    $("#vr-druk").hidden = false;
    teken_bestellys();
    teken_druk_lys();
    $("#vr-druk").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const eenheid_naam = (sleutel) => {
    if (String(sleutel).startsWith("nv:")) {
      const it = NV.find((x) => `nv:${x.id}` === sleutel);
      return `${it ? it.naam : "Item"} (nie vir verkoop nie)`;
    }
    const r = EENHEDE.find((x) => x.sleutel === sleutel);
    return r ? r.naam : sleutel;
  };

  function stand_teks(d) {
    const ontvang = {
      bestel: "Nog niks ontvang nie",
      gedeeltelik: "Gedeeltelik ontvang",
      ontvang: "Volledig ontvang",
      gesluit: "Gesluit, res kom nie",
    }[d.stand] || d.stand;
    const betaal = d.betaal
      ? (d.faktuur ? `Betaal · faktuur ${e(d.faktuur)}` : "Betaal · wag vir faktuur")
      : "Nog nie betaal nie";
    return `<span class="vr-druk-merk vr-druk-${e(d.stand)}">${ontvang}</span>
      <span class="vr-druk-merk ${d.betaal ? "vr-druk-betaal" : "vr-druk-onbetaal"}">${betaal}</span>
      ${d.proef ? `<span class="vr-druk-merk vr-druk-proef">Proefboeke</span>` : ""}`;
  }

  function teken_druk_lys() {
    const lys = $("#vr-druk-lys");
    if (!DRUK.length) {
      lys.innerHTML = `<p class="vr-grys">Nog geen drukkerbestellings nie.</p>`;
      return;
    }
    lys.innerHTML = DRUK.map((d) => {
      const boeke = d.reels.filter((r) => r.sleutel);
      const oop = OOP_ONTVANG === d.id;
      const kan_ontvang = !d.gesluit && boeke.some((r) => r.uitstaande > 0);
      const reels = boeke.map((r) => `<tr>
          <td>${e(eenheid_naam(r.sleutel))}<span class="vr-druk-besk">${e(r.kode)} · ${e(r.beskrywing)}</span></td>
          <td class="vr-r" data-l="Bestel">${r.aantal}</td>
          <td class="vr-r" data-l="Ontvang">${nul(r.ontvang)}</td>
          <td class="vr-r ${r.uitstaande > 0 ? "vr-vet" : ""}" data-l="Uitstaande">${nul(r.uitstaande)}</td>
          ${oop ? `<td class="vr-r" data-l="Ontvang nou"><input type="number" class="veld-invoer vr-invoer" min="0" step="1" inputmode="numeric" data-sleutel="${e(r.sleutel)}" value="${r.uitstaande > 0 ? r.uitstaande : ""}" aria-label="Ontvang nou: ${e(eenheid_naam(r.sleutel))}"></td>` : ""}
        </tr>`).join("");
      const nommers = [d.kwotasie && `Kwotasie ${e(d.kwotasie)}`, d.faktuur && `Faktuur ${e(d.faktuur)}`].filter(Boolean).join(" · ");
      return `<form class="vr-druk-kaart" data-id="${e(d.id)}">
        <div class="vr-druk-kop">
          <b>${nommers}</b>
          <span class="vr-grys">${datum_vertoon(d.kwotasie_datum || d.faktuur_datum)}${d.klant ? ` · ${e(d.klant)}` : ""}${d.rekening_nr ? ` (rekening ${e(d.rekening_nr)})` : ""}${d.totaal_sent != null ? ` · ${rand(d.totaal_sent)}` : ""}</span>
        </div>
        <div class="vr-druk-merke">${stand_teks(d)}</div>
        ${d.nota ? `<p class="vr-grys">${e(d.nota)}</p>` : ""}
        <table class="vr-invoer-tabel vr-druk-tabel">
          <thead><tr><th>Titel</th><th class="vr-r">Bestel</th><th class="vr-r">Ontvang</th><th class="vr-r">Uitstaande</th>${oop ? `<th class="vr-r">Ontvang nou</th>` : ""}</tr></thead>
          <tbody>${reels}</tbody>
        </table>
        ${oop ? `<div class="vr-velde">
            <label class="vr-veld"><span>Datum ontvang</span><input type="date" name="datum" class="veld-invoer" value="${vandag()}" required></label>
            <label class="vr-veld vr-veld-breed"><span>Nota</span><input type="text" name="nota" class="veld-invoer" maxlength="200" placeholder="bv. eerste deel afgehaal"></label>
          </div>` : ""}
        <div class="vr-knoppies">
          ${/* "Sluit (res kom nie)" is verwyder (9 Des 2026): Groep 7 lewer die
               hele bestelling. Ontbreek of beskadig 'n boek, ontvang die volle
               getal en skryf dit af met Voorraadaanpassing. "Heropen" bly net
               vir 'n bestelling wat reeds gesluit is. */ ""}
          ${oop
            ? `<button type="submit" class="kaart-aksie">Boek ontvangs</button>
               <button type="button" class="terug-skakel" data-druk="ontvang-toe">Kanselleer</button>`
            : `${kan_ontvang ? `<button type="button" class="kaart-aksie" data-druk="ontvang">Ontvang</button>` : ""}
               <button type="button" class="terug-skakel" data-druk="betaal">${d.betaal ? "Merk onbetaal" : "Merk betaal"}</button>
               ${d.gesluit ? `<button type="button" class="terug-skakel" data-druk="sluit">Heropen</button>` : ""}
               ${d.ontvang_totaal === 0 ? `<button type="button" class="terug-skakel vr-skrap" data-druk="skrap">Skrap</button>` : ""}`}
        </div>
      </form>`;
    }).join("");
  }

  async function hanteer_druk_klik(g) {
    const k = g.target.closest("[data-druk]");
    if (!k) return;
    const id = k.closest(".vr-druk-kaart").dataset.id;
    const d = DRUK.find((x) => x.id === id);
    const status = $("#vr-druk-status");
    const aksie = k.dataset.druk;
    if (aksie === "ontvang") { OOP_ONTVANG = id; teken_druk_lys(); return; }
    if (aksie === "ontvang-toe") { OOP_ONTVANG = null; teken_druk_lys(); return; }
    if (aksie === "skrap" && !k.dataset.bevestig) {
      k.dataset.bevestig = "1";
      k.textContent = "Bevestig skrap";
      return;
    }
    k.disabled = true;
    try {
      if (aksie === "betaal") await pos({ aksie: "drukbestelling_betaal", id, betaal: !d.betaal });
      if (aksie === "sluit") await pos({ aksie: "drukbestelling_sluit", id, gesluit: !d.gesluit });
      if (aksie === "skrap") await pos({ aksie: "drukbestelling_skrap", id });
      status.textContent = "";
      await laai();
    } catch (fout) {
      status.textContent = "Kon nie: " + (fout.message || fout);
      k.disabled = false;
    }
  }

  async function boek_druk_ontvang(g) {
    g.preventDefault();
    const vorm = g.target.closest(".vr-druk-kaart");
    if (!vorm) return;
    const per = {};
    vorm.querySelectorAll(".vr-invoer").forEach((i) => {
      const n = Math.round(Number(i.value));
      if (n > 0) per[i.dataset.sleutel] = (per[i.dataset.sleutel] || 0) + n;
    });
    const rye = Object.entries(per).map(([sleutel, aantal]) => ({ sleutel, aantal }));
    const status = $("#vr-druk-status");
    if (!rye.length) { status.textContent = "Geen hoeveelhede ingetik nie."; return; }
    const knoppie = vorm.querySelector('button[type="submit"]');
    knoppie.disabled = true;
    try {
      await pos({
        aksie: "drukbestelling_ontvang",
        id: vorm.dataset.id,
        datum: vorm.querySelector('[name="datum"]').value,
        nota: vorm.querySelector('[name="nota"]').value,
        rye,
      });
      OOP_ONTVANG = null;
      status.textContent = `Ontvangs geboek: ${rye.reduce((s, r) => s + r.aantal, 0)} boeke.`;
      await laai();
    } catch (fout) {
      status.textContent = "Kon nie boek nie: " + (fout.message || fout);
      knoppie.disabled = false;
    }
  }

  // --- Oplaai en lees ---

  async function lees_pdf(lêer) {
    const pdfjs = window.pdfjsLib;
    if (!pdfjs) throw new Error("Die PDF-leser het nie gelaai nie. Herlaai die bladsy.");
    const data = new Uint8Array(await lêer.arrayBuffer());
    const doc = await pdfjs.getDocument({ data }).promise;
    const bladsye = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const blad = await doc.getPage(n);
      const inhoud = await blad.getTextContent();
      bladsye.push({ items: inhoud.items.map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width })) });
    }
    return bladsye;
  }

  const norm = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

  // Watter voorraad-eenheid is hierdie reël? Eers die onthoude GD-kode, dan
  // 'n titel wat in die beskrywing staan (net as dit een titel is).
  function stel_voor(reel) {
    const kode = String(reel.kode || "").toUpperCase();
    if (KODES[kode] && EENHEDE.some((x) => x.sleutel === KODES[kode])) return KODES[kode];
    if (drukker_groep7.is_nie_boek(reel)) return "";
    const teks = norm(`${reel.afdeling} ${String(reel.beskrywing || "").replace(/^.*? - /, "")}`);
    if (!teks) return "";
    const treffers = EENHEDE.filter((x) => {
      const titel = norm(x.titel);
      return titel && (teks.includes(titel) || norm(String(reel.beskrywing || "").replace(/^.*? - /, "")) === titel);
    });
    return treffers.length === 1 ? treffers[0].sleutel : "";
  }

  // Hoort 'n faktuur by 'n bestaande drukbestelling? Dieselfde totaal, of
  // dieselfde GD-kodes met dieselfde hoeveelhede.
  function stel_drukbestelling_voor(dok) {
    const kandidate = DRUK.filter((d) => !d.faktuur);
    const handtekening = (reels) => reels
      .filter((r) => /^GD/i.test(r.kode || ""))
      .map((r) => `${String(r.kode).toUpperCase()}:${r.aantal}`).sort().join("|");
    const hd = handtekening(dok.reels);
    return (
      kandidate.find((d) => dok.totaal_sent != null && d.totaal_sent === dok.totaal_sent) ||
      (hd && kandidate.find((d) => handtekening(d.reels) === hd)) ||
      null
    );
  }

  async function lees_dokument(g) {
    const lêer = g.target.files && g.target.files[0];
    g.target.value = "";
    if (!lêer) return;
    const status = $("#vr-druk-status");
    status.textContent = "Word gelees …";
    try {
      const dok = drukker_groep7.lees_groep7(await lees_pdf(lêer));
      // Admin, afhaal, aflewering en die harde-band-toeslag is nie boeke
      // nie: hulle verskyn nie op die lys nie en word nie gestoor nie.
      dok.reels = dok.reels.filter((r) => !drukker_groep7.is_nie_boek(r));
      if (!dok.reels.length) throw new Error("Geen boeke op hierdie dokument nie.");
      dok.reels.forEach((r) => (r.sleutel = stel_voor(r)));
      const by = dok.soort === "faktuur" ? stel_drukbestelling_voor(dok) : null;
      GELEES = { dok, lêer: lêer.name, hoort_by: by ? by.id : "" };
      status.textContent = "";
      teken_dokument_vorm(false);
    } catch (fout) {
      console.error("Kon nie die drukker se dokument lees nie:", fout);
      status.textContent = "Kon nie die dokument lees nie: " + (fout.message || fout);
    }
  }

  // HELE REEKS. Groep 7 sit soms 'n hele reeks op een reël, bv. "Afrikaans
  // grayscale" vir al agt Speel-Slim-boeke. So 'n reël word aan die reeks
  // gekoppel; die aantal geld dan PER TITEL, en by die stoor word dit een
  // reël per titel.
  function reekse() {
    const per = {};
    for (const r of EENHEDE) {
      if (!r.reeks) continue;
      const k = `reeks:${r.reeks}|${r.taal || ""}`;
      (per[k] = per[k] || []).push(r);
    }
    return Object.entries(per)
      .filter(([, rye]) => rye.length > 1)
      .map(([waarde, rye]) => ({ waarde, rye, naam: `${reeks_naam(rye)} (${rye.length} titels)` }));
  }
  function reeks_naam(rye) {
    const taal = { af: "Afrikaans", en: "Engels" }[String(rye[0].taal || "").toLowerCase()] || rye[0].taal || "";
    const reeks = String(rye[0].reeks || "").replace(/-/g, " ");
    return `${reeks.charAt(0).toUpperCase()}${reeks.slice(1)}${taal ? `, ${taal}` : ""}`;
  }
  const titels_van_reeks = (waarde) => (reekse().find((x) => x.waarde === waarde) || { rye: [] }).rye;

  function eenheid_opsies(gekies) {
    const groepe = {};
    for (const r of EENHEDE) (groepe[r.rekening || "Onbekend"] = groepe[r.rekening || "Onbekend"] || []).push(r);
    const rs = reekse();
    return `<option value="">— Los uit —</option>` +
      `<optgroup label="Nie vir verkoop nie">${NV.map((it) =>
        `<option value="nv:${e(it.id)}"${`nv:${it.id}` === gekies ? " selected" : ""}>${e(it.naam)}</option>`).join("")}
        <option value="nv-nuut"${gekies === "nv-nuut" ? " selected" : ""}>Nuwe item: nie vir verkoop nie …</option></optgroup>` +
      (rs.length ? `<optgroup label="Hele reeks (aantal per titel)">${rs.map((x) =>
        `<option value="${e(x.waarde)}"${x.waarde === gekies ? " selected" : ""}>${e(x.naam)}</option>`).join("")}</optgroup>` : "") +
      Object.entries(groepe).map(([rek, rye]) =>
      `<optgroup label="${e(REKENING_NAAM(rek))}">${rye.map((r) =>
        `<option value="${e(r.sleutel)}"${r.sleutel === gekies ? " selected" : ""}>${e(r.naam)}</option>`).join("")}</optgroup>`
    ).join("");
  }

  // herteken = waar as net die "hoort by"-keuse verander het: behou wat
  // reeds ingetik is.
  function teken_dokument_vorm(herteken) {
    const vorm = $("#vr-druk-vorm");
    if (!GELEES) { vorm.hidden = true; vorm.innerHTML = ""; return; }
    const { dok } = GELEES;
    if (herteken) {
      const hoort = $("#vr-dv-hoort");
      if (hoort) GELEES.hoort_by = hoort.value;
      lees_vorm_in();
    }
    const by = DRUK.find((d) => d.id === GELEES.hoort_by) || null;
    const soort_naam = dok.soort === "faktuur" ? "Belastingfaktuur" : "Kwotasie";
    const hoort = dok.soort === "faktuur"
      ? `<label class="vr-veld vr-veld-breed"><span>Hoort by</span>
          <select id="vr-dv-hoort" class="veld-invoer">
            <option value="">Nuwe drukkerbestelling (geen kwotasie aangeteken nie)</option>
            ${DRUK.filter((d) => !d.faktuur).map((d) => `<option value="${e(d.id)}"${d.id === GELEES.hoort_by ? " selected" : ""}>Kwotasie ${e(d.kwotasie)} · ${datum_vertoon(d.kwotasie_datum)}${d.totaal_sent != null ? ` · ${rand(d.totaal_sent)}` : ""}</option>`).join("")}
          </select></label>`
      : "";
    vorm.innerHTML = `
      <h4>${soort_naam} ${e(dok.nommer)}</h4>
      <p class="vr-grys">${datum_vertoon(dok.datum)}${dok.klant ? ` · ${e(dok.klant)}` : ""}${dok.rekening_nr ? ` (rekening ${e(dok.rekening_nr)})` : ""}${dok.totaal_sent != null ? ` · ${rand(dok.totaal_sent)}` : ""} · ${e(GELEES.lêer)}</p>
      <div class="vr-velde">
        ${hoort}
        <label class="vr-veld vr-veld-breed"><span>Nota</span><input type="text" id="vr-dv-nota" class="veld-invoer" maxlength="200" value="${e(GELEES.nota || (by && by.nota) || "")}"></label>
      </div>
      <p class="vr-paneel-hulp">Koppel elke boek aan sy titel. Groep 7 se GD-kodes word onthou, dus hoef dit net een keer.</p>
      <table class="vr-invoer-tabel vr-dv-tabel">
        <thead><tr><th>Op die dokument</th><th class="vr-r">Aantal</th><th>Titel in voorraad</th></tr></thead>
        <tbody>${dok.reels.map((r, i) => `<tr>
          <td><b>${e(r.kode)}</b> ${e(r.beskrywing)}${r.afdeling ? `<span class="vr-druk-besk">${e(r.afdeling)}</span>` : ""}</td>
          <td class="vr-r" data-l="Aantal"><input type="number" class="veld-invoer vr-invoer" min="0" step="1" inputmode="numeric" data-i="${i}" data-veld="aantal" value="${r.aantal}"></td>
          <td data-l="Titel"><select class="veld-invoer vr-dv-eenheid" data-i="${i}" data-veld="sleutel">${eenheid_opsies(r.sleutel)}</select>${r.sleutel === "nv-nuut" ? `<input type="text" class="veld-invoer vr-dv-nv-naam" data-i="${i}" data-veld="nv_naam" maxlength="120" value="${e(r.nv_naam || r.beskrywing)}" aria-label="Naam van die nuwe item">` : ""}${String(r.sleutel || "").startsWith("reeks:") ? `<span class="vr-druk-besk">Die aantal geld per titel: ${titels_van_reeks(r.sleutel).length} titels × ${r.aantal} = ${titels_van_reeks(r.sleutel).length * r.aantal} boeke.</span>` : ""}</td>
        </tr>`).join("")}</tbody>
      </table>
      <div class="vr-knoppies">
        <button type="submit" class="kaart-aksie">${dok.soort === "faktuur" && GELEES.hoort_by ? "Hang faktuur by kwotasie" : "Stoor drukkerbestelling"}</button>
        <button type="button" id="vr-dv-kanselleer" class="terug-skakel">Kanselleer</button>
      </div>`;
    vorm.hidden = false;
    vorm.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function lees_vorm_in() {
    if (!GELEES) return;
    document.querySelectorAll("#vr-druk-vorm [data-i]").forEach((el) => {
      const r = GELEES.dok.reels[Number(el.dataset.i)];
      if (!r) return;
      if (el.dataset.veld === "aantal") r.aantal = Math.max(0, Math.round(Number(el.value) || 0));
      if (el.dataset.veld === "sleutel") r.sleutel = el.value;
      if (el.dataset.veld === "nv_naam") r.nv_naam = el.value.trim();
    });
    const nota = $("#vr-dv-nota");
    if (nota) GELEES.nota = nota.value;
  }

  function sluit_dokument() {
    GELEES = null;
    teken_dokument_vorm(false);
  }

  async function stoor_dokument(g) {
    g.preventDefault();
    lees_vorm_in();
    const { dok } = GELEES;
    const status = $("#vr-druk-status");
    if (!dok.reels.some((r) => r.sleutel && r.aantal > 0)) {
      status.textContent = "Koppel minstens een boek aan 'n titel.";
      return;
    }
    const knoppie = $('#vr-druk-vorm button[type="submit"]');
    knoppie.disabled = true;
    try {
      await pos({
        aksie: "drukbestelling",
        id: dok.soort === "faktuur" && GELEES.hoort_by ? GELEES.hoort_by : undefined,
        dokument: { soort: dok.soort, nommer: dok.nommer, datum: dok.datum, rekening_nr: dok.rekening_nr, klant: dok.klant, totaal_sent: dok.totaal_sent },
        nota: GELEES.nota || "",
        reels: dok.reels.flatMap((r) => {
          const basis = { kode: r.kode, beskrywing: r.beskrywing, afdeling: r.afdeling, eenheidsprys_sent: r.eenheidsprys_sent, bedrag_sent: r.bedrag_sent };
          if (r.sleutel === "nv-nuut") return [Object.assign({}, basis, { aantal: r.aantal, sleutel: "nv-nuut", naam: r.nv_naam || r.beskrywing })];
          if (String(r.sleutel || "").startsWith("reeks:")) {
            return titels_van_reeks(r.sleutel).map((t) => Object.assign({}, basis, { aantal: r.aantal, sleutel: t.sleutel }));
          }
          return [Object.assign({}, basis, { aantal: r.aantal, sleutel: r.sleutel || null })];
        }),
      });
      status.textContent = `${dok.soort === "faktuur" ? "Faktuur" : "Kwotasie"} ${dok.nommer} gestoor.`;
      GELEES = null;
      teken_dokument_vorm(false);
      await laai();
    } catch (fout) {
      status.textContent = "Kon nie stoor nie: " + (fout.message || fout);
      knoppie.disabled = false;
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(`.paneel-kieslys-item[data-afdeling="${AFDELING}"]`).forEach((b) => b.addEventListener("click", laai));
  });
})();
