// Publiek — die stand van 'n KolKie-betaling wanneer die koper van Paystack
// terugkom. KolKie-verkope.
//
// POST { bestelnommer }. Die webhook is die gesaghebbende pad, maar kan laat
// kom. Is die bestelling nog nie betaal nie, vra ons Paystack self (Verify
// Transaction) en voltooi dit soos die webhook. Die bestelnommer is lukraak
// (8 karakters); wie dit het, het die betaling self gedoen en kry die
// aktiveringskode en die registrasieskakel.

const { kry_store } = require("./_blob-store");
const { voltooi_kolkie_bestelling, registreer_skakel } = require("./_kolkie");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Metode nie toegelaat nie" };
  let invoer = {};
  try {
    invoer = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, body: "Ongeldige JSON" };
  }
  const bestelnommer = String(invoer.bestelnommer || "").trim();
  if (!/^KOL-\d{8}-[A-Z0-9]{8}$/.test(bestelnommer)) return { statusCode: 404, body: "Geen sodanige bestelling nie" };

  const store = kry_store("kolkie-bestellings");
  let bestelling = await store.get(bestelnommer, { type: "json" });
  if (!bestelling) return { statusCode: 404, body: "Geen sodanige bestelling nie" };

  if (bestelling.status !== "Betaal" && bestelling.bedrag_sent > 0) {
    try {
      const resp = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(bestelnommer)}`, {
        headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` },
      });
      const data = await resp.json();
      if (resp.ok && data.status && data.data && data.data.status === "success") {
        await voltooi_kolkie_bestelling(bestelnommer, data.data);
        bestelling = await store.get(bestelnommer, { type: "json" });
      }
    } catch (fout) {
      console.error(`KolKie: kon nie ${bestelnommer} by Paystack nagaan nie:`, fout);
    }
  }

  const betaal = bestelling.status === "Betaal" && bestelling.kode;
  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify({
      stand: betaal ? "betaal" : bestelling.status === "Bedrag klop nie" ? "bedrag_klop_nie" : "wag",
      epos: bestelling.epos,
      getal: bestelling.getal,
      bedrag_sent: bestelling.bedrag_sent,
      kode: betaal ? bestelling.kode : null,
      oop_naam: betaal && typeof bestelling.oop_naam === "string" ? bestelling.oop_naam : null,
      registreer: betaal ? registreer_skakel(bestelling.kode, bestelling.epos, bestelling.taal) : null,
    }),
  };
};
