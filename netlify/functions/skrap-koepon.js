// Personeel-beskermd — skrap 'n koepon uit die "koepons"-store.
//
// POST { kode }
//
// Net 'n koepon wat nog NOOIT gebruik is nie, mag geskrap word. 'n Gebruikte
// koepon is deel van 'n betaling se geskiedenis (die bestelling verwys na
// die kode en die afslag), so dit word eerder gedeaktiveer (wysig-koepon.js
// met { kode, aktief: false }).

const { kry_store } = require("./_blob-store");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ fout: "Metode nie toegelaat nie" }) };
  }

  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, "personeel");
  if (!gebruiker) {
    return { statusCode: 403, body: JSON.stringify({ fout: "Geen toegang nie — personeel-rol vereis" }) };
  }

  let invoer;
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, body: JSON.stringify({ fout: "Ongeldige JSON" }) };
  }

  const kode = String(invoer.kode || "").trim().toUpperCase();
  if (!kode) {
    return { statusCode: 400, body: JSON.stringify({ fout: "Verpligte veld: kode" }) };
  }

  const store = kry_store("koepons");
  const koepon = await store.get(kode, { type: "json" });
  if (!koepon) {
    return { statusCode: 404, body: JSON.stringify({ fout: `Geen koepon met kode "${kode}" nie` }) };
  }

  const gebruik = (koepon.gebruike_tot_dusver || 0) > 0 || (koepon.gebruike_geskiedenis || []).length > 0;
  if (gebruik) {
    return {
      statusCode: 409,
      body: JSON.stringify({ fout: "Hierdie koepon is reeds gebruik en kan nie geskrap word nie. Deaktiveer dit eerder." }),
    };
  }

  await store.delete(kode);
  return { statusCode: 200, body: JSON.stringify({ ok: true, kode }) };
};
