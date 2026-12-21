// Personeel-beskermd — die lys van KolKie-kinders vir die paneel se
// afdeling "KolKie: Kinders" (paneel-kolkie-kinders.js).
//
// GET. Die data kom leesalleen uit KolKie se databasis (kol_fs_kids, met die
// gedeelde sleutel KOLKIE_GEHEIM). Niks word hier gestoor nie.
//
// "ken" is die getal wat die kind bemeester het, soos die app dit bereken
// (learnedNow): by fase "done" die hoogste getal, anders 5 minder.

const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { kinders_lys } = require("./_kolkie-app");
const { kry_store } = require("./_blob-store");

// Soort registrasie:
//   toets  — in KolKie as toetsprofiel gemerk (is_test)
//   proef  — nog nie oopgesluit nie (speel gratis tot by 20)
//   betaal — oopgesluit met 'n kode uit 'n bestelling waarvoor meer as R0 betaal is
//   gratis — oopgesluit sonder betaling (R0-bestelling, 100%-koepon, of 'n ander kode soos TOETSER)
async function soort_van(k, kas) {
  if (k.is_test) return "toets";
  if (!k.oop) return "proef";
  const kode = String(k.oop_kode || "");
  if (!/^KK-/.test(kode)) return "gratis";
  if (!kas.has(kode)) {
    kas.set(kode, (async () => {
      const rek = await kry_store("kolkie-kodes").get(kode, { type: "json" });
      if (!rek || !rek.bestelnommer) return "gratis";
      const b = await kry_store("kolkie-bestellings").get(String(rek.bestelnommer), { type: "json" });
      return b && b.status === "Betaal" && Number(b.bedrag_sent) > 0 ? "betaal" : "gratis";
    })().catch(() => "gratis"));
  }
  return kas.get(kode);
}

// Registrasie het soms die bynaam agter die van herhaal ("Dominic Mostert Dominic").
// Laat die laaste woord weg as dit dieselfde is as die eerste.
function skoon_naam(n) {
  const w = String(n || "").trim().split(/\s+/);
  if (w.length > 2 && w[w.length - 1].toLowerCase() === w[0].toLowerCase()) w.pop();
  return w.join(" ");
}

exports.handler = async (event, context) => {
  if (event.httpMethod !== "GET") {
    return { statusCode: 405, body: JSON.stringify({ fout: "Metode nie toegelaat nie" }) };
  }
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, "personeel");
  if (!gebruiker) {
    return { statusCode: 403, body: JSON.stringify({ fout: "Geen toegang nie — personeel-rol vereis" }) };
  }

  try {
    const lys = await kinders_lys();
    if (!Array.isArray(lys)) {
      return { statusCode: 502, body: JSON.stringify({ fout: (lys && lys.error) || "Onverwagte antwoord van KolKie" }) };
    }
    const kas = new Map();
    const soorte = await Promise.all(lys.map((k) => soort_van(k, kas)));
    const kinders = lys.map((k, i) => {
      const top = Number(k.top) || 5;
      const ken = k.phase === "done" ? top : Math.max(0, top - 5);
      return {
        id: k.id,
        bynaam: skoon_naam(k.nickname),
        epos: k.email || "",
        taal: k.lang || "af",
        verslag: k.report || "",
        bron: k.bron || "",
        betaal: !!k.oop,
        geskep: k.geskep || null,
        laas_dag: k.laas_dag || null,
        bygewerk: k.bygewerk || null,
        top,
        ken,
        dae: Number(k.dae) || 0,
        antwoorde: Number(k.antwoorde) || 0,
        reg: Number(k.reg) || 0,
        // Profiel (kolom 'Profiel'): wat die ouer nog moet aanvul.
        het_van: !!k.het_van,
        geslag: k.geslag || "",
        geboorte: k.geboorte || "",
        aanvul_epos: k.aanvul_epos || "",
        is_toets: !!k.is_test,
        soort: soorte[i],
      };
    });
    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      body: JSON.stringify({ kinders }),
    };
  } catch (f) {
    return { statusCode: 502, body: JSON.stringify({ fout: f.message || String(f) }) };
  }
};
