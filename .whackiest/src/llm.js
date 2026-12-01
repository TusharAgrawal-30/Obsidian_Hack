import { CATEGORIES } from './categories.js';

const API_VERSION = '2023-06-01';

export function llmAvailable(cfg = {}) {
  return cfg.llm !== 'off' && Boolean(process.env.ANTHROPIC_API_KEY);
}

export async function askClaude({ system, user, model, maxTokens = 700, timeoutMs = 12000 }) {
  const url = process.env.WHACK_API_URL || 'https://api.anthropic.com/v1/messages';
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY ?? '',
      'anthropic-version': API_VERSION,
    },
    body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Anthropic API returned ${res.status}`);
  const data = await res.json();
  return (data.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');
}

export function parseJsonLoose(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

const COMMIT_SYSTEM = `You classify git commits for the wHACKiest commit convention.
Allowed prefixes:
${Object.entries(CATEGORIES).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
Reply with ONLY compact JSON: {"prefix": "<one prefix>", "description": "<text>", "confidence": <0..1>}.
The description must be lowercase, imperative, at most 55 characters, with no trailing period, and must describe what the diff actually changes. Never invent behaviour that the diff does not show.`;

export async function suggestWithClaude({ diffText, analysis, heuristic, cfg }) {
  const files = analysis.files.map((f) => `${f.status} ${f.path} (+${f.added.length}/-${f.removed.length})`).join('\n');
  const user = `Heuristic guess: ${heuristic.message} (confidence ${Math.round(heuristic.confidence * 100)}%)\n\nFiles:\n${files}\n\nDiff (truncated):\n${diffText.slice(0, 12000)}`;
  const text = await askClaude({ system: COMMIT_SYSTEM, user, model: cfg.model, maxTokens: 200 });
  const json = parseJsonLoose(text);
  if (!json || typeof json.prefix !== 'string' || typeof json.description !== 'string') return null;
  const prefix = json.prefix.trim().toLowerCase();
  if (!cfg.prefixes.includes(prefix)) return null;
  const description = json.description.trim().replace(/[.\s]+$/, '').replace(/^./, (c) => c.toLowerCase());
  if (!description || description.length > 120) return null;
  const confidence = Number.isFinite(json.confidence) ? Math.min(1, Math.max(0, json.confidence)) : 0.7;
  return { prefix, description, confidence };
}
