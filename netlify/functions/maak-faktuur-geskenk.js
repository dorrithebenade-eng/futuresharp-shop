// netlify/functions/maak-faktuur-geskenk.js
//
// GESKENK UIT 'N FAKTUUR (24 Desember 2026). 'n Kliënt betaal e-boeke deur 'n
// faktuur (dikwels met die hand) en wil hê dat iemand anders dit as geskenk
// kry. Daar is geen winkelbestelling nie, dus kan maak-bestelling-geskenk.js
// nie gebruik word nie. Hierdie funksie skep dieselfde eenmalige geskenkkode
// as _geskenke.js, maar met die faktuur as bron.
//
// Rol: personeel.
//
// POST { faktuur_nommer, produk_slugs: [slug], aan?, van?, boodskap?,
//        ontvanger_epos, stuur_op?, boeke_teks? }
//   boeke_teks: kort beskrywing wat die lys titels in die e-pos vervang.
//   bcc_epos: 'n blinde afskrif van die e-pos aan die ontvanger (bv. die gewer).
//   onderwerp: eie onderwerpreël vir die e-pos aan die ontvanger.
//   meervoud: true as die geskenk vir meer as een persoon is ("julle").
//   stuur_op: ISO-tyd. Sonder dit gaan die e-pos dadelik aan die ontvanger.
//             Met dit stuur stuur-geskeduleerde-geskenke.js die e-pos op of
//             kort ná daardie tyd.
// -> { kode, items, gestuur_aan, stuur_op }
//
// GEVOLG
// - Die geld, die verdeling en die joernaal bly by die faktuur. Die geskenk
//   self is nie 'n verkoop nie: die ontvanger kry die boeke as 'n
//   R0-bestelling wanneer sy die kode by geskenk.html inlos (ontvang-geskenk.js).
// - Weier as die faktuur reeds 'n geskenkkode het, of as 'n produk geen
//   e-boek het nie.

const { kry_store } = require("./_blob-store");
const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { kry_fakture_store, nommer_na_sleutel } = require("./_fakture");
const { maak_kode, lees_geskenk, stoor_geskenk, stuur_geskenkbewys, skoon_geskenk_besonderhede } = require("./_geskenke");

const EPOS = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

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

  const nommer = String(invoer.faktuur_nommer || "").trim();
  const sleutel = nommer_na_sleutel(nommer);
  if (!sleutel) return antwoord(400, "Ongeldige faktuurnommer");
  const fakture = kry_fakture_store();
  const faktuur = await fakture.get(sleutel, { type: "json" });
  if (!faktuur) return antwoord(404, "Faktuur nie gevind nie");
  if (faktuur.geskenk_kode) return antwoord(409, `Faktuur het reeds geskenkkode ${faktuur.geskenk_kode}`);

  const ontvanger = String(invoer.ontvanger_epos || "").trim().toLowerCase();
  if (!EPOS.test(ontvanger)) return antwoord(400, "Ongeldige e-posadres vir die ontvanger");

  const bcc = String(invoer.bcc_epos || "").trim().toLowerCase();
  if (bcc && !EPOS.test(bcc)) return antwoord(400, "Ongeldige bcc_epos");

  let stuur_op = null;
  if (invoer.stuur_op) {
    const t = new Date(invoer.stuur_op);
    if (isNaN(t.getTime())) return antwoord(400, "Ongeldige stuur_op");
    stuur_op = t.toISOString();
  }

  const slugs = Array.isArray(invoer.produk_slugs) ? invoer.produk_slugs.map((s) => String(s || "").trim()).filter(Boolean) : [];
  if (!slugs.length) return antwoord(400, "Geen produkte nie");
  const katalogus = kry_store("katalogus");
  const items = [];
  for (const slug of slugs) {
    const produk = await katalogus.get(slug, { type: "json" });
    if (!produk) return antwoord(400, `Onbekende produk: ${slug}`);
    if (!(produk.formate && produk.formate.eboek)) return antwoord(400, `${produk.titel} het geen e-boek nie`);
    items.push({ produk_slug: produk.slug || slug, titel: produk.titel, formaat: "eboek" });
  }

  let kode = maak_kode();
  for (let poging = 0; poging < 5 && (await lees_geskenk(kode)); poging++) kode = maak_kode();

  const deur = String(gebruiker.email || "").toLowerCase();
  const nou = new Date().toISOString();
  const rekord = {
    kode,
    bestelnommer: nommer,
    faktuur: nommer,
    geskep_op: nou,
    koper: { id: null, epos: String((faktuur.klient && faktuur.klient.epos) || "").trim() },
    ...skoon_geskenk_besonderhede({ aan: invoer.aan, van: invoer.van, boodskap: invoer.boodskap }),
    items,
    boeke_teks: String(invoer.boeke_teks || "").trim().slice(0, 120),
    meervoud: invoer.meervoud === true,
    onderwerp: String(invoer.onderwerp || "").trim().slice(0, 120),
    bcc,
    ontvang: null,
    uit_faktuur: { op: nou, deur },
    geskeduleer: { epos: ontvanger, stuur_op: stuur_op || nou, gestuur_op: null },
  };
  await stoor_geskenk(rekord);

  // Merk die faktuur, sodat dieselfde geskenk nie twee keer gemaak word nie.
  // Die faktuur se ander velde bly onaangeraak.
  await fakture.setJSON(sleutel, { ...faktuur, geskenk_kode: kode });

  let gestuur_aan = null;
  if (!stuur_op) {
    const uitslag = await stuur_geskenkbewys(rekord, ontvanger, { ontvanger: true });
    if (uitslag && uitslag.ok) {
      rekord.geskeduleer.gestuur_op = new Date().toISOString();
      await stoor_geskenk(rekord);
      gestuur_aan = ontvanger;
    }
  }

  return antwoord(200, { kode, items: items.map((i) => i.titel), gestuur_aan, stuur_op });
};
