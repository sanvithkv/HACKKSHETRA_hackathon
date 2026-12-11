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
async function draftEmail(topic, toName) {
  const TEMPLATES = {
    meeting: "I would like to request a short meeting at your convenience.",
    leave:
      "I am currently unwell and need to take leave. I will update you on my recovery.",
    thanks: "Thank you for your support. It means a lot to me.",
    report:
      "Please find my update on the work below. I will share more details soon.",
    reschedule: "I am unable to attend as planned. Could we please reschedule?",
  };
  const fallback = {
    subject: topic.charAt(0).toUpperCase() + topic.slice(1),
    body: "Dear " + toName + ",\n\n" + (TEMPLATES[topic] || "") + "\n\nRegards",
  };

  const prompt =
    "Write a short polite email to " +
    toName +
    " about: " +
    topic +
    '. Return only JSON like {"subject":"...","body":"..."}';
  const result = await askAI(prompt);
  if (!result.ok) return fallback;
  try {
    return JSON.parse(result.text);
  } catch (e) {
    return fallback;
  }
}
