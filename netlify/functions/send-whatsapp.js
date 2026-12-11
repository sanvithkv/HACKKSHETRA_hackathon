// netlify/functions/send-whatsapp.js - Ishani
// Runs on Netlify's server. Sends an emergency WhatsApp message via Twilio.
// The Twilio keys stay secret here (they come from .env / Netlify env vars).
const FROM = "whatsapp:+17372508034"; // Twilio sandbox number
// Trial accounts can only send pre-approved templates. This is the template ID.
const CONTENT_SID = "HXfe5ab5f00277942d4d4200328b4d403c";
exports.handler = async (event) => {
  // 1. Only accept POST requests

  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Use POST" }) };
  }

  // 2. Read the phone number and message sent by the browser

  let to, message;

  try {
    const data = JSON.parse(event.body || "{}");

    to = String(data.to || "").replace(/\s/g, ""); // remove spaces

    message = String(data.message || "").slice(0, 500);
  } catch (e) {
    return { statusCode: 400, body: JSON.stringify({ error: "Bad JSON" }) };
  }

  if (!to.startsWith("+") || !message) {
    return {
      statusCode: 400,
      body: JSON.stringify({ error: "Need to (+91...) and message" }),
    };
  }

  // 3. Call Twilio's API

  const sid = process.env.TWILIO_SID;

  const token = process.env.TWILIO_TOKEN;

  if (!sid || !token) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: "Twilio keys missing" }),
    };
  }

  const url =
    "https://api.twilio.com/2010-04-01/Accounts/" + sid + "/Messages.json";

  // Sends the approved template (trial accounts cannot send free text).

  const form = new URLSearchParams({
    From: FROM,
    To: "whatsapp:" + to,
    ContentSid: CONTENT_SID,
  });

  try {
    const res = await fetch(url, {
      method: "POST",

      headers: {
        Authorization:
          "Basic " + Buffer.from(sid + ":" + token).toString("base64"),

        "Content-Type": "application/x-www-form-urlencoded",
      },

      body: form.toString(),
    });

    const result = await res.json();

    if (!res.ok) {
      return {
        statusCode: 502,
        body: JSON.stringify({ ok: false, error: result.message }),
      };
    }

    return {
      statusCode: 200,
      body: JSON.stringify({ ok: true, id: result.sid }),
    };
  } catch (e) {
    return {
      statusCode: 502,
      body: JSON.stringify({ ok: false, error: "Could not reach Twilio" }),
    };
  }
};
