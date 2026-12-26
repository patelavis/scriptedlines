import { GoogleGenAI } from "@google/genai";

let cachedClient = null;
let cachedKey = null;

export function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}
