// kolkie-betaal.js — die KolKie-betaalblad (Desember 2026).
//
// Drie toestande, uit die adres gelees:
//   ?verwysing=...&epos=...&taal=   die betaalblad (prys, koepon, Betaal)
//   ?bestelnommer=...&taal=         terug van Paystack: die bevestiging
//   anders                          die skakel is onvolledig
//
// Die prys kom altyd van die bediener (kolkie-prys); die blaaier bereken niks.
// Teks kom uit taal.js (sleutels kb_*). taal.js lees ?taal= by die laai.

(function () {
  const KOLKIE_APP = "https://kolkie.futuresharp.co.za/";
  const q = new URLSearchParams(window.location.search);
  const lyf = document.getElementById("kb-lyf");
  const taal = () => (typeof kry_huidige_taal === "function" ? kry_huidige_taal() : "af");
  const e = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rand = (sent) => (typeof t_rand === "function" ? t_rand(sent, taal()) : "R" + (sent / 100).toFixed(2));
  const datum = (s) => (s ? String(s).replace(/-/g, "/") : "");
  const vul = (teks, w) => teks.replace("{v}", `<b>${e(w.v || "")}</b>`).replace("{e}", `<b>${e(w.e || "")}</b>`);

  let koepon_kode = "";

  // Taalwissel: die adres se ?taal= wen by die laai, dus word dit hier
  // vervang voordat die blad herlaai.
  function koppel_taal() {
    document.querySelectorAll(".kb-taal button").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.taal === taal()));
      b.addEventListener("click", () => {
        if (b.dataset.taal === taal()) return;
        try { localStorage.setItem("future_shop_taal", b.dataset.taal); } catch (f) {}
        q.set("taal", b.dataset.taal);
        window.location.search = q.toString();
      });
    });
    document.documentElement.lang = taal();
  }

  function stand(merk_klas, merk, titel, teks, knoppie) {
    lyf.innerHTML = `
      <div class="kb-stand">
        <div class="kb-merk ${merk_klas}">${merk}</div>
        <h1>${e(titel)}</h1>
        <p>${teks}</p>
        ${knoppie ? `<a class="kb-knop" href="${KOLKIE_APP}">${e(t("kb_gaan_kolkie"))}</a>` : ""}
      </div>`;
  }

  // ── Die betaalblad ──────────────────────────────────────────────────
  async function wys_betaalblad(verwysing, epos, melding) {
    let p;
    try {
      const r = await fetch("/.netlify/functions/kolkie-prys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ verwysing, koepon_kode: koepon_kode || undefined }),
      });
      if (!r.ok) throw new Error(r.status);
      p = await r.json();
    } catch (f) {
      lyf.innerHTML = `<p class="kb-melding kb-is-fout">${e(t("kb_fout"))}</p>`;
      return;
    }
    if (p.reeds_betaal) {
      stand("", "✓", t("kb_reeds_titel"), vul(e(t("kb_reeds_teks")), { v: verwysing }), true);
      return;
    }
    if (koepon_kode && p.koepon_fout) {
      melding = { fout: true, teks: t("kb_k_" + p.koepon_fout) };
      koepon_kode = "";
    }
    const en = taal() === "en";
    const reels = [`<div class="kb-ry"><span>${e(t("kb_produk"))}</span></div>`];
    const het_afslag = p.aanbod || p.koepon;
    reels.push(`<div class="kb-ry"><span>${e(t("kb_prys"))}</span><span class="kb-n ${het_afslag ? "kb-oud" : ""}">${rand(p.lys_prys_sent)}</span></div>`);
    if (p.aanbod) {
      reels.push(`<div class="kb-ry kb-af"><span>${e(en ? p.aanbod.beskrywing_en : p.aanbod.beskrywing_af)}</span><span class="kb-n">−${rand(p.aanbod.afslag_sent)}</span></div>`);
      if (p.aanbod.tot) reels.push(`<div class="kb-ry kb-klein-reel"><span>${e(t("kb_aanbod_tot"))} ${e(datum(p.aanbod.tot))}</span></div>`);
    }
    if (p.koepon) {
      reels.push(`<div class="kb-ry kb-af"><span>${e(t("kb_koepon_lyn"))} ${e(p.koepon.kode)}</span><span class="kb-n">−${rand(p.koepon.afslag_sent)}</span></div>`);
    }
    reels.push(`<div class="kb-ry kb-tot"><span>${e(t("kb_bedrag"))}</span><span class="kb-n">${rand(p.bedrag_sent)}</span></div>`);

    lyf.innerHTML = `
      <h1>${e(t("kb_titel"))}</h1>
      <p>${e(t("kb_inleiding"))}</p>
      <div class="kb-kaart">${reels.join("")}</div>
      <div class="kb-kaart">
        <label class="kb-etiket" for="kb-kode">${e(t("kb_koepon"))}</label>
        ${p.koepon
          ? `<div class="kb-kode"><input id="kb-kode" value="${e(p.koepon.kode)}" disabled><button type="button" class="kb-tweede" id="kb-kode-weg">${e(t("kb_koepon_verwyder"))}</button></div>`
          : `<form class="kb-kode" id="kb-kode-vorm"><input id="kb-kode" autocomplete="off" placeholder="${e(t("kb_koepon_plek"))}" maxlength="24"><button type="submit">${e(t("kb_pas_toe"))}</button></form>`}
        ${melding ? `<p class="kb-melding ${melding.fout ? "kb-is-fout" : ""}" role="status">${e(melding.teks)}</p>` : ""}
      </div>
      <div class="kb-kaart kb-info">
        <div class="kb-ry"><span>${e(t("kb_kwitansie_aan"))}</span><b>${e(epos)}</b></div>
        <div class="kb-ry"><span>${e(t("kb_verwysing"))}</span><b class="kb-n">${e(verwysing)}</b></div>
      </div>
      <button type="button" class="kb-knop" id="kb-betaal">${e(t("kb_betaal"))} ${rand(p.bedrag_sent)}</button>
      <p class="kb-melding kb-is-fout" id="kb-betaal-fout" role="status" hidden></p>
      <p class="kb-klein">${e(t("kb_metode"))}<br>${e(t("kb_eenmalig"))}</p>`;

    const vorm = document.getElementById("kb-kode-vorm");
    if (vorm) {
      vorm.addEventListener("submit", (g) => {
        g.preventDefault();
        const kode = document.getElementById("kb-kode").value.trim().toUpperCase();
        if (!kode) return;
        koepon_kode = kode;
        wys_betaalblad(verwysing, epos);
      });
    }
    const weg = document.getElementById("kb-kode-weg");
    if (weg) weg.addEventListener("click", () => { koepon_kode = ""; wys_betaalblad(verwysing, epos); });

    document.getElementById("kb-betaal").addEventListener("click", async (g) => {
      const knop = g.currentTarget;
      const fout = document.getElementById("kb-betaal-fout");
      knop.disabled = true;
      knop.textContent = t("kb_besig");
      fout.hidden = true;
      try {
        const r = await fetch("/.netlify/functions/begin-kolkie-betaling", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ verwysing, epos, taal: taal(), koepon_kode: koepon_kode || undefined }),
        });
        const d = await r.json().catch(() => ({}));
        if (d.reeds_betaal) return wys_betaalblad(verwysing, epos);
        if (d.gratis && d.bestelnommer) return wys_bevestiging(d.bestelnommer);
        if (r.ok && d.authorization_url) { window.location.href = d.authorization_url; return; }
        if (d.fout_kode && t("kb_k_" + d.fout_kode) !== "kb_k_" + d.fout_kode) {
          koepon_kode = "";
          return wys_betaalblad(verwysing, epos, { fout: true, teks: t("kb_k_" + d.fout_kode) });
        }
        throw new Error(d.fout_kode || r.status);
      } catch (f) {
        knop.disabled = false;
        knop.textContent = `${t("kb_betaal")} ${rand(p.bedrag_sent)}`;
        fout.textContent = t("kb_fout");
        fout.hidden = false;
      }
    });
  }

  // ── Terug van Paystack ──────────────────────────────────────────────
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
      if (d && d.stand === "betaal") {
        stand("", "✓", t("kb_ontvang_titel"), vul(e(t("kb_ontvang_teks")), { v: d.verwysing, e: d.epos }), true);
        return;
      }
      if (d && d.stand === "bedrag_klop_nie") {
        stand("kb-oop", "!", t("kb_wag_titel"), e(t("kb_fout_bedrag")), false);
        return;
      }
      if (pogings < 12) {
        stand("kb-wag", "…", t("kb_wag_titel"), e(t("kb_wag_teks")), false);
        setTimeout(kyk, 2500);
      } else {
        stand("kb-wag", "…", t("kb_wag_titel"), e(t("kb_wag_lank")), true);
      }
    };
    kyk();
  }

  document.addEventListener("DOMContentLoaded", () => {
    koppel_taal();
    const bestelnommer = q.get("bestelnommer");
    const verwysing = (q.get("verwysing") || "").trim();
    const epos = (q.get("epos") || "").trim();
    if (bestelnommer) return wys_bevestiging(bestelnommer);
    if (verwysing && epos) return wys_betaalblad(verwysing, epos);
    stand("kb-oop", "?", t("kb_geen_skakel_titel"), e(t("kb_geen_skakel_teks")), true);
  });
})();
