import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { CATEGORIES, PASSTHROUGH, prefixPattern } from './categories.js';
import { loadConfig } from './config.js';
import { analyze } from './classify.js';
import { commitDiffText, currentBranch, gitDir, gitEditor, parseDiff, stagedDiffText } from './git.js';
import { composeMessage, describeFor, suggest } from './message.js';
import { llmAvailable, suggestWithClaude } from './llm.js';
import { renderComment, renderReport, bold, dim, green, red, yellow } from './report.js';
import { ask, closeTty, hasTty, say } from './tty.js';
import { hash32 } from './util.js';

const LEGACY = { feat: 'whack', feature: 'whack', fix: 'unbreak', bugfix: 'unbreak', hotfix: 'unbreak', style: 'polish', ui: 'polish', refactor: 'blueprint', chore: 'blueprint', build: 'blueprint', ci: 'blueprint', docs: 'scribble', doc: 'scribble', perf: 'tune', test: 'checkpoint', tests: 'checkpoint', wip: 'experiment', exp: 'experiment' };

export function firstLine(text) {
  for (const line of text.split('\n')) {
    if (line.startsWith('#')) continue;
    if (line.trim()) return line.trimEnd();
  }
  return '';
}

export function validateHeader(header, cfg) {
  const problems = [];
  const warnings = [];
  if (PASSTHROUGH.test(header)) return { ok: true, problems, warnings, passthrough: true };
  const re = prefixPattern(cfg.prefixes);
  if (!re.test(header)) {
    const m = /^([A-Za-z]+)(\([^)]*\))?!?:\s*(.*)$/.exec(header);
    if (m && LEGACY[m[1].toLowerCase()]) problems.push(`"${m[1]}:" is a Conventional Commits type; the wHACKiest equivalent is "${LEGACY[m[1].toLowerCase()]}:".`);
    else if (m && !cfg.prefixes.includes(m[1])) problems.push(`"${m[1]}" is not a wHACKiest type.`);
    else problems.push('The message must look like "<type>: <description>".');
    problems.push(`Types: ${cfg.prefixes.join(', ')}`);
    return { ok: false, problems, warnings };
  }
  const desc = header.slice(header.indexOf(': ') + 2);
  if (header.length > cfg.maxHeader) warnings.push(`The first line is ${header.length} characters; ${cfg.maxHeader} or fewer reads better.`);
  if (/\.$/.test(desc)) warnings.push('Drop the trailing period.');
  if (/^[A-Z][a-z]/.test(desc)) warnings.push('Start the description in lowercase.');
  return { ok: true, problems, warnings };
}

export function convertLegacy(header, cfg) {
  const m = /^([A-Za-z]+)(\([^)]*\))?!?:\s*(.+)$/.exec(header);
  if (m && LEGACY[m[1].toLowerCase()] && cfg.prefixes.includes(LEGACY[m[1].toLowerCase()])) {
    return composeMessage(LEGACY[m[1].toLowerCase()], lowerFirst(m[3]), cfg.maxHeader);
  }
  return null;
}

function lowerFirst(s) {
  return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

export function prefixUserText(prefix, text, cfg) {
  return composeMessage(prefix, lowerFirst(text.trim()), Math.max(cfg.maxHeader, text.length + prefix.length + 2));
}

function cacheFile(cwd) {
  return join(gitDir(cwd), 'whackiest', 'suggestion.json');
}

function readCache(cwd) {
  try {
    return JSON.parse(readFileSync(cacheFile(cwd), 'utf8'));
  } catch {
    return null;
  }
}

function writeCache(cwd, data) {
  try {
    mkdirSync(join(gitDir(cwd), 'whackiest'), { recursive: true });
    writeFileSync(cacheFile(cwd), JSON.stringify(data));
  } catch {
    /* cache is best effort */
  }
}

export async function gather(cwd, cfg, { commit } = {}) {
  const diffText = commit ? commitDiffText(commit, cwd) : stagedDiffText(cwd);
  const branch = commit ? '' : currentBranch(cwd);
  const analysis = analyze(parseDiff(diffText), { branch, config: cfg });
  let suggestion = suggest(analysis, cfg);
  if (diffText.trim() && llmAvailable(cfg)) {
    const key = hash32(diffText + '|' + branch + '|' + cfg.model);
    let llm = null;
    const cached = commit ? null : readCache(cwd);
    if (cached && cached.key === key) llm = cached.llm;
    else {
      try {
        llm = await suggestWithClaude({ diffText, analysis, heuristic: suggestion, cfg });
      } catch (err) {
        process.stderr.write(dim(`wHACKiest: Claude refinement skipped (${err.message})\n`));
      }
      if (!commit) writeCache(cwd, { key, llm });
    }
    if (llm) suggestion = mergeLlm(suggestion, llm, analysis, cfg);
  }
  return { diffText, analysis, suggestion };
}

function mergeLlm(h, llm, analysis, cfg) {
  const llmMsg = composeMessage(llm.prefix, llm.description, cfg.maxHeader);
  if (llm.prefix === h.prefix) return { ...h, message: llmMsg, description: llm.description, source: 'claude', confidence: Math.max(h.confidence, llm.confidence * 0.9) };
  if (h.ambiguous || (llm.confidence >= 0.8 && h.confidence < 0.7)) {
    const alts = [{ category: h.prefix, share: h.confidence, message: h.message }, ...h.alternatives].slice(0, 3);
    return { ...h, prefix: llm.prefix, description: llm.description, message: llmMsg, confidence: llm.confidence, ambiguous: llm.confidence < 0.55, alternatives: alts, source: 'claude' };
  }
  return { ...h, alternatives: [{ category: llm.prefix, share: llm.confidence, message: llmMsg }, ...h.alternatives].slice(0, 3), notes: [...h.notes, `Claude read it as "${llm.prefix}" instead.`] };
}

export async function preCommit(cwd) {
  const cfg = loadConfig(cwd);
  const { diffText, analysis, suggestion } = await gather(cwd, cfg);
  if (!diffText.trim() || !analysis.files.length) return 0;
  process.stderr.write(renderReport(analysis, suggestion));
  return 0;
}

function pickType(analysis, cfg) {
  say('\n');
  cfg.prefixes.forEach((p, i) => say(`   ${i + 1}  ${p.padEnd(11)} ${dim(CATEGORIES[p])}\n`));
  const n = parseInt(ask('   type number > ') ?? '', 10);
  const p = cfg.prefixes[n - 1];
  return p ? { prefix: p, description: describeFor(p, analysis) } : null;
}

function editInEditor(cwd, file) {
  const editor = gitEditor(cwd);
  const tty = hasTty() ? 'inherit' : 'ignore';
  const r = spawnSync(`${editor} "${file}"`, { shell: true, stdio: [tty, tty, tty] });
  return r.status === 0;
}

function interactiveReview({ cwd, cfg, analysis, suggestion, userHeader, file }) {
  say('\n' + bold('wHACKiest') + dim(' ▸ ') + `"${userHeader}" does not follow ${bold('<type>: <description>')}\n`);
  say(`   suggestion  ${bold(green(suggestion.message))}  ${dim(`(${Math.round(suggestion.confidence * 100)}% sure)`)}\n`);
  for (const n of suggestion.notes) say(`   ${yellow('•')} ${n}\n`);
  if (suggestion.ambiguous) {
    for (const a of suggestion.alternatives) say(dim(`   or          ${a.message}\n`));
  }
  const prefixed = prefixUserText(suggestion.prefix, userHeader, cfg);
  say(dim(`   [Enter] use suggestion   [p] keep my words → ${prefixed}\n   [e] edit in editor        [t] pick another type   [k] keep as typed\n`));
  for (;;) {
    const answer = (ask('   > ') ?? '').toLowerCase();
    if (answer === '' || answer === 'y') return { message: suggestion.message, body: suggestion.body };
    if (answer === 'p') return { message: prefixed, body: suggestion.body };
    if (answer === 'k') return null;
    if (answer === 't') {
      const picked = pickType(analysis, cfg);
      if (picked) return { message: composeMessage(picked.prefix, picked.description, cfg.maxHeader), body: '' };
      continue;
    }
    if (answer === 'e') {
      writeFileSync(file, suggestion.message + '\n' + (suggestion.body ? `\n${suggestion.body}\n` : ''));
      editInEditor(cwd, file);
      return { done: true };
    }
    say(dim('   (press Enter, p, e, t or k)\n'));
  }
}

export async function prepareCommitMsg(cwd, args) {
  const [file, argSource] = args;
  const source = argSource ?? process.env.PRE_COMMIT_COMMIT_MSG_SOURCE ?? '';
  if (!file || ['merge', 'squash', 'commit'].includes(source)) return 0;
  const cfg = loadConfig(cwd);
  const original = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const userHeader = firstLine(original);

  if (userHeader && PASSTHROUGH.test(userHeader)) return 0;
  const { analysis, suggestion } = await gather(cwd, cfg);
  if (!analysis.files.length) return 0;

  if (userHeader) {
    const legacy = convertLegacy(userHeader, cfg);
    const verdict = validateHeader(userHeader, cfg);
    if (verdict.ok) {
      if (analysis.primary && !analysis.ambiguous && analysis.confidence >= 0.75) {
        const used = userHeader.slice(0, userHeader.indexOf(':'));
        if (used !== suggestion.prefix) process.stderr.write(yellow(`wHACKiest: heads up, these changes read as "${suggestion.prefix}" (${Math.round(suggestion.confidence * 100)}%) but you used "${used}".\n`));
      }
      return 0;
    }
    if (legacy) {
      writeFileSync(file, original.replace(userHeader, legacy));
      process.stderr.write(green(`wHACKiest: converted to ${legacy}\n`));
      return 0;
    }
    if (cfg.prompt && hasTty()) {
      const choice = interactiveReview({ cwd, cfg, analysis, suggestion, userHeader, file });
      closeTty();
      if (choice?.done) return 0;
      if (choice) {
        const rest = original.split('\n').slice(original.split('\n').indexOf(userHeader) + 1).join('\n');
        const body = choice.body ? `\n${choice.body}\n` : '';
        writeFileSync(file, `${choice.message}\n${body}${rest.startsWith('\n') || !rest ? rest : '\n' + rest}`);
      }
      return 0;
    }
    if (cfg.autofix) {
      const fixed = prefixUserText(suggestion.prefix, userHeader, cfg);
      writeFileSync(file, original.replace(userHeader, fixed));
      process.stderr.write(green(`wHACKiest: added the type automatically → ${fixed}\n`));
    }
    return 0;
  }

  const body = suggestion.body ? `\n${suggestion.body}\n` : '';
  writeFileSync(file, `${suggestion.message}\n${body}${original.startsWith('\n') ? '' : '\n'}${original}${renderComment(analysis, suggestion)}`);
  return 0;
}

export async function commitMsg(cwd, args) {
  const file = args[0];
  if (!file || !existsSync(file)) return 0;
  const cfg = loadConfig(cwd);
  if (cfg.enforce === 'off') return 0;
  const text = readFileSync(file, 'utf8');
  const header = firstLine(text);
  if (!header) return 0;
  const verdict = validateHeader(header, cfg);
  for (const w of verdict.warnings) process.stderr.write(yellow(`wHACKiest: ${w}\n`));
  if (verdict.ok) return 0;

  let suggestionMsg = null;
  try {
    const { analysis, suggestion } = await gather(cwd, cfg);
    if (analysis.files.length) suggestionMsg = suggestion;
    if (suggestionMsg && cfg.autofix && !hasTty()) {
      const fixed = convertLegacy(header, cfg) ?? prefixUserText(suggestionMsg.prefix, header, cfg);
      writeFileSync(file, text.replace(header, fixed));
      process.stderr.write(green(`wHACKiest: added the type automatically → ${fixed}\n`));
      return 0;
    }
  } catch {
    /* validation message below still helps */
  }
  closeTty();
  const lines = [red(bold('wHACKiest ▸ commit message rejected')), `  ${dim('got:')} ${header}`];
  for (const p of verdict.problems) lines.push(`  ${p}`);
  if (suggestionMsg) lines.push(`  ${dim('try:')} ${green(suggestionMsg.message)}`);
  lines.push(dim('  Your message is saved in .git/COMMIT_EDITMSG. Use --no-verify to skip the check once.'));
  process.stderr.write(lines.join('\n') + '\n');
  return cfg.enforce === 'warn' ? 0 : 1;
}

export async function runHook(name, args, cwd = process.cwd()) {
  try {
    if (name === 'pre-commit') return await preCommit(cwd);
    if (name === 'prepare-commit-msg') return await prepareCommitMsg(cwd, args);
    if (name === 'commit-msg') return await commitMsg(cwd, args);
    process.stderr.write(`wHACKiest: unknown hook "${name}"\n`);
    return 0;
  } catch (err) {
    process.stderr.write(yellow(`wHACKiest: hook skipped because of an internal error (${err.message})\n`));
    return 0;
  } finally {
    closeTty();
  }
}
