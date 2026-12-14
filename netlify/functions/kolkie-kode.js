// KolKie se kontrolepunt vir aktiveringskodes. KolKie-verkope (Desember 2026).
//
// KolKie roep dit uit sy eie bediener (nie uit die blaaier nie), want die
// gedeelde sleutel KOLKIE_GEHEIM gaan saam. POST in JSON:
//
//   { geheim, aksie: "kyk", kode }
//     → { ok, kode, geldig, plekke, gebruik, oor, epos, taal }
//       geldig = die kode bestaan, is aktief en het 'n plek oor.
//
//   { geheim, aksie: "gebruik", kode, profiel }
//     → { ok, kode, plekke, gebruik, oor, reeds }
//       Merk een plek as gebruik vir KolKie se profiel. Dieselfde profiel
//       twee keer gebruik nie 'n tweede plek nie (reeds = true). Is daar
//       geen plek oor nie: { ok: false, fout: "VOL" }.
//
//   { geheim, aksie: "vrystel", kode, profiel }
//     → gee die plek terug, bv. as KolKie die registrasie nie kon voltooi nie.
//
// Foutkodes: SLEUTEL (verkeerde of geen sleutel), ONBEKEND, ONAKTIEF, VOL,
// GEEN_PROFIEL, AKSIE.

const { kry_store } = require("./_blob-store");
const { skoon_kode, kode_stand } = require("./_kolkie");
const crypto = require("crypto");

const json = (s, d) => ({ statusCode: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(d) });

function sleutel_reg(gegee) {
  const reg = process.env.KOLKIE_GEHEIM || "";
  if (!reg || typeof gegee !== "string") return false;
  const a = Buffer.from(gegee);
  const b = Buffer.from(reg);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Metode nie toegelaat nie" };
  let invoer = {};
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { ok: false, fout: "ONGELDIG" });
  }
  if (!sleutel_reg(invoer.geheim)) return json(401, { ok: false, fout: "SLEUTEL" });

  const kode = skoon_kode(invoer.kode);
  const store = kry_store("kolkie-kodes");
  const rekord = kode ? await store.get(kode, { type: "json" }) : null;
  if (!rekord) return json(404, { ok: false, fout: "ONBEKEND" });

  const aksie = String(invoer.aksie || "kyk");
  const stand = kode_stand(rekord);

  if (aksie === "kyk") {
    return json(200, { ok: true, kode, geldig: rekord.aktief && stand.oor > 0, ...stand, aktief: rekord.aktief, epos: rekord.epos || "", taal: rekord.taal || "af" });
  }

  const profiel = String(invoer.profiel || "").trim().slice(0, 100);
  if (!profiel) return json(400, { ok: false, fout: "GEEN_PROFIEL" });
  const gebruik = rekord.gebruik || [];
  const reeds = gebruik.some((g) => g.profiel === profiel);

  if (aksie === "gebruik") {
    if (reeds) return json(200, { ok: true, kode, ...stand, reeds: true });
    if (!rekord.aktief) return json(409, { ok: false, fout: "ONAKTIEF" });
    if (stand.oor <= 0) return json(409, { ok: false, fout: "VOL" });
    const nuut = { ...rekord, gebruik: [...gebruik, { profiel, op: new Date().toISOString() }] };
    await store.setJSON(kode, nuut);
    return json(200, { ok: true, kode, ...kode_stand(nuut), reeds: false });
  }

  if (aksie === "vrystel") {
    const nuut = { ...rekord, gebruik: gebruik.filter((g) => g.profiel !== profiel) };
    await store.setJSON(kode, nuut);
    return json(200, { ok: true, kode, ...kode_stand(nuut) });
  }

  return json(400, { ok: false, fout: "AKSIE" });
};
