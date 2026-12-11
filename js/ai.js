// ai.js - Ishani. All AI calls go through here.
const DEMO_MODE = false; // true = canned answers, no server needed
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
}
// Returns 3 answers that fit the question, plus "Something else".
async function getAnswerOptions(question) {
  const SAFE = ["Yes", "No", "Later / Not sure"];

  const prompt =
    'A nurse asked a patient: "' +
    question +
    '". ' +
    "Give 3 short, direct answers the patient might pick, 1 to 4 words each. " +
    "If it is a yes/no question, include Yes and No. " +
    "If it asks to choose (like a colour or food), give real choices. " +
    'Return only a JSON array, like ["Red","Blue","Green"].';

  const result = await askAI(prompt);

  if (!result.ok) return SAFE;

  try {
    const list = JSON.parse(result.text).slice(0, 3);

    return [...list, "Something else"];
  } catch (e) {
    return SAFE;
  }
}
// Writes an email from a topic. Falls back to a template if AI is off.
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
// Writes a blog, caption or report. tweak = "", "shorter", "longer" or "more formal".
async function draftContent(type, topic, tweak = "", previous = "") {
  const FALLBACK = {
    blog:
      "Today I want to share a few thoughts about " +
      topic +
      ". It has been on my mind, and I hope this helps others too.",

    caption: "Feeling grateful today. #" + topic.replace(/\s+/g, ""),

    report:
      "Report on " +
      topic +
      ":\n1. Current status: in progress.\n2. Next steps: to be confirmed.\n3. Issues: none so far.",
  };

  let prompt =
    "Write a short " + type + " about " + topic + ". Return only the text.";

  if (tweak && previous) {
    prompt =
      "Rewrite this to be " + tweak + ". Return only the text.\n\n" + previous;
  }

  const result = await askAI(prompt);

  if (result.ok) return result.text;

  if (previous && tweak === "shorter") return previous.split(". ")[0] + ".";

  if (previous && tweak === "longer")
    return previous + " I will share more updates soon. Thank you for reading.";

  if (previous && tweak === "more formal")
    return "Dear reader,\n\n" + previous + "\n\nKind regards.";

  return previous || FALLBACK[type] || "";
}
