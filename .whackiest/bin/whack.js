#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CATEGORIES } from '../src/categories.js';
import { loadConfig } from '../src/config.js';
import { gather, runHook, validateHeader } from '../src/hooks.js';
import { install, readmeWorkflow, uninstall } from '../src/install.js';
import { isGitRepo, repoRoot } from '../src/git.js';
import { renderReport, bold, dim, green, red } from '../src/report.js';

const HELP = `${bold('whack')} — wHACKiest commit classifier and README generator

  whack install [--shared] [--force] [--workflow]   install the git hooks in this repo
  whack uninstall                                   remove them
  whack suggest [--commit <sha>] [--json]           preview the type and message for staged changes
  whack check "<message>"                           validate a message against the convention
  whack types                                       list the nine commit types
  whack readme [options]                            generate or update README.md
      --dir <path>  --out <file>  --problem "<text>"  --problem-file <file>
      --mode merge|replace  --type <project type>  --dry-run  --no-llm  --json  --ci
  whack workflow [--vendored]                       print a GitHub workflow for the README generator
`;

function flags(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--') && ['commit', 'dir', 'out', 'problem', 'problem-file', 'mode', 'type'].includes(key)) {
        opts[key] = next;
        i++;
      } else opts[key] = true;
    } else opts._.push(a);
  }
  return opts;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const opts = flags(rest);
  const cwd = process.cwd();

  switch (cmd) {
    case 'hook':
      process.exitCode = await runHook(rest[0], rest.slice(1), cwd);
      return;
    case 'install': {
      if (!isGitRepo(cwd)) throw new Error('run this inside a git repository');
      for (const line of install(cwd, { shared: !!opts.shared, force: !!opts.force, workflow: !!opts.workflow })) console.log(green('✓ ') + line);
      console.log(dim('\nTry it: edit a file, run `git add -A && git commit`.'));
      return;
    }
    case 'uninstall': {
      for (const line of uninstall(cwd)) console.log(green('✓ ') + line);
      return;
    }
    case 'suggest': {
      if (!isGitRepo(cwd)) throw new Error('run this inside a git repository');
      const cfg = loadConfig(repoRoot(cwd));
      const { analysis, suggestion } = await gather(repoRoot(cwd), cfg, { commit: typeof opts.commit === 'string' ? opts.commit : undefined });
      if (!analysis.files.length) {
        console.log(opts.json ? '{}' : 'Nothing staged. Stage some changes first (git add), or use --commit <sha>.');
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify({ ...suggestion, ranking: analysis.ranking, files: analysis.files.map((f) => ({ path: f.path, status: f.status, group: f.group })) }, null, 2));
        return;
      }
      process.stdout.write(renderReport(analysis, suggestion));
      return;
    }
    case 'check': {
      const msg = opts._.join(' ');
      const verdict = validateHeader(msg, loadConfig(cwd));
      if (verdict.ok) console.log(green('✓ valid'), ...verdict.warnings.map((w) => dim(`(${w})`)));
      else {
        console.log(red('✗ invalid'));
        for (const p of verdict.problems) console.log('  ' + p);
        process.exitCode = 1;
      }
      return;
    }
    case 'types':
      for (const [k, v] of Object.entries(CATEGORIES)) console.log(`${k.padEnd(12)} ${v}`);
      return;
    case 'workflow':
      process.stdout.write(readmeWorkflow(opts.vendored ? 'vendored' : 'action'));
      return;
    case 'readme': {
      const { generateReadme } = await import('../src/readme/generate.js');
      const dir = resolve(typeof opts.dir === 'string' ? opts.dir : cwd);
      let problem = typeof opts.problem === 'string' ? opts.problem : process.env.WHACK_PROBLEM_STATEMENT || '';
      const pf = typeof opts['problem-file'] === 'string' ? opts['problem-file'] : process.env.WHACK_PROBLEM_FILE;
      if (!problem && pf && existsSync(resolve(dir, pf))) problem = readFileSync(resolve(dir, pf), 'utf8');
      const result = await generateReadme(dir, {
        problem,
        out: typeof opts.out === 'string' ? opts.out : 'README.md',
        mode: opts.mode === 'replace' ? 'replace' : 'merge',
        typeOverride: typeof opts.type === 'string' ? opts.type : process.env.WHACK_PROJECT_TYPE || '',
        llm: !opts['no-llm'],
      });
      if (opts.json) {
        console.log(JSON.stringify(result.summary, null, 2));
        return;
      }
      const target = join(dir, result.outFile);
      if (opts['dry-run']) process.stdout.write(result.content);
      else if (result.changed) writeFileSync(target, result.content);
      console.error(`${green('✓')} ${bold(result.summary.name)} detected as ${bold(result.summary.type)} (${Math.round(result.summary.confidence * 100)}%); sections: ${result.summary.sections.join(', ')}`);
      if (result.summary.preserved.length) console.error(dim(`  kept your existing sections: ${result.summary.preserved.join(', ')}`));
      console.error(result.changed ? (opts['dry-run'] ? dim('  dry run: nothing written') : `  wrote ${result.outFile}`) : dim('  README already up to date'));
      if (opts.ci) {
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${result.changed}\ntype=${result.summary.type}\n`);
        if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, result.stepSummary);
      }
      return;
    }
    default:
      console.log(HELP);
      if (cmd && cmd !== 'help' && cmd !== '--help') process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(red(`whack: ${err.message}`));
  process.exitCode = 1;
});
