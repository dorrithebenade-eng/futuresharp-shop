// Personeel-beskermd: die voorraad van harde kopieë per eenheid, met wat
// gereserveer is en wat by die drukker bestel moet word, plus die
// drukbestellings by die drukker (sien _voorraad.js).

const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { bereken_alles } = require("./_voorraad");

exports.handler = async (event, context) => {
  if (event.httpMethod !== "GET") {
    return { statusCode: 405, body: "Metode nie toegelaat nie" };
  }
  // ROL "voorraad" (8 Des 2026): Ignatius kry Voorraad sonder personeel.
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, ["personeel", "voorraad", "bestellings"]);
  if (!gebruiker) {
    return { statusCode: 403, body: "Geen toegang nie — personeel-, voorraad- of bestellings-rol vereis" };
  }
  try {
    const { eenhede, drukbestellings, kodes, nie_verkoop, per_bestelling } = await bereken_alles();
    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      body: JSON.stringify({ eenhede, drukbestellings, kodes, nie_verkoop, per_bestelling, opgestel_op: new Date().toISOString() }),
    };
  } catch (fout) {
    console.error("Kon nie die voorraad bereken nie:", fout);
    return { statusCode: 500, body: "Kon nie die voorraad laai nie" };
  }
};
