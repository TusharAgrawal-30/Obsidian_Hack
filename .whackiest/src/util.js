import { execFileSync } from 'node:child_process';

export const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
export const unique = (a) => [...new Set(a)];

export function sh(cmd, args, opts = {}) {
  const { allowFail, ...rest } = opts;
  try {
    return execFileSync(cmd, args, {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      ...rest,
    });
  } catch (err) {
    if (allowFail) return '';
    throw err;
  }
}

export function splitWords(s) {
  return String(s)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_\-./\\]+/g, ' ')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

export const humanize = (s) => splitWords(s).join(' ');

export function titleCase(s) {
  return humanize(s).replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

const DANGLING = new Set(['and', 'or', 'to', 'of', 'for', 'in', 'the', 'a', 'with', 'on', 'into', 'from']);

export function truncate(s, n) {
  if (s.length <= n) return s;
  let cut = s.slice(0, n);
  const i = cut.lastIndexOf(' ');
  if (i > n * 0.55) cut = cut.slice(0, i);
  let parts = cut.trimEnd().split(' ');
  while (parts.length > 1 && DANGLING.has(parts[parts.length - 1])) parts.pop();
  return parts.join(' ');
}

export const plural = (n, word, many) => `${n} ${n === 1 ? word : many ?? word + 's'}`;

export function joinList(items, conj = 'and') {
  if (items.length <= 1) return items.join('');
  if (items.length === 2) return `${items[0]} ${conj} ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} ${conj} ${items[items.length - 1]}`;
}

export function softOr(values) {
  return 1 - values.reduce((acc, v) => acc * (1 - clamp(v)), 1);
}

export function stem(path) {
  const base = path.split('/').pop() ?? path;
  const noExt = base.replace(/\.[^.]+$/, '');
  return noExt;
}

export function hash32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}
