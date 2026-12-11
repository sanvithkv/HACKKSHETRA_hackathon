// netlify/functions/data.mjs - Ishani
// The BACKEND: saves patients, their profiles and their events in Netlify Blobs
// (a small free database built into Netlify). store.js talks to this file.
//
// GET  /.netlify/functions/data?action=patients        -> list of patients [{id, name}]
// GET  /.netlify/functions/data?action=get&id=PATIENT  -> {profile, events}
// POST {action:"createPatient", profile}               -> {id}
// POST {action:"saveProfile", id, profile}
// POST {action:"addEvent", id, event}
// POST {action:"clearEvents", id}
import { getStore } from "@netlify/blobs";
const MAX_EVENTS = 500;
// Small helper to send JSON back
function reply(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,

    headers: { "Content-Type": "application/json" },
  });
}
// Patient ids are made by us, but we still check them (letters, numbers, dash only)
function cleanId(id) {
  return /^[a-z0-9-]{3,40}$/i.test(String(id || "")) ? String(id) : null;
}
export default async (req) => {
  const db = getStore("eyetalk");

  try {
    // ---------- READ ----------

    if (req.method === "GET") {
      const url = new URL(req.url);

      const action = url.searchParams.get("action");

      if (action === "patients") {
        return reply((await db.get("patients", { type: "json" })) || []);
      }

      if (action === "get") {
        const id = cleanId(url.searchParams.get("id"));

        if (!id) return reply({ error: "Bad patient id" }, 400);

        const profile =
          (await db.get("profile/" + id, { type: "json" })) || null;

        const events = (await db.get("events/" + id, { type: "json" })) || [];

        return reply({ profile, events });
      }

      return reply({ error: "Unknown action" }, 400);
    }

    // ---------- WRITE ----------

    if (req.method === "POST") {
      const data = await req.json();

      if (data.action === "createPatient") {
        const profile = data.profile || {};

        if (!profile.name) return reply({ error: "Patient needs a name" }, 400);

        const id =
          Date.now().toString(36) +
          "-" +
          Math.random().toString(36).slice(2, 6);

        const patients = (await db.get("patients", { type: "json" })) || [];

        patients.push({ id, name: String(profile.name).slice(0, 80) });

        await db.setJSON("patients", patients);

        await db.setJSON("profile/" + id, profile);

        return reply({ id });
      }

      const id = cleanId(data.id);

      if (!id) return reply({ error: "Bad patient id" }, 400);

      if (data.action === "saveProfile") {
        await db.setJSON("profile/" + id, data.profile || {});

        // keep the name in the patient list up to date

        const patients = (await db.get("patients", { type: "json" })) || [];

        const p = patients.find((x) => x.id === id);

        if (p && data.profile && data.profile.name) {
          p.name = String(data.profile.name).slice(0, 80);

          await db.setJSON("patients", patients);
        }

        return reply({ ok: true });
      }

      if (data.action === "addEvent") {
        let events = (await db.get("events/" + id, { type: "json" })) || [];

        events.push(data.event || {});

        if (events.length > MAX_EVENTS) events = events.slice(-MAX_EVENTS);

        await db.setJSON("events/" + id, events);

        return reply({ ok: true });
      }

      if (data.action === "clearEvents") {
        await db.setJSON("events/" + id, []);

        return reply({ ok: true });
      }

      return reply({ error: "Unknown action" }, 400);
    }

    return reply({ error: "Use GET or POST" }, 405);
  } catch (err) {
    return reply({ error: "Server problem: " + err.message }, 500);
  }
};
