// paneel-kolkie.js — die KolKie-afdeling in die paneel (Desember 2026).
//
// Prys en aanbod, verdeling, die aktiveringskodes (ook handkodes vir skole
// en toetsers), die KolKie-koepons en die verkope. Eers betaal, dan
// registreer: KolKie gebruik die kodes deur kolkie-kode.js. Die reëls self leef bediener-kant in
// netlify/functions/_kolkie.js; die voorbeeldberekening hier volg dieselfde
// formule (voorsiening vir die Paystack-fooi = 3,5% + R1,30, sien
// _paystack-koste.js), sodat wat hier staan is wat by 'n betaling gebeur.
//
// kry_outorisasie_kop() kom van paneelbord.js.

(function () {
  const AFDELING = "kolkie";
  let DATA = null;

  const e = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (s) => document.querySelector(s);
  const rand = (sent) => "R" + (Number(sent || 0) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, " ").replace(".", ",");
  const na_sent = (rand_teks) => Math.round(Number(String(rand_teks || "").replace(/\s/g, "").replace(",", ".")) * 100);
  const sent_na_rand = (sent) => (Number(sent || 0) / 100).toFixed(2).replace(".", ",");
  const datum = (iso) => {
    if (!iso) return "";
    const d = new Date(new Date(iso).getTime() + 2 * 3600 * 1000);
    return d.toISOString().slice(0, 10).replace(/-/g, "/");
  };
  const kop = () => (typeof identiteit_kop === "function" ? identiteit_kop() : Promise.resolve(kry_outorisasie_kop()));

  function bou_skelet() {
    const afd = document.querySelector(`[data-afdeling-inhoud="${AFDELING}"]`);
    if (!afd || afd.dataset.gebou) return;
    afd.dataset.gebou = "1";
    afd.innerHTML = `
      <h2 class="paneel-afdeling-titel">KolKie</h2>
      <p class="pk-hulp">Die verkoop van KolKie deur Future Shop: eers betaal, dan registreer met die aktiveringskode.</p>
      <p id="pk-status" class="pk-status" role="status"></p>
      <form id="pk-vorm" autocomplete="off">
        <div class="pk-kaart">
          <h3>Prys en aanbod (per kind)</h3>
          <div class="pk-velde">
            <label class="pk-veld">Prys (R)<input id="pk-prys" inputmode="decimal"></label>
          </div>
          <label class="pk-merk"><input type="checkbox" id="pk-aanbod-aan"> Aanbodprys aktief</label>
          <div class="pk-velde" style="margin-top:10px">
            <label class="pk-veld">Aanbodprys (R)<input id="pk-aanbod-prys" inputmode="decimal"></label>
            <label class="pk-veld">Aanbod van<input type="date" id="pk-aanbod-van"></label>
            <label class="pk-veld">Aanbod tot en met<input type="date" id="pk-aanbod-tot"></label>
            <label class="pk-veld">Beskrywing (Afrikaans)<input id="pk-aanbod-af" maxlength="60"></label>
            <label class="pk-veld">Beskrywing (Engels)<input id="pk-aanbod-en" maxlength="60"></label>
          </div>
          <p class="pk-hulp" style="margin-top:10px">Sonder datums geld die aanbod sodra dit aktief is, tot dit afgeskakel word.</p>
        </div>

        <div class="pk-kaart">
          <h3>Verdeling</h3>
          <p class="pk-hulp">Eers die voorsiening vir die Paystack-fooi, dan hosting as 'n persentasie van wat oorbly. Die aandele is van die res en is saam 100%.</p>
          <div class="pk-velde"><label class="pk-veld">Hosting (Future Sharp) %<input id="pk-hosting" inputmode="decimal"></label></div>
          <div id="pk-verdeling" class="pk-verdeling"></div>
          <button type="button" class="pk-klein-knop" id="pk-vry-by" style="margin-left:0">+ Vennoot</button>
          <div id="pk-som" class="pk-som"></div>
        </div>

        <div class="pk-aksies"><button type="submit" class="kaart-aksie">Stoor</button></div>
      </form>

      <div class="pk-kaart">
        <h3>Betaalblad</h3>
        <p class="pk-hulp">Ouers en onderwysers betaal hier vir een of meer kinders en kry 'n aktiveringskode met soveel plekke. KolKie se knoppie "Registreer 'n kind" en die webblad skakel hierheen.</p>
        <code class="pk-skakel">https://futureshop.futuresharp.co.za/kolkie?taal=af</code>
        <p class="pk-hulp" style="margin:10px 0 0">KolKie se kontrolepunt vir die kodes: <code>/.netlify/functions/kolkie-kode</code>. <span id="pk-sleutel"></span></p>
      </div>

      <div class="pk-kaart">
        <h3>Aktiveringskodes</h3>
        <p class="pk-hulp">Elke betaling skep 'n kode. Skep hier self 'n kode vir 'n skool wat met 'n faktuur betaal het, vir toetsers, of om KolKie se kontrolepunt te toets.</p>
        <form id="pk-kode-vorm" class="pk-velde" autocomplete="off">
          <label class="pk-veld">Plekke (kinders)<input id="pk-kode-plekke" inputmode="numeric" value="1"></label>
          <label class="pk-veld">E-posadres (opsioneel)<input id="pk-kode-epos" type="email"></label>
          <label class="pk-veld">Taal<select id="pk-kode-taal"><option value="af">Afrikaans</option><option value="en">English</option></select></label>
          <label class="pk-veld">Nota<input id="pk-kode-nota" maxlength="200" placeholder="bv. Laerskool …, faktuur FS/…"></label>
          <div class="pk-veld" style="align-self:end"><button type="submit" class="kaart-aksie" style="margin:0">Skep kode</button></div>
        </form>
        <p id="pk-kode-status" class="pk-status"></p>
        <div class="pk-tabel-houer"><table class="pk-tabel">
          <thead><tr><th>Kode</th><th>Plekke</th><th>E-pos</th><th>Bron</th><th>Datum</th><th>Stand</th><th></th></tr></thead>
          <tbody id="pk-kodes"></tbody>
        </table></div>
      </div>

      <div class="pk-kaart">
        <h3>Koepons</h3>
        <p class="pk-hulp">KolKie-koepons word onder Koepons geskep, met die formaat KolKie.</p>
        <div id="pk-koepons"></div>
      </div>

      <div class="pk-kaart">
        <h3>Verkope</h3>
        <div class="pk-tabel-houer"><table class="pk-tabel">
          <thead><tr><th>Datum</th><th>Bestelnommer</th><th>E-pos</th><th>Kinders</th><th>Bedrag</th><th>Status</th><th>Kode</th></tr></thead>
          <tbody id="pk-verkope"></tbody>
        </table></div>
      </div>`;

    $("#pk-vorm").addEventListener("submit", stoor);
    $("#pk-vorm").addEventListener("input", teken_som);
    $("#pk-vry-by").addEventListener("click", () => { voeg_ry_by("", ""); teken_som(); });
    $("#pk-verdeling").addEventListener("click", (g) => {
      const k = g.target.closest("[data-weg]");
      if (k) { k.closest(".pk-vry").remove(); teken_som(); }
    });
    $("#pk-kode-vorm").addEventListener("submit", skep_kode);
    $("#pk-kodes").addEventListener("click", hanteer_kode_klik);
  }

  function voeg_ry_by(vennoot_id, aandeel) {
    const opsies = (DATA.vennote || [])
      .map((v) => `<option value="${e(v.vennoot_id)}" ${v.vennoot_id === vennoot_id ? "selected" : ""}>${e(v.naam)}${v.het_subrekening ? "" : " (geen subrekening)"}</option>`)
      .join("");
    $("#pk-verdeling").insertAdjacentHTML("beforeend", `
      <div class="pk-vry">
        <select aria-label="Vennoot">${opsies}</select>
        <input inputmode="decimal" aria-label="Aandeel %" value="${e(aandeel)}" placeholder="%">
        <button type="button" data-weg aria-label="Verwyder">×</button>
      </div>`);
  }

  function lees_verdeling() {
    return [...document.querySelectorAll("#pk-verdeling .pk-vry")].map((r) => ({
      vennoot_id: r.querySelector("select").value,
      aandeel_pct: Number(String(r.querySelector("input").value).replace(",", ".")) || 0,
    }));
  }

  // Dieselfde formule as bereken_verdeling() in _kolkie.js.
  function teken_som() {
    if (!DATA) return;
    const aanbod_aan = $("#pk-aanbod-aan").checked;
    const prys = na_sent($("#pk-prys").value);
    const aanbod = na_sent($("#pk-aanbod-prys").value);
    const p = aanbod_aan && aanbod > 0 && aanbod < prys ? aanbod : prys;
    if (!(p > 0)) { $("#pk-som").innerHTML = ""; return; }
    const voorsiening = Math.min(p, Math.ceil(0.035 * p) + 130);
    const na = p - voorsiening;
    const hpct = Number(String($("#pk-hosting").value).replace(",", ".")) || 0;
    const hosting = Math.round((na * hpct) / 100);
    const res = na - hosting;
    const rye = lees_verdeling();
    const som_pct = rye.reduce((s, r) => s + r.aandeel_pct, 0);
    const naam = (id) => ((DATA.vennote || []).find((v) => v.vennoot_id === id) || {}).naam || id;
    let verdeel = 0;
    const dele = rye.map((r) => {
      const b = Math.floor((res * r.aandeel_pct) / 100);
      verdeel += b;
      return `<span>${e(naam(r.vennoot_id))} (${String(r.aandeel_pct).replace(".", ",")}%)</span><span>${rand(b)}</span>`;
    });
    $("#pk-som").innerHTML = `
      <span>${aanbod_aan && p === aanbod ? "Aanbodprys" : "Prys"}</span><span>${rand(p)}</span>
      <span>Voorsiening vir die Paystack-fooi</span><span>−${rand(voorsiening)}</span>
      <span>Hosting ${String(hpct).replace(".", ",")}% van ${rand(na)}</span><span>−${rand(hosting)}</span>
      ${dele.join("")}
      <span class="pk-totaal">In die hoofrekening (voorsiening, hosting, afronding)</span><span class="pk-totaal">${rand(p - verdeel)}</span>
      ${Math.abs(som_pct - 100) > 0.01 && rye.length ? `<span style="grid-column:1/-1;color:#B3261E">Die aandele is saam ${String(som_pct).replace(".", ",")}%; dit moet 100% wees.</span>` : ""}`;
  }

  function vul_vorm() {
    const i = DATA.instelling;
    $("#pk-prys").value = sent_na_rand(i.prys_sent);
    $("#pk-aanbod-aan").checked = !!i.aanbod.aktief;
    $("#pk-aanbod-prys").value = i.aanbod.prys_sent ? sent_na_rand(i.aanbod.prys_sent) : "";
    $("#pk-aanbod-van").value = i.aanbod.van || "";
    $("#pk-aanbod-tot").value = i.aanbod.tot || "";
    $("#pk-aanbod-af").value = i.aanbod.beskrywing_af || "";
    $("#pk-aanbod-en").value = i.aanbod.beskrywing_en || "";
    $("#pk-hosting").value = String(i.hosting_pct).replace(".", ",");
    $("#pk-verdeling").innerHTML = "";
    (DATA.verdeling || []).forEach((r) => voeg_ry_by(r.vennoot_id, String(Math.round(r.aandeel_pct * 100) / 100).replace(".", ",")));
    $("#pk-sleutel").textContent = DATA.sleutel_gestel ? "Die sleutel KOLKIE_GEHEIM is in Netlify gestel." : "Die sleutel KOLKIE_GEHEIM is nog nie in Netlify gestel nie.";

    const kd = DATA.kodes || [];
    $("#pk-kodes").innerHTML = kd.length
      ? kd
          .map((x) => `<tr>
              <td><b>${e(x.kode)}</b>${x.nota ? `<br><small>${e(x.nota)}</small>` : ""}</td>
              <td class="pk-n">${x.gebruik} van ${x.plekke}</td>
              <td>${e(x.epos)}</td>
              <td>${x.bron === "hand" ? "Paneel" : e(x.bestelnommer || "Betaling")}</td>
              <td>${e(datum(x.geskep_op))}</td>
              <td>${x.aktief ? '<span class="pk-st pk-st-b">Aktief</span>' : '<span class="pk-st pk-st-t">Afgeskakel</span>'}</td>
              <td style="white-space:nowrap"><button type="button" class="pk-klein-knop" data-kopieer="${e(x.skakel)}">Kopieer skakel</button><button type="button" class="pk-klein-knop" data-plekke="${e(x.kode)}" data-huidig="${x.plekke}">Plekke</button><button type="button" class="pk-klein-knop" data-aktief="${e(x.kode)}" data-waarde="${x.aktief ? "0" : "1"}">${x.aktief ? "Skakel af" : "Skakel aan"}</button></td>
            </tr>`)
          .join("")
      : `<tr><td colspan="7" class="pk-hulp">Nog geen kodes nie.</td></tr>`;
    teken_som();

    const k = DATA.koepons || [];
    $("#pk-koepons").innerHTML = k.length
      ? `<div class="pk-tabel-houer"><table class="pk-tabel"><thead><tr><th>Kode</th><th>Afslag</th><th>Gebruik</th><th>Verval</th><th>Stand</th></tr></thead><tbody>${k
          .map((x) => `<tr><td><b>${e(x.kode)}</b></td><td>${x.tipe === "gratis" ? "Gratis" : x.afslag_tipe === "vaste_bedrag" ? rand(x.afslag_waarde) : `${x.afslag_waarde}%`}</td><td>${x.gebruike_tot_dusver} van ${x.maks_gebruike}</td><td>${e(datum(x.verval_op))}</td><td>${x.aktief ? '<span class="pk-st pk-st-b">Aktief</span>' : '<span class="pk-st pk-st-t">Onaktief</span>'}</td></tr>`)
          .join("")}</tbody></table></div>`
      : `<p class="pk-hulp" style="margin:0">Geen KolKie-koepons nie.</p>`;

    const b = DATA.bestellings || [];
    $("#pk-verkope").innerHTML = b.length
      ? b
          .map((x) => {
            const st = x.status === "Betaal" ? "pk-st-b" : x.status === "Wag vir betaling" ? "pk-st-w" : "pk-st-m";
            return `<tr>
              <td>${e(datum(x.betaal_op || x.geskep_op))}</td>
              <td>${e(x.bestelnommer)}</td>
              <td>${e(x.epos)}${x.status === "Betaal" && !x.epos_gestuur ? '<br><small style="color:#B3261E">E-pos nie gestuur nie</small>' : ""}</td>
              <td class="pk-n">${x.getal}</td>
              <td class="pk-n">${rand(x.bedrag_sent)}${x.koepon ? `<br><small>${e(x.koepon.kode)}</small>` : ""}</td>
              <td><span class="pk-st ${st}">${e(x.status)}</span>${x.split_fout ? '<br><small style="color:#B3261E">Split misluk</small>' : ""}</td>
              <td>${e(x.kode || "—")}</td>
            </tr>`;
          })
          .join("")
      : `<tr><td colspan="7" class="pk-hulp">Nog geen verkope nie.</td></tr>`;
  }

  async function laai() {
    bou_skelet();
    const s = $("#pk-status");
    s.textContent = "Laai…";
    s.classList.remove("pk-fout");
    try {
      const r = await fetch("/.netlify/functions/kry-kolkie", { headers: await kop() });
      if (!r.ok) throw new Error(await r.text());
      DATA = await r.json();
      vul_vorm();
      s.textContent = "";
    } catch (f) {
      s.textContent = "Kon nie laai nie: " + (f.message || f);
      s.classList.add("pk-fout");
    }
  }

  async function stoor(g) {
    g.preventDefault();
    const s = $("#pk-status");
    const liggaam = {
      prys_sent: na_sent($("#pk-prys").value),
      aanbod: {
        aktief: $("#pk-aanbod-aan").checked,
        prys_sent: na_sent($("#pk-aanbod-prys").value) || 0,
        van: $("#pk-aanbod-van").value,
        tot: $("#pk-aanbod-tot").value,
        beskrywing_af: $("#pk-aanbod-af").value.trim(),
        beskrywing_en: $("#pk-aanbod-en").value.trim(),
      },
      hosting_pct: Number(String($("#pk-hosting").value).replace(",", ".")),
      verdeling: lees_verdeling(),
    };
    s.textContent = "Stoor…";
    s.classList.remove("pk-fout");
    try {
      const r = await fetch("/.netlify/functions/stoor-kolkie", {
        method: "POST",
        headers: { ...(await kop()), "Content-Type": "application/json" },
        body: JSON.stringify(liggaam),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.fout || r.status);
      await laai();
      s.textContent = "Gestoor.";
    } catch (f) {
      s.textContent = "Kon nie stoor nie: " + (f.message || f);
      s.classList.add("pk-fout");
    }
  }

  async function pos_kode(liggaam) {
    const r = await fetch("/.netlify/functions/kolkie-skep-kode", {
      method: "POST",
      headers: { ...(await kop()), "Content-Type": "application/json" },
      body: JSON.stringify(liggaam),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.fout || r.status);
    return d.kode;
  }

  async function skep_kode(g) {
    g.preventDefault();
    const s = $("#pk-kode-status");
    s.classList.remove("pk-fout");
    s.textContent = "Skep…";
    try {
      const k = await pos_kode({
        plekke: Number($("#pk-kode-plekke").value) || 1,
        epos: $("#pk-kode-epos").value.trim(),
        taal: $("#pk-kode-taal").value,
        nota: $("#pk-kode-nota").value.trim(),
      });
      $("#pk-kode-vorm").reset();
      await laai();
      $("#pk-kode-status").textContent = `Kode ${k.kode} geskep (${k.plekke} plek${k.plekke === 1 ? "" : "ke"}).`;
    } catch (f) {
      s.textContent = "Kon nie skep nie: " + (f.message || f);
      s.classList.add("pk-fout");
    }
  }

  async function hanteer_kode_klik(g) {
    const s = $("#pk-kode-status");
    const kopieer = g.target.closest("[data-kopieer]");
    if (kopieer) {
      try {
        await navigator.clipboard.writeText(kopieer.dataset.kopieer);
        s.textContent = "Registrasieskakel gekopieer.";
      } catch (f) {
        s.textContent = kopieer.dataset.kopieer;
      }
      return;
    }
    const plekke = g.target.closest("[data-plekke]");
    const aktief = g.target.closest("[data-aktief]");
    if (!plekke && !aktief) return;
    let liggaam;
    if (plekke) {
      const nuut = window.prompt("Getal plekke vir " + plekke.dataset.plekke, plekke.dataset.huidig);
      if (nuut == null) return;
      liggaam = { kode: plekke.dataset.plekke, plekke: Number(nuut) };
    } else {
      liggaam = { kode: aktief.dataset.aktief, aktief: aktief.dataset.waarde === "1" };
    }
    s.classList.remove("pk-fout");
    try {
      await pos_kode(liggaam);
      await laai();
      $("#pk-kode-status").textContent = "Bygewerk.";
    } catch (f) {
      s.textContent = "Kon nie bywerk nie: " + (f.message || f);
      s.classList.add("pk-fout");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(`.paneel-kieslys-item[data-afdeling="${AFDELING}"]`).forEach((b) => b.addEventListener("click", laai));
    // paneel-onthou-afdeling.js kan die afdeling by die laai oopmaak.
    setTimeout(() => {
      const afd = document.querySelector(`[data-afdeling-inhoud="${AFDELING}"]`);
      if (afd && afd.offsetParent !== null && !DATA) laai();
    }, 800);
  });
})();
