// public/js/faktuur-wysig-verdeling.js
//
// "Wysig verdeling" op 'n uitgereikte faktuur wat met die hand betaal word en
// nog nie betaal is nie (3 Desember 2026). Sien wysig-verdeling.js vir
// hoekom dit hier mag en by 'n betaalskakel-faktuur nie.
//
// HOE DIT WERK. Die verdelingspaneel regs (faktuur-backoffice.js) is na
// uitreiking gesluit deur die klas fv-toe op <body>. Hierdie lêer haal die
// klas weg en sit fv-wysig-verdeling in die plek: dan kan die verdelingsrye,
// die soort, die kategorie en die hosting verander, maar die begrote koste en
// die handbetaling-merkblokkie bly toe (faktuur.css). Die dokument links bly
// heeltemal gesluit. "Stoor verdeling" stuur net die verdelingsvelde.
//
// GEEN OUTOMATIESE STOOR NIE. merk_vuil() doen niks buite 'n konsep nie, en
// dit is reg so: 'n vasgelegde verdeling verander net wanneer iemand
// uitdruklik stoor.

const FWV = { aan: false, klaar: false };

function fwv_t(sleutel, verstek) {
  const uit = window.t ? window.t(sleutel) : null;
  return uit && uit !== sleutel ? uit : verstek;
}

function fwv_stand(teks, fout) {
  const el = document.getElementById("fwv-stand");
  if (!el) return;
  el.textContent = teks || "";
  el.classList.toggle("fout", Boolean(fout));
}

function fwv_teken_knoppe() {
  const blok = document.getElementById("fwv-blok");
  if (!blok) return;
  blok.innerHTML = FWV.aan
    ? `<button type="button" class="kaart-aksie" id="fwv-stoor">${fwv_t("fwv_stoor", "Stoor verdeling")}</button>
       <button type="button" class="kaart-aksie stil" id="fwv-kanselleer">${fwv_t("fwv_kanselleer", "Kanselleer")}</button>
       <p class="bo-lei" id="fwv-stand"></p>`
    : `<button type="button" class="kaart-aksie stil" id="fwv-wysig">${fwv_t("fwv_wysig", "Wysig verdeling")}</button>
       <p class="bo-lei">${fwv_t("fwv_lei", "Hierdie faktuur word met die hand betaal en is nog nie betaal nie. Die verdeling kan nog verander. Die klient sien dit nie en kry geen e-pos nie.")}</p>
       <p class="bo-lei" id="fwv-stand"></p>`;
  const wysig = document.getElementById("fwv-wysig");
  if (wysig) wysig.addEventListener("click", fwv_begin);
  const stoor = document.getElementById("fwv-stoor");
  if (stoor) stoor.addEventListener("click", fwv_stoor);
  const kanselleer = document.getElementById("fwv-kanselleer");
  if (kanselleer) kanselleer.addEventListener("click", () => window.location.reload());
}

function fwv_begin() {
  FWV.aan = true;
  window.FV_WYSIG_VERDELING = true;
  document.body.classList.remove("fv-toe");
  document.body.classList.add("fv-wysig-verdeling");
  if (typeof window.bo_teken === "function") window.bo_teken();
  fwv_teken_knoppe();
}

async function fwv_stoor() {
  const knop = document.getElementById("fwv-stoor");
  if (knop) knop.disabled = true;
  fwv_stand(fwv_t("fwv_besig", "Word gestoor …"));
  try {
    const resp = await fetch("/.netlify/functions/wysig-verdeling", {
      method: "POST",
      headers: await identiteit_kop({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        sleutel: V.sleutel,
        reels: (V.reels || []).map((r) => ({
          verdeling: r.verdeling || [],
          soort: r.soort,
          kategorie_id: r.kategorie_id || "",
          hosting_pct: r.hosting_pct,
        })),
      }),
    });
    if (!resp.ok) throw new Error(await resp.text());
    fwv_stand(fwv_t("fwv_gestoor", "Verdeling gestoor"));
    setTimeout(() => window.location.reload(), 900);
  } catch (fout) {
    console.error("Kon nie die verdeling stoor nie:", fout);
    fwv_stand((fout && fout.message) || fwv_t("fwv_fout", "Kon nie stoor nie."), true);
    if (knop) knop.disabled = false;
  }
}

// Die vorm laai die faktuur asynchroon. Wag tot V se stand bekend is.
function fwv_kyk() {
  if (FWV.klaar) return;
  if (typeof V === "undefined" || !V || !V.sleutel || !V.stand || V.stand === "konsep") return;
  FWV.klaar = true;
  if (V.stand !== "gestuur" || V.handmatig !== true) return;
  if (new URLSearchParams(window.location.search).get("soort") === "kwotasie") return;

  const kop = document.getElementById("vd-kop");
  if (!kop) return;
  const blok = document.createElement("div");
  blok.className = "fwv-blok";
  blok.id = "fwv-blok";
  kop.parentNode.insertBefore(blok, kop);
  fwv_teken_knoppe();
}

document.addEventListener("DOMContentLoaded", () => {
  let pogings = 0;
  const tyd = setInterval(() => {
    fwv_kyk();
    if (FWV.klaar || ++pogings > 60) clearInterval(tyd);
  }, 500);
});
