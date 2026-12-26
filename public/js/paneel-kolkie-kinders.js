// Paneel — afdeling "KolKie: Kinders" (16 Des 2026).
// Wys elke KolKie-kind met die ouer se e-pos, waar die kind op die pad is,
// en skakels na die kind se eie padkaart en die ouerverslag.
//
// - Data: /.netlify/functions/kolkie-kinders (leesalleen uit KolKie se databasis).
// - Padkaart: die app se kyk-modus (index.html?kaart=1#verslagtoken). Die app
//   teken self die padkaart, so dit is presies wat die kind sien; niks speel
//   of stoor in daardie modus nie.
// - Verslag: die app se bestaande ouerverslag (verslag.html#verslagtoken).
// Hang af van paneelbord.js (kry_outorisasie_kop) of identiteit.js (identiteit_kop).

(function () {
  const AFDELING = "kolkie-kinders";
  const APP = "https://kolkie.futuresharp.co.za";
  const STIL_DAE = 7;
  const MYLPALE = [10, 20, 30, 50, 80, 100];
  const TROLLE = [20, 30, 40, 50, 60, 70, 80, 90, 100];
  const STER = "M0-11 L3.2-3.5 11.4-3.4 4.9 1.6 7.1 9.5 0 4.8-7.1 9.5-4.9 1.6-11.4-3.4-3.2-3.5Z";
  let LYS = null;

  const e = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (s) => document.querySelector(s);
  const kop = () => (typeof identiteit_kop === "function" ? identiteit_kop() : Promise.resolve(kry_outorisasie_kop()));
  const sa_dag = (iso) => {
    if (!iso) return "";
    const d = new Date(new Date(iso).getTime() + 2 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  };
  const vandag = () => sa_dag(new Date().toISOString());
  const dae_tussen = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
  const skuins = (dag) => (dag ? dag.replace(/-/g, "/") : "");

  function laas(k) {
    return k.laas_dag || sa_dag(k.geskep);
  }
  function is_stil(k) {
    const l = laas(k);
    return l ? dae_tussen(l, vandag()) > STIL_DAE : false;
  }

  function styl() {
    if (document.getElementById("pkk-styl")) return;
    const s = document.createElement("style");
    s.id = "pkk-styl";
    s.textContent = `
      .pkk-blokke{display:flex;flex-wrap:wrap;gap:12px;margin:0 0 16px}
      .pkk-blok{background:#fff;border:1px solid var(--rand,#eee);border-radius:14px;padding:12px 16px;min-width:140px}
      .pkk-blok b{display:block;font-size:26px;line-height:1.2}
      .pkk-pad{background:#FFF8EC;border:1px solid #eee;border-radius:16px;overflow-x:auto;margin:0 0 16px}
      .pkk-pad svg{display:block}
      .pkk-oorsig{display:block;width:100%;height:620px;border:0;background:#FFF8EC}
      .pkk-pad [data-kind]{cursor:pointer}
      .pkk-tabel tr.pkk-stil td{background:#FFF1EC}
      .pkk-tabel tr.pkk-gekies td{background:#E3F5F2}
      .pkk-st{display:inline-block;padding:3px 10px;border-radius:99px;font-size:12px}
      .pkk-st.b{background:#E3F5F2;color:#00796B}.pkk-st.g{background:#FFF1D6;color:#9A6A00}
      .pkk-vars{display:flex;align-items:center;gap:10px;color:var(--teks-sag,#667);font-size:13px;margin:0 0 10px}
      .pkk-st.t{background:#E8E6F5;color:#4B4590}
      .pkk-filter{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 14px}
      .pkk-filter button{font:inherit;font-size:13px;border:1px solid #d9d4c8;background:#fff;border-radius:99px;padding:5px 12px;cursor:pointer}
      .pkk-filter button span{opacity:.6;margin-left:2px}
      .pkk-filter button.op{background:#1D2540;color:#fff;border-color:#1D2540}
      .pkk-st.s-betaal{background:#E3F5F2;color:#00796B}.pkk-st.s-gratis{background:#FFF1D6;color:#9A6A00}
      .pkk-st.s-proef{background:#E6EEF8;color:#2F5C8A}.pkk-st.s-toets{background:#E8E6F5;color:#4B4590}
      .pkk-stand{position:relative;display:inline-block}
      .pkk-kol{position:absolute;top:-5px;right:-5px;width:10px;height:10px;border-radius:50%;background:#FF491B;border:2px solid #fff}
      .pkk-vorm{background:#fff;border-radius:18px;padding:22px;width:min(420px,100%);display:grid;gap:12px;box-shadow:0 20px 60px rgba(0,0,0,.3)}
      .pkk-vorm h3{margin:0 0 4px}
      .pkk-vorm label{display:grid;gap:4px;font-size:14px;color:var(--teks-sag,#556)}
      .pkk-vorm input,.pkk-vorm select{font:inherit;padding:8px 10px;border:1px solid #ccd;border-radius:10px}
      .pkk-vorm-knoppe{display:flex;justify-content:flex-end;gap:8px}
      .pkk-vorm [type=submit]{background:#00A291;color:#fff;border:0;border-radius:10px;padding:8px 18px;font:inherit;font-weight:600;cursor:pointer}
      .pkk-vorm [type=submit]:disabled{opacity:.6}
      .pkk-hoof{cursor:pointer}.pkk-hoof:hover td{background:#FAF7F2}
      .pkk-naam{white-space:nowrap}
      .pkk-pyl{display:inline-block;width:16px;color:#00A291;transition:transform .15s}
      .pkk-hoof.oop .pkk-pyl{transform:rotate(90deg)}
      .pkk-detail td{background:#FBFAF7;border-top:0;padding:4px 10px 14px 30px}
      .pkk-det{display:flex;flex-wrap:wrap;gap:10px 28px;align-items:flex-start}
      .pkk-det small{display:block;font-size:11.5px;color:var(--teks-sag,#778);text-transform:uppercase;letter-spacing:.03em;margin-bottom:2px}
      .pkk-det-knoppe{display:flex;gap:6px;align-self:center;margin-left:auto}
      .pkk-klein{font-size:12px;color:var(--teks-sag,#667);margin-top:3px}
      .pkk-oorleg{position:fixed;inset:0;background:rgba(29,37,64,.55);z-index:1000;display:flex;align-items:center;justify-content:center;padding:16px}
      .pkk-raam{background:#FFF8EC;border-radius:18px;width:min(460px,100%);height:min(92vh,980px);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.3)}
      .pkk-raam-kop{display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-bottom:1px solid #eee;background:#fff}
      .pkk-raam iframe{border:0;flex:1;width:100%}
      .pkk-tabel a.pk-klein-knop{text-decoration:none;display:inline-block}
    `;
    document.head.appendChild(s);
  }

  function bou_skelet() {
    const afd = document.querySelector(`[data-afdeling-inhoud="${AFDELING}"]`);
    if (!afd || afd.dataset.gebou) return;
    afd.dataset.gebou = "1";
    styl();
    afd.innerHTML = `
      <h2 class="paneel-afdeling-titel">KolKie: Kinders</h2>
      <p class="pk-hulp">Waar elke kind op die padkaart is. Rol in die kaart af tot by 100; klik op 'n naam om die kind se ry oop te vou. Kinders wat langer as ${STIL_DAE} dae nie gespeel het nie, kry 'n ligpienk ry.</p>
      <p class="pkk-vars"><span id="pkk-tyd"></span> <button type="button" class="pk-klein-knop" id="pkk-herlaai">Herlaai</button>
</p>
      <div class="pkk-filter" id="pkk-filter" role="tablist"></div>
      <p id="pkk-status" class="pk-status" role="status"></p>
      <div id="pkk-blokke" class="pkk-blokke"></div>
      <div id="pkk-pad" class="pkk-pad"></div>
      <div class="pk-tabel-houer"><table class="pk-tabel pkk-tabel">
        <thead><tr><th>Kind</th><th>Ken tot</th><th>Laas gespeel</th><th>Stand</th></tr></thead>
        <tbody id="pkk-ry"></tbody>
      </table></div>`;
    $("#pkk-ry").addEventListener("click", klik);
    $("#pkk-herlaai").addEventListener("click", () => laai());
    $("#pkk-filter").addEventListener("click", (g) => {
      const b = g.target.closest("[data-soort]");
      if (!b) return;
      FILTER = b.dataset.soort;
      teken_alles();
    });
    $("#pkk-pad").addEventListener("click", (g) => {
      const n = g.target.closest("[data-kind]");
      if (n) merk(n.dataset.kind);
    });
  }

  function merk(id) {
    if (!OOP.has(id)) { OOP.add(id); const t = document.querySelector(`#pkk-ry tr[data-vou="${CSS.escape(id)}"]`); if (t) { t.classList.add("oop"); t.nextElementSibling.hidden = false; } }
    document.querySelectorAll("#pkk-ry tr.pkk-hoof").forEach((tr) => tr.classList.toggle("pkk-gekies", tr.dataset.id === id));
    const tr = document.querySelector(`#pkk-ry tr[data-id="${CSS.escape(id)}"]`);
    if (tr) tr.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function klik(g) {
    const pk = g.target.closest("[data-padkaart]");
    if (pk) { wys_padkaart(pk.dataset.padkaart, pk.dataset.naam); return; }
    const vou = g.target.closest("[data-vou]");
    if (vou && !g.target.closest("a,button")) {
      const id = vou.dataset.vou, det = vou.nextElementSibling;
      const oop = !OOP.has(id);
      if (oop) OOP.add(id); else OOP.delete(id);
      vou.classList.toggle("oop", oop);
      if (det) det.hidden = !oop;
      return;
    }
    const wy = g.target.closest("[data-wysig]");
    if (wy) { const k = LYS.find((x) => x.id === wy.dataset.wysig); if (k) wys_wysig(k); }
  }

  // Die padkaart maak in 'n eie venster oop (soos 'n foon so groot). In 'n
  // ingebedde raam laai die app nie betroubaar nie, want blaaiers beperk
  // dikwels 'n ander webwerf binne die paneel.
  function wys_padkaart(tok) {
    const url = `${APP}/index.html?kaart=1#${encodeURIComponent(tok)}`;
    const w = window.open(url, "kolkie-padkaart", "width=460,height=900");
    if (!w) window.open(url, "_blank");
  }

  // Soorte registrasie (bepaal deur kolkie-kinders.js): betaal, gratis,
  // proef en toets. Toetsprofiele tel nooit in die syfers nie. Die filter
  // "Alles" wys alle registrasies behalwe toetse.
  const SOORTE = { betaal: "Betaal", gratis: "Gratis", proef: "Proef", toets: "Toets" };
  let FILTER = "alles";
  const soort = (k) => k.soort || (k.is_toets ? "toets" : k.betaal ? "betaal" : "proef");
  function teken_alles() {
    if (!LYS) return;
    const regte = LYS.filter((k) => soort(k) !== "toets");
    const tel = (s2) => LYS.filter((k) => soort(k) === s2).length;
    const knop = (sl, t, n) => `<button type="button" data-soort="${sl}" class="${FILTER === sl ? "op" : ""}">${t} <span>${n}</span></button>`;
    $("#pkk-filter").innerHTML = knop("alles", "Alles", regte.length) +
      Object.entries(SOORTE).map(([sl, t]) => knop(sl, t, tel(sl))).join("");
    const wys = FILTER === "alles" ? regte : LYS.filter((k) => soort(k) === FILTER);
    teken_blokke(regte);
    teken_pad(wys);
    teken_tabel(wys);
  }

  // Wysig-vorm: ouer se e-pos, taal, geboortedatum en geslag (kol_fs_update).
  function wys_wysig(k) {
    const o = document.createElement("div");
    o.className = "pkk-oorleg";
    const vandag_iso = vandag();
    o.innerHTML = `<form class="pkk-vorm" novalidate>
      <h3>Wysig ${e(k.bynaam)}</h3>
      <label>Ouer se e-posadres<input type="email" name="email" value="${e(k.epos)}" required></label>
      <label>Taal<select name="lang"><option value="af"${k.taal === "en" ? "" : " selected"}>Afrikaans</option><option value="en"${k.taal === "en" ? " selected" : ""}>Engels</option></select></label>
      <label>Geboortedatum<input type="date" name="gb" value="${e(k.geboorte)}" max="${vandag_iso}"></label>
      <label>Geslag<select name="g"><option value=""${k.geslag ? "" : " selected"}>Onbekend</option><option value="m"${k.geslag === "m" ? " selected" : ""}>Seun</option><option value="v"${k.geslag === "v" ? " selected" : ""}>Dogter</option></select></label>
      <p class="pk-status pk-fout" role="alert" hidden></p>
      <div class="pkk-vorm-knoppe"><button type="button" class="pk-klein-knop" data-toe>Kanselleer</button><button type="submit" class="pk-knop">Stoor</button></div>
    </form>`;
    const vorm = o.querySelector("form"), fout = o.querySelector("[role=alert]");
    const toe = () => o.remove();
    o.addEventListener("click", (g) => { if (g.target === o || g.target.closest("[data-toe]")) toe(); });
    vorm.addEventListener("submit", async (g) => {
      g.preventDefault();
      fout.hidden = true;
      const v = Object.fromEntries(new FormData(vorm).entries());
      const oud = { email: k.epos, lang: k.taal || "af", gb: k.geboorte || "", g: k.geslag || "" };
      const verander = {};
      for (const sl of Object.keys(oud)) if ((v[sl] || "").trim() !== oud[sl]) verander[sl] = (v[sl] || "").trim();
      if (!Object.keys(verander).length) { toe(); return; }
      if ("email" in verander && !confirm(`Die ouer se e-posadres verander na ${verander.email}. Verslae en e-posse gaan dan na die nuwe adres. Gaan voort?`)) return;
      const knop = vorm.querySelector("[type=submit]");
      knop.disabled = true;
      try {
        const r = await fetch("/.netlify/functions/kolkie-kind-wysig", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(await kop()) },
          body: JSON.stringify({ kid: k.id, ...verander }),
        });
        const d = await r.json().catch(() => null);
        if (!r.ok || !d || !d.ok) throw new Error((d && d.fout) || `Status ${r.status}`);
        toe();
        laai(true);
      } catch (f) {
        fout.textContent = f.message || String(f);
        fout.hidden = false;
        knop.disabled = false;
      }
    });
    document.body.appendChild(o);
    vorm.querySelector("input[name=email]").focus();
  }

  function teken_blokke(L) {
    const v = vandag();
    const week = L.filter((k) => k.laas_dag && dae_tussen(k.laas_dag, v) < 7).length;
    const by20 = L.filter((k) => k.ken >= 20).length;
    const n = (s2) => L.filter((k) => soort(k) === s2).length;
    const stil = L.filter(is_stil).length;
    const blok = (x, t) => `<div class="pkk-blok"><b>${x}</b>${t}</div>`;
    $("#pkk-blokke").innerHTML =
      blok(L.length, "geregistreer") + blok(n("betaal"), "betaal") + blok(n("gratis"), "gratis") + blok(n("proef"), "proef") +
      blok(week, "het hierdie week gespeel") + blok(by20, "by 20 of verder") + blok(stil, `${STIL_DAE} dae of langer stil`);
  }

  // Oorsigkaart: die app se eie padkaart (kaart.js oorsig-modus) met elke kind
  // se koppie en naam by sy plek. Die raam laai net weer as die stel kinders
  // verander, sodat die outomatiese herlaai elke 30 sekondes nie flikker nie.
  let OORSIG_SLEUTEL = "";
  function teken_pad(L) {
    const toks = L.filter((k) => k.verslag).map((k) => k.verslag);
    // Die sleutel sluit elke kind se vordering in, sodat die kaart herlaai
    // sodra iemand vorder (die raam se adres bly net die tokens).
    const sleutel = L.filter((k) => k.verslag).map((k) => `${k.verslag}:${k.top}:${k.ken}:${k.bygewerk || ""}`).join(",");
    const houer = $("#pkk-pad");
    if (!toks.length) { houer.innerHTML = '<p class="pk-hulp" style="padding:16px">Geen kinders om te wys nie.</p>'; OORSIG_SLEUTEL = ""; return; }
    if (sleutel === OORSIG_SLEUTEL && houer.querySelector("iframe")) return;
    OORSIG_SLEUTEL = sleutel;
    houer.innerHTML = `<iframe class="pkk-oorsig" title="Oorsigkaart" src="${APP}/index.html?oorsig=1#${toks.map(encodeURIComponent).join(",")}"></iframe>`;
  }
  window.addEventListener("message", (g) => {
    if (g.origin !== APP || !g.data || !g.data.kolkie_kind || !LYS) return;
    const k = LYS.find((x) => x.verslag === g.data.kolkie_kind);
    if (k) merk(k.id);
  });

  // Profiel: wat die ouer nog moet aanvul (van, seun of dogter, geboortedatum).
  function profiel(k) {
    const kort = [];
    if (!k.het_van) kort.push("van");
    if (!k.geslag) kort.push("seun of dogter");
    if (!k.geboorte) kort.push("geboortedatum");
    const epos = k.aanvul_epos ? `<div class="pkk-klein">Aanvul-e-pos ${e(skuins(k.aanvul_epos))}</div>` : "";
    if (!kort.length) return `<span class="pkk-st b">Volledig</span>${epos}`;
    return `<span class="pkk-st g">Kort: ${e(kort.join(", "))}</span>${epos}`;
  }

  // Tabel met invou: die ry wys net die kern (naam, ken tot, laas gespeel,
  // stand); 'n klik op die ry vou die res onder die naam oop. Oop rye bly oop
  // wanneer die lys vanself herlaai.
  const OOP = new Set();
  function teken_tabel(L) {
    const bron = (b) => (b === "deel" ? "Deelskakel" : b === "webblad" ? "Webblad" : "—");
    const kort_profiel = (k) => {
      const n = (k.het_van ? 0 : 1) + (k.geslag ? 0 : 1) + (k.geboorte ? 0 : 1);
      return n ? `<i class="pkk-kol" title="Profiel kort ${n}: vou oop om te sien wat ontbreek"></i>` : "";
    };
    $("#pkk-ry").innerHTML = L.length
      ? L.map((k) => {
          const oop = OOP.has(k.id);
          return `<tr data-id="${e(k.id)}" data-vou="${e(k.id)}" class="pkk-hoof ${is_stil(k) ? "pkk-stil" : ""} ${oop ? "oop" : ""}">
          <td class="pkk-naam"><span class="pkk-pyl" aria-hidden="true">▸</span><b>${e(k.bynaam)}</b></td>
          <td>${k.ken > 0 ? k.ken : "Begin"}</td>
          <td>${e(skuins(laas(k)))}</td>
          <td><span class="pkk-stand">${kort_profiel(k)}<span class="pkk-st s-${soort(k)}">${SOORTE[soort(k)]}</span></span></td>
        </tr>
        <tr class="pkk-detail" ${oop ? "" : "hidden"}><td colspan="4"><div class="pkk-det">
          <div><small>Ouer se e-pos</small>${k.epos ? `<a href="mailto:${e(k.epos)}">${e(k.epos)}</a>` : "—"}</div>
          <div><small>Dae gespeel</small>${k.dae}</div>
          <div><small>Profiel</small>${profiel(k)}</div>
          <div><small>Bron</small>${bron(k.bron)}</div>
          <div class="pkk-det-knoppe">${k.verslag
            ? `<button type="button" class="pk-klein-knop" data-padkaart="${e(k.verslag)}" data-naam="${e(k.bynaam)}">Padkaart</button><a class="pk-klein-knop" href="${APP}/verslag.html#${encodeURIComponent(k.verslag)}" target="_blank" rel="noopener">Verslag</a>`
            : ""}<button type="button" class="pk-klein-knop" data-wysig="${e(k.id)}">Wysig</button></div>
        </div></td></tr>`;
        }).join("")
      : `<tr><td colspan="4" class="pk-hulp">Nog geen kinders nie.</td></tr>`;
  }

  let BESIG = false;
  async function laai(stil) {
    bou_skelet();
    if (BESIG) return;
    BESIG = true;
    const s = $("#pkk-status");
    if (!stil) s.textContent = "Laai…";
    s.classList.remove("pk-fout");
    try {
      const r = await fetch("/.netlify/functions/kolkie-kinders", { headers: await kop() });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d) throw new Error((d && d.fout) || `Status ${r.status}`);
      // Alfabeties volgens naam (Afrikaanse sortering, hoofletters maak nie saak nie).
      LYS = d.kinders.slice().sort((a, b) => String(a.bynaam).localeCompare(String(b.bynaam), "af", { sensitivity: "base" }));
      teken_alles();
      s.textContent = "";
      const nou = new Date();
      $("#pkk-tyd").textContent = "Bygewerk om " + nou.toLocaleTimeString("af-ZA", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) + ". Werk elke 30 sekondes vanself by.";
    } catch (f) {
      s.textContent = "Kon nie laai nie: " + (f.message || f);
      s.classList.add("pk-fout");
    } finally {
      BESIG = false;
    }
  }

  // Bly op datum: herlaai elke 30 sekondes terwyl die afdeling oop is, en
  // dadelik wanneer die blad weer sigbaar word (bv. terug na hierdie oortjie).
  const sigbaar = () => {
    const afd = document.querySelector(`[data-afdeling-inhoud="${AFDELING}"]`);
    return afd && afd.offsetParent !== null && document.visibilityState === "visible";
  };
  setInterval(() => { if (LYS && sigbaar()) laai(true); }, 30000);
  document.addEventListener("visibilitychange", () => { if (LYS && sigbaar()) laai(true); });
  window.addEventListener("focus", () => { if (LYS && sigbaar()) laai(true); });

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(`.paneel-kieslys-item[data-afdeling="${AFDELING}"]`).forEach((b) => b.addEventListener("click", laai));
    setTimeout(() => {
      const afd = document.querySelector(`[data-afdeling-inhoud="${AFDELING}"]`);
      if (afd && afd.offsetParent !== null && !LYS) laai();
    }, 800);
  });
})();
