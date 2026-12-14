// Publiek — die KolKie-app sluit 'n profiel oop met 'n aktiveringskode.
//
// POST in JSON: { kode: "KK-XXXX-XXXX", verslag: "<profiel se verslag-token>" }
//
// Die verslag-token is die profiel se private sleutel (48 heksadesimale
// karakters); net die app en die ouer ken dit. Future Shop stoor nie die
// token nie, net 'n SHA-256-afdruk daarvan as die "profiel" in die kode se
// gebruik-lys, sodat dieselfde profiel nooit twee plekke gebruik nie.
//
// Volgorde: kyk of die kode geldig is en plek het, sluit die profiel in
// KolKie se databasis oop, en teken dan eers die gebruik aan.
//
// Antwoord: { ok, nickname, reeds } of { ok: false, fout }
//   fout: ONGELDIG, ONBEKEND, ONAKTIEF, VOL, PROFIEL, STELSEL

const crypto = require("crypto");
const { kry_store } = require("./_blob-store");
const { skoon_kode, kode_stand } = require("./_kolkie");
const { sluit_profiel_oop } = require("./_kolkie-app");

const OORSPRONGE = ["https://kolkie.futuresharp.co.za", "https://kolkie.co.za", "https://www.kolkie.co.za"];

function koppe(event) {
  const o = (event.headers && (event.headers.origin || event.headers.Origin)) || "";
  return {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": OORSPRONGE.includes(o) ? o : OORSPRONGE[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

exports.handler = async (event) => {
  const h = koppe(event);
  const json = (s, d) => ({ statusCode: s, headers: h, body: JSON.stringify(d) });
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: h, body: "" };
  if (event.httpMethod !== "POST") return json(405, { ok: false, fout: "METODE" });

  let invoer = {};
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { ok: false, fout: "ONGELDIG" });
  }
  const kode = skoon_kode(invoer.kode);
  const verslag = String(invoer.verslag || "").trim();
  if (!kode || !/^[0-9a-f]{40,128}$/i.test(verslag)) return json(400, { ok: false, fout: "ONGELDIG" });

  const store = kry_store("kolkie-kodes");
  const rekord = await store.get(kode, { type: "json" });
  if (!rekord) return json(404, { ok: false, fout: "ONBEKEND" });

  const profiel = "v:" + crypto.createHash("sha256").update(verslag).digest("hex").slice(0, 32);
  const gebruik = rekord.gebruik || [];
  const reeds = gebruik.some((g) => g.profiel === profiel);
  if (!reeds) {
    if (!rekord.aktief) return json(409, { ok: false, fout: "ONAKTIEF" });
    if (kode_stand(rekord).oor <= 0) return json(409, { ok: false, fout: "VOL" });
  }

  let antwoord;
  try {
    antwoord = await sluit_profiel_oop(verslag, kode);
  } catch (f) {
    console.error("kolkie-oopsluit:", f.message);
    return json(502, { ok: false, fout: "STELSEL" });
  }
  if (!antwoord || !antwoord.ok) return json(404, { ok: false, fout: "PROFIEL" });

  if (!reeds) {
    // Lees weer net voor die skryf, sodat 'n gelyktydige gebruik nie verlore gaan nie.
    const vars = (await store.get(kode, { type: "json" })) || rekord;
    const lys = vars.gebruik || [];
    if (!lys.some((g) => g.profiel === profiel)) {
      await store.setJSON(kode, { ...vars, gebruik: [...lys, { profiel, op: new Date().toISOString(), naam: antwoord.nickname || "" }] });
    }
  }
  return json(200, { ok: true, nickname: antwoord.nickname || "", reeds: !!antwoord.reeds });
};
