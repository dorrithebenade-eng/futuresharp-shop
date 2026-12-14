// Geskeduleer (elke uur, sien netlify.toml) — die KolKie-proef.
//
// Nuwe KolKie-profiele speel gratis tot by 20 (Dorrithé, 14 Desember 2026).
// Sodra 'n kind tot 20 geleer het, kry die ouer EEN e-pos met:
//   - die kind se vordering,
//   - 'n skakel na die betaalblad om KolKie oop te sluit,
//   - 'n persoonlike koepon van 25% wat 14 dae geldig is.
//
// Die koepon is per gesin: dit is aan die ouer se e-posadres gebind
// (epos_beperking), word een keer gebruik, en 'n tweede kind van dieselfde
// ouer kry dieselfde kode solank dit nog geldig en ongebruik is.
// Net vir ouers (Dorrithé, 14 Desember 2026); skole kry nie hierdie koepon nie.
//
// Geen pos tussen 20:00 en 07:00 SA-tyd nie; die kind wag dan tot die oggend.
// KolKie se databasis merk elke profiel ná die pos (kol_fs_trial_mark), so
// niemand kry die pos twee keer nie.

const { proef_tou } = require("./_kolkie-app");
const { stuur_proef_vir } = require("./_kolkie-proef");

exports.handler = async () => {
  const uur_sa = (new Date().getUTCHours() + 2) % 24;
  if (uur_sa < 7 || uur_sa >= 20) return { statusCode: 200, body: "Stil ure" };

  let tou;
  try {
    tou = await proef_tou();
  } catch (f) {
    console.error("kolkie-proef-epos: tou", f.message);
    return { statusCode: 502, body: "KolKie onbereikbaar" };
  }
  if (!Array.isArray(tou)) {
    console.error("kolkie-proef-epos: tou", JSON.stringify(tou));
    return { statusCode: 502, body: "Onverwagte antwoord" };
  }

  let gestuur = 0;
  for (const p of tou.slice(0, 50)) {
    try {
      const r = await stuur_proef_vir(p);
      if (!r.ok) {
        console.error(`kolkie-proef-epos: ${p.nickname}`, r.fout);
        continue;
      }
      gestuur++;
    } catch (f) {
      console.error(`kolkie-proef-epos: ${p.nickname}`, f.message);
    }
  }
  console.log(`kolkie-proef-epos: ${gestuur} van ${tou.length} gestuur`);
  return { statusCode: 200, body: `${gestuur} gestuur` };
};
