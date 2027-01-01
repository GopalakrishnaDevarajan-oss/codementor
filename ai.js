// Gemini API with the user's own key. Answers come back as JSON in a fixed shape.
const API = "https://generativelanguage.googleapis.com/v1beta/models/";
export const MODELS = { "gemini-3.8-flash": "Most accurate", "gemini-3.5-flash-lite": "Faster" };
const S = { type: "STRING" }, LIST = { type: "ARRAY", items: S };
const shape = (...keys) => ({ type: "OBJECT", required: keys, propertyOrdering: keys,
  properties: Object.fromEntries(keys.map(k => [k, ["explanation", "steps"].includes(k) ? LIST : S])) });
export const ANSWER = shape("title", "code", "sampleData", "tests", "explanation", "steps");
export const PRACTICE = shape("title", "problem", "starter", "solution", "tests", "hint");

const ERRORS = {
  400: "Google rejected the request. Check your API key in Settings.",
  401: "Your API key was not accepted. Check it in Settings.",
  403: "Your API key may not use this model. Check it in Settings.",
  404: "This model is unavailable. Choose the other one in Settings.",
  429: "You have reached the free limit. Wait a while and try again.",
};

export function parseJson(text) {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  return JSON.parse(text.slice(start, end + 1));
}

export async function askAI({ key, model, system, messages, schema, signal }) {
  let res;
  const call = m => fetch(`${API}${m}:generateContent`, {
    method: "POST", signal,
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map(x => ({ role: x.role, parts: [{ text: x.text }] })),
      generationConfig: { maxOutputTokens: 16384, responseMimeType: "application/json", responseSchema: schema },
    }),
  });
  res = await call(model);
  // If the stronger model is at its limit or busy, try the lighter one once.
  const backup = Object.keys(MODELS)[1];
  if ([429, 500, 503].includes(res.status) && model !== backup) res = await call(backup);
  if (!res.ok) throw new Error(ERRORS[res.status] || `Google returned error ${res.status}. Try again shortly.`);
  const parts = (await res.json()).candidates?.[0]?.content?.parts || [];
  const text = parts.filter(p => !p.thought).map(p => p.text || "").join("");
  try { return parseJson(text); } catch { throw new Error("The answer was incomplete. Try again or ask something smaller."); }
}
