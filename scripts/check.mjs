// Runs every check before a commit (REQUIREMENTS.md Q-1, Q-7), stopping at the
// first failing stage:
//   Stage 1 (parallel): Lint + Type check + Build (independent single-threaded tools)
//   Stage 2: Unit & property tests (with coverage)
//   Stage 3: End-to-end tests (Playwright, using Stage 1's build)
//
// Invokes each CLI directly via `node` (skipping `npx` wrapper overhead) and
// caches ESLint / TypeScript incremental metadata in `node_modules/.cache/`.
// Unit tests and E2E still run in their own stages so browser tests never
// compete for CPU with anything else.
import { spawn } from 'node:child_process';

const NODE = process.execPath;

function run(name, args, { inherit = false } = {}) {
  return new Promise((resolve) => {
    const stepStart = Date.now();
    if (inherit) console.log(`\n── ${name} ──`);
    const child = spawn(NODE, args, { stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'] });
    let output = '';
    if (!inherit) {
      child.stdout.on('data', (chunk) => {
        output += chunk.toString();
      });
      child.stderr.on('data', (chunk) => {
        output += chunk.toString();
      });
    }
    child.on('close', (code) => {
      const seconds = ((Date.now() - stepStart) / 1000).toFixed(1);
      resolve({ name, ok: code === 0, seconds, output });
    });
  });
}

const start = Date.now();
const summary = [];

// Stage 1: Lint, Type check, and Build run side by side.
console.log('\n── Lint + Type check + Build ──');
const stage1 = await Promise.all([
  run('Lint', ['./node_modules/eslint/bin/eslint.js', '--cache', '--cache-location', 'node_modules/.cache/eslintcache', '.']),
  run('Type check', ['./node_modules/typescript/bin/tsc', '--incremental', '--tsBuildInfoFile', 'node_modules/.cache/tsc.tsbuildinfo']),
  run('Build', ['./node_modules/vite/bin/vite.js', 'build']),
]);

let failed = false;
for (const r of stage1) {
  summary.push(`${r.ok ? '✓' : '✖'} ${r.name} ${r.seconds}s`);
  if (!r.ok) {
    failed = true;
    console.error(`\n── ${r.name} failed ──\n${r.output}`);
  }
}

if (!failed) {
  const unit = await run('Unit tests', ['./node_modules/vitest/vitest.mjs', 'run', '--coverage'], { inherit: true });
  summary.push(`${unit.ok ? '✓' : '✖'} ${unit.name} ${unit.seconds}s`);
  if (!unit.ok) failed = true;
}

if (!failed) {
  const e2e = await run('End-to-end tests', ['./node_modules/@playwright/test/cli.js', 'test'], { inherit: true });
  summary.push(`${e2e.ok ? '✓' : '✖'} ${e2e.name} ${e2e.seconds}s`);
  if (!e2e.ok) failed = true;
}

if (failed) process.exitCode = 1;
console.log(`\n${summary.join('\n')}\nTotal ${((Date.now() - start) / 1000).toFixed(1)}s`);
