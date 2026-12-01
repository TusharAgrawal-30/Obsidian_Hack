// Google Gemini (free tier) through its REST API: one photo plus text in, JSON that fits a schema out.
// Set GEMINI_API_KEY (a free key from aistudio.google.com). GEMINI_MODEL picks the model.
const TIMEOUT_MS = 20_000;

export const MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
export const aiConfigured = () => Boolean(process.env.GEMINI_API_KEY?.trim());

// Gemini's response schema: an OpenAPI subset (upper-case types, string enums).
export type GeminiSchema =
  | { type: 'STRING'; enum?: string[] }
  | { type: 'NUMBER' }
  | { type: 'OBJECT'; properties: Record<string, GeminiSchema>; required: string[]; propertyOrdering?: string[] };

type Reply = {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
};

// Null means no key, no answer in time, a block, or a cut-off answer. Callers then fall back.
export async function askJson(label: string, system: string, photo: Buffer | null, text: string, schema: GeminiSchema): Promise<unknown | null> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  const parts: object[] = [];
  if (photo) parts.push({ inline_data: { mime_type: 'image/jpeg', data: photo.toString('base64') } });
  parts.push({ text });
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        system_instruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.2, maxOutputTokens: 1024 },
      }),
    });
    if (!res.ok) {
      // The body can echo the request; log only the status and Google's short reason.
      const err = (await res.json().catch(() => null)) as { error?: { status?: string } } | null;
      console.error(`${label} failed: ${res.status} ${err?.error?.status ?? ''}`);
      return null;
    }
    const reply = (await res.json()) as Reply;
    const c = reply.candidates?.[0];
    if (!c || c.finishReason !== 'STOP') {
      console.error(`${label} stopped: ${reply.promptFeedback?.blockReason ?? c?.finishReason ?? 'no answer'}`);
      return null;
    }
    const out = c.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    return JSON.parse(out);
  } catch (err) {
    console.error(`${label} failed:`, err instanceof Error ? err.message : err);
    return null;
  }
}
