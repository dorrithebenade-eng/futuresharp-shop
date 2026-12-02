// Word deur voltooi-betaling.js aangeroep wanneer die koper op "Gaan na betaling" klik.
//
// Doen vyf dinge:
// 0. Verifieer die koper se Identity-JWT bediener-kant (_rol-kontrole.js)
//    en koppel hul netlify_identity_id aan die bestelling — dit is wat
//    Fase 5 se "My Boeke" (kry-my-boeke.js) later gebruik om te bepaal
//    watter bestellings aan watter koper behoort.
// 1. Herbou items + totaal SERVER-KANT vanuit die "katalogus"-store — die
//    kliënt se pryse word nooit vertrou nie. Dit voorkom prys-manipulasie
//    (iemand wat die mandjie se prys in die blaaier se dev-tools verander),
//    en is ook nodig om die korrekte verdeling per boek te bepaal.
// 2. Indien enige item(s) 'n verdeling het, skep dinamies 'n Paystack
//    Transaction Split ("op die vlug", soos Paystack self aanbeveel
//    wanneer die samestelling eers by kassa bekend is) en kry 'n
//    split_code terug.
// 3. Stoor 'n konsep-bestelling in Netlify Blobs (status = "Wag vir betaling").
// 4. Roep Paystack se "Initialize Transaction"-eindpunt aan (met split_code
//    indien van toepassing) en gee die authorization_url terug.
//
// PAYSTACK_SECRET_KEY moet as 'n omgewingveranderlike in die Netlify-
// werf-instellings gestel word (nooit in kode nie).
//
// VERDELING-ARGITEKTUUR (uitgebrei): elke verdeling-inskrywing verwys nou
// na 'n rol_tipe (outeur / vennoot / ontwerp_admin / printing /
// aflewering) plus 'n entiteit_id (na die relevante register). Hosting is
// GEEN split-inskrywing nie — dit is 'n suiwer dokumentasie-veld; die
// bedrag bly heeltemal by Future Sharp se hoofrekening (dis presies wat
// gebeur as ons dit eenvoudig NIE by verdeling_per_subrekening voeg nie).
// Ons trek dit wel af by die 3%-veiligheidsnet-berekening hieronder, sodat
// die hoofrekening se ANDER rolle nooit die 3%+Hosting-minimum kan
// oorskry nie.
//
// Oor die verdeling-berekening: 'n Paystack Split Group het EEN tipe
// (persentasie OF vaste bedrag) vir die hele groep, maar 'n boek se
// verdeling in ons katalogus kan per-boek persentasie ÓF vaste bedrag wees.
// Ons versoen dit deur alles om te reken na 'n effektiewe persentasie van
// die item se prys, en dan die subrekening se totale aandeel oor die hele
// bestelling as 'n enkele persentasie van totaal_sent te bereken. Vir
// vaste-bedrag-items is dit wiskundig presies (die bedrag wat Paystack
// uitbetaal, is binne 'n sent van die gestelde vaste bedrag).

const { kry_store } = require("./_blob-store");
const {
  koepon_geld_vir_boek,
  koepon_soort,
  besit_voldoen,
  skoon_kodes,
  pas_koepon_toe,
  sorteer_koepons,
} = require("./_koepon-velde");
const { kry_gebruiker_en_rol_uitslag } = require("./_rol-kontrole");
const { kry_maks_verdeling_sent } = require("./_paystack-koste.js");
const { stuur_outeur_kennisgewings } = require("./_kennisgewing-outeur");
const { stuur_koper_bevestiging } = require("./_kennisgewing-koper");
const { kry_aktiewe_pakkette, pas_pakkette_toe_per_groep } = require("./_reekspakkette");
const { is_eie_item, skoon_geskenk_besonderhede, skep_geskenk_vir_bestelling } = require("./_geskenke");
const { kry_formaat_data } = require("./_harde-kopie-opsies");
const { drukkoste_sent, boekdeel_sent, skoon_metode, afleweringskoste_sent, koerier_tarief_sent, PUNT_METODES, PROVINSIES } = require("./_aflewering");
const { kry_item_name } = require("./_fisiese-items");

// Rol_tipe → watter Blobs-store die entiteit se subrekening-kode in is.
const ROL_TIPE_STORES = {
  outeur: "outeurs",
  vennoot: "vennote",
  ontwerp_admin: "ontwerp-admin",
  printing: "printing",
  aflewering: "aflewering",
};


// HOEVEELHEID (28 November 2026): 'n harde kopie met "aantal" word hier in
// soveel losse items uitgebrei, sodat pryse, drukkoste, verdelings, koepons
// en die koerier se boektelling presies soos by aparte boeke werk.
function brei_aantal_uit(items) {
  const uit = [];
  for (const it of Array.isArray(items) ? items : []) {
    const n = it && it.formaat === "harde_kopie" ? Math.min(100, Math.max(1, Math.round(Number(it.aantal) || 1))) : 1;
    const { aantal, ...rus } = it || {};
    for (let k = 0; k < n; k++) uit.push({ ...rus });
  }
  return uit;
}

exports.handler = async (event, context) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Metode nie toegelaat nie" };
  }

  // --- Stap 0: verifieer die koper se identiteit bediener-kant ---
  // Sonder 'n geldige "koper"-rol-token kan niemand 'n bestelling begin nie
  // — dit voorkom ook dat 'n bestelling aan die verkeerde koper gekoppel
  // word, aangesien ons NOOIT die kliënt se eie voorstel van wie hulle is
  // vertrou nie.
  //
  // TWEE MISLUKKINGS, TWEE KODES. 'n Ontbrekende of verlope token is 401 --
  // meld aan. 'n GELDIGE token sonder die "koper"-rol is 403 -- ons weet wie
  // jy is, en aanmeld gaan niks verander nie. Stuur 'n mens 401 vir albei,
  // stuur die front-end die gebruiker na aanmeld.html, sien daardie bladsy 'n
  // geldige sessie, en stuur hom terug. 'n Lus sonder 'n woord oor wat fout is.
  const { gebruiker, rede } = await kry_gebruiker_en_rol_uitslag(
    event,
    context,
    "koper"
  );
  if (rede === "geen_token") {
    return { statusCode: 401, body: "Meld eers aan om te koop" };
  }
  if (rede !== "ok") {
    return {
      statusCode: 403,
      body: "Hierdie rekening het nie 'n koperprofiel nie",
    };
  }

  let invoer;
  try {
    invoer = JSON.parse(event.body);
  } catch {
    return { statusCode: 400, body: "Ongeldige JSON" };
  }

  const { bestelnommer, koper } = invoer;
  const items = brei_aantal_uit(invoer.items).slice(0, 300);
  let aflewering = invoer.aflewering && typeof invoer.aflewering === "object" ? invoer.aflewering : null;
  // Kaartjieboodskap (November 2026): vrye teks van die koper, beperk tot
  // 300 karakters. Word by elke vertoning ontsnap.
  if (aflewering && typeof aflewering === "object" && "kaartjie" in aflewering) {
    const kaartjie = String(aflewering.kaartjie || "").trim().slice(0, 300);
    if (kaartjie) aflewering.kaartjie = kaartjie;
    else delete aflewering.kaartjie;
  }
  // Harde kopie as geskenk (November 2026): net 'n vlag en die ontvanger se
  // selfoonnommer vir die koerier. Alles anders word weggegooi.
  if (aflewering) {
    if (aflewering.geskenk === true) aflewering.geskenk = true;
    else delete aflewering.geskenk;
    const selfoon = String(aflewering.selfoon || "").trim().slice(0, 30);
    if (selfoon) aflewering.selfoon = selfoon;
    else delete aflewering.selfoon;
    // Die gekose Pudo-kassie of PEP-winkel (1 Desember 2026).
    const punt = String(aflewering.punt || "").trim().slice(0, 200);
    if (punt) aflewering.punt = punt;
    else delete aflewering.punt;
  }

  if (!bestelnommer || !items || !items.length || !koper || !koper.epos || !koper.selfoonnommer) {
    return { statusCode: 400, body: "Onvolledige bestelling-data" };
  }

  const katalogusStore = kry_store("katalogus");
  const bestellingsStore = kry_store("bestellings");

  // Onthou reeds-opgesoekte entiteite binne hierdie versoek (oor al 5
  // registers heen) — voorkom herhaalde Blobs-opsoeke as dieselfde
  // entiteit op meer as een item/formaat se verdeling verskyn.
  const entiteit_kas = {};
  async function kry_entiteit(rol_tipe, entiteit_id) {
    const store_naam = ROL_TIPE_STORES[rol_tipe];
    if (!store_naam || !entiteit_id) return null;

    const kas_sleutel = `${rol_tipe}:${entiteit_id}`;
    if (!(kas_sleutel in entiteit_kas)) {
      const store = kry_store(store_naam);
      entiteit_kas[kas_sleutel] = await store.get(entiteit_id, { type: "json" });
    }
    return entiteit_kas[kas_sleutel];
  }

  // Verhoed dat 'n reeds-betaalde bestelnommer oorskryf word. 'n Konsep
  // wat ná die mandjie-herinnering verval het (sien mandjie-herinnering.js),
  // mag weer lewe kry: die koper het teruggekom en wil nou betaal.
  const bestaande = await bestellingsStore.get(bestelnommer, { type: "json" });
  if (bestaande && bestaande.status !== "Wag vir betaling" && bestaande.status !== "Verval") {
    return { statusCode: 409, body: "Hierdie bestelnommer is reeds verwerk" };
  }

  // --- Stap 0.5: koepon opsoek + basiese validasie (NOOIT die kliënt se
  // eie voorstel van die afslag-bedrag vertrou nie — ons haal die regte
  // koepon-rekord op en bereken self) ---
  //
  // TOT TWEE KODES, een van elke soort (veldtog en lojaliteit; sien
  // _koepon-velde.js). koepon_kode (een kode) werk steeds vir ouer kliënte.
  const koepon_kodes = skoon_kodes(invoer);
  if (koepon_kodes.length > 2) {
    return { statusCode: 400, body: "Jy kan hoogstens twee koepon-kodes gebruik" };
  }
  const koepons = [];
  for (const kode of koepon_kodes) {
    const koeponStore = kry_store("koepons");
    const gevonde_koepon = await koeponStore.get(kode, { type: "json" });

    if (!gevonde_koepon || gevonde_koepon.formaat_beperking === "video") {
      return { statusCode: 400, body: `Koepon-kode ${kode} is nie geldig nie` };
    }
    if (!gevonde_koepon.aktief) {
      return { statusCode: 400, body: `Koepon ${kode} is nie meer aktief nie` };
    }
    if (gevonde_koepon.verval_op && new Date(gevonde_koepon.verval_op) < new Date()) {
      return { statusCode: 400, body: `Koepon ${kode} het verval` };
    }
    if (gevonde_koepon.gebruike_tot_dusver >= gevonde_koepon.maks_gebruike) {
      return { statusCode: 400, body: `Koepon ${kode} is klaar ten volle gebruik` };
    }
    if (gevonde_koepon.koper_id_beperking && gevonde_koepon.koper_id_beperking !== gebruiker.id) {
      return { statusCode: 400, body: `Koepon ${kode} is nie vir jou rekening geldig nie` };
    }
    koepons.push(gevonde_koepon);
  }
  if (koepons.length === 2 && koepon_soort(koepons[0]) === koepon_soort(koepons[1])) {
    return { statusCode: 400, body: "Jy kan net een koepon van elke soort saam gebruik" };
  }
  const gesorteerde_koepons = sorteer_koepons(koepons);

  // Gee terug of 'n koepon op 'n spesifieke item van toepassing is —
  // hou ook "een keer per boek per koper" reg, selfs by 'n
  // veelvuldig-herbruikbare koepon-kode.
  function koepon_geld_vir_item(koepon, produk_slug, formaat) {
    if (!koepon) return false;
    if (koepon.koper_id_beperking && koepon.koper_id_beperking !== gebruiker.id) return false;
    if (!koepon_geld_vir_boek(koepon, produk_slug)) return false;
    if (koepon.formaat_beperking !== "albei" && koepon.formaat_beperking !== formaat) return false;
    const reeds_gebruik_deur_koper = (koepon.gebruike_geskiedenis || []).some(
      (g) => g.koper_id === gebruiker.id && g.produk_slug === produk_slug
    );
    if (reeds_gebruik_deur_koper) return false;
    return true;
  }

  // --- Voorkom dubbele e-boek-aankope + dubbele/onnodige leen ---
  // Slaan al hierdie koper se reeds-betaalde bestellings na om te sien
  // watter e-boeke hulle reeds BESIT (koop), en watter boeke hulle tans
  // 'n AKTIEWE leen-tydperk voor het. 'n Harde kopie kan doelbewus weer
  // gekoop word (bv. geskenk), so dié beperking geld nie daarvoor nie.
  const reeds_besitte_eboeke = new Set();
  const aktiewe_leen_verval = new Map(); // produk_slug -> jongste verval_op (ISO)
  {
    const { blobs: alle_bestelling_sleutels } = await bestellingsStore.list();
    for (const sleutel_item of alle_bestelling_sleutels) {
      const bestaande_bestelling = await bestellingsStore.get(sleutel_item.key, { type: "json" });
      if (!bestaande_bestelling) continue;
      const behoort_aan_koper =
        bestaande_bestelling.koper &&
        bestaande_bestelling.koper.netlify_identity_id === gebruiker.id;
      if (!behoort_aan_koper || bestaande_bestelling.status !== "Nuut") continue;
      for (const besitte_item of bestaande_bestelling.items || []) {
        // 'n Geskenk wat die koper vir iemand anders gekoop het, besit hy nie.
        if (!is_eie_item(besitte_item)) continue;
        if (besitte_item.formaat === "eboek") reeds_besitte_eboeke.add(besitte_item.produk_slug);
        if (besitte_item.formaat === "leen" && besitte_item.verval_op) {
          const huidige = aktiewe_leen_verval.get(besitte_item.produk_slug);
          if (!huidige || new Date(besitte_item.verval_op) > new Date(huidige)) {
            aktiewe_leen_verval.set(besitte_item.produk_slug, besitte_item.verval_op);
          }
        }
      }
    }
  }

  // Lojaliteitskoepons (bv. VOLGENDE50) geld net vir kopers wat reeds een
  // van die koepon se boeke as e-boek besit.
  const sonder_besit = koepons.find((k) => !besit_voldoen(k, reeds_besitte_eboeke));
  if (sonder_besit) {
    return {
      statusCode: 400,
      body: `Koepon ${sonder_besit.kode} is vir lesers wat reeds een van ons boeke besit`,
    };
  }

  // --- Stap 1: herbou items + totaal server-kant vanuit die katalogus ---
  let totaal_sent = 0;
  let hosting_totaal_sent = 0;
  let bevat_harde_kopie = false;
  let getal_harde_kopieë = 0;
  let koerier_tarief = 0; // die hoogste eie koeriertarief (sien _aflewering.js)
  const geverifieerde_items = [];
  const verdeling_per_subrekening = {}; // { "ACCT_xxx": sent_bedrag }
  const koepon_gebruikte_items = {}; // kode -> items waarop dit toegepas is

  // DRUKKOSTE EN AFLEWERING NA DIE OUTEUR (November 2026). 'n Boek met
  // produk.druk_en_aflewering_aan = { rol_tipe, entiteit_id } (bv. "Ek het
  // jou by jou naam geroep": die outeur laat self druk en aflewer) stuur sy
  // drukkoste na daardie entiteit se subrekening i.p.v. die hoofrekening.
  // Die koerierkoste volg as AL die harde kopieë in die bestelling na
  // dieselfde subrekening gaan; by 'n gemengde bestelling bly dit by die
  // hoofrekening. Sonder die veld werk alles soos voorheen.
  const druk_aan_per_harde_kopie = []; // subrekening-kode of null, een per harde kopie
  const druk_en_aflewering_na = {}; // { kode: { entiteit_id, druk_sent, aflewering_sent } }, dokumentasie
  const druk_entiteit_per_kode = {};
  // Drukkoste en koerierkoste wat by die hoofrekening bly om die drukker en
  // koerier te betaal. Die veiligheidsnet hieronder hou dit buite die
  // verdeelbare deel, sodat Paystack se fooi (ook op hierdie bedrae) uit die
  // outeurs se deel kom en nie uit die drukker of koerier se geld nie.
  let fs_druk_aflewering_sent = 0;
  // AFLEWERING NA DIE OUTEUR (28 November 2026): produk.aflewering_aan stuur
  // net die koerierkoste na daardie entiteit (die drukkoste bly waar dit is),
  // bv. die Speel-Slim-boeke wat Dorrithé self versend.
  async function kry_druk_ontvanger(produk, veld = "druk_en_aflewering_aan") {
    const d = produk && produk[veld];
    if (!d || !d.rol_tipe || !d.entiteit_id || !ROL_TIPE_STORES[d.rol_tipe]) return null;
    const entiteit = await kry_entiteit(d.rol_tipe, d.entiteit_id);
    if (!entiteit || !entiteit.subrekening_kode) {
      console.warn(`druk_en_aflewering_aan: ${d.rol_tipe} "${d.entiteit_id}" sonder subrekening, bly by hoofrekening`);
      return null;
    }
    return { kode: entiteit.subrekening_kode, entiteit_id: d.entiteit_id };
  }

  // REEKSPAKKETTE (sien _reekspakkette.js): is al die e-boeke van 'n reeks
  // in die mandjie, kry hulle die pakketprys, versprei oor die boeke. Ons
  // bereken dit vooraf met die katalogus se pryse; koepons geld nie op
  // boeke in 'n pakket nie.
  const pakket_invoer = [];
  for (const kliënt_item of items) {
    const p = await katalogusStore.get(kliënt_item.produk_slug, { type: "json" });
    const fd = kry_formaat_data(p, kliënt_item.formaat, kliënt_item.opsie);
    pakket_invoer.push({
      produk_slug: kliënt_item.produk_slug,
      formaat: kliënt_item.formaat,
      prys_sent: fd && fd.beskikbaar ? boekdeel_sent(fd) : 0,
      geskenk: kliënt_item.geskenk === true,
    });
  }
  const { per_item: pakket_per_item, toegepas: reekspakkette_toegepas } = pas_pakkette_toe_per_groep(
    pakket_invoer,
    await kry_aktiewe_pakkette()
  );
  let item_indeks = -1;

  for (const kliënt_item of items) {
    item_indeks++;
    const produk = await katalogusStore.get(kliënt_item.produk_slug, { type: "json" });
    if (!produk || !produk.aktief) {
      return { statusCode: 400, body: `"${kliënt_item.produk_slug}" is nie meer beskikbaar nie` };
    }

    // GESKENKE: tans net e-boeke (sien _geskenke.js). 'n Geskenk mag 'n boek
    // wees wat die koper self reeds besit.
    const is_geskenk = kliënt_item.geskenk === true;
    if (is_geskenk && kliënt_item.formaat !== "eboek") {
      return { statusCode: 400, body: "Net e-boeke kan tans as geskenk gekoop word" };
    }

    if (!is_geskenk && kliënt_item.formaat === "eboek" && reeds_besitte_eboeke.has(produk.slug)) {
      return {
        statusCode: 400,
        body: `Jy besit reeds die e-boek "${produk.titel}" — kyk gerus in "My Boeke". Kontak Future Sharp as jy dink dit is 'n fout.`,
      };
    }

    if (kliënt_item.formaat === "leen") {
      if (reeds_besitte_eboeke.has(produk.slug)) {
        return {
          statusCode: 400,
          body: `Jy besit reeds die e-boek "${produk.titel}" — geen rede om dit ook te leen nie.`,
        };
      }
      const huidige_verval = aktiewe_leen_verval.get(produk.slug);
      if (huidige_verval && new Date(huidige_verval) > new Date()) {
        return {
          statusCode: 400,
          body: `Jy het reeds 'n aktiewe leen vir "${produk.titel}" (verval ${new Date(huidige_verval).toLocaleDateString("af-ZA")}) — wag tot dit verval, of koop dit eerder.`,
        };
      }
    }

    // Harde-kopie-opsies: kry_formaat_data gee die gekose opsie se prys,
    // verdelings en hosting (sien _harde-kopie-opsies.js).
    const formaat_data = kry_formaat_data(produk, kliënt_item.formaat, kliënt_item.opsie);
    if (!formaat_data || !formaat_data.beskikbaar) {
      return { statusCode: 400, body: `"${produk.titel}" (${kliënt_item.formaat}) is nie meer beskikbaar nie` };
    }

    // By 'n harde kopie: die boek se deel; die drukkoste kom onderaan by
    // (sien _aflewering.js). Afslag en verdelings geld net op die boekdeel.
    const druk_sent = kliënt_item.formaat === "harde_kopie" ? drukkoste_sent(formaat_data) : 0;
    const item_prys_sent = boekdeel_sent(formaat_data); // oorspronklike prys, voor enige koepon
    let verkoop_prys_sent = item_prys_sent;
    const item_koepon_kodes = [];
    const in_pakket = pakket_per_item[item_indeks];
    if (in_pakket) verkoop_prys_sent = in_pakket.prys_sent;

    // Veldtog eerste, dan lojaliteit op die prys wat oorbly. Nie op 'n
    // boek in 'n reekspakket nie, behalwe as die pakket koepons bo-op
    // toelaat (koepon_toegelaat, sien _reekspakkette.js).
    for (const koepon of in_pakket && !in_pakket.koepon_toegelaat ? [] : gesorteerde_koepons) {
      if (!koepon_geld_vir_item(koepon, produk.slug, kliënt_item.formaat)) continue;
      verkoop_prys_sent = pas_koepon_toe(koepon, verkoop_prys_sent);
      item_koepon_kodes.push(koepon.kode);
      (koepon_gebruikte_items[koepon.kode] = koepon_gebruikte_items[koepon.kode] || []).push({
        produk_slug: produk.slug,
        formaat: kliënt_item.formaat,
      });
    }

    totaal_sent += verkoop_prys_sent + druk_sent;
    if (kliënt_item.formaat === "harde_kopie") {
      bevat_harde_kopie = true;
      getal_harde_kopieë++;
      koerier_tarief = Math.max(koerier_tarief, koerier_tarief_sent(produk));
      const druk_ontvanger = await kry_druk_ontvanger(produk);
      const aflewer_ontvanger = druk_ontvanger || (await kry_druk_ontvanger(produk, "aflewering_aan"));
      druk_aan_per_harde_kopie.push(aflewer_ontvanger ? aflewer_ontvanger.kode : null);
      if (aflewer_ontvanger) druk_entiteit_per_kode[aflewer_ontvanger.kode] = aflewer_ontvanger.entiteit_id;
      if (!druk_ontvanger) fs_druk_aflewering_sent += druk_sent;
      if (druk_ontvanger && druk_sent > 0) {
        verdeling_per_subrekening[druk_ontvanger.kode] = (verdeling_per_subrekening[druk_ontvanger.kode] || 0) + druk_sent;
        const rek = (druk_en_aflewering_na[druk_ontvanger.kode] =
          druk_en_aflewering_na[druk_ontvanger.kode] || { entiteit_id: druk_ontvanger.entiteit_id, druk_sent: 0, aflewering_sent: 0 });
        rek.druk_sent += druk_sent;
      }
    }

    // Leen-items kry 'n verval-datum — bereken NOU, server-kant, sodat 'n
    // koper dit nooit self kan verleng deur die kliënt te manipuleer nie.
    const leen_ekstra = {};
    if (kliënt_item.formaat === "leen") {
      const tydperk_dae = formaat_data.tydperk_dae > 0 ? formaat_data.tydperk_dae : 30;
      leen_ekstra.verval_op = new Date(Date.now() + tydperk_dae * 24 * 60 * 60 * 1000).toISOString();
      leen_ekstra.tydperk_dae = tydperk_dae;
    }

    // VOORBESTELLING (November 2026): 'n e-boek met 'n vrystellingsdatum in
    // die toekoms, of 'n harde kopie met voorbestelling aan (sonder datum).
    // Die bevestigingspos en die paneel lees dit van die item af.
    const vandag_sa = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const voorbestel_ekstra = {};
    if (formaat_data.vrystelling_datum && String(formaat_data.vrystelling_datum).slice(0, 10) > vandag_sa) {
      voorbestel_ekstra.voorbestelling = true;
      voorbestel_ekstra.vrystelling_datum = String(formaat_data.vrystelling_datum).slice(0, 10);
    } else if (kliënt_item.formaat === "harde_kopie" && formaat_data.voorbestelling === true) {
      voorbestel_ekstra.voorbestelling = true;
    }

    geverifieerde_items.push({
      produk_slug: produk.slug,
      titel: produk.titel,
      formaat: kliënt_item.formaat,
      prys_sent: verkoop_prys_sent + druk_sent,
      ...voorbestel_ekstra,
      ...(druk_sent ? { druk_sent } : {}),
      ...(item_koepon_kodes.length
        ? { oorspronklike_prys_sent: item_prys_sent + druk_sent, koepon_kode: item_koepon_kodes[0], koepon_kodes: item_koepon_kodes }
        : {}),
      ...(in_pakket ? { oorspronklike_prys_sent: item_prys_sent + druk_sent, reekspakket_id: in_pakket.pakket_id } : {}),
      ...(is_geskenk ? { geskenk: true } : {}),
      ...(formaat_data.opsie
        ? {
            opsie: formaat_data.opsie.sleutel,
            opsie_naam: formaat_data.opsie.naam,
            pak_lys: await kry_item_name(formaat_data.opsie.items),
          }
        : {}),
      ...leen_ekstra,
    });

    // Hosting — suiwer dokumentasie, geen subrekening nie. Ons tel dit net
    // op sodat die 3%-veiligheidsnet hieronder ruimte daarvoor hou.
    // LET WEL: gebaseer op die VERKOOP-prys (ná koepon), nie die
    // oorspronklike prys nie — 'n afslag word eweredig deur almal gedra.
    if (formaat_data.hosting) {
      const hosting_sent =
        formaat_data.hosting.tipe === "vaste_bedrag"
          ? Math.min(formaat_data.hosting.waarde, verkoop_prys_sent)
          : Math.round((verkoop_prys_sent * formaat_data.hosting.waarde) / 100);
      hosting_totaal_sent += hosting_sent;
    }

    const verdelings = formaat_data.verdelings || [];
    for (const verdeling of verdelings) {
      if (!verdeling) continue;

      // Ondersteun steeds die OU skema ({ outeur_id }) as 'n vangnet vir
      // enige rekord wat om een of ander rede nie gemigreer is nie.
      const rol_tipe = verdeling.rol_tipe || (verdeling.outeur_id ? "outeur" : null);
      const entiteit_id = verdeling.entiteit_id || verdeling.outeur_id;
      if (!rol_tipe || !entiteit_id) continue;

      const entiteit = await kry_entiteit(rol_tipe, entiteit_id);
      if (!entiteit || !entiteit.subrekening_kode) {
        // Entiteit bestaan nie (meer) nie, of het geen subrekening-kode
        // nie — spring hierdie verdeling oor. Die bedrag bly eenvoudig by
        // Future Sharp se hoofrekening, i.p.v. die hele betaling te laat
        // faal.
        console.warn(`${rol_tipe} "${entiteit_id}" nie gevind nie — verdeling oorgeslaan`);
        continue;
      }

      const item_aandeel_sent =
        verdeling.tipe === "vaste_bedrag"
          ? Math.min(verdeling.waarde, verkoop_prys_sent)
          : Math.round((verkoop_prys_sent * verdeling.waarde) / 100);

      verdeling_per_subrekening[entiteit.subrekening_kode] =
        (verdeling_per_subrekening[entiteit.subrekening_kode] || 0) + item_aandeel_sent;
    }
  }

  // AFLEWERING (November 2026): een keer per bestelling, na Future Sharp se
  // hoofrekening. Koerier vra 'n volledige adres; afhaal in Pretoria nie.
  let afleweringskoste = 0;
  if (bevat_harde_kopie) {
    const is_geskenk = !!(aflewering && aflewering.geskenk);
    // 'n Geskenk gaan altyd per koerier na die ontvanger.
    const metode = is_geskenk ? "koerier" : skoon_metode(aflewering && aflewering.metode);
    const a = aflewering || {};
    if (metode === "koerier") {
      const verplig = is_geskenk
        ? ["ontvanger", "selfoon", "straat", "stad", "provinsie", "poskode"]
        : ["ontvanger", "straat", "stad", "provinsie", "poskode"];
      if (!verplig.every((k) => String(a[k] || "").trim())) {
        return { statusCode: 400, body: "Vul asseblief die volledige afleweringsadres in" };
      }
      if (!PROVINSIES.includes(String(a.provinsie).trim())) {
        return { statusCode: 400, body: "Kies asseblief die provinsie uit die lys" };
      }
    }
    // Pudo-kassie of PAXI by PEP (1 Desember 2026): die ontvanger se naam,
    // selfoon (vir die PIN per SMS) en die gekose kassie of PEP-punt.
    if (PUNT_METODES.includes(metode)) {
      if (!["ontvanger", "selfoon", "punt"].every((k) => String(a[k] || "").trim())) {
        return { statusCode: 400, body: "Vul asseblief die ontvanger, selfoon en kassie of PEP-winkel in" };
      }
    }
    aflewering = { ...(aflewering || {}), metode };
    afleweringskoste = afleweringskoste_sent(getal_harde_kopieë, metode, koerier_tarief, a.provinsie);
    if (afleweringskoste === null) {
      return { statusCode: 400, body: "Hierdie afleweringsopsie is nie beskikbaar vir soveel boeke nie. Kies deur-tot-deur." };
    }
    totaal_sent += afleweringskoste;
    // Koerier na die outeur net as elke harde kopie na dieselfde subrekening gaan.
    // Een ontvanger vir al die harde kopieë: die koerierkoste gaan na hom.
    // Gemeng (bv. Eugene se boek saam met Dorrithé of Ignatius s'n): Dorrithé
    // versend die pakkie, dus gaan dit na haar as sy een van die ontvangers is
    // (28 November 2026). Anders bly dit by die hoofrekening.
    const HOOF_VERSENDER = "dorrithe";
    let aflewer_kode = druk_aan_per_harde_kopie[0];
    if (!druk_aan_per_harde_kopie.every((k) => k === aflewer_kode)) {
      aflewer_kode = Object.keys(druk_entiteit_per_kode).find(
        (k) => druk_entiteit_per_kode[k] === HOOF_VERSENDER && druk_aan_per_harde_kopie.includes(k)
      ) || null;
    }
    const aflewering_na_outeur = afleweringskoste > 0 && !!aflewer_kode;
    if (!aflewering_na_outeur) fs_druk_aflewering_sent += afleweringskoste;
    if (aflewering_na_outeur) {
      verdeling_per_subrekening[aflewer_kode] = (verdeling_per_subrekening[aflewer_kode] || 0) + afleweringskoste;
      const rek = (druk_en_aflewering_na[aflewer_kode] =
        druk_en_aflewering_na[aflewer_kode] || { entiteit_id: druk_entiteit_per_kode[aflewer_kode], druk_sent: 0, aflewering_sent: 0 });
      rek.aflewering_sent = afleweringskoste;
    }
  } else {
    aflewering = null;
  }

  if (totaal_sent < 0 || !geverifieerde_items.length) {
    return { statusCode: 400, body: "Bestelling se totaal is ongeldig" };
  }

  // Elke koepon wat op minstens een item toegepas is. koepon_toegepas (die
  // eerste) bly vir die paneel en ouer kode; koepons_toegepas het almal.
  const koepons_toegepas = gesorteerde_koepons
    .filter((k) => koepon_gebruikte_items[k.kode])
    .map((k) => ({ kode: k.kode, items: koepon_gebruikte_items[k.kode] }));
  const koepon_toegepas = koepons_toegepas[0] || null;

  // Die geskenk se besonderhede (vir wie, van wie, boodskap), net as daar
  // geskenk-items is.
  const geskenk = geverifieerde_items.some((i) => i.geskenk)
    ? skoon_geskenk_besonderhede(invoer.geskenk)
    : null;

  // --- 100%-koepon-kortpad: R0, geen Paystack-transaksie moontlik of
  // nodig nie. Merk die bestelling dadelik as betaal (soos die webhook
  // normaalweg sou doen), werk koepon-gebruik + per-produk aankope-tellers
  // op dieselfde plek by (geen webhook gaan ooit hiervoor vuur nie, want
  // daar's nooit 'n regte Paystack-transaksie nie), en stuur die koper
  // reguit na dankie.html i.p.v. Paystack se betaalvenster.
  if (totaal_sent === 0) {
    const nou = new Date().toISOString();
    const gratis_bestelling = {
      bestelnommer,
      geskep_op: bestaande ? bestaande.geskep_op : nou,
      bygewerk_op: nou,
      koper: { ...koper, netlify_identity_id: gebruiker.id },
      items: geverifieerde_items,
      totaal_sent: 0,
      hosting_totaal_sent: 0,
      bevat_harde_kopie,
      aflewering: aflewering || null,
      afleweringskoste_sent: afleweringskoste,
      verdeling: null,
      // Die koper se taal, net soos by die betaalde tak hieronder. Die
      // versendingse-pos gaan in hierdie taal uit.
      taal: invoer.taal === "en" ? "en" : invoer.taal === "af" ? "af" : (bestaande && bestaande.taal) || null,
      split_code: null,
      split_fout: null,
      koepon_toegepas,
      koepons_toegepas,
      reekspakkette_toegepas,
      geskenk,
      drukker: bevat_harde_kopie ? { bestelling_geplaas: false, geplaas_op: null, nota: "" } : null,
      paystack: {
        referensie: bestelnommer,
        geverifieer: true,
        geverifieer_op: nou,
        bedrag_bevestig_sent: 0,
        gratis_via_koepon: true,
      },
      status: "Nuut",
      status_geskiedenis: [{ status: "Nuut", op: nou }],
    };

    await bestellingsStore.setJSON(bestelnommer, gratis_bestelling);

    // Werk koepon-gebruik-rekord dadelik by — geen latere webhook-stap
    // gaan dit doen nie, aangesien daar geen betaling was nie.
    for (const toegepas of koepons_toegepas) {
      const koepon = koepons.find((k) => k.kode === toegepas.kode);
      if (!koepon) continue;
      const koeponStore = kry_store("koepons");
      const nuwe_geskiedenis = [
        ...(koepon.gebruike_geskiedenis || []),
        ...toegepas.items.map((i) => ({
          koper_id: gebruiker.id,
          produk_slug: i.produk_slug,
          formaat: i.formaat,
          op: nou,
        })),
      ];
      await koeponStore.setJSON(koepon.kode, {
        ...koepon,
        gebruike_tot_dusver: koepon.gebruike_tot_dusver + 1,
        gebruike_geskiedenis: nuwe_geskiedenis,
      });
    }

    // Per-produk aankope-tellers — soortgelyk aan paystack-webhook.js,
    // maar hier direk aangeroep aangesien geen webhook gaan vuur nie.
    try {
      const katalogusStore = kry_store("katalogus");
      for (const item of geverifieerde_items) {
        const produk = await katalogusStore.get(item.produk_slug, { type: "json" });
        if (!produk) continue;
        const aankope_veld =
          item.formaat === "harde_kopie" ? "aankope_harde_kopie" :
          item.formaat === "leen" ? "aankope_leen" :
          "aankope_eboek";
        await katalogusStore.setJSON(item.produk_slug, {
          ...produk,
          [aankope_veld]: (produk[aankope_veld] || 0) + 1,
        });
      }
    } catch (fout) {
      console.error(`Kon nie per-produk aankope-tellers bywerk nie vir gratis-bestelling ${bestelnommer}:`, fout);
    }

    // Outeur-kennisgewings. Die webhook doen dit vir 'n betaalde
    // bestelling; hier moet dit self gebeur, anders hoor 'n outeur niks
    // van 'n boek wat deur 'n 100%-koepon weggegee is nie. Dieselfde
    // try/catch as die twee stappe hierbo: die bestelling is klaar
    // gestoor en 'n pos wat misluk mag dit nie ongedaan maak nie.
    try {
      await stuur_outeur_kennisgewings(gratis_bestelling);
    } catch (fout) {
      console.error(`Kon nie outeur-kennisgewings stuur nie vir gratis-bestelling ${bestelnommer}:`, fout);
    }

    // Geskenk-items: skep die eenmalige kode en stuur die geskenkbewys. Die
    // webhook doen dit by 'n betaalde bestelling; hier moet dit self gebeur.
    try {
      await skep_geskenk_vir_bestelling(gratis_bestelling);
    } catch (fout) {
      console.error(`Kon nie die geskenk skep nie vir gratis-bestelling ${bestelnommer}:`, fout);
    }

    // En die koper se bevestiging. HIER IS DIT BELANGRIKER AS OP DIE GEWONE
    // PAD: by 'n R0-bestelling word Paystack nooit geroep nie, dus kom sy
    // kwitansie ook nie. Sonder hierdie pos kry die koper NIKS -- geen
    // kwitansie, geen bevestiging, geen rekord van wat hy ontvang het.
    try {
      await stuur_koper_bevestiging(gratis_bestelling);
    } catch (fout) {
      console.error(`Kon nie die koper-bevestiging stuur nie vir gratis-bestelling ${bestelnommer}:`, fout);
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ gratis: true, bestelnommer }),
    };
  }

  // Veiligheidsnet: Future Sharp se hoofrekening moet ALTYD ten minste
  // 3% + Hosting van die bestelling se totaal behou (dek Paystack se
  // transaksiekoste plus die ooreengekome hosting-aandeel, en Paystack
  // self weier 'n verdeling waar die handelaar se aandeel nul of minder
  // is). skep-produk.js/wysig-produk.js keer dit reeds af by stoor-tyd,
  // maar ons verklein hier ook proporsioneel as 'n laaste vangnet — bv.
  // vir data wat van vóór hierdie reël bestaan het — sodat 'n koper se
  // betaling nooit hierom kan misluk nie.
  // Drukkoste en koerierkoste wat na 'n outeur gaan (druk_en_aflewering_na)
  // word nie verklein nie: daarmee betaal die outeur die drukker en koerier.
  // Net die persentasie-dele word verklein.
  const vas_per_kode = {};
  for (const [kode, r] of Object.entries(druk_en_aflewering_na)) vas_per_kode[kode] = (r.druk_sent || 0) + (r.aflewering_sent || 0);
  const vas_totaal_sent = Object.values(vas_per_kode).reduce((a, b) => a + b, 0);
  const totale_verdeling_sent = Object.values(verdeling_per_subrekening).reduce((a, b) => a + b, 0) - vas_totaal_sent;
  const maks_verdeling_sent = kry_maks_verdeling_sent(totaal_sent) - hosting_totaal_sent - fs_druk_aflewering_sent - vas_totaal_sent;
  if (totale_verdeling_sent > maks_verdeling_sent && totale_verdeling_sent > 0) {
    const skaal_faktor = Math.max(maks_verdeling_sent, 0) / totale_verdeling_sent;
    for (const kode of Object.keys(verdeling_per_subrekening)) {
      const vas = vas_per_kode[kode] || 0;
      verdeling_per_subrekening[kode] = vas + Math.floor((verdeling_per_subrekening[kode] - vas) * skaal_faktor);
    }
  }

  // --- Stap 2: dinamiese split-groep skep indien nodig ---
  const subrekening_kodes = Object.keys(verdeling_per_subrekening);
  let split_code = null;
  let split_fout = null; // vangnet-rekord — sien onder

  if (subrekening_kodes.length) {
    const subaccounts = subrekening_kodes.map((kode) => ({
      subaccount: kode,
      share: Math.round((verdeling_per_subrekening[kode] / totaal_sent) * 10000) / 100,
    }));

    try {
      const splitResp = await fetch("https://api.paystack.co/split", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: `Bestelling ${bestelnommer}`,
          type: "percentage",
          currency: "ZAR",
          subaccounts,
          bearer_type: "account", // Future Sharp dra Paystack se transaksiefooie
        }),
      });

      const splitData = await splitResp.json();
      if (!splitResp.ok || !splitData.status) {
        // VANGNET: 'n foutiewe/ongeldige subrekening-kode (bv. verkeerd
        // ingetik, of nooit werklik by Paystack geskep nie) moes voorheen
        // die HELE aankoop geblokkeer het — een verkeerde kode kon 'n
        // boek se verkope heeltemal stop. Ons laat die betaling nou eerder
        // DEURGAAN sonder verdeling (volle bedrag na die hoofrekening,
        // soos vir enige produk sonder 'n verdeling), en teken die fout
        // aan vir personeel om later reg te stel.
        console.error(`Kon nie split-groep skep nie vir ${bestelnommer} — val terug op hoofrekening:`, splitData);
        split_fout = (splitData && splitData.message) || "Onbekende Paystack-fout";
      } else {
        split_code = splitData.data.split_code;
      }
    } catch (fout) {
      console.error(`Fout tydens split-groep-skepping vir ${bestelnommer} — val terug op hoofrekening:`, fout);
      split_fout = fout.message;
    }
  }

  // --- Stap 3: stoor konsep-bestelling ---
  //
  // DIE PAYSTACK-VERWYSING IS NIE DIE BESTELNOMMER NIE.
  //
  // Paystack weier 'n transaksie met 'n verwysing wat reeds bestaan. Gebruik
  // 'n mens die bestelnommer self, misluk elke TWEEDE poging op dieselfde
  // bestelling met 'n 502 — presies wat gebeur wanneer die koper by Paystack
  // kanselleer en dan weer probeer. (Waargeneem 14 Augustus 2026.)
  //
  // Die bestelnommer bly wat hy is: die sleutel van die rekord en wat die
  // koper sien. Die verwysing kry 'n agtervoegsel per poging. Die webhook
  // vind die bestelling steeds, want metadata.bestelnommer gaan saam.
  //
  // 'n Bestaande rekord sonder `poging` kom uit die tyd voor hierdie
  // regstelling en het sy eerste transaksie op die kaal bestelnommer gehad —
  // daarom begin hy by 2, nie by 1 nie.
  const poging = bestaande ? (Number(bestaande.paystack && bestaande.paystack.poging) || 1) + 1 : 1;
  const paystack_verwysing = poging === 1 ? bestelnommer : `${bestelnommer}-${poging}`;

  const konsep_bestelling = {
    bestelnommer,
    geskep_op: bestaande ? bestaande.geskep_op : new Date().toISOString(),
    bygewerk_op: new Date().toISOString(),
    koper: {
      ...koper,
      // Bediener-kant geverifieer (Stap 0) — NOOIT die kliënt se eie
      // voorstel van hul identiteit vertrou nie. Dit is wat kry-my-boeke.js
      // gebruik om 'n bestelling aan 'n aangemelde koper te koppel.
      netlify_identity_id: gebruiker.id,
    },
    items: geverifieerde_items,
    totaal_sent,
    // Suiwer dokumentasie — geen subrekening nie, bly by die hoofrekening.
    hosting_totaal_sent,
    bevat_harde_kopie,
    aflewering: aflewering || null,
    afleweringskoste_sent: afleweringskoste,
    ...(Object.keys(druk_en_aflewering_na).length ? { druk_en_aflewering_na } : {}),
    verdeling: subrekening_kodes.length ? verdeling_per_subrekening : null,
    split_code,
    split_fout,
    koepon_toegepas,
    koepons_toegepas,
    reekspakkette_toegepas,
    geskenk,
    drukker: bevat_harde_kopie
      ? { bestelling_geplaas: false, geplaas_op: null, nota: "" }
      : null,
    paystack: { referensie: paystack_verwysing, poging, geverifieer: false },
    // Die koper se taal, vir die mandjie-herinnering (November 2026).
    taal: invoer.taal === "en" ? "en" : invoer.taal === "af" ? "af" : (bestaande && bestaande.taal) || null,
    // 'n Herinnering wat reeds gestuur is, bly staan by 'n nuwe poging, anders
    // kry die koper 'n tweede pos (sien mandjie-herinnering.js).
    ...(bestaande && bestaande.herinnering ? { herinnering: bestaande.herinnering } : {}),
    status: "Wag vir betaling",
    status_geskiedenis: [
      ...((bestaande && bestaande.status_geskiedenis) || []),
      { status: "Wag vir betaling", op: new Date().toISOString() },
    ],
  };

  await bestellingsStore.setJSON(bestelnommer, konsep_bestelling);

  // --- Stap 4: inisieer die Paystack-transaksie ---
  const webwerf_url = process.env.URL || "http://localhost:8888";

  try {
    const paystackBody = {
      email: koper.epos,
      amount: totaal_sent, // Paystack verwag ook die kleinste eenheid (sent)
      reference: paystack_verwysing,
      callback_url: `${webwerf_url}/dankie.html?bestelnommer=${bestelnommer}`,
      metadata: {
        bestelnommer,
        selfoonnommer: koper.selfoonnommer,
      },
    };
    if (split_code) paystackBody.split_code = split_code;

    const paystackResp = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(paystackBody),
    });

    const paystackData = await paystackResp.json();

    if (!paystackResp.ok || !paystackData.status) {
      console.error("Paystack-inisiëring het misluk:", paystackData);
      return { statusCode: 502, body: "Kon nie betaling by Paystack begin nie" };
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        authorization_url: paystackData.data.authorization_url,
      }),
    };
  } catch (fout) {
    console.error("Fout tydens Paystack-inisiëring:", fout);
    return { statusCode: 500, body: "Kon nie betaling begin nie" };
  }
};
