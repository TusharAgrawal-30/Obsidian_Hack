import { SECTION_ALIASES } from './sections.js';

const BLOCK_RE = /<!-- whack:start:([a-z-]+) -->\n?([\s\S]*?)\n?<!-- whack:end:\1 -->/g;

export const stripGenerated = (text) => text.replace(BLOCK_RE, '');

const wrap = (id, inner) => `<!-- whack:start:${id} -->\n${inner.trim()}\n<!-- whack:end:${id} -->`;
const sectionBlock = (s) => wrap(s.id, `## ${s.title}\n\n${s.body}`);
const headerBlock = (h) => wrap('header', h);

export function render(header, sections) {
  return [headerBlock(header), ...sections.map(sectionBlock)].join('\n\n') + '\n';
}

function headingsOutsideGenerated(text) {
  const clean = stripGenerated(text).replace(/```[\s\S]*?```/g, '');
  return [...clean.matchAll(/^(#{1,4})\s+(.+?)\s*#*\s*$/gm)].map((m) => ({ level: m[1].length, text: m[2].replace(/[`*_]/g, '').trim() }));
}

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

export function headingMatches(heading, key) {
  const h = ` ${norm(heading)} `;
  return (SECTION_ALIASES[key] ?? []).some((a) => h.includes(` ${norm(a)} `) || h.includes(` ${norm(a)}s `));
}

function hasIntro(text) {
  const clean = stripGenerated(text).replace(/```[\s\S]*?```/g, '').replace(/\r/g, '');
  const m = clean.match(/^#\s+.+\n([\s\S]*?)(?=^#{1,4}\s|$(?![\s\S]))/m);
  const body = (m ? m[1] : '').replace(/!\[[^\]]*\]\([^)]*\)|\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)|<[^>]+>/g, '').trim();
  return body.length >= 20;
}

export function mergeReadme(existing, header, sections, { mode = 'merge' } = {}) {
  const fresh = !existing || !existing.trim();
  if (fresh || mode === 'replace') return { content: render(header, sections), preserved: [], added: sections.map((s) => s.title), updated: [] };

  let out = existing.replace(/\r\n/g, '\n');
  const heads = headingsOutsideGenerated(out);
  const preserved = [];
  const added = [];
  const updated = [];
  const present = new Set([...out.matchAll(/<!-- whack:start:([a-z-]+) -->/g)].map((m) => m[1]));

  if (present.has('header')) out = out.replace(/<!-- whack:start:header -->\n?[\s\S]*?\n?<!-- whack:end:header -->/, () => headerBlock(header));
  else if (!heads.some((h) => h.level === 1)) out = headerBlock(header) + '\n\n' + out.trimStart();

  const wanted = new Set(sections.map((s) => s.id));
  for (const id of present) {
    if (id !== 'header' && !wanted.has(id)) out = out.replace(new RegExp(`\\n*<!-- whack:start:${id} -->[\\s\\S]*?<!-- whack:end:${id} -->\\n*`), '\n\n');
  }

  let lastId = null;
  for (const s of sections) {
    if (present.has(s.id)) {
      const re = new RegExp(`<!-- whack:start:${s.id} -->[\\s\\S]*?<!-- whack:end:${s.id} -->`);
      const before = out;
      out = out.replace(re, () => sectionBlock(s));
      if (before !== out) updated.push(s.title);
      lastId = s.id;
      continue;
    }
    if ((s.key ?? s.id) === 'overview' && hasIntro(out)) {
      preserved.push('introduction');
      continue;
    }
    const mine = heads.find((h) => h.level >= 2 && headingMatches(h.text, s.key ?? s.id));
    if (mine) {
      preserved.push(mine.text);
      continue;
    }
    const block = sectionBlock(s);
    if (lastId && new RegExp(`<!-- whack:end:${lastId} -->`).test(out)) {
      out = out.replace(new RegExp(`(<!-- whack:end:${lastId} -->)`), (m) => `${m}\n\n${block}`);
    } else {
      out = out.replace(/\s*$/, '') + `\n\n${block}\n`;
    }
    added.push(s.title);
    lastId = s.id;
  }
  out = out.replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '\n');
  return { content: out, preserved: [...new Set(preserved)], added, updated };
}
