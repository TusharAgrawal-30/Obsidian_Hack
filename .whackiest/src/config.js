import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PREFIXES } from './categories.js';

export const DEFAULTS = {
  enforce: 'error',
  autofix: true,
  prompt: true,
  body: false,
  maxHeader: 72,
  llm: 'auto',
  model: 'claude-haiku-5-5',
  prefixes: PREFIXES,
  ignore: [],
  thresholds: { confident: 0.55, margin: 0.12, multi: 0.3 },
  rules: [],
};

export function loadConfig(cwd) {
  const file = join(cwd, '.whackiest.json');
  let user = {};
  if (existsSync(file)) {
    try {
      user = JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
      process.stderr.write(`whackiest: could not parse .whackiest.json (${err.message}); using defaults\n`);
    }
  }
  const cfg = { ...DEFAULTS, ...user, thresholds: { ...DEFAULTS.thresholds, ...(user.thresholds ?? {}) } };
  cfg.prefixes = (cfg.prefixes ?? PREFIXES).filter((p) => PREFIXES.includes(p));
  if (!cfg.prefixes.length) cfg.prefixes = PREFIXES;
  if (process.env.WHACK_ENFORCE) cfg.enforce = process.env.WHACK_ENFORCE;
  if (process.env.WHACK_AUTOFIX) cfg.autofix = process.env.WHACK_AUTOFIX !== '0';
  if (process.env.WHACK_PROMPT) cfg.prompt = process.env.WHACK_PROMPT !== '0';
  if (process.env.WHACK_LLM) cfg.llm = process.env.WHACK_LLM === '0' ? 'off' : 'auto';
  if (process.env.WHACK_MODEL) cfg.model = process.env.WHACK_MODEL;
  return cfg;
}

export function globToRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        re += '.*';
        i++;
        if (glob[i + 1] === '/') i++;
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}
