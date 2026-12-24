// netlify/functions/stuur-geskeduleerde-geskenke.js
//
// GESKEDULEERD -- elke kwartier (sien netlify.toml). 24 Desember 2026.
//
// Stuur die geskenk-e-pos aan die ontvanger vir elke geskenk met
// `geskeduleer.stuur_op` wat verby is en `geskeduleer.gestuur_op` nog leeg.
// Sien maak-faktuur-geskenk.js.
//
// DIE MERKER WORD EERS NÁ DIE POS GESKRYF, soos by leen-herinnering.js. 'n
// Pos wat misluk, word die volgende kwartier weer probeer.

const { kry_store } = require("./_blob-store");
const { stuur_geskenkbewys, stoor_geskenk } = require("./_geskenke");

exports.handler = async () => {
  const store = kry_store("geskenke");
  const { blobs } = await store.list();
  const nou = Date.now();
  let gestuur = 0;

  for (const b of blobs) {
    const rekord = await store.get(b.key, { type: "json" }).catch(() => null);
    const g = rekord && rekord.geskeduleer;
    if (!g || g.gestuur_op || !g.epos || !g.stuur_op) continue;
    if (new Date(g.stuur_op).getTime() > nou) continue;
    if (rekord.ontvang) continue;

    const uitslag = await stuur_geskenkbewys(rekord, g.epos, { ontvanger: true });
    if (!uitslag || !uitslag.ok) {
      console.error(`Geskeduleerde geskenk ${rekord.kode} kon nie gestuur word nie`);
      continue;
    }
    rekord.geskeduleer = { ...g, gestuur_op: new Date().toISOString() };
    await stoor_geskenk(rekord);
    gestuur += 1;
  }

  console.log(`stuur-geskeduleerde-geskenke: ${gestuur} gestuur`);
  return { statusCode: 200, body: JSON.stringify({ gestuur }) };
};
