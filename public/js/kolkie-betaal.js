// kolkie-betaal.js — die KolKie-betaalblad (Desember 2026).
//
// EERS BETAAL, DAN REGISTREER. Twee toestande, uit die adres gelees:
//   /kolkie?epos=&getal=&taal=     die betaalblad (alle velde opsioneel)
//   /kolkie?bestelnommer=&taal=    terug van Paystack: die bevestiging met
//                                  die aktiveringskode en "Registreer jou kind"
//
// Die prys kom altyd van die bediener (kolkie-prys); die blaaier bereken niks.
// Teks kom uit taal.js (sleutels kb_*). taal.js lees ?taal= by die laai.

(function () {
  const q = new URLSearchParams(window.location.search);
  const lyf = document.getElementById("kb-lyf");
  const taal = () => (typeof kry_huidige_taal === "function" ? kry_huidige_taal() : "af");
  const e = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rand = (sent) => (typeof t_rand === "function" ? t_rand(sent, taal()) : "R" + (sent / 100).toFixed(2));
  const datum = (s) => (s ? String(s).replace(/-/g, "/") : "");
  const epos_reg = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || "").trim());

  const toestand = {
    epos: (q.get("epos") || "").trim(),
    getal: Math.max(1, Math.min(200, parseInt(q.get("getal") || "1", 10) || 1)),
    // ?koepon= kom uit die proef-e-pos (persoonlike 25%-kode); die prys word
    // dadelik daarmee bereken, en 'n ongeldige kode word met 'n melding verwyder.
    koepon_kode: (q.get("koepon") || "").trim().toUpperCase().slice(0, 24),
    melding: null,
    p: null,
    // ?verslag= kom van die kind se slotskerm of die proef-e-pos: ná betaling
    // sluit Future Shop daardie kind self oop (sien _kolkie.js).
    verslag: /^[0-9a-f]{40,128}$/i.test(q.get("verslag") || "") ? q.get("verslag").toLowerCase() : "",
  };

  function koppel_taal() {
    document.querySelectorAll(".kb-taal button").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.taal === taal()));
      b.addEventListener("click", () => {
        if (b.dataset.taal === taal()) return;
        try { localStorage.setItem("future_shop_taal", b.dataset.taal); } catch (f) {}
        q.set("taal", b.dataset.taal);
        if (!q.get("bestelnommer")) {
          const v = document.getElementById("kb-epos");
          if (v && v.value.trim()) q.set("epos", v.value.trim());
          q.set("getal", String(toestand.getal));
        }
        window.location.search = q.toString();
      });
    });
    document.documentElement.lang = taal();
  }

  async function haal_prys() {
    const r = await fetch("/.netlify/functions/kolkie-prys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ getal: toestand.getal, epos: toestand.epos || undefined, koepon_kode: toestand.koepon_kode || undefined, geen_outo: toestand.geen_outo || undefined }),
    });
    if (!r.ok) throw new Error(r.status);
    const p = await r.json();
    if (toestand.koepon_kode && p.koepon_fout) {
      toestand.melding = { fout: true, teks: t("kb_k_" + p.koepon_fout) };
      toestand.koepon_kode = "";
    }
    // Die gesin se persoonlike koepon word deur die bediener vanself toegepas.
    // Nie as die ouer dit doelbewus verwyder het nie (geen_outo).
    if (!toestand.koepon_kode && !toestand.geen_outo && p.koepon && p.koepon.kode) toestand.koepon_kode = p.koepon.kode;
    toestand.p = p;
  }

  // ── Die betaalblad ──────────────────────────────────────────────────
  async function wys_betaalblad() {
    try {
      await haal_prys();
    } catch (f) {
      lyf.innerHTML = `<p class="kb-melding kb-is-fout">${e(t("kb_fout"))}</p>`;
      return;
    }
    teken();
  }

  function teken() {
    const p = toestand.p;
    const en = taal() === "en";
    const reels = [];
    const het_afslag = p.aanbod || p.koepon;
    reels.push(`<div class="kb-ry"><span>${e(t("kb_produk"))}${p.getal > 1 ? ` <span class="kb-n">(${p.getal} × ${rand(p.per_kind_sent)})</span>` : ""}</span><span class="kb-n ${het_afslag ? "kb-oud" : ""}">${rand(p.lys_prys_sent)}</span></div>`);
    if (p.aanbod) {
      reels.push(`<div class="kb-ry kb-af"><span>${e(en ? p.aanbod.beskrywing_en : p.aanbod.beskrywing_af)}</span><span class="kb-n">−${rand(p.aanbod.afslag_sent)}</span></div>`);
      if (p.aanbod.tot) reels.push(`<div class="kb-ry kb-klein-reel"><span>${e(t("kb_aanbod_tot"))} ${e(datum(p.aanbod.tot))}</span></div>`);
    }
    if (p.koepon) {
      reels.push(`<div class="kb-ry kb-af"><span>${e(t("kb_koepon_lyn"))} ${e(p.koepon.kode)}</span><span class="kb-n">−${rand(p.koepon.afslag_sent)}</span></div>`);
    }
    reels.push(`<div class="kb-ry kb-tot"><span>${e(t("kb_bedrag"))}</span><span class="kb-n">${rand(p.bedrag_sent)}</span></div>`);

    const m = toestand.melding;
    lyf.innerHTML = `
      <h1>${e(t("kb_titel"))}</h1>
      <p>${e(t("kb_inleiding"))}</p>
      <div class="kb-kaart">
        <label class="kb-etiket" for="kb-epos">${e(t("kb_epos"))}</label>
        <input id="kb-epos" class="kb-veld" type="email" autocomplete="email" inputmode="email" value="${e(toestand.epos)}">
        <p class="kb-klein-reel" style="margin:6px 0 0">${e(t("kb_epos_hulp"))}</p>
        <p class="kb-melding kb-is-fout" id="kb-epos-fout" hidden>${e(t("kb_epos_fout"))}</p>
      </div>
      <div class="kb-kaart kb-getal-kaart">
        <span class="kb-etiket" id="kb-getal-et">${e(t("kb_getal"))}</span>
        <div class="kb-getal" role="group" aria-labelledby="kb-getal-et">
          <button type="button" id="kb-min" aria-label="${e(t("kb_minder"))}" ${p.getal <= 1 ? "disabled" : ""}>−</button>
          <output class="kb-n" id="kb-getal-w">${p.getal}</output>
          <button type="button" id="kb-plus" aria-label="${e(t("kb_meer"))}" ${p.getal >= p.maks_kinders ? "disabled" : ""}>+</button>
        </div>
        <span class="kb-klein-reel">${rand(p.aanbod ? p.per_kind_sent - p.aanbod.afslag_sent / p.getal : p.per_kind_sent)} ${e(t("kb_per_kind"))}</span>
      </div>
      <div class="kb-kaart">${reels.join("")}</div>
      <div class="kb-kaart">
        <label class="kb-etiket" for="kb-kode">${e(t("kb_koepon"))}</label>
        ${p.koepon
          ? `<div class="kb-kode"><input id="kb-kode" value="${e(p.koepon.kode)}" disabled><button type="button" class="kb-tweede" id="kb-kode-weg">${e(t("kb_koepon_verwyder"))}</button></div>`
          : `<form class="kb-kode" id="kb-kode-vorm"><input id="kb-kode" autocomplete="off" placeholder="${e(t("kb_koepon_plek"))}" maxlength="24"><button type="submit">${e(t("kb_pas_toe"))}</button></form>`}
        ${m ? `<p class="kb-melding ${m.fout ? "kb-is-fout" : ""}" role="status">${e(m.teks)}</p>` : ""}
      </div>
      <button type="button" class="kb-knop" id="kb-betaal">${p.bedrag_sent > 0 ? `${e(t("kb_betaal"))} ${rand(p.bedrag_sent)}` : e(t("kb_kry_kode"))}</button>
      <p class="kb-melding kb-is-fout" id="kb-betaal-fout" role="status" hidden></p>
      <p class="kb-klein">${p.bedrag_sent > 0 ? `${e(t("kb_metode"))}<br>${e(t("kb_eenmalig"))}` : e(t("kb_gratis_reel"))}</p>`;
    toestand.melding = null;

    const epos_veld = document.getElementById("kb-epos");
    epos_veld.addEventListener("input", () => { toestand.epos = epos_veld.value.trim(); });
    const verander = async (n) => {
      toestand.getal = Math.max(1, Math.min(p.maks_kinders || 200, toestand.getal + n));
      await wys_betaalblad();
    };
    document.getElementById("kb-min").addEventListener("click", () => verander(-1));
    document.getElementById("kb-plus").addEventListener("click", () => verander(1));

    const vorm = document.getElementById("kb-kode-vorm");
    if (vorm) {
      vorm.addEventListener("submit", (g) => {
        g.preventDefault();
        const kode = document.getElementById("kb-kode").value.trim().toUpperCase();
        if (!kode) return;
        toestand.koepon_kode = kode;
        wys_betaalblad();
      });
    }
    const weg = document.getElementById("kb-kode-weg");
    if (weg) weg.addEventListener("click", () => { toestand.koepon_kode = ""; toestand.geen_outo = true; wys_betaalblad(); });

    document.getElementById("kb-betaal").addEventListener("click", betaal);
  }

  async function betaal(g) {
    const knop = g.currentTarget;
    const fout = document.getElementById("kb-betaal-fout");
    const epos_fout = document.getElementById("kb-epos-fout");
    toestand.epos = document.getElementById("kb-epos").value.trim();
    epos_fout.hidden = true;
    fout.hidden = true;
    if (!epos_reg(toestand.epos)) {
      epos_fout.hidden = false;
      document.getElementById("kb-epos").focus();
      return;
    }
    knop.disabled = true;
    knop.textContent = t("kb_besig");
    try {
      const r = await fetch("/.netlify/functions/begin-kolkie-betaling", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ epos: toestand.epos, getal: toestand.getal, taal: taal(), koepon_kode: toestand.koepon_kode || undefined, geen_outo: toestand.geen_outo || undefined, verslag: toestand.verslag || undefined }),
      });
      const d = await r.json().catch(() => ({}));
      if (d.gratis && d.bestelnommer) return wys_bevestiging(d.bestelnommer);
      if (r.ok && d.authorization_url) { window.location.href = d.authorization_url; return; }
      if (d.fout_kode === "GEEN_EPOS") {
        epos_fout.hidden = false;
      } else if (d.fout_kode && t("kb_k_" + d.fout_kode) !== "kb_k_" + d.fout_kode) {
        toestand.koepon_kode = "";
        toestand.melding = { fout: true, teks: t("kb_k_" + d.fout_kode) };
        return wys_betaalblad();
      } else {
        throw new Error(d.fout_kode || r.status);
      }
    } catch (f) {
      fout.textContent = t("kb_fout");
      fout.hidden = false;
    }
    knop.disabled = false;
    knop.textContent = toestand.p.bedrag_sent > 0 ? `${t("kb_betaal")} ${rand(toestand.p.bedrag_sent)}` : t("kb_kry_kode");
  }

  // ── Terug van Paystack ──────────────────────────────────────────────
  function stand_wag(teks) {
    lyf.innerHTML = `
      <div class="kb-stand">
        <div class="kb-merk kb-wag">…</div>
        <h1>${e(t("kb_wag_titel"))}</h1>
        <p>${e(teks)}</p>
      </div>`;
  }

  function stand_betaal(d) {
    const meer = d.getal > 1;
    const gratis = !(d.bedrag_sent > 0);
    if (typeof d.oop_naam === "string") {
      lyf.innerHTML = `
      <div class="kb-stand">
        <div class="kb-merk">✓</div>
        <h1>${e(t("kb_oop_titel"))}</h1>
        <p>${e(t("kb_oop_teks").replace(/\{n\}/g, d.oop_naam || t("kb_oop_kind")))}</p>
        <a class="kb-knop" href="${e(d.registreer)}">${e(t("kb_maak_oop"))}</a>
        <p class="kb-klein">${e(t("kb_oop_kode"))} <b class="kb-n">${e(d.kode)}</b></p>
      </div>`;
      return;
    }
    const hulp = t(`kb_kode_hulp_${meer ? "meer" : "een"}${gratis ? "_gratis" : ""}`).replace("{e}", `<b>${e(d.epos)}</b>`);
    lyf.innerHTML = `
      <div class="kb-stand">
        <div class="kb-merk">✓</div>
        <h1>${e(t(gratis ? "kb_bestel_titel" : "kb_ontvang_titel"))}</h1>
        <p>${e((meer ? t(gratis ? "kb_bestel_meer" : "kb_ontvang_meer") : t(gratis ? "kb_bestel_een" : "kb_ontvang_een")).replace("{n}", d.getal))}</p>
        <a class="kb-knop" href="${e(d.registreer)}">${e(meer ? t("kb_registreer_meer") : t("kb_maak_oop"))}</a>
        <div class="kb-kaart kb-kode-kaart">
          <span class="kb-etiket">${e(t("kb_kode"))}</span>
          <span class="kb-kode-groot kb-n">${e(d.kode)}</span>
        </div>
        <p class="kb-klein">${hulp}</p>
      </div>`;
  }

  async function wys_bevestiging(bestelnommer) {
    let pogings = 0;
    const kyk = async () => {
      pogings++;
      let d = null;
      try {
        const r = await fetch("/.netlify/functions/bevestig-kolkie-betaling", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bestelnommer }),
        });
        if (r.ok) d = await r.json();
      } catch (f) {}
      if (d && d.stand === "betaal") return stand_betaal(d);
      if (d && d.stand === "bedrag_klop_nie") return stand_wag(t("kb_fout_bedrag"));
      if (pogings < 12) {
        stand_wag(t("kb_wag_teks"));
        setTimeout(kyk, 2500);
      } else {
        stand_wag(t("kb_wag_lank"));
      }
    };
    kyk();
  }

  document.addEventListener("DOMContentLoaded", () => {
    koppel_taal();
    const bestelnommer = q.get("bestelnommer");
    if (bestelnommer) return wys_bevestiging(bestelnommer);
    if (toestand.verslag && !toestand.koepon_kode && !toestand.geen_outo) {
      // Van die slotskerm af: vra die gesin se koepon (en stuur die e-pos nou).
      fetch("/.netlify/functions/kolkie-proef-nou", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ verslag: toestand.verslag }) })
        .then((r) => r.json()).then((d) => { if (d && d.kode) toestand.koepon_kode = d.kode; }).catch(() => {})
        .finally(wys_betaalblad);
      return;
    }
    wys_betaalblad();
  });
})();
