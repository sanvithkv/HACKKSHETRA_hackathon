// OWNER: Ishani | Serverless function that holds the Gemini key
// netlify/functions/ask-ai.js - Ishani
// Runs on Netlify's server, NOT in the browser. The key stays secret here.
const MAX_PROMPT = 2000; // reject very long prompts (protects our free quota)
const DEFAULT_SYSTEM =
  "You assist a patient who can only select options with their eyes. " +
  "Keep every option under 6 words. Never give medical advice or diagnoses. " +
  "Return only JSON when asked.";
exports.handler = async (event) => {
  // 1. Only accept POST requests

  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Use POST" }) };
  }

  // 2. Read the prompt sent by ai.js

  let prompt, system;

  try {
    const data = JSON.parse(event.body || "{}");

    prompt = data.prompt;

    system = data.system || DEFAULT_SYSTEM;
  } catch (e) {
    return { statusCode: 400, body: JSON.stringify({ error: "Bad JSON" }) };
  }

  if (!prompt || prompt.length > MAX_PROMPT) {
    return {
      statusCode: 400,
      body: JSON.stringify({ error: "Prompt missing or too long" }),
    };
  }

  // 3. Read the secret key and model name from environment variables

  const key = process.env.GEMINI_API_KEY;

  const model = process.env.GEMINI_MODEL;

  if (!key || !model) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: "Key or model not set" }),
    };
  }

  // 4. Call Gemini

  try {
    const url =
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      model +
      ":generateContent";

    const res = await fetch(url, {
      method: "POST",

      headers: { "Content-Type": "application/json", "x-goog-api-key": key },

      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },

        contents: [{ parts: [{ text: prompt }] }],
      }),
    });

    const data = await res.json();

    if (!res.ok) {
      console.log("Gemini error:", JSON.stringify(data));

      return {
        statusCode: 502,
        body: JSON.stringify({ error: "Gemini failed" }),
      };
    }

    // 5. Pull out the text and send it back to ai.js

    let text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";

    text = text.replace(/```json|```/g, "").trim(); // remove code fences if any

    return { statusCode: 200, body: JSON.stringify({ text }) };
  } catch (err) {
    console.log("Server error:", err);

    return { statusCode: 500, body: JSON.stringify({ error: "Server error" }) };
  }
};
