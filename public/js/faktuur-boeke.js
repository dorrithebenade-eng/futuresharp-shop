// public/js/faktuur-boeke.js
//
// Koppel die Boeke-register aan die faktuur se Beskrywing-veld (Desember
// 2026). Begin tik "Speel-Slim" en kies die boek en formaat; die
// eenheidsprys vul dan self in uit die register. Die prys bly verstelbaar.
//
// DIESELFDE DATALIST AS DIE WERK-ITEMS (bo-items). faktuur-koste-items.js
// bou daardie lys oor; hy voeg window.FB_OPSIES_HTML agteraan by, sodat die
// boeke nie verdwyn wanneer hy herbou nie.
//
// DIE BESKRYWING IS IN DIE BOEK SE TAAL. 'n Engelse boek kry "(e-book)" of
// "(hard copy)", 'n Afrikaanse een "(e-boek)" of "(harde kopie)".
//
// 'n Kwotasie gebruik dieselfde vorm en kry die boeke ook.

const FBK = { pryse: new Map() };

function fbk_ontsnap(teks) {
  return String(teks == null ? "" : teks)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function fbk_veld_rand(sent) {
  return (Math.round(Number(sent) || 0) / 100).toFixed(2).replace(".", ",");
}

function fbk_bou(data) {
  const etiket = {
    af: { eboek: "e-boek", harde_kopie: "harde kopie", eboeke: "e-boeke", harde_kopiee: "harde kopieë" },
    en: { eboek: "e-book", harde_kopie: "hard copy", eboeke: "e-books", harde_kopiee: "hard copies" },
  };
  const opsies = [];
  for (const b of data.boeke || []) {
    const e = etiket[b.taal] || etiket.af;
    if (b.eboek) opsies.push([`${b.titel} (${e.eboek})`, b.eboek.prys_sent]);
    if (b.harde_kopie) opsies.push([`${b.titel} (${e.harde_kopie})`, b.harde_kopie.prys_sent]);
  }
  for (const p of data.pakkette || []) {
    const e = etiket[p.taal] || etiket.af;
    opsies.push([`${p.naam} (${p.aantal} ${e.eboeke})`, p.eboek.prys_sent]);
    opsies.push([`${p.naam} (${p.aantal} ${e.harde_kopiee})`, p.harde_kopie.prys_sent]);
  }
  FBK.pryse = new Map(opsies);
  window.FB_OPSIES_HTML = opsies
    .map(([naam, prys]) => `<option value="${fbk_ontsnap(naam)}" label="R${fbk_veld_rand(prys)}" data-boek="1"></option>`)
    .join("");

  let lys = document.getElementById("bo-items");
  if (!lys) {
    lys = document.createElement("datalist");
    lys.id = "bo-items";
    document.body.appendChild(lys);
  }
  lys.querySelectorAll('option[data-boek]').forEach((o) => o.remove());
  lys.insertAdjacentHTML("beforeend", window.FB_OPSIES_HTML);
}

// Kies iemand 'n boek uit die lys, vul die prys op dieselfde ry in en laat
// faktuur-vorm.js dit oorneem deur sy eie input-gebeurtenis.
function fbk_luister() {
  document.addEventListener("input", (gebeurtenis) => {
    const el = gebeurtenis.target;
    if (!el || !el.matches || !el.matches('#fv-reels [data-veld="beskrywing"]')) return;
    const prys = FBK.pryse.get(String(el.value || "").trim());
    if (prys === undefined) return;
    const ry = el.closest("tr");
    const prysveld = ry && ry.querySelector('[data-veld="prys"]');
    if (!prysveld) return;
    prysveld.value = fbk_veld_rand(prys);
    prysveld.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function fbk_laai() {
  let sessie = null;
  try {
    sessie = await identiteit_kry_huidige_sessie();
  } catch {
    sessie = null;
  }
  if (!sessie || !identiteit_het_rol(sessie.gebruiker, "boekhouding")) return;
  try {
    const resp = await fetch("/.netlify/functions/kry-boeke-register", { headers: await identiteit_kop() });
    if (!resp.ok) throw new Error(String(resp.status));
    fbk_bou(await resp.json());
  } catch (fout) {
    // Gerief, nie 'n vereiste nie: sonder die register werk die faktuur soos altyd.
    console.error("Kon nie die Boeke-register laai nie:", fout);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  fbk_luister();
  fbk_laai();
});
