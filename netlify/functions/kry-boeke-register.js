// netlify/functions/kry-boeke-register.js
//
// Lys die Boeke-register: elke Speel-Slim- en Play-Smart-boek met die volle
// winkelprys, die boekhouding se afslag en die faktuurprys, per formaat.
// Rol: boekhouding. Sien _boeke-register.js.

const { kry_gebruiker_en_kontroleer_rol } = require("./_rol-kontrole");
const { bou_register } = require("./_boeke-register");

exports.handler = async (event, context) => {
  if (event.httpMethod !== "GET") {
    return { statusCode: 405, body: "Metode nie toegelaat nie" };
  }
  const gebruiker = await kry_gebruiker_en_kontroleer_rol(event, context, ["boekhouding"]);
  if (!gebruiker) {
    return { statusCode: 403, body: "Geen toegang tot Boekhouding nie" };
  }
  try {
    const register = await bou_register();
    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(register),
    };
  } catch (fout) {
    console.error("Kon nie die Boeke-register bou nie:", fout);
    return { statusCode: 500, body: "Kon nie die Boeke-register laai nie" };
  }
};
