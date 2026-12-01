import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { scanProject } from './scan.js';
import { classifyProject, TYPE_LABELS } from './type.js';
import { buildSections, buildHeader } from './sections.js';
import { mergeReadme, stripGenerated } from './merge.js';
import { askClaude, llmAvailable, parseJsonLoose } from '../llm.js';
import { loadConfig } from '../config.js';

const SYSTEM = `You write the opening of a README. You receive verified facts about a repository. Use only those facts.
Reply with ONLY compact JSON: {"tagline": "<one sentence, at most 120 characters>", "overview": "<two to four sentences, at most 90 words, plain English>", "features": ["<4 to 7 short bullets, each grounded in the facts>"]}.
Never invent features, metrics, users, or integrations that are not in the facts.`;

function factSheet(p, cls, problem) {
  return [
    `Name: ${p.displayName}`,
    `Project type: ${TYPE_LABELS[cls.type]}`,
    p.description && `Declared description: ${p.description}`,
    problem && `Problem statement from the team:\n${problem.slice(0, 1500)}`,
    p.languages.length && `Languages: ${p.languages.slice(0, 4).map((l) => l.name).join(', ')}`,
    p.techs.length && `Technologies: ${p.techs.map((t) => t.name).join(', ')}`,
    p.routes.length && `HTTP endpoints: ${p.routes.slice(0, 12).map(([m, r]) => `${m} ${r}`).join('; ')}`,
    p.securityControls.length && `Security controls: ${p.securityControls.join('; ')}`,
    p.topDirs.length && `Top-level folders: ${p.topDirs.join(', ')}`,
    p.identifiers.length && `Notable identifiers: ${p.identifiers.slice(0, 40).join(', ')}`,
    p.testFiles.length && `Test files: ${p.testFiles.length}`,
  ].filter(Boolean).join('\n');
}

async function refine(p, cls, problem, cfg) {
  if (!llmAvailable(cfg)) return {};
  try {
    const text = await askClaude({ system: SYSTEM, user: factSheet(p, cls, problem), model: cfg.model, maxTokens: 500, timeoutMs: 15000 });
    const j = parseJsonLoose(text);
    if (!j) return {};
    const out = {};
    if (typeof j.tagline === 'string' && j.tagline.length <= 160) out.tagline = j.tagline.trim();
    if (typeof j.overview === 'string' && j.overview.length <= 700) out.overview = j.overview.trim();
    if (Array.isArray(j.features)) out.features = j.features.filter((x) => typeof x === 'string' && x.length < 160).slice(0, 8);
    return out;
  } catch {
    return {};
  }
}

function findReadme(dir, out) {
  const exact = join(dir, out);
  if (existsSync(exact)) return out;
  try {
    const hit = readdirSync(dir).find((f) => f.toLowerCase() === out.toLowerCase());
    if (hit) return hit;
  } catch {}
  return out;
}

export async function generateReadme(dir, { problem = '', out = 'README.md', mode = 'merge', typeOverride = '', llm = true } = {}) {
  const outFile = findReadme(dir, out);
  const p = scanProject(dir);
  const hand = stripGenerated(p.readmeText);
  p.readmeText = hand;
  if (!p.description) p.description = '';
  const cls = classifyProject(p, problem, typeOverride);
  const cfg = loadConfig(dir);
  const extra = llm ? await refine(p, cls, problem, cfg) : {};
  const header = buildHeader(p, cls, extra);
  const skip = new Set(cfg.readmeSkip ?? []);
  const sections = buildSections(p, cls, { problem, extra }).filter((s) => !skip.has(s.id));
  const target = join(dir, outFile);
  const existing = existsSync(target) ? readFileSync(target, 'utf8') : '';
  const merged = mergeReadme(existing, header, sections, { mode });
  const changed = merged.content !== existing.replace(/\r\n/g, '\n');
  const summary = {
    name: p.displayName,
    type: cls.type,
    typeLabel: TYPE_LABELS[cls.type],
    confidence: cls.confidence,
    secondary: cls.secondary,
    reasons: cls.reasons,
    sections: sections.map((s) => s.title),
    preserved: merged.preserved,
    added: merged.added,
    updated: merged.updated,
    techs: p.techs.map((t) => t.name),
    llm: Boolean(extra.overview || extra.tagline),
  };
  const stepSummary = [
    `### README generator`,
    `- Project: **${summary.name}** (${summary.typeLabel}, ${Math.round(cls.confidence * 100)}% confidence)`,
    `- Sections: ${summary.sections.join(', ')}`,
    summary.preserved.length ? `- Kept your sections: ${summary.preserved.join(', ')}` : '',
    `- Result: ${changed ? 'README updated' : 'README already up to date'}`,
    '',
  ].filter((l) => l !== '').join('\n') + '\n';
  return { content: merged.content, changed, outFile, summary, stepSummary };
}
