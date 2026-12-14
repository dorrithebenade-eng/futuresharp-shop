// paneel-koepon-kolkie.js — KolKie-koepons in die bestaande Koepons-afdeling
// (Desember 2026). Dieselfde patroon as paneel-koepon-talks.js:
//   - die formaat-opsie "KolKie";
//   - wanneer dit gekies is, word die boek-, outeur- en soortvelde versteek;
//   - 'n eie indiening (dieselfde skep-koepon/wysig-koepon) met
//     formaat_beperking "kolkie" en geen boeke nie.
// Net die KolKie-betaalblad aanvaar so 'n koepon (sien _kolkie.js).
//
// Hang af van paneelbord.js (kry_outorisasie_kop, sluit_koepon_vorm,
// laai_koepons, koepon_wysig_kode) en paneel-koepon-talks.js (pkt_wys).

function pkk_is_kolkie() {
  const f = document.getElementById("koepon-vorm-formaat");
  return f && f.value === "kolkie";
}

function pkk_pas_vorm_aan() {
  if (!pkk_is_kolkie()) return;
  ["koepon-vorm-produk", "koepon-vorm-outeur", "koepon-vorm-soort-velde"].forEach((id) => {
    const veld = document.getElementById(id);
    const etiket = document.querySelector(`label[for="${id}"]`);
    if (veld) veld.style.display = "none";
    if (etiket) etiket.style.display = "none";
  });
  const talk = document.getElementById("pkt-talk-velde");
  if (talk) talk.style.display = "none";
}

async function pkk_dien_in(g) {
  if (!pkk_is_kolkie()) return;
  g.preventDefault();
  g.stopImmediatePropagation();
  const fout = document.getElementById("paneel-koepon-vorm-foute");
  fout.style.display = "none";
  const liggaam = {
    kode: document.getElementById("koepon-vorm-kode").value.trim(),
    tipe: document.getElementById("koepon-vorm-tipe").value,
    afslag_tipe: document.getElementById("koepon-vorm-afslag-tipe").value,
    afslag_waarde: Number(document.getElementById("koepon-vorm-afslag-waarde").value),
    produk_slugs: [],
    formaat_beperking: "kolkie",
    maks_gebruike: Number(document.getElementById("koepon-vorm-maks-gebruike").value) || 1,
    verval_op: document.getElementById("koepon-vorm-verval").value || null,
    outeur_id: null,
    nota: document.getElementById("koepon-vorm-nota").value.trim(),
  };
  const wysig = typeof koepon_wysig_kode !== "undefined" && koepon_wysig_kode;
  if (wysig) {
    liggaam.kode = koepon_wysig_kode;
    liggaam.wysig = true;
  }
  const knoppie = document.getElementById("paneel-koepon-vorm-indien");
  knoppie.disabled = true;
  try {
    const resp = await fetch(wysig ? "/.netlify/functions/wysig-koepon" : "/.netlify/functions/skep-koepon", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...kry_outorisasie_kop() },
      body: JSON.stringify(liggaam),
    });
    if (!resp.ok) {
      const data = await resp.json().catch(() => null);
      throw new Error((data && data.fout) || `Status ${resp.status}`);
    }
    sluit_koepon_vorm();
    laai_koepons();
  } catch (f) {
    fout.textContent = f.message;
    fout.style.display = "block";
  } finally {
    knoppie.disabled = false;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const vorm = document.getElementById("paneel-koepon-vorm");
  const formaat = document.getElementById("koepon-vorm-formaat");
  if (!vorm || !formaat) return;
  formaat.insertAdjacentHTML("beforeend", `<option value="kolkie">KolKie</option>`);
  // Ná paneel-koepon-talks.js se eie hanteerder, wat die boekvelde weer wys.
  formaat.addEventListener("change", () => setTimeout(pkk_pas_vorm_aan, 0));
  vorm.addEventListener("submit", pkk_dien_in, true);
});
