import { PREFIXES, SUPPORT } from './categories.js';
import { humanize, joinList, splitWords, stem, truncate, unique } from './util.js';

const VERB_NOUNS = {
  get: 'retrieval', fetch: 'fetching', load: 'loading', create: 'creation', update: 'update', delete: 'deletion',
  remove: 'removal', add: 'addition', validate: 'validation', handle: 'handling', parse: 'parsing', render: 'rendering',
  save: 'saving', send: 'sending', build: 'building', compute: 'computation', calculate: 'calculation', check: 'checking',
  init: 'initialization', verify: 'verification', generate: 'generation', convert: 'conversion', extract: 'extraction',
  sync: 'sync', upload: 'upload', download: 'download', transform: 'transformation', process: 'processing',
  authenticate: 'authentication', authorize: 'authorization', format: 'formatting', filter: 'filtering', sort: 'sorting',
  search: 'search', export: 'export', import: 'import', set: 'setting', register: 'registration', login: 'login',
  predict: 'prediction', train: 'training', detect: 'detection', classify: 'classification',
};

const SKIP_DIRS = new Set(['src', 'lib', 'app', 'apps', 'packages', 'source', 'components', 'pages', 'utils', 'helpers', 'server', 'client', 'web', 'api', 'public', 'static', 'assets', 'domain', 'tests', 'test', '__tests__', 'docs', 'scripts', 'internal', 'cmd', 'pkg']);

export function nameToSubject(name) {
  const words = splitWords(name);
  if (!words.length) return '';
  const noun = VERB_NOUNS[words[0]];
  if (noun && words.length > 1) return `${words.slice(1).join(' ')} ${noun}`;
  if (noun && words.length === 1) return words[0];
  return words.join(' ');
}

function fileSubject(path) {
  let s = stem(path).replace(/\.(test|spec)$/i, '').replace(/^test_/, '').replace(/_test$/, '');
  if (/^(index|main|mod|__init__|app)$/i.test(s)) {
    const parts = path.split('/');
    s = parts.length > 1 ? parts[parts.length - 2] : s;
  }
  return humanize(s);
}

function contextNames(f) {
  const names = [];
  for (const c of f.contexts ?? []) {
    const m = /(?:function\*?|def|func|fn|class|const|let|var|interface|type)?\s*([A-Za-z_$][\w$]*)\s*(?:[(=:<]|$)/.exec(c.replace(/^(export|async|public|private|static|default)\s+/g, ''));
    if (m && !['if', 'for', 'while', 'switch', 'return', 'else', 'try', 'catch'].includes(m[1])) names.push(m[1]);
  }
  return names;
}

function topN(arr, n) {
  const counts = new Map();
  for (const a of arr) counts.set(a, (counts.get(a) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
}

function commonArea(files) {
  const tops = files.map((f) => f.path.split('/').slice(0, -1).filter((d) => !SKIP_DIRS.has(d.toLowerCase())));
  if (!tops.length || tops.some((t) => !t.length)) return '';
  const first = tops[0][0];
  return tops.every((t) => t[0] === first) ? humanize(first) : '';
}

export function subjectFor(files) {
  if (!files.length) return { subject: 'project', count: 0, names: [] };
  const added = files.filter((f) => f.status === 'A');
  const names = [];
  for (const f of files) {
    const syms = f.status === 'A' ? f.symbols : f.newSymbols;
    const ctx = f.status === 'A' ? [] : contextNames(f);
    const pool = syms.length ? syms : ctx;
    for (const n of topN(pool, 2)) names.push(nameToSubject(n));
  }
  let subjects = unique(names.filter(Boolean));
  const fileNames = unique(files.map((f) => fileSubject(f.path)).filter(Boolean));
  if (added.length && added.length === files.length && subjects.length > 2 && fileNames.length <= 2) subjects = fileNames;
  if (!subjects.length) subjects = fileNames;
  if (files.length === 1 && subjects.length > 2) subjects = fileNames;
  if (subjects.length > 2) {
    const area = commonArea(files);
    if (area) return { subject: `${area} module`, count: files.length, names: subjects };
    const dirs = unique(files.map((f) => f.path.split('/').slice(0, -1).find((d) => !SKIP_DIRS.has(d.toLowerCase()))).filter(Boolean).map(humanize).filter(Boolean));
    if (dirs.length && dirs.length <= 2) return { subject: `${joinList(dirs)} modules`, count: files.length, names: subjects };
    if (fileNames.length <= 3) return { subject: joinList(fileNames), count: files.length, names: subjects };
    return { subject: `${files.length} project files`, count: files.length, names: subjects };
  }
  return { subject: joinList(subjects), count: files.length, names: subjects };
}

function tagsOf(files) {
  const t = new Set();
  for (const f of files) for (const tag of f.tags) t.add(tag);
  return t;
}

const BUILDERS = {
  whack({ subject, files }) {
    const allNew = files.every((f) => f.status === 'A' || f.newSymbols.length);
    return `${allNew ? 'add' : 'extend'} ${subject}`;
  },
  unbreak({ subject, tags }) {
    if (tags.has('timeout')) return `resolve ${subject} timeout issue`;
    if (tags.has('null-check')) return `handle missing values in ${subject}`;
    if (tags.has('error-handling')) return `handle errors in ${subject}`;
    if (tags.has('edit')) return `correct ${subject} logic`;
    return `resolve ${subject} issue`;
  },
  polish({ subject, tags, files }) {
    if (tags.has('responsive')) return `make ${subject} responsive`;
    if (tags.has('accessibility')) return `improve ${subject} accessibility`;
    if (tags.has('animation')) return `add ${subject} animations`;
    const css = files.every((f) => /\.(css|scss|sass|less|styl)$/i.test(f.path));
    return css ? `refine ${subject} styling` : `improve ${subject} layout`;
  },
  brainwave({ subject: raw, tags }) {
    const subject = raw.replace(/\b(train(ing)?|inference|pipeline|llm|speech)\b/g, '').replace(/\s+/g, ' ').trim() || 'model';
    if (tags.has('training')) return `implement ${subject} training pipeline`;
    if (tags.has('speech')) return `integrate ${subject} speech pipeline`;
    if (tags.has('llm')) return `integrate ${subject} LLM workflow`;
    if (tags.has('inference')) return `add ${subject} inference pipeline`;
    return `implement ${subject} pipeline`;
  },
  experiment({ subject, files }) {
    return files.every((f) => f.status === 'A') ? `prototype ${subject}` : `experiment with ${subject}`;
  },
  blueprint({ subject, files, tags }) {
    const renamed = files.filter((f) => f.status === 'R');
    if (renamed.length === 1 && files.length === 1) return `move ${fileSubject(renamed[0].oldPath)} to ${renamed[0].path.split('/').slice(0, -1).join('/') || 'root'}`;
    if (renamed.length > 1 && renamed.length === files.length) return `reorganize ${commonArea(files) || 'project'} structure`;
    if (tags.has('moved-code')) return `extract ${subject} into separate modules`;
    if (tags.has('ci')) return `set up ${subject} pipeline`;
    if (tags.has('docker')) return `update ${subject} container setup`;
    if (files.every((f) => f.status === 'D')) return `remove unused ${subject}`;
    if (files.every((f) => /\.(ya?ml|json|toml|config\.\w+)$|Dockerfile|Makefile|\.github/.test(f.path))) return `update ${subject} configuration`;
    return `refactor ${subject} structure`;
  },
  scribble({ files, tags, subject }) {
    if (tags.has('comments-only')) return `document ${subject}`;
    const docs = files.filter((f) => /\.(md|mdx|rst|adoc|txt)$/i.test(f.path));
    if (docs.length === 1) {
      const s = fileSubject(docs[0].path);
      if (/^readme$/.test(s)) return docs[0].status === 'A' ? 'add README' : 'update README';
      if (/(guide|docs?|readme|tutorial|reference)$/.test(s)) return `${docs[0].status === 'A' ? 'add' : 'update'} ${s}`;
      return `${docs[0].status === 'A' ? 'add' : 'update'} ${s} ${/^(install|installation|setup|usage|contributing|getting started)/.test(s) ? 'guide' : 'docs'}`;
    }
    return `update ${subject} documentation`;
  },
  tune({ subject, tags }) {
    if (tags.has('caching')) return `add caching to ${subject}`;
    if (tags.has('debounce')) return `debounce ${subject}`;
    if (tags.has('batching')) return `batch ${subject} operations`;
    if (tags.has('index')) return `add index for ${subject}`;
    if (tags.has('parallel')) return `parallelize ${subject}`;
    if (tags.has('lazy')) return `lazy load ${subject}`;
    if (tags.has('compress')) return `compress ${subject} output`;
    return `optimize ${subject} performance`;
  },
  checkpoint({ subject, files }) {
    return files.some((f) => f.status === 'A') ? `add tests for ${subject}` : `expand ${subject} test coverage`;
  },
};

export function describeFor(category, analysis) {
  let files = analysis.groups[category] ?? [];
  if (!files.length) files = analysis.files.filter((f) => !f.neutral && (f.votes[category] ?? 0) > 0);
  if (!files.length) files = analysis.files.filter((f) => !f.neutral);
  const { subject } = subjectFor(files);
  const tags = tagsOf(files);
  const text = BUILDERS[category]({ subject, files, tags, analysis });
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function composeMessage(prefix, description, max = 72) {
  const room = Math.max(20, max - prefix.length - 2);
  const d = truncate(description.replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, ''), room);
  return `${prefix}: ${d}`;
}

export function splitPlan(analysis) {
  const parts = [];
  for (const r of analysis.ranking) {
    if (r.share < 0.15) continue;
    const files = (analysis.groups[r.category] ?? []).map((f) => f.path);
    if (files.length) parts.push({ category: r.category, files, share: r.share });
  }
  return parts;
}

export function suggest(analysis, config = {}) {
  const max = config.maxHeader ?? 72;
  const onlyNeutral = !analysis.primary && analysis.files.length > 0 && analysis.files.every((f) => f.neutral);
  const prefix = analysis.primary ?? (onlyNeutral ? 'blueprint' : 'whack');
  const description = analysis.primary ? describeFor(prefix, analysis) : onlyNeutral ? 'refresh dependency lockfile' : 'update project files';
  const message = composeMessage(prefix, description, max);

  const alternatives = analysis.ranking
    .filter((r) => r.category !== prefix && r.share >= 0.1)
    .slice(0, 3)
    .map((r) => ({ category: r.category, share: r.share, message: composeMessage(r.category, describeFor(r.category, analysis), max) }));

  const notes = [];
  const plan = analysis.multi ? splitPlan(analysis) : [];
  if (analysis.multi) {
    notes.push(`This commit mixes ${joinList(plan.map((p) => p.category))}. Splitting it will give a cleaner history.`);
  } else if (analysis.promotedFrom) {
    notes.push(`Includes ${analysis.promotedFrom === 'checkpoint' ? 'tests' : 'documentation'} that go with the ${prefix} change.`);
  }
  if (analysis.ambiguous) notes.push('The change is ambiguous; check the type before you commit.');
  if (analysis.branchHint && analysis.branchHint !== prefix) notes.push(`Branch name suggests "${analysis.branchHint}".`);

  let body = '';
  if (config.body || analysis.multi) {
    const lines = [];
    for (const r of analysis.ranking) {
      const files = analysis.groups[r.category] ?? [];
      if (!files.length || r.share < 0.15) continue;
      if (analysis.multi && r.category === prefix) continue;
      lines.push(`- ${r.category}: ${describeFor(r.category, analysis)} (${files.length} file${files.length === 1 ? '' : 's'})`);
    }
    if (lines.length) body = lines.join('\n');
  }

  return {
    prefix,
    description,
    message,
    body,
    confidence: analysis.confidence,
    ambiguous: analysis.ambiguous,
    multi: analysis.multi,
    alternatives,
    notes,
    split: plan,
    source: 'heuristic',
  };
}

export { PREFIXES, SUPPORT };
