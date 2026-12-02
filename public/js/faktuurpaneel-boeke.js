// public/js/faktuurpaneel-boeke.js
//
// Die Boeke-register in die boekhouding (Desember 2026). Wys elke Speel-Slim-
// en Play-Smart-boek met die volle winkelprys, die afslag en die faktuurprys,
// vir die e-boek en die harde kopie, plus die volle reeks.
//
// DIE AFSLAG IS DIE BOEKHOUDING S'N. Die volle prys kom lewendig uit die
// winkel; die afslag word hier ingesit en gestoor (stoor-boeke-register.js).
// Die winkel se eie koepons verander nie.
//
// 'N NUWE LÊER. faktuurpaneel-registers.js skakel reeds tussen die registers;
// hierdie lêer vul net die Boeke-blok.

const FB = { sessie: null, data: null, vuil: false };

function fb_t(sleutel, verstek) {
  const uit = window.t ? window.t(sleutel) : null;
  return uit && uit !== sleutel ? uit : verstek;
}

function fb_ontsnap(teks) {
  return String(teks == null ? "" : teks)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function fb_rand(sent) {
  const r = (Math.round(Number(sent) || 0) / 100);
  return "R" + r.toLocaleString("af-ZA", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

// "100" of "100,50" -> 10000 / 10050. Leeg of ongeldig -> 0.
function fb_na_sent(teks) {
  const n = Number(String(teks || "").replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 0;
}

function fb_veld_rand(sent) {
  const r = Math.round(Number(sent) || 0) / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(".", ",");
}

function fb_styl() {
  if (document.getElementById("fb-styl")) return;
  const s = document.createElement("style");
  s.id = "fb-styl";
  s.textContent = `
    .fb-balk{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 12px}
    .fb-balk .veld-invoer{width:90px}
    .fb-groep{margin:18px 0 6px;font-weight:600}
    .fb-ry{border-bottom:1px solid #E2DFD9;padding:10px 0}
    .fb-titel{margin:0 0 6px}
    .fb-formate{display:flex;flex-wrap:wrap;gap:8px 20px}
    .fb-formaat{display:flex;align-items:center;gap:6px;font-size:14px;flex-wrap:wrap}
    .fb-formaat .etiket{min-width:86px;color:#666}
    .fb-formaat input{width:72px;text-align:right}
    .fb-ou{color:#888}
    .fb-nou{font-weight:600;min-width:60px}
    .fb-stoor{margin-top:16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
  `;
  document.head.appendChild(s);
}

function fb_formaat_html(slug, soort, f, etiket, is_pakket) {
  if (!f) return "";
  if (is_pakket) {
    return `<label class="fb-formaat"><span class="etiket">${fb_ontsnap(etiket)}</span>
      <span class="fb-ou">${fb_ontsnap(fb_t("fb_volle", "Vol"))} ${fb_rand(f.volle_sent)}</span>
      <span>${fb_ontsnap(fb_t("fb_faktuurprys", "Faktuurprys"))} R</span>
      <input class="veld-invoer" inputmode="decimal" data-pakket="${fb_ontsnap(slug)}" data-soort="${soort}" value="${fb_veld_rand(f.prys_sent)}"></label>`;
  }
  return `<label class="fb-formaat"><span class="etiket">${fb_ontsnap(etiket)}</span>
    <span class="fb-ou">${fb_rand(f.volle_sent)}</span>
    <span>− R</span>
    <input class="veld-invoer" inputmode="decimal" data-boek="${fb_ontsnap(slug)}" data-soort="${soort}" value="${fb_veld_rand(f.afslag_sent)}">
    <span>=</span>
    <span class="fb-nou" data-nou="${fb_ontsnap(slug)}-${soort}" data-volle="${f.volle_sent}" data-maks="${f.volle_sent - (f.druk_sent || 0)}">${fb_rand(f.prys_sent)}</span></label>`;
}

function fb_teken() {
  const plek = document.getElementById("fb-lys");
  if (!plek || !FB.data) return;

  const e = fb_t("fb_eboek", "E-boek");
  const h = fb_t("fb_harde_kopie", "Harde kopie");
  const groepe = [
    { taal: "af", naam: fb_t("fb_groep_af", "Speel-Slim (Afrikaans)") },
    { taal: "en", naam: fb_t("fb_groep_en", "Play-Smart (Engels)") },
  ];

  let html = `<div class="fb-balk">
      <span>${fb_ontsnap(fb_t("fb_afslag_almal", "Afslag op elke boek"))} R</span>
      <input class="veld-invoer" id="fb-almal" inputmode="decimal" placeholder="100">
      <button type="button" class="kaart-aksie stil" id="fb-pas-toe">${fb_ontsnap(fb_t("fb_pas_toe", "Pas toe"))}</button>
    </div>
    <p class="fk-hulp">${fb_ontsnap(fb_t("fb_hulp", "Die volle prys kom uit die winkel. Die afslag geld net hier in die boekhouding. By 'n harde kopie bly die drukkoste heel."))}</p>`;

  for (const g of groepe) {
    const boeke = FB.data.boeke.filter((b) => b.taal === g.taal);
    const pakkette = FB.data.pakkette.filter((p) => p.taal === g.taal);
    if (!boeke.length && !pakkette.length) continue;
    html += `<div class="fb-groep">${fb_ontsnap(g.naam)}</div>`;
    for (const b of boeke) {
      html += `<div class="fb-ry"><div class="fb-titel">${fb_ontsnap(b.titel)}</div><div class="fb-formate">
        ${fb_formaat_html(b.slug, "eboek", b.eboek, e, false)}
        ${fb_formaat_html(b.slug, "harde_kopie", b.harde_kopie, h, false)}</div></div>`;
    }
    for (const p of pakkette) {
      html += `<div class="fb-ry"><div class="fb-titel"><b>${fb_ontsnap(p.naam)}</b> (${p.aantal})</div><div class="fb-formate">
        ${fb_formaat_html(p.id, "eboek", p.eboek, e, true)}
        ${fb_formaat_html(p.id, "harde_kopie", p.harde_kopie, h, true)}</div></div>`;
    }
  }

  html += `<div class="fb-stoor">
      <button type="button" class="kaart-aksie" id="fb-stoor">${fb_ontsnap(fb_t("fb_stoor", "Stoor"))}</button>
      <span class="fk-hulp" id="fb-stand"></span></div>`;

  plek.innerHTML = html;

  plek.querySelectorAll("input[data-boek]").forEach((el) => el.addEventListener("input", () => {
    fb_werk_nou_by(el);
    fb_merk_vuil();
  }));
  plek.querySelectorAll("input[data-pakket]").forEach((el) => el.addEventListener("input", fb_merk_vuil));
  document.getElementById("fb-pas-toe").addEventListener("click", () => {
    const veld = document.getElementById("fb-almal");
    if (!String(veld.value).trim()) return;
    const w = fb_veld_rand(fb_na_sent(veld.value));
    plek.querySelectorAll("input[data-boek]").forEach((el) => { el.value = w; fb_werk_nou_by(el); });
    fb_merk_vuil();
  });
  document.getElementById("fb-stoor").addEventListener("click", fb_stoor);
  fb_stand(FB.data.bygewerk_op
    ? `${fb_t("fb_laas_gestoor", "Laas gestoor")}: ${String(FB.data.bygewerk_op).slice(0, 10).replace(/-/g, "/")}`
    : fb_t("fb_nog_nie_gestoor", "Nog nie gestoor nie. Die afslag hierbo is die winkel se huidige aanbod."));
}

function fb_werk_nou_by(el) {
  const uit = document.querySelector(`[data-nou="${el.getAttribute("data-boek")}-${el.getAttribute("data-soort")}"]`);
  if (!uit) return;
  const volle = Number(uit.getAttribute("data-volle")) || 0;
  const maks = Number(uit.getAttribute("data-maks")) || 0;
  const afslag = Math.min(maks, fb_na_sent(el.value));
  uit.textContent = fb_rand(volle - afslag);
}

function fb_merk_vuil() {
  FB.vuil = true;
  fb_stand(fb_t("fb_nie_gestoor", "Veranderinge nog nie gestoor nie"));
}

function fb_stand(teks) {
  const el = document.getElementById("fb-stand");
  if (el) el.textContent = teks;
}

async function fb_stoor() {
  const boeke = {};
  document.querySelectorAll("#fb-lys input[data-boek]").forEach((el) => {
    const slug = el.getAttribute("data-boek");
    boeke[slug] = boeke[slug] || {};
    boeke[slug][el.getAttribute("data-soort") === "eboek" ? "eboek_afslag_sent" : "hk_afslag_sent"] = fb_na_sent(el.value);
  });
  const pakkette = {};
  document.querySelectorAll("#fb-lys input[data-pakket]").forEach((el) => {
    const id = el.getAttribute("data-pakket");
    pakkette[id] = pakkette[id] || {};
    pakkette[id][el.getAttribute("data-soort") === "eboek" ? "eboek_prys_sent" : "hk_prys_sent"] = fb_na_sent(el.value);
  });

  fb_stand(fb_t("fb_stoor_besig", "Word gestoor …"));
  try {
    const resp = await fetch("/.netlify/functions/stoor-boeke-register", {
      method: "POST",
      headers: await identiteit_kop({ "Content-Type": "application/json" }),
      body: JSON.stringify({ boeke, pakkette }),
    });
    if (!resp.ok) throw new Error(await resp.text());
    FB.data = await resp.json();
    FB.vuil = false;
    fb_teken();
    fb_stand(fb_t("fb_gestoor", "Gestoor"));
  } catch (fout) {
    console.error("Kon nie die Boeke-register stoor nie:", fout);
    fb_stand(fb_t("fb_stoor_fout", "Kon nie stoor nie. Probeer weer."));
  }
}

async function fb_laai() {
  const plek = document.getElementById("fb-lys");
  if (!plek) return;
  try {
    const resp = await fetch("/.netlify/functions/kry-boeke-register", { headers: await identiteit_kop() });
    if (!resp.ok) throw new Error(String(resp.status));
    FB.data = await resp.json();
    fb_teken();
  } catch (fout) {
    console.error("Kon nie die Boeke-register laai nie:", fout);
    plek.innerHTML = `<p class="stelsel-boodskap">${fb_ontsnap(fb_t("fb_laai_fout", "Kon nie die boeke laai nie."))}</p>`;
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  if (!document.getElementById("fb-lys")) return;
  try {
    FB.sessie = await identiteit_kry_huidige_sessie();
  } catch {
    FB.sessie = null;
  }
  if (!FB.sessie || !identiteit_het_rol(FB.sessie.gebruiker, "boekhouding")) return;
  fb_styl();
  fb_laai();
});
