const DEMO_MODE = true; // true = canned answers, no server needed

const FALLBACK = {
  default: "Sorry, I can't answer right now.",
  options: ["Yes", "No", "Later / Not sure"],
};

async function askAI(prompt, options = {}) {
  if (DEMO_MODE) {
    return { ok: false, text: FALLBACK.default };
  }
  try {
    const res = await fetch("/.netlify/functions/ask-ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, system: options.system || "" }),
    });
    if (!res.ok) throw new Error("Server error " + res.status);
    const data = await res.json();
    return { ok: true, text: data.text };
  } catch (err) {
    console.warn("askAI failed, using fallback:", err);
    return { ok: false, text: FALLBACK.default };
  }
} // OWNER: Ishani | askAI() and AI helper functions, with fallbacks
