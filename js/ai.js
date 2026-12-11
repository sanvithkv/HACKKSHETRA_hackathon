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

// Returns 3-4 short answers for a question. Always includes safe defaults.
async function getAnswerOptions(question) {
  const SAFE = ["Yes", "No", "Later / Not sure"];
  const prompt =
    'The nurse asked: "' +
    question +
    '". ' +
    "Give 3 short answers the patient might choose. " +
    'Return only JSON like ["answer1","answer2","answer3"].';

  const result = await askAI(prompt);
  if (!result.ok) return SAFE;

  try {
    const list = JSON.parse(result.text);
    const extra = list.filter((a) => !SAFE.includes(a)).slice(0, 1);
    return [...extra, ...SAFE];
  } catch (e) {
    return SAFE; // AI gave bad JSON
  }
}
