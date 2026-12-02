// netlify/functions/_faktuur-uitreik.js
//
// DIE UITREIKING VAN 'N FAKTUUR — die enigste plek waar dit gebeur.
//
// Tot 27 Augustus 2026 het hierdie kode binne stuur-faktuur.js se handler
// gewoon. Toe die kwotasie 'n aanvaarpad nodig gekry het, was daar drie paaie
// en net een was reg:
//
//   * DUPLISEER die uitreiking. Twee kopieë van die kode wat splits skep en
//     verdelings vries. Hulle sal uitmekaar loop, en dit sal STIL gebeur.
//   * ROEP stuur-faktuur.js SE HANDLER. Hy begin met 'n rolkontrole wat 'n
//     kliënt nooit sal slaag nie, en om dit te omseil beteken 'n agterdeur in
//     die enigste Function wat geld beweeg.
//   * TREK DIT UIT. Een pad, twee ingange, elk met sy eie bewys.
//
// TWEE INGANGE, EEN PAD:
//
//   stuur-faktuur.js    'n direkteur reik uit. Bewys: die boekhouding-rol.
//   aanvaar-kwotasie.js 'n kliënt aanvaar 'n kwotasie. Bewys: die sleutel plus
//                       die publieke kode van daardie kwotasie.
//
// DIE BEWYS BLY BUITE HIERDIE LEER. Hy weet nie WIE uitreik nie en hoef nie:
// elke ingang doen sy eie kontrole voordat hy hier kom. Sou die bewys hier
// woon, sou 'n derde ingang hom kon omseil deur 'n vlag deur te gee.
//
// WAT HY DOEN, in hierdie volgorde, en die volgorde is nie onderhandelbaar
// nie:
//
//   1. keer, terwyl die konsep nog heel is
//   2. los die begunstigdes op na hul subrekeninge
//   3. loop die som en keer 'n oorbestede verdeling
//   4. vries die verdeling
//   5. die vangnet teen Paystack se minimum
//   6. ken die nommer toe
//   7. skep die split en inisieer die transaksie
//   8. skryf onder die nuwe sleutel, skrap dan die konsep
//   9. pos die proforma
//
// NIKS WORD GESKRYF VOORDAT PAYSTACK DEUR IS NIE. Misluk 'n oproep, staan die
// konsep nog presies waar hy was.
//
// DIE OPROEPER KRY 'N GEWONE HTTP-ANTWOORD TERUG — { statusCode, body } — en
// gee dit deur. Die foutkodes is dus dieselfde ongeag watter ingang gebruik
// is, en 'n nuwe ingang hoef nie sy eie boodskappe uit te dink nie.

// GEEN ROLKONTROLE HIER NIE. Die bewys bly by die ingang -- sien die kop.
// is_konsep_sleutel en kry_fakture_store hoort ook daar: die oproeper het die
// sleutel klaar getoets en die store klaar oop.
const { kry_store } = require("./_blob-store");
const {
  skep_nommer,
  sleutel_na_nommer,
  datum_dokument,
  skep_publieke_kode,
  voeg_geskiedenis_by,
} = require("./_fakture");
const { kry_maks_verdeling_sent } = require("./_paystack-koste.js");
const { kry_maatskappy } = require("./_instellings");
const { bou_faktuur_pdf } = require("./_faktuur-pdf");
const { stuur_epos, ontsnap } = require("./_stuur-epos");
const { stuur_kwitansie, stuur_kennisgewing } = require("./_faktuur-betaling");
const { bou_betaal_url } = require("./_betaal-url");
const { meld_faktuur_betaal } = require("./_speelslim");
// Dieselfde formateerder as die skerm en die PDF. Die desimaalteken verskil
// per taal — R25 500,00 teenoor R25 500.00 — en dit is die konvensie waarteen
// 'n debiteureklerk lees, nie 'n voorkeur nie.
const { t_rand, t_in } = require("../../public/js/taal.js");

// DIESELFDE LÊER WAT DIE BLAAIER LAAI. Nie 'n kopie nie — die lêer self.
const {
  fs_bereken,
  fs_invoer_uit_faktuur,
  FS_PS_PCT,
  FS_PS_VAS,
} = require("../../public/js/faktuur-som.js");

// 422 beteken "die faktuur is reg, maar hy het nêrens om heen te gaan nie".
// Die faktuurvorm dra 'n knoppie om die e-pos daar en dan by te voeg;
// kwotasie.html kan dit nie -- 'n kliënt kan nie sy eie rekord regmaak nie --
// en wys eerder die kontakbesonderhede.
const GEEN_EPOS = 422;

function teks(waarde) {
  return String(waarde == null ? "" : waarde).trim();
}


/* reik_faktuur_uit(store, sleutel, rekord, wie)

   `store`   die fakture-store. Die oproeper het hom klaar oop.
   `sleutel` die KONSEP se sleutel. Hy word geskrap sodra die nuwe een geskryf
             is.
   `rekord`  die konsep self, reeds gelees en reeds op stand "konsep" getoets.
   `wie`     wie dit doen, vir die geskiedenis. By 'n aanvaarding is dit die
             persoon wat geklik het, nie 'n direkteur nie.

   Gee 'n gewone HTTP-antwoord terug. */
async function reik_faktuur_uit(store, sleutel, rekord, wie) {
  const nou = new Date().toISOString();
  // ── Die keer, terwyl die konsep nog heel is ──────────────────────────────

  const reels = Array.isArray(rekord.reels) ? rekord.reels : [];
  if (!reels.length) {
    return { statusCode: 400, body: "Die faktuur het nog geen reëls nie." };
  }

  if (!teks(rekord.klient_id)) {
    return { statusCode: 400, body: "Kies eers 'n kliënt." };
  }

  // SONDER 'N E-POS HET DIE PROFORMA NÊRENS OM HEEN TE GAAN NIE. Die selfoon
  // keer NIE: sonder e-pos kan die dokument nie uitgaan nie, sonder selfoon
  // is dit bloot ongerieflik. Twee verskillende gewigte.
  const klient_epos = teks(rekord.klient && rekord.klient.epos);
  if (!klient_epos) {
    return {
      statusCode: GEEN_EPOS,
      body: "Hierdie kliënt het nog geen e-posadres nie, en die proforma het dus nêrens om heen te gaan nie.",
    };
  }

  // verval_op maak die BETAALSKAKEL dood; betaalbaar_teen doen niks daarvan
  // nie. 'n Skakel wat reeds dood is op die dag dat hy uitgaan, is 'n fout in
  // die konsep, nie iets om stilweg deur te laat nie.
  if (rekord.verval_op && new Date(rekord.verval_op) <= new Date()) {
    return {
      statusCode: 400,
      body: "Die vervaldatum lê in die verlede — die betaalskakel sou dadelik dood wees.",
    };
  }

  // ── Wie kan Paystack self betaal? ───────────────────────────────────────
  //
  // Die verdelingsrye verwys na 'n begunstigde by NAAM. Hier word daardie naam
  // een keer opgelos na sy ID en sy subrekening-kode, en die ID is wat op die
  // gevriesde rekord land — 'n latere hernoeming breek dan niks.
  //
  // Die derde geval is die een wat maklik misgekyk word: 'n begunstigde
  // SONDER 'n subrekening. Paystack kan hom nie betaal nie, dus val sy ry na
  // die hoofrekening al is hy 'n begunstigde, en iemand moet hom met die hand
  // oorbetaal.
  let begunstigdes = [];
  try {
    const b_store = kry_store("begunstigdes");
    const lys = await b_store.list();
    begunstigdes = (
      await Promise.all((lys.blobs || []).map((b) => b_store.get(b.key, { type: "json" })))
    ).filter(Boolean);
  } catch (fout) {
    console.error("Kon nie die begunstigdes lees nie:", fout);
    return { statusCode: 500, body: "Kon nie die begunstigdes laai nie" };
  }

  const per_naam = new Map();
  begunstigdes.forEach((b) => {
    if (b && b.naam) per_naam.set(teks(b.naam), b);
  });

  function kode_van(ontvanger) {
    const b = per_naam.get(teks(ontvanger));
    return b ? teks(b.subrekening_kode) : "";
  }
  const het_subrekening = (ontvanger) => Boolean(kode_van(ontvanger));

  // ── Die som ─────────────────────────────────────────────────────────────

  const u = fs_bereken(fs_invoer_uit_faktuur(rekord, het_subrekening));

  if (u.oorbestee) {
    return {
      statusCode: 409,
      body: "Die verdeling vra meer as wat die faktuur inbring. Paystack sou dit weier.",
    };
  }

  const faktuur_sent = Math.round(u.P * 100);
  const skenking_sent = Number(rekord.skenking_sent) || 0;
  const totaal_sent = faktuur_sent + skenking_sent;

  // Die voorsiening op die VOLLE transaksie — Paystack hef op alles, ook op
  // die skenking. Dieselfde getal wat die skerm onderaan wys.
  //
  // DIT IS 'N VOORSIENING, NIE 'N KOSTE NIE. Betaal die kliënt per
  // bankoorbetaling, is die fooi nooit gehef nie en word niks herbereken nie:
  // die ontvangers kry presies wat hier gevries word, en die onbestede
  // voorsiening val na die oorskot en bly in die hoofrekening.
  //
  // 'N HANDMATIGE FAKTUUR HET GEEN VOORSIENING NIE (22 Sep 2026). Julle weet
  // vooraf dat hierdie een per bankoorbetaling betaal word, dus is daar geen
  // Paystack-fooi om voor te maak. Sou die voorsiening tog afkom, kry elke
  // begunstigde minder as wat hom toekom en hou Future Sharp geld wat nie syne
  // is nie -- op R3 000 sowat R106.
  const handmatig = rekord.handmatig === true;

  const voorsiening_sent =
    totaal_sent > 0 && !handmatig
      ? Math.round((FS_PS_PCT / 100) * totaal_sent + FS_PS_VAS * 100)
      : 0;

  const hosting_sent = Math.round(u.hosting * 100);

  // Die som gee 'n inskrywing per verdelingsry; 'n mens betaal 'n PERSOON, nie
  // 'n ry nie. Eugene met 'n kostery en 'n persentasie is één oorbetaling en
  // één split-inskrywing.
  //
  // ELKE REEL DRA SY EIE VERDELING (25 Augustus 2026), dus kan een persoon nou
  // uit DRIE reels betaal word. Paystack se flat split weet niks van reels nie
  // en hoef nie: Eugene met R8 105 uit die aanbieding en R1 447 uit die
  // verslag is vir Paystack EEN ry van R9 552,86.
  //
  // Maar die HERKOMS word bewaar in `waarvoor`. Sonder dit sê Eugene se staat
  // net 'n totaal, en dan kan niemand ooit weer antwoord waarvoor die geld is
  // nie.
  const per_ontvanger = new Map();
  (u.ontvangers || []).forEach((o) => {
    const naam = teks(o.naam);
    if (!naam) return;
    const bestaande = per_ontvanger.get(naam) || { naam, bedrag_sent: 0, waarvoor: [] };
    bestaande.bedrag_sent += o.sent;
    if (o.wat) {
      bestaande.waarvoor.push({
        reel: teks(o.wat, 300),
        // Die reel se kategorie, gevries saam met die bedrag. Die staat lees
        // haar; die naampassing teen die werk-items bly slegs die terugval vir
        // fakture wat voor 4 September 2026 uitgereik is.
        kategorie_id: teks(o.kategorie_id, 60),
        soort: o.soort || "",
        bedrag_sent: o.sent,
      });
    }
    per_ontvanger.set(naam, bestaande);
  });

  const gevriesde_rye = [...per_ontvanger.values()].map((r) => {
    const b = per_naam.get(r.naam);
    const kode = b ? teks(b.subrekening_kode) : "";
    return {
      // Die ID verander nie met die naam nie. Die naam gaan saam vir wanneer
      // 'n mens ses maande later na hierdie rekord kyk.
      begunstigde_id: b ? b.begunstigde_id || null : null,
      naam: r.naam,
      subrekening_kode: kode || null,
      bedrag_sent: r.bedrag_sent,
      // Waaruit hierdie bedrag kom -- een inskrywing per reel. Die staat lees
      // dit; Paystack sien net die totaal hierbo.
      waarvoor: r.waarvoor,
      // 'n GEVOLG van die ontvanger, nie 'n keuse nie.
      pad: kode ? "split" : "hoof",
    };
  });

  const uitbetaal_sent = gevriesde_rye.reduce((s, r) => s + r.bedrag_sent, 0);

  // Die oorskot is wat OORBLY nadat almal afgetrek is — nie 'n ry nie. Skep 'n
  // mens 'n ry daarvoor, word dit uitbetaal EN daar bly niks vir Paystack nie.
  const oorskot_sent = totaal_sent - uitbetaal_sent - hosting_sent - voorsiening_sent;

  const verdeling_gevries = {
    gevries_op: nou,
    totaal_sent,
    faktuur_sent,
    skenking_sent,
    voorsiening_sent,
    hosting_sent,
    uitbetaal_sent,
    oorskot_sent,
    rye: gevriesde_rye,
  };

  // ── Die vangnet ─────────────────────────────────────────────────────────
  //
  // Die som hou reeds die afgedwinge minimum terug, dus behoort dit nooit te
  // vuur nie. Maar Paystack weier 'n transaksie waar die handelaar se aandeel
  // nul of minder is, en dan misluk 'n betaling by die kliënt se skerm.
  // begin-betaling.js verklein die verdeling proporsioneel; hier mag dit NIE
  // gebeur nie — 'n bedrag wat stilweg krimp, is nie 'n rekord nie.
  const split_rye = gevriesde_rye.filter((r) => r.pad === "split" && r.bedrag_sent > 0);
  const split_totaal_sent = split_rye.reduce((s, r) => s + r.bedrag_sent, 0);
  //
  // NIE BY 'N HANDMATIGE FAKTUUR NIE (2 Desember 2026). Daar is geen Paystack-
  // transaksie en geen split nie; die uitbetalings word self gedoen. Die
  // vangnet het hier 'n faktuur gekeer wat niks met Paystack te doen het nie.
  if (!handmatig && split_totaal_sent > kry_maks_verdeling_sent(totaal_sent)) {
    return {
      statusCode: 409,
      body: "Die verdeling laat te min in die hoofrekening om Paystack se fooi te dek.",
    };
  }

  // ── Die nommer ──────────────────────────────────────────────────────────

  let nuwe_sleutel;
  try {
    nuwe_sleutel = await skep_nommer(store);
  } catch (fout) {
    console.error("Kon nie 'n faktuurnommer kry nie:", fout);
    return { statusCode: 500, body: "Kon nie 'n faktuurnommer toeken nie" };
  }
  const nommer = sleutel_na_nommer(nuwe_sleutel);

  // Die kode wat die publieke bladsy toelaat om hierdie faktuur te wys sonder
  // dat 'n mens deur die nommerreeks kan tel. 'n Ou konsep wat reeds een dra,
  // hou hom — die skakel mag nie onder iemand se voete verander nie.
  const publieke_kode = teks(rekord.publieke_kode) || skep_publieke_kode();

  // ── Paystack ────────────────────────────────────────────────────────────
  //
  // Word niks geskryf voordat albei oproepe deur is nie. Misluk een, staan die
  // konsep nog presies waar hy was.

  let split_code = null;
  let authorization_url = null;
  let referensie = null;

  // 'N FAKTUUR VAN R0 ROEP PAYSTACK GLAD NIE.
  //
  // Geen /split, geen /transaction/initialize, en dus nooit 'n transaksie
  // waarop 'n webhook kan vuur nie. Alles wat die webhook sou doen, moet in
  // hierdie tak self gebeur. Die winkel se begin-betaling.js se
  // `totaal_sent === 0`-tak is die patroon.
  const gratis = totaal_sent === 0;

  // 'N HANDMATIGE FAKTUUR ROEP PAYSTACK OOK NIE.
  //
  // Geen split en geen transaksie, dus ook geen betaalskakel nie. Dit is
  // doelbewus: met 'n voorsiening van nul is daar niks om 'n fooi mee te dek
  // nie, dus mag niemand hierdie een aanlyn kan betaal nie. Die dokument dra
  // in die plek daarvan die bankbesonderhede, en die betaling word met "Teken
  // betaling aan" aangeteken.
  //
  // Anders as die R0-tak bly die stand `gestuur`: die geld moet nog kom.
  if (!gratis && !handmatig) {
    /* DIE PAYSTACK-VERWYSING IS NIE DIE FAKTUURNOMMER NIE.

       Paystack weier 'n transaksie met 'n verwysing wat reeds bestaan, en sy
       register is PERMANENT: 'n verwysing wat een keer geregistreer is, is
       vir altyd opgebruik -- ook wanneer daardie poging misluk het, ook
       wanneer die konsep sedertdien geskrap is.

       DIE FAKTUURNOMMER KAN DUS NIE DIE VERWYSING WEES NIE. Die nommer word
       toegeken voor Paystack geroep word, en 'n poging wat misluk, stoor niks
       -- dus kry die volgende poging dieselfde nommer en dieselfde verwysing,
       en Paystack weier weer. Die faktuur is permanent vasgevang.

       'N TELLING OP DIE KONSEP LOS DIT NIE OP NIE, en dit was my eerste
       poging vanaand. Sy oorleef nie 'n geskrapte konsep nie en sy weet niks
       van pogings wat voor haar bestaan het nie. FS-01961 en FS-01962 was albei
       reeds by Paystack geregistreer deur vroeere pogings waarvan geen konsep
       meer bestaan nie.

       DIE TYDSTEMPEL LOS DIT WEL OP. Hy is uniek sonder om iets te stoor,
       oorleef enige geskrapte rekord, en weet niks van vorige pogings nie --
       hy hoef nie.

       DIE VERWYSING DRA GEEN BETEKENIS NIE, en dit is die punt. Die betekenis
       leef in `metadata.faktuur_sleutel`, wat paystack-webhook.js gebruik om
       die faktuur te vind. Die nommer bly FS/01962 op die dokument, op die
       bankstaat en in die staat.

       Waargeneem op 27 Augustus 2026: `Duplicate Transaction Reference` op
       FS-01961 en weer op FS-01962. */
    referensie = `${nuwe_sleutel}-${Date.now()}`;

    if (split_rye.length) {
      try {
        const resp = await fetch("https://api.paystack.co/split", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: `Faktuur ${nuwe_sleutel}`,
            // VAS, nie persentasie nie — sien die nota bo-aan.
            type: "flat",
            currency: "ZAR",
            subaccounts: split_rye.map((r) => ({
              subaccount: r.subrekening_kode,
              share: r.bedrag_sent,
            })),
            // Future Sharp dra Paystack se fooi. Dit is die hele punt van die
            // aftreksom: die voorsiening is reeds van bo af weggeneem.
            bearer_type: "account",
          }),
        });

        const data = await resp.json();
        if (!resp.ok || !data.status) {
          console.error(`Kon nie 'n split skep nie vir ${nuwe_sleutel}:`, data);
          return {
            statusCode: 502,
            body: `Paystack kon nie die verdeling skep nie: ${
              (data && data.message) || "onbekende fout"
            }.`,
          };
        }
        split_code = data.data.split_code;
      } catch (fout) {
        console.error(`Fout tydens split-skepping vir ${nuwe_sleutel}:`, fout);
        return { statusCode: 502, body: "Kon nie by Paystack uitkom nie." };
      }
    }

    try {
      const liggaam = {
        email: klient_epos,
        amount: totaal_sent,
        reference: referensie,
        // Waar die kliënt land ná betaling — en ná 'n kansellasie. 'n
        // Bedankingsbladsy ná 'n kansellasie is 'n leuen, dus dra die bladsy
        // self albei uitkomste.
        // ALBEI DELE IS NODIG. Die sleutel vind die rekord direk; die kode
        // bewys dat die persoon die skakel werklik ontvang het. Sonder die
        // kode sou 'n mens by FS-01957 kon begin en deur die reeks loop.
        callback_url:
          `${process.env.URL || "http://localhost:8888"}/betaal-klaar.html` +
          `?f=${nuwe_sleutel}&k=${publieke_kode}`,
        metadata: {
          // WAAR DIE BETALER LAND WANNEER HY KANSELLEER.
          //
          // callback_url geld slegs na 'n VOLTOOIDE poging. By 'n kansellasie
          // gebruik Paystack dit nie, en sonder cancel_action val hy terug op
          // die blaaier se geskiedenis. Die winkel oorleef dit omdat
          // voltooi-betaling.js in DIESELFDE oortjie navigeer; die faktuur se
          // skakel maak in 'n VARS oortjie oop - uit die dokument, die e-pos,
          // die PDF of die QR - en 'n vars oortjie het geen geskiedenis nie.
          // Die knoppie het dus niks gedoen.
          //
          // Dieselfde bladsy as die callback dien hier: kry-betaalstand.js gee
          // die stand "oop" terug en betaal-klaar.js wys "Betaling nie voltooi
          // nie" met 'n knoppie om te hervat.
          //
          // DIT GELD SLEGS VIR NUWE UITREIKINGS. Die skakel word een keer,
          // hier, geskep; 'n bestaande skakel kan dit nie agterna kry nie.
          cancel_action:
            `${process.env.URL || "http://localhost:8888"}/betaal-klaar.html` +
            `?f=${nuwe_sleutel}&k=${publieke_kode}`,
          faktuur_sleutel: nuwe_sleutel,
          faktuur_nommer: nommer,
          klient: rekord.klient ? rekord.klient.naam || "" : "",
        },
      };
      if (split_code) liggaam.split_code = split_code;

      const resp = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(liggaam),
      });

      const data = await resp.json();
      if (!resp.ok || !data.status) {
        console.error(`Paystack-inisiëring het misluk vir ${nuwe_sleutel}:`, data);
        return {
          statusCode: 502,
          body: `Paystack kon nie die betaling begin nie: ${
            (data && data.message) || "onbekende fout"
          }.`,
        };
      }
      authorization_url = data.data.authorization_url;
    } catch (fout) {
      console.error(`Fout tydens Paystack-inisiëring vir ${nuwe_sleutel}:`, fout);
      return { statusCode: 502, body: "Kon nie by Paystack uitkom nie." };
    }
  }

  // ── Die rekord ──────────────────────────────────────────────────────────

  rekord.nommer = nommer;
  rekord.publieke_kode = publieke_kode;
  rekord.uitgereik_op = nou;
  // Is die datum nie met die hand gestel nie, is dit vandag. Dit gebeur HIER
  // en nie by die skepping nie, sodat 'n konsep wat twee weke lê nie met 'n ou
  // datum uitgaan nie.
  if (!rekord.dokument_datum) rekord.dokument_datum = nou;
  rekord.bygewerk_op = nou;
  rekord.totaal_sent = totaal_sent;
  rekord.verdeling_gevries = verdeling_gevries;
  rekord.paystack = {
    referensie,
    split_code,
    // Die VOLLE verwysing, want dit is waarmee 'n mens by Paystack navraag
    // doen -- FS-01962-1756315665 en nie FS/01962 nie. Sonder dit moet 'n mens
    // in die logboek gaan soek.
    authorization_url,
  };

  if (gratis) {
    // Die R0-tak. Daar is niks om te verdeel en niks om te betaal nie, dus is
    // die faktuur klaar toe op die oomblik dat hy uitgereik word.
    rekord.stand = "betaal";
    rekord.betaling = {
      metode: "gratis",
      ontvang_sent: 0,
      ontvang_op: nou,
      verwysing: nommer,
      aangeteken_deur: wie,
      nota: rekord.koepon_kode ? `Koepon ${rekord.koepon_kode}` : "R0 — niks om te verdeel nie",
    };
    voeg_geskiedenis_by(rekord, "uitgereik", wie, `${nommer} — R0`);
    voeg_geskiedenis_by(rekord, "betaal", wie, "R0: Paystack is nie geroep nie");
  } else {
    rekord.stand = "gestuur";
    voeg_geskiedenis_by(
      rekord,
      "uitgereik",
      wie,
      `${nommer} — R${(totaal_sent / 100).toFixed(2)}`
    );
  }

  // Skryf EERS die nuwe sleutel. Misluk die verwydering hierna, lê daar 'n
  // verweesde konsep — hinderlik, maar niks is verlore nie. Andersom sou die
  // faktuur weg wees.
  try {
    await store.setJSON(nuwe_sleutel, rekord);
  } catch (fout) {
    console.error(`Kon nie faktuur ${nuwe_sleutel} stoor nie:`, fout);
    return { statusCode: 500, body: "Kon nie die faktuur stoor nie" };
  }

  try {
    await store.delete(sleutel);
  } catch (fout) {
    console.error(
      `Faktuur ${nuwe_sleutel} is uitgereik, maar die konsep-sleutel ${sleutel} kon nie verwyder word nie:`,
      fout
    );
  }

  // ── die proforma ────────────────────────────────────────────────────────
  //
  // IN SY EIE try/catch. Die faktuur is klaar gestoor en die nommer is klaar
  // toegeken; 'n pos wat misluk mag dit nie ongedaan maak nie. Misluk hy, staan
  // die betaalskakel steeds op die skerm en kan 'n mens hom self stuur.
  //
  // DIE PDF WORD AANGEHEG. 'n Skool se finansiele afdeling laai 'n PDF in sy
  // eie stelsel; 'n skakel help hulle nie.
  const pos = await stuur_proforma(rekord, nuwe_sleutel, gratis);

  // ── die R0-tak se eposse ────────────────────────────────────────────────
  //
  // By R0 word Paystack glad nie geroep nie: geen /split, geen transaksie, en
  // dus nooit 'n webhook wat kan vuur nie. Alles wat die webhook sou doen,
  // moet HIER gebeur — en dit is presies wat die winkel se begin-betaling.js
  // se `totaal_sent === 0`-tak doen.
  //
  // Die faktuur kry dus albei: die PROFORMA hierbo, want dit is die dokument
  // en die rekord van wat verskaf is, en die KWITANSIE, want sy is vereffen.
  //
  // Geen state nie. Daar is niks om te verdeel nie.
  //
  // Elkeen in sy eie try/catch binne die funksies self — die faktuur is klaar
  // gestoor en 'n pos wat misluk mag dit nie ongedaan maak nie.
  if (gratis) {
    let maatskappy = null;
    try {
      maatskappy = await kry_maatskappy();
    } catch (fout) {
      console.error("R0-tak: kon nie die instelling lees nie:", fout);
    }
    await stuur_kwitansie(rekord);
    await stuur_kennisgewing(rekord, maatskappy, false);
    // Speel-Slim: 'n R0-faktuur is dadelik betaal; FSF hoor dit hier, want
    // geen webhook sal ooit vuur nie. Doen niks vir ander fakture nie.
    await meld_faktuur_betaal(rekord);
  }

  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sleutel: nuwe_sleutel,
      nommer,
      stand: rekord.stand,
      totaal_sent,
      // ONS EIE ADRES, sodat die strook en die QR op die skerm dieselfde
      // string dra as die pos en die PDF. Paystack se authorization_url bly
      // op die rekord vir die webhook en vir 'n navraag; hy hoort nie op 'n
      // skerm nie.
      betaalskakel: bou_betaal_url(rekord, nuwe_sleutel),
      gratis,
      verdeling_gevries,
      // Die skerm sê eerlik of die pos uitgegaan het. 'n Stil mislukking laat
      // iemand aanneem die klient het sy faktuur.
      pos_gestuur: pos.ok,
      pos_fout: pos.ok ? null : pos.fout,
    }),
  };

}

/* ═══ die proforma ═══

   Die dokument as 'n PDF, plus die syfers in die pos self sodat 'n mens hom
   kan lees sonder om die aanhegsel oop te maak. In die FAKTUUR se taal — dit
   is die klient se dokument, nie ons skerm nie.

   'n R0-faktuur kry nie 'n proforma nie. Sy is klaar betaal; wat daar hoort,
   is 'n kwitansie, en die R0-tak stuur hom. */
// `herstuur` is waar wanneer stuur-proforma-weer.js hierdie pos stuur. Dit
// voeg een sin bo-aan by, en verander niks anders nie.
async function stuur_proforma(rekord, sleutel, gratis, herstuur) {
  try {
    const aan = String((rekord.klient && rekord.klient.epos) || "").trim();
    if (!aan) return { ok: false, fout: "Geen kliënt-e-pos" };

    let maatskappy = null;
    try {
      maatskappy = await kry_maatskappy();
    } catch (fout) {
      console.error("Proforma: kon nie die instelling lees nie:", fout);
    }

    const taal = rekord.taal === "en" ? "en" : "af";
    const en = taal === "en";
    const nommer = rekord.nommer || "";
    const bedrag = t_rand(rekord.totaal_sent, taal);

    // Die PDF mag misluk sonder om die pos te keer. 'n Proforma met die
    // syfers en die betaalskakel is bruikbaar; sonder die pos is daar niks.
    let aanhegsels = [];
    try {
      const grepe = await bou_faktuur_pdf(rekord, maatskappy);
      aanhegsels = [
        {
          filename: `${String(nommer).replace(/\//g, "-")}.pdf`,
          content: Buffer.from(grepe),
          contentType: "application/pdf",
        },
      ];
    } catch (fout) {
      console.error(`Proforma: kon nie die PDF bou vir ${sleutel} nie:`, fout);
    }

    const reels = [];

    // DIE HERSTUUR-SIN, EN NET BY 'N HERSTUUR.
    //
    // Sy se nie WAAROM die vorige skakel dalk nie werk nie, en dit is
    // doelbewus. Op 24 September 2026 was die rede dat Paystack se adres
    // verval het; sedert die betaalbladsy bestaan, verval niks meer nie en
    // is die enigste rede dat 'n ou pos 'n ou dokument dra. 'n Sin wat die
    // rede noem, sou oor 'n maand 'n klient vertel van 'n probleem wat nie
    // bestaan nie.
    //
    // "Moontlik nie meer nie" is dus die presiese sterkte: waar in albei
    // gevalle, en dit verplig niemand om iets te verstaan nie.
    if (herstuur) {
      reels.push(
        en
          ? `This is a resend of invoice <b>${ontsnap(nommer)}</b>. Please use the link in this email; a link from an earlier email may no longer work.`
          : `Hierdie is 'n herstuur van faktuur <b>${ontsnap(nommer)}</b>. Gebruik gerus die skakel in hierdie pos; 'n skakel uit 'n vroeëre pos werk moontlik nie meer nie.`
      );
    }

    reels.push(
      en
        ? `Please find the proforma invoice for <b>${ontsnap(nommer)}</b> attached.`
        : `Hierby die proforma-faktuur <b>${ontsnap(nommer)}</b>.`,
      `${en ? "Invoice number" : "Faktuurnommer"}: <b>${ontsnap(nommer)}</b><br>` +
        `${en ? "Total due" : "Totaal verskuldig"}: <b>${bedrag}</b>` +
        (rekord.betaalbaar_teen
          ? `<br>${en ? "Payable by" : "Betaalbaar teen"}: ${ontsnap(
              datum_dokument(rekord.betaalbaar_teen)
            )}`
          : "")
    );

    if (gratis) {
      reels.push(
        en
          ? "Nothing is payable on this invoice."
          : "Daar is niks op hierdie faktuur betaalbaar nie."
      );
    } else if (rekord.handmatig === true) {
      // DIE HANDMATIGE FAKTUUR IS DIE EEN UITSONDERING OP 17 SEPTEMBER SE
      // REEL. Bankbesonderhede is van elke dokument af weggehaal omdat 'n
      // bankoorbetaling die verdeling omseil. Hier IS die omseiling die
      // bedoeling: daar is geen betaalskakel nie, en sonder die besonderhede
      // weet die klient nie waarheen om te betaal nie.
      const m = maatskappy || {};
      const bank = [
        String(m.bank || "").trim(),
        String(m.bank_rekeningnaam || m.naam || "").trim(),
        `${t_in("fd_rekening", en ? "en" : "af")}: ${String(m.bank_rekeningnommer || "").trim()}`,
        `${t_in("fd_takkode", en ? "en" : "af")}: ${String(m.bank_takkode || "").trim()}`,
        `${t_in("fd_verwysing", en ? "en" : "af")}: ${nommer}`,
      ].filter((r) => r && !r.endsWith(": "));

      reels.push(
        `<b>${ontsnap(t_in("fd_bank_kop", en ? "en" : "af"))}</b><br>` +
          bank.map((r) => ontsnap(r)).join("<br>")
      );
    } else {
      // GEEN BANKBESONDERHEDE NIE (17 Sep 2026). Alles loop deur die skakel,
      // sodat die verdeling altyd gebeur. Die e-pos wys geen QR nie, dus
      // noem sy sin net die knoppie hier onder. Die PDF in die aanhegsel dra
      // die QR vir wie dit wil druk.
      reels.push(ontsnap(t_in("fd_eft_lei_epos", en ? "en" : "af")));
    }

    const betaal_url = bou_betaal_url(rekord, sleutel);

    return await stuur_epos({
      merk: "faktuur",
      aan,
      onderwerp: en ? `Proforma invoice ${nommer}` : `Proforma-faktuur ${nommer}`,
      opskrif: en ? "Proforma invoice" : "Proforma-faktuur",
      reels,
      // DIE KNOPPIE WYS NA ONS EIE ADRES, nie na Paystack se authorization_url
      // nie. Sien _betaal-url.js.
      //
      // Hierdie pos le maande in 'n inboks. 'n Paystack-adres daarin is teen
      // daardie tyd dood, en die klient sien "We could not start this
      // transaction" op 'n rekening wat hy wil betaal.
      knoppie:
        !gratis && betaal_url
          ? {
              teks: en ? `Pay ${nommer}` : `Betaal ${nommer}`,
              url: betaal_url,
            }
          : undefined,
      aanhegsels,
    });
  } catch (fout) {
    console.error(`Proforma vir ${sleutel} het misluk:`, fout);
    return { ok: false, fout: (fout && fout.message) || "Onbekende fout" };
  }
}


// stuur_proforma word uitgevoer sodat stuur-proforma-weer.js DIESELFDE pos kan
// stuur as die uitreiking. 'n Tweede kopie van hierdie funksie sou beteken die
// kliënt kry 'n ander dokument as die een wat hy oorspronklik gekry het, en
// dan verskil die twee sonder dat iemand dit agterkom.
module.exports = { reik_faktuur_uit, stuur_proforma, GEEN_EPOS };
