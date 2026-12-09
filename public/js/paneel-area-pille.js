// public/js/paneel-area-pille.js
//
// Die twee AREA-pille — Admin en Boekhouding — bo-aan albei paneelbladsye.
//
// 'N NUWE LÊER, NIE 'N WYSIGING NIE. paneelbord.js, paneel-kieslys.js,
// faktuurpaneel.js en paneel-boekhouding-skakel.js bly onaangeraak. Dieselfde
// patroon as paneel-boekhouding-skakel.js self.
//
// EEN LÊER VIR ALBEI BLADSYE. Watter bladsy dit is, blyk uit die DOM:
// #paneel-sy-kieslys is die paneelbord, #fp-kieslys is Boekhouding. Twee lêers
// sou beteken 'n verandering aan die pil se gedrag moet twee keer gebeur, en
// die dag wat een vergeet word, verskil die twee bladsye stilweg.
//
// DIT VERVANG DIE TWEE GROEPOPSKRIFTE. paneel-boekhouding-skakel.js skryf
// "Admin" en "Boekhouding" as opskrifte in die sy-kieslys en hang die
// Boekhouding-skakel onderaan. Die pil bo dra nou daardie woord; dieselfde
// woord op twee plekke is ruis. Hulle word met CSS versteek, nie met
// JavaScript verwyder nie — sien die nota by DIE VOLGORDE hieronder.
//
// DIE PIL IS NIE DIE SLOT NIE. Elke Function dwing sy eie rol af. Word 'n pil
// weggelaat of raai iemand die URL, verander niks aan wie die data sien nie.
//
// SY EIE KLAS: .paneel-area-pil, NIE .fp-pil NIE. Die twee lyk vandag eenders
// en dit is doelbewus, maar hulle beteken verskillende dinge — .fp-pil wissel
// 'n AFDELING binne Boekhouding, .paneel-area-pil wissel die AREA. Sou 'n mens
// hulle deel, kan die een nooit verander sonder om die ander te sleep, en op
// die Boekhouding-bladsy staan die twee rye reg bo mekaar.

(function () {
  // bestellings en voorraad (8 Des 2026) kom ook die Admin-area binne;
  // paneel-vennoot.js beperk wat hulle daar sien.
  const ADMIN_ROLLE = ["personeel", "vennoot", "bestellings", "voorraad"];
  const BOEKHOUDING_ROL = "boekhouding";

  function woord(sleutel, verstek) {
    const uit = window.t ? window.t(sleutel) : null;
    // t() gee die SLEUTEL terug wanneer hy hom nie ken nie. Die verstek geld
    // net wanneer taal.js glad nie gelaai het nie.
    return uit && uit !== sleutel ? uit : verstek;
  }

  function het_een_van(gebruiker, rolle) {
    return rolle.some((rol) => identiteit_het_rol(gebruiker, rol));
  }

  // Watter bladsy is dit? Die anker bepaal ook WAAR die ry ingaan.
  //
  // Paneelbord: net ná #fst-statistieke-geskiedenis-plek, dus onder die
  // tweede ry tellers se maandgeskiedenis en bo die sy-kieslys.
  //
  // Boekhouding: net voor #fp-kieslys, dus bo die afdelingspille. Daar is geen
  // statistiekblok op daardie bladsy nie; die ry staan bo-aan die paneel.
  function kry_bladsy() {
    if (document.getElementById("paneel-sy-kieslys")) {
      // Sedert die FutureSharp Talks-tellers (Okt 2026) is daar twee rye;
      // die pille kom ná die laaste een, nie tussen hulle nie.
      const anker = document.getElementById("fst-statistieke-geskiedenis-plek")
        || document.getElementById("paneel-statistieke-geskiedenis-plek");
      if (!anker) return null;
      return { area: "admin", anker, waar: "na" };
    }
    // Die Future Sharp-area (futuresharp.html): op 'n foon staan die ry BO
    // die kop met die logo-blokke, sodat die area-keuse bo-aan bly soos op
    // die ander twee bladsye.
    if (document.getElementById("fsp-kieslys")) {
      const kop = document.querySelector(".fsp-kop");
      return { area: "futuresharp", anker: kop || document.getElementById("fsp-kieslys"), waar: "voor" };
    }
    // Die Governance-area (governance.html, Oktober 2026). admin-kop.js skuif
    // die ry in elk geval na die kop; die anker is net die terugval.
    // Die Akkreditasies-area (14 Okt 2026) is op Governance gebou en het
    // dieselfde #gov-hoof; die bladsy se naam skei hulle.
    if (document.getElementById("gov-hoof") && /akkreditasies(\.html)?$/.test(location.pathname)) {
      return { area: "akkreditasies", anker: document.getElementById("gov-hoof").firstElementChild, waar: "voor" };
    }
    if (document.getElementById("gov-hoof")) {
      return { area: "governance", anker: document.getElementById("gov-hoof").firstElementChild, waar: "voor" };
    }
    if (document.getElementById("fp-kieslys")) {
      const anker = document.getElementById("fp-kieslys");
      return { area: "boekhouding", anker, waar: "voor" };
    }
    return null;
  }

  // Die kleur sit in 'n klas per area, nie in 'n styl hier nie: die kleur is
  // 'n ontwerpbesluit en hoort in die CSS, waar dieselfde waarde ook die
  // kieslys se kolletjies dra.
  function bou_pil(teks, aktief, href, area) {
    const klas = "paneel-area-pil paneel-area-pil-" + area;
    // Die aktiewe pil is 'n <span>, nie 'n knoppie of 'n skakel nie. Hy gaan
    // nêrens heen — 'n mens is reeds daar. 'n Knoppie wat niks doen, nooi 'n
    // klik uit en beloon hom nie.
    if (aktief) {
      const pil = document.createElement("span");
      pil.className = klas + " aktief";
      pil.setAttribute("aria-current", "page");
      pil.textContent = teks;
      return pil;
    }
    // Die ander een is 'n <a> en nie 'n <button> nie: hy navigeer na 'n ander
    // bladsy. 'n Anker gee middelklik-in-'n-nuwe-oortjie en die adres in die
    // statusbalk gratis.
    const pil = document.createElement("a");
    pil.className = klas;
    pil.href = href;
    pil.textContent = teks;
    return pil;
  }

  const LW_ADRES = "https://futuresharp-checkout.netlify.app/admin-koepons.html";

  function bou_lw_pil() {
    const pil = document.createElement("a");
    pil.className = "paneel-area-pil paneel-area-pil-learnworlds";
    pil.href = LW_ADRES;
    pil.target = "_blank";
    // noopener: die nuwe oortjie kry geen greep op hierdie een nie.
    pil.rel = "noopener";
    pil.title = "Kursusse en koepons (nuwe oortjie)";
    pil.appendChild(document.createTextNode("LearnWorlds"));
    const pyl = document.createElement("span");
    pyl.className = "paneel-area-pil-pyl";
    pyl.setAttribute("aria-hidden", "true");
    pyl.textContent = "↗";
    pil.appendChild(pyl);
    return pil;
  }

  function bou_ry(gebruiker) {
    const bladsy = kry_bladsy();
    if (!bladsy) return false;
    if (document.getElementById("paneel-area-kieslys")) return true;

    const het_admin = het_een_van(gebruiker, ADMIN_ROLLE);
    const het_boekhouding = identiteit_het_rol(gebruiker, BOEKHOUDING_ROL);

    // DIE FUTURE SHARP-AREA (September 2026) volg die boekhouding-rol: dit
    // is Dorrithé en Ignatius s'n, en portaal.js dwing dieselfde rol af.
    const het_futuresharp = het_boekhouding;

    // DIE GOVERNANCE-AREA (Oktober 2026) volg ook die boekhouding-rol;
    // _gov.js dwing dieselfde rol af.
    const het_governance = het_boekhouding;

    // MINDER AS TWEE AREAS: GEEN RY. Een pil wat 'n area benoem terwyl daar
    // net een is, sê niks en neem plek. Dieselfde reël as die groepopskrifte
    // wat hy vervang.
    const tel = [het_admin, het_boekhouding, het_futuresharp, het_governance].filter(Boolean).length;
    if (tel < 2) return true;

    const ry = document.createElement("nav");
    ry.id = "paneel-area-kieslys";
    ry.className = "paneel-area-kieslys";
    ry.setAttribute("aria-label", woord("paneel_area_kieslys", "Areas"));

    if (het_admin) {
      ry.appendChild(
        bou_pil(
          woord("paneel_kieslys_groep_admin", "Admin"),
          bladsy.area === "admin",
          "paneelbord.html",
          "admin"
        )
      );
    }
    // Governance staan tussen Admin en Boekhouding (Dorrithé se keuse,
    // 12 Okt 2026).
    if (het_governance) {
      // Die naam is Engels, soos die vouers in die area.
      ry.appendChild(
        bou_pil("Governance", bladsy.area === "governance", "governance.html", "governance")
      );
    }
    if (het_boekhouding) {
      ry.appendChild(
        bou_pil(
          woord("fp_titel", "Boekhouding"),
          bladsy.area === "boekhouding",
          "faktuurpaneel.html",
          "boekhouding"
        )
      );
    }
    if (het_futuresharp) {
      // Die naam is 'n eienaam en word nie vertaal nie.
      ry.appendChild(
        bou_pil("Future Sharp", bladsy.area === "futuresharp", "futuresharp.html", "futuresharp")
      );
    }
    // Akkreditasies (14 Okt 2026): dieselfde rol as Governance.
    if (het_boekhouding) {
      ry.appendChild(
        bou_pil("Akkreditasies", bladsy.area === "akkreditasies", "akkreditasies.html", "akkreditasies")
      );
    }
    // LearnWorlds (22 Nov 2026): dieselfde rol as Governance. Anders as die
    // ander pille is dit nie 'n area van hierdie werf nie: dit open die
    // kursus- en koeponpaneel van futuresharp-checkout in 'n nuwe oortjie.
    // Daarom is hy nooit aktief nie, en die pyltjie wys dat hy die paneel
    // verlaat.
    //
    // DIE PIL IS NIE DIE SLOT NIE, en hier geld dit sterker as elders:
    // admin-koepons.html en sy Functions het self geen aanmelding nie.
    if (het_boekhouding) {
      ry.appendChild(bou_lw_pil());
    }

    // WAAR DIE RY STAAN, HANG VAN DIE SKERM AF.
    //
    // Op 'n rekenaarskerm staan hy IN die swart kop, net regs van die
    // woordmerk. Die kop is vasgeplak, dus bly die pille sigbaar terwyl 'n
    // mens deur 'n lang register blaai -- vandag verdwyn hulle bo-af.
    //
    // Links, NIE regs by "Meld af" NIE. Die pil is 'n navigasiekontrole wat
    // 'n mens twintig keer per sessie druk; "Meld af" is een wat 'n mens een
    // keer druk en nooit per ongeluk wil raak nie. Hulle hoort nie langs
    // mekaar nie.
    //
    // Op 'n foon is die kop reeds vol -- woordmerk, taal, hamburger -- en die
    // ry val terug na presies waar hy vandag staan.
    //
    // MOVE, NIE HERBOU NIE. insertBefore op 'n element wat reeds in die DOM
    // is, VERSKUIF hom. Die pille word dus nooit twee keer gebou nie en daar
    // is geen toestand om te verloor nie.
    //
    // Die matchMedia-luisteraar dek die draai van 'n foon en die verstel van
    // 'n venster. Sonder hom staan die ry op die plek wat by die EERSTE laai
    // gegeld het, en 'n mens wat sy venster smal trek, sien die pille in 'n
    // kop wat te vol is.
    const kop_inner = document.querySelector(".mini-kop-inner");
    const merk = kop_inner ? kop_inner.querySelector(".mini-kop-merk") : null;
    const nou_skerm = window.matchMedia("(max-width: 620px)");

    function plaas_ry() {
      if (!nou_skerm.matches && kop_inner && merk) {
        ry.classList.add("in-kop");
        kop_inner.insertBefore(ry, merk.nextSibling);
        return;
      }
      ry.classList.remove("in-kop");
      if (bladsy.waar === "voor") {
        bladsy.anker.parentNode.insertBefore(ry, bladsy.anker);
      } else {
        bladsy.anker.parentNode.insertBefore(ry, bladsy.anker.nextSibling);
      }
    }

    plaas_ry();
    nou_skerm.addEventListener("change", plaas_ry);

    // DIE VOLGORDE.
    //
    // paneel-boekhouding-skakel.js wag ook eers vir die sessie voordat hy sy
    // opskrifte en sy skakel skryf. Watter van die twee eerste klaarmaak, is
    // nie vasgestel nie. Sou ons hulle hier met JavaScript verwyder, werk dit
    // wanneer ons laaste is en misluk stilweg wanneer ons eerste is — en 'n
    // fout wat soms werk, is erger as een wat nooit werk nie.
    //
    // Die klas op <body> laat die CSS dit doen. 'n Reël geld outomaties vir 'n
    // element wat later bykom. Dieselfde redenasie as paneel-vennoot.js.
    document.body.classList.add("paneel-area-pille-aan");
    return true;
  }

  // DIE SESSIE BESTAAN NOG NIE BY DOMContentLoaded NIE — sien die volledige
  // nota in paneel-boekhouding-skakel.js. Peiling is goedkoop, want
  // identiteit_kry_huidige_sessie() lees uit die stoor en raak die netwerk
  // slegs wanneer die token binne 30 sekondes verval.
  async function wag_vir_sessie() {
    const einde = Date.now() + 30000;
    while (Date.now() < einde) {
      let sessie = null;
      try {
        sessie = await identiteit_kry_huidige_sessie();
      } catch {
        sessie = null;
      }
      if (sessie && sessie.gebruiker) return sessie;
      await new Promise((r) => setTimeout(r, 400));
    }
    return null;
  }

  async function begin() {
    const sessie = await wag_vir_sessie();
    if (!sessie) return;

    if (bou_ry(sessie.gebruiker)) return;

    // Die anker bestaan nog nie — die paneel teken sy inhoud eers ná die
    // aanmelding. Dieselfde MutationObserver-patroon as paneel-kieslys.js.
    const kyker = new MutationObserver(() => {
      if (bou_ry(sessie.gebruiker)) kyker.disconnect();
    });
    kyker.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => kyker.disconnect(), 30000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", begin);
  } else {
    begin();
  }
})();
