// Cross-platform test runner (Windows cmd does not expand globs): runs every tests/*.test.js with the built-in Node test runner.
// Extra arguments go to `node --test` (CI uses them for JUnit and coverage reports): node scripts/run-tests.mjs --test-reporter=junit ...
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'tests');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join('tests', f));
// Several tests have wall-clock budgets (the auto-fixer, guides); one file per CPU core made them time out on an 8-core laptop.
const jobs = Math.max(1, Math.floor((os.availableParallelism?.() ?? os.cpus().length) / 2));
const r = spawnSync(process.execPath, ['--test', `--test-concurrency=${jobs}`, ...process.argv.slice(2), ...files], { cwd: root, stdio: 'inherit' });
process.exit(r.status ?? 1);
