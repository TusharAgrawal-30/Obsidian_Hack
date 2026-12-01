export const CATEGORIES = {
  whack: 'New features',
  unbreak: 'Bug fixes',
  polish: 'UI/UX improvements',
  brainwave: 'AI/ML implementations',
  experiment: 'Experiments and prototypes',
  blueprint: 'Architecture and refactoring',
  scribble: 'Documentation',
  tune: 'Performance improvements',
  checkpoint: 'Testing and validation',
};

export const PREFIXES = Object.keys(CATEGORIES);

export const SUPPORT = new Set(['scribble', 'checkpoint']);

export const TIE_ORDER = ['brainwave', 'whack', 'unbreak', 'polish', 'tune', 'blueprint', 'experiment', 'checkpoint', 'scribble'];

export const BRANCH_HINTS = [
  [/^(feat|feature|add|new)([/_-]|$)/i, 'whack'],
  [/^(fix|bug|bugfix|hotfix|patch|issue)([/_-]|$)/i, 'unbreak'],
  [/^(ui|ux|style|design|polish|css)([/_-]|$)/i, 'polish'],
  [/^(ai|ml|model|llm|nlp|ml-)([/_-]|$)/i, 'brainwave'],
  [/^(exp|experiment|proto|prototype|poc|spike|wip)([/_-]|$)/i, 'experiment'],
  [/^(refactor|arch|chore|restructure|infra|ci)([/_-]|$)/i, 'blueprint'],
  [/^(docs?|readme|documentation)([/_-]|$)/i, 'scribble'],
  [/^(perf|performance|optimi[sz]e|speed)([/_-]|$)/i, 'tune'],
  [/^(test|tests|qa|coverage)([/_-]|$)/i, 'checkpoint'],
];

export function prefixPattern(prefixes = PREFIXES) {
  return new RegExp(`^(${prefixes.join('|')}): \\S`);
}

export const PASSTHROUGH = /^(Merge |Revert |fixup! |squash! |amend! |Initial commit)/;
