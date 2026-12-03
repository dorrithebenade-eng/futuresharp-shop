// netlify/functions/_verdeling-vries.js
//
// Die verdeling van 'n faktuur word VASGELê (gevries): elke ontvanger se
// randbedrag, sy pad (split of hoofrekening), die voorsiening, die hosting en
// die oorskot. Tot 3 Desember 2026 het hierdie kode binne _faktuur-uitreik.js
// gestaan. Dit is woord vir woord hierheen geskuif sodat wysig-verdeling.js
// presies dieselfde som gebruik as die uitreiking. Twee kopieë van 'n som
// loop altyd mettertyd uiteen.
//
// vries_verdeling(rekord, nou)
//   Gee { fout } terug as die verdeling nie kan staan nie (fout is 'n gewone
//   HTTP-antwoord), anders { verdeling_gevries, gevriesde_rye, handmatig,
//   totaal_sent }.

const { kry_store } = require("./_blob-store");
const { kry_maks_verdeling_sent } = require("./_paystack-koste.js");
const {
  fs_bereken,
  fs_invoer_uit_faktuur,
  FS_PS_PCT,
  FS_PS_VAS,
} = require("../../public/js/faktuur-som.js");

function teks(waarde) {
  return String(waarde == null ? "" : waarde).trim();
}

async function vries_verdeling(rekord, nou) {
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
    return { fout: { statusCode: 500, body: "Kon nie die begunstigdes laai nie" } };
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
      fout: {
        statusCode: 409,
        body: "Die verdeling vra meer as wat die faktuur inbring. Paystack sou dit weier.",
      },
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
      fout: {
        statusCode: 409,
        body: "Die verdeling laat te min in die hoofrekening om Paystack se fooi te dek.",
      },
    };
  }

  return { verdeling_gevries, gevriesde_rye, split_rye, handmatig, totaal_sent };
}

module.exports = { vries_verdeling };
