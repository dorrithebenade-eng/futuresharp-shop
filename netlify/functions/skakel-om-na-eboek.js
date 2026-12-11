// netlify/functions/skakel-om-na-eboek.js
//
// HARDE KOPIE NA E-BOEK (11 Desember 2026). 'n Koper het per ongeluk harde
// kopieë bestel en wou die e-boeke hê. Hierdie funksie skakel die harde
// kopieë op 'n betaalde bestelling om na e-boeke, sodat die koper dadelik
// toegang in haar leeskamer kry (kry-my-boeke.js lees die items van haar
// betaalde bestellings).
//
// Rol: personeel.
//
// POST { bestelnommer, nota? }
// -> { bestelnommer, totaal_voor_sent, totaal_na_sent, terugbetaal_sent }
//
// HOE DIE PRYS BEREKEN WORD
//   'n Harde kopie se prys is die boek se verkoopprys plus die drukkoste
//   (druk_sent). Die e-boek kry die verkoopprys sonder die drukkoste. Die
//   koepon en reeksafslag wat by die koop gegeld het, bly dus behoue, en die
//   outeurs se aandeel (bereken op die verkoopprys sonder drukkoste) bly
//   onveranderd. Die terugbetaling is presies die drukkoste.
//
// WAT DIT NIE DOEN NIE
//   - Dit betaal niks terug nie. Die terugbetaling word in Paystack se
//     paneel gedoen. Die bedrag word hier op die bestelling aangeteken
//     (terugbetaling.status "uitstaande") vir die boekhouding.
//   - Dit stuur geen e-pos nie.
//   - 'n Bestelling waarvan die harde kopieë reeds gestuur of afgehaal is,
//     word geweier.

const { kry_store } = require("./_blob-store");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");

function antwoord(kode, liggaam) {
  return {
    statusCode: kode,
    headers: { "Content-Type": "application/json" },
    body: typeof liggaam === "string" ? JSON.stringify({ fout: liggaam }) : JSON.stringify(liggaam),
  };
}

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") return antwoord(405, "Metode nie toegelaat nie");
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, ["personeel"]);
  if (!gebruiker) return antwoord(403, "Geen toegang nie, personeel-rol vereis");

  let invoer;
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return antwoord(400, "Ongeldige JSON");
  }
  const nr = String(invoer.bestelnommer || "").trim();
  if (!/^FS-\d{4}-\d+$/.test(nr)) return antwoord(400, "Verpligte veld: bestelnommer");

  const store = kry_store("bestellings");
  const b = await store.get(nr, { type: "json" });
  if (!b) return antwoord(404, "Bestelling nie gevind nie");
  if (b.status !== "Nuut" || !b.paystack || !b.paystack.geverifieer) return antwoord(409, "Bestelling is nie betaal nie");
  if (b.versending && b.versending.gestuur) return antwoord(409, "Die harde kopieë is reeds gestuur of afgehaal");

  const items = Array.isArray(b.items) ? b.items : [];
  const hk = items.filter((i) => i.formaat === "harde_kopie");
  if (!hk.length) return antwoord(409, "Bestelling het geen harde kopieë nie");

  if (hk.some((i) => i.geskenk === true)) return antwoord(409, "Een van die harde kopieë is 'n geskenk; skakel dit met die hand om");

  const besit = new Set(items.filter((i) => i.formaat === "eboek").map((i) => i.produk_slug));
  const dubbel = hk.filter((i) => besit.has(i.produk_slug)).map((i) => i.produk_slug);
  if (dubbel.length) return antwoord(409, `E-boek reeds op die bestelling: ${dubbel.join(", ")}`);

  const nou = new Date().toISOString();
  const deur = String(gebruiker.email || "").toLowerCase();
  const totaal_voor_sent = b.totaal_sent || 0;
  let terugbetaal_sent = 0;

  const nuwe_items = items.map((i) => {
    if (i.formaat !== "harde_kopie") return i;
    const druk = i.druk_sent || 0;
    terugbetaal_sent += druk;
    const { druk_sent, ...res } = i;
    return {
      ...res,
      formaat: "eboek",
      prys_sent: (i.prys_sent || 0) - druk,
      ...(i.oorspronklike_prys_sent ? { oorspronklike_prys_sent: i.oorspronklike_prys_sent - druk } : {}),
      omgeskakel_van: "harde_kopie",
    };
  });

  const totaal_na_sent = nuwe_items.reduce((a, i) => a + (i.prys_sent || 0), 0) + (b.afleweringskoste_sent || 0);

  b.wysigings = Array.isArray(b.wysigings) ? b.wysigings : [];
  b.wysigings.push({
    op: nou,
    deur,
    aksie: "harde_kopie_na_eboek",
    items_voor: items,
    totaal_voor_sent,
    totaal_na_sent,
    nota: String(invoer.nota || "").slice(0, 500),
  });
  b.items = nuwe_items;
  b.totaal_sent = totaal_na_sent;
  b.bevat_harde_kopie = false;
  b.voorraad_toegeken = null;
  b.terugbetaling = {
    bedrag_sent: terugbetaal_sent,
    status: "uitstaande",
    rede: "Harde kopieë omgeskakel na e-boeke",
    aangeteken_op: nou,
    aangeteken_deur: deur,
  };
  b.bygewerk_op = nou;
  await store.setJSON(nr, b);

  return antwoord(200, { bestelnommer: nr, totaal_voor_sent, totaal_na_sent, terugbetaal_sent });
};
