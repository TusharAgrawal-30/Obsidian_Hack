import { CATEGORIES } from './categories.js';

const useColor = () => !process.env.NO_COLOR && (process.stderr.isTTY || process.env.FORCE_COLOR);
const c = (code) => (s) => (useColor() ? `\x1b[${code}m${s}\x1b[0m` : s);
export const bold = c('1');
export const dim = c('2');
export const green = c('32');
export const yellow = c('33');
export const red = c('31');
export const cyan = c('36');
export const magenta = c('35');

export function bar(share, width = 20) {
  const filled = Math.round(share * width);
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

export function pct(n) {
  return `${Math.round(n * 100)}%`;
}

export function renderReport(analysis, suggestion) {
  const lines = [];
  const t = analysis.totals;
  lines.push(bold(cyan('wHACKiest ▸ reading your staged changes')) + dim(`  ${t.files} file${t.files === 1 ? '' : 's'}, +${t.added} −${t.removed}`));
  for (const r of analysis.ranking.slice(0, 4)) {
    const mark = r.category === suggestion.prefix ? green('▶') : ' ';
    lines.push(` ${mark} ${r.category.padEnd(11)} ${bar(r.share)} ${pct(r.share).padStart(4)}  ${dim(CATEGORIES[r.category])}`);
  }
  const conf = suggestion.confidence;
  const confText = conf >= 0.7 ? green(pct(conf)) : conf >= 0.5 ? yellow(pct(conf)) : red(pct(conf));
  lines.push(`   suggested  ${bold(suggestion.message)}  ${dim('(')}${confText}${dim(' sure' + (suggestion.source === 'claude' ? ', refined by Claude' : '') + ')')}`);
  for (const n of suggestion.notes) lines.push(`   ${yellow('•')} ${n}`);
  if (suggestion.multi && suggestion.split.length) {
    lines.push(dim('   to split by type:'));
    for (const part of suggestion.split) {
      lines.push(dim(`     ${part.category.padEnd(11)} ${part.files.slice(0, 3).join(', ')}${part.files.length > 3 ? ` +${part.files.length - 3} more` : ''}`));
    }
    lines.push(dim('     git reset -q && git add <files of one type> && git commit   # repeat per type'));
  }
  return lines.join('\n') + '\n';
}

export function renderComment(analysis, suggestion) {
  const lines = ['', '# ── wHACKiest ─────────────────────────────────────────────', '# Edit the first line if you disagree, then save to commit.'];
  lines.push(`# Detected: ${analysis.ranking.slice(0, 3).map((r) => `${r.category} ${pct(r.share)}`).join(', ')} (confidence ${pct(suggestion.confidence)})`);
  for (const n of suggestion.notes) lines.push(`# Note: ${n}`);
  if (suggestion.alternatives.length) {
    lines.push('# Other options:');
    for (const a of suggestion.alternatives) lines.push(`#   ${a.message}`);
  }
  lines.push('# Types: ' + Object.keys(CATEGORIES).join(', '));
  return lines.join('\n') + '\n';
}
