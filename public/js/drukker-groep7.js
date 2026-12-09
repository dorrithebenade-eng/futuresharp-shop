// drukker-groep7.js — lees 'n Groep 7-kwotasie of -belastingfaktuur (PDF).
//
// Groep 7 Drukkers stuur hul dokumente uit Sage. Die PDF dra gewone teks,
// dus kan pdf.js die items met hul posisies lewer. Hierdie lêer is 'n SUIWER
// FUNKSIE: dit kry per bladsy 'n lys items { s, x, y, w } en gee terug:
//
//   { soort: "kwotasie" | "faktuur", nommer, datum (JJJJ-MM-DD),
//     rekening_nr, klant, totaal_sent,
//     reels: [{ kode, beskrywing, afdeling, aantal, eenheidsprys_sent,
//               bedrag_sent }] }
//
// of gooi 'n Error met 'n leesbare boodskap.
//
// HOE DIE TABEL GELEES WORD. Die kopreël "Code  Description  Quantity  Unit
// Price ..." gee die kolomme se x-posisies. Elke reël daaronder tot by
// "Sub Total" is 'n lynitem. 'n Reël met net 'n beskrywing (bv. "AFRIKAANS"
// of "KOM ONS MAAK DIE MENS") is 'n afdelingsopskrif: dit word by die
// reëls daaronder gehou, want by 'n generiese kode (115) is dit die enigste
// leidraad oor watter boek bedoel word.
//
// Getalle staan in Engelse formaat: 2,768.70 en 6.00.

(function (wortel) {
  function reels_van(items) {
    const gesorteer = items
      .filter((i) => String(i.s || "").trim())
      .slice()
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const reels = [];
    gesorteer.forEach((i) => {
      const laaste = reels[reels.length - 1];
      // Vergelyk met die vorige item, nie met die reël se eerste nie: Sage
      // sak soms 'n etiket en sy waarde elk 'n punt of twee ("Signed" op 49,
      // "Total" op 47, die bedrag op 46).
      if (laaste && Math.abs(laaste.laaste_y - i.y) <= 2) {
        laaste.items.push(i);
        laaste.laaste_y = i.y;
      } else reels.push({ y: i.y, laaste_y: i.y, items: [i] });
    });
    reels.forEach((r) => r.items.sort((a, b) => a.x - b.x));
    return reels;
  }

  const teks_van = (items) => items.map((i) => String(i.s).trim()).join(" ").replace(/\s+/g, " ").trim();

  function getal(s) {
    const t = String(s || "").replace(/,/g, "").trim();
    if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
    return Number(t);
  }
  const sent = (s) => {
    const g = getal(s);
    return g == null ? null : Math.round(g * 100);
  };

  // 08/12/26 -> 2026-12-08
  function datum_van(s) {
    const m = /^(\d{2})\/(\d{2})\/(\d{2,4})$/.exec(String(s || "").trim());
    if (!m) return "";
    const jaar = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${jaar}-${m[2]}-${m[1]}`;
  }

  // Die waarde regs van 'n etiket op dieselfde reël, binne die kopblok
  // (x tussen die etiket en die regterkant).
  function langs(reels, etiket) {
    for (const r of reels) {
      const i = r.items.findIndex((x) => teks_van([x]).replace(/\s+/g, " ") === etiket);
      if (i === -1) continue;
      const ex = r.items[i].x;
      const regs = r.items.filter((x, j) => j > i && x.x > ex);
      if (regs.length) return teks_van([regs[0]]);
    }
    return "";
  }

  function lees_groep7(bladsye) {
    const reels = [];
    (bladsye || []).forEach((b) => reels.push(...reels_van(b.items || [])));
    const al = reels.map((r) => teks_van(r.items)).join("\n");

    if (!/GROEP 7 DRUKKERS/i.test(al)) {
      throw new Error("Dit lyk nie soos 'n Groep 7-dokument nie.");
    }
    const soort = /TAX INVOICE/.test(al) ? "faktuur" : /QUOTATION/.test(al) ? "kwotasie" : null;
    if (!soort) throw new Error("Nie 'n kwotasie of belastingfaktuur nie.");

    const nommer = langs(reels, "Document No");
    const datum = datum_van(langs(reels, "Date"));

    // Rekeningnommer en klant: die reël onder die "Account"-kop, en die naam
    // links van "Deliver to"-blok (x ~72) bo daardie kop.
    let rekening_nr = "";
    const kop_i = reels.findIndex((r) => r.items.some((x) => String(x.s).trim() === "Account"));
    if (kop_i !== -1 && reels[kop_i + 1]) {
      const eerste = reels[kop_i + 1].items[0];
      if (eerste && /^\d+$/.test(String(eerste.s).trim())) rekening_nr = String(eerste.s).trim();
    }
    let klant = "";
    for (let i = 0; i < (kop_i === -1 ? reels.length : kop_i); i++) {
      const naam = reels[i].items.find((x) => x.x > 60 && x.x < 200);
      if (naam && !/GROEP|TAMBOTI|PRETORIA|REG:|VAT|WWW\./i.test(naam.s)) klant = String(naam.s).trim();
    }

    // Die tabel.
    const tabel_i = reels.findIndex((r) => {
      const t = teks_van(r.items);
      return /^Code\b/.test(t) && /Description/.test(t) && /Quantity/.test(t);
    });
    if (tabel_i === -1) throw new Error("Kon nie die tabel met lynitems vind nie.");
    const kop = reels[tabel_i].items;
    const x_van = (naam) => {
      const it = kop.find((x) => String(x.s).trim().startsWith(naam));
      return it ? it.x : null;
    };
    const x_besk = x_van("Description");
    const x_aantal = x_van("Quantity");
    const x_prys = x_van("Unit Price");
    const x_afslag = x_van("Disc");
    if (x_besk == null || x_aantal == null || x_prys == null) {
      throw new Error("Die tabel se kolomme is nie herkenbaar nie.");
    }

    const lyne = [];
    let afdeling = "";
    let totaal_sent = null;
    for (let i = tabel_i + 1; i < reels.length; i++) {
      const items = reels[i].items;
      const t = teks_van(items);
      if (/^Sub Total\b/.test(t) || items.some((x) => String(x.s).trim() === "Sub Total")) break;
      const kode_items = items.filter((x) => x.x < x_besk - 8);
      const besk_items = items.filter((x) => x.x >= x_besk - 8 && x.x < x_aantal - 8);
      const aantal_item = items.find((x) => x.x >= x_aantal - 8 && x.x < x_prys - 15);
      const prys_item = items.find((x) => x.x >= x_prys - 15 && (x_afslag == null || x.x < x_afslag - 5));
      const beskrywing = teks_van(besk_items);
      const kode = teks_van(kode_items);
      if (!kode && !aantal_item) {
        if (beskrywing) afdeling = beskrywing;
        continue;
      }
      const aantal = aantal_item ? getal(aantal_item.s) : null;
      const laaste = items[items.length - 1];
      lyne.push({
        kode,
        beskrywing,
        afdeling,
        aantal: aantal == null ? 0 : aantal,
        eenheidsprys_sent: prys_item ? sent(prys_item.s) : null,
        bedrag_sent: laaste && laaste !== aantal_item ? sent(laaste.s) : null,
      });
    }
    // Die totaal: die getal regs van "Total" (nie "Sub Total" nie), op
    // ongeveer dieselfde hoogte.
    const alle_items = [];
    (bladsye || []).forEach((b) => alle_items.push(...(b.items || [])));
    const tot = alle_items.find((x) => String(x.s).trim() === "Total");
    if (tot) {
      const waarde = alle_items
        .filter((x) => x.x > tot.x + 20 && Math.abs(x.y - tot.y) <= 4 && sent(x.s) != null)
        .sort((a, b) => b.x - a.x)[0];
      if (waarde) totaal_sent = sent(waarde.s);
    }
    if (!lyne.length) throw new Error("Geen lynitems gevind nie.");
    if (!nommer) throw new Error("Kon nie die dokumentnommer lees nie.");

    return { soort, nommer, datum, rekening_nr, klant, totaal_sent, reels: lyne };
  }

  // Lyne wat nooit 'n boek is nie: eenmalige admin- en rugsteunkoste, 'n
  // harde-band-toeslag, en afhaal of aflewering.
  function is_nie_boek(lyn) {
    // HB is die toeslag vir 'n harde band, nie 'n ekstra boek nie.
    return lyn.kode === "105" || lyn.kode === "AF" || lyn.kode === "HB" || /admin\s*&\s*backup|afhaal|collection|aflewering|delivery|koerier/i.test(lyn.beskrywing);
  }

  const uitvoer = { lees_groep7, is_nie_boek };
  if (typeof module !== "undefined" && module.exports) module.exports = uitvoer;
  else wortel.drukker_groep7 = uitvoer;
})(typeof window !== "undefined" ? window : globalThis);
