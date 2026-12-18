// KolKie-app se databasis (Supabase) — net die RPC's wat Future Shop mag
// roep: kol_fs_unlock, kol_fs_trial_queue, kol_fs_trial_mark en kol_fs_kids
// (leesalleen-lys vir die paneel se afdeling KolKie: Kinders).
//
// Die RPC's kontroleer self die gedeelde sleutel KOLKIE_GEHEIM (die databasis
// hou net die SHA-256 daarvan). Die adres en die publiseerbare sleutel is
// publiek: die app self gebruik dieselfde.

const KOLKIE_API = "https://afceajuaealstuodccnz.supabase.co/rest/v1/rpc/";
const KOLKIE_PUBLIEK = "sb_publishable_cmh25ZgQw71f8yysROYCMA_-Dn-VF3Z";

async function kolkie_rpc(fn, liggaam) {
  const geheim = process.env.KOLKIE_GEHEIM || "";
  if (!geheim) throw new Error("KOLKIE_GEHEIM ontbreek");
  const r = await fetch(KOLKIE_API + fn, {
    method: "POST",
    headers: { apikey: KOLKIE_PUBLIEK, "Content-Type": "application/json" },
    body: JSON.stringify({ secret: geheim, ...liggaam }),
  });
  if (!r.ok) throw new Error(`KolKie ${fn}: ${r.status}`);
  return r.json();
}

const sluit_profiel_oop = (rtok, kode) => kolkie_rpc("kol_fs_unlock", { rtok, kode });
const proef_tou = () => kolkie_rpc("kol_fs_trial_queue", {});
const merk_proef = (kid, koepon) => kolkie_rpc("kol_fs_trial_mark", { kid, koepon });
const kinders_lys = () => kolkie_rpc("kol_fs_kids", {});
// Paneel se Wysig-vorm: net velde wat verander, die res null (bly soos hulle is).
const wysig_kind = (kid, velde) => kolkie_rpc("kol_fs_update", { kid, ...velde });

module.exports = { sluit_profiel_oop, proef_tou, merk_proef, kinders_lys, wysig_kind };
