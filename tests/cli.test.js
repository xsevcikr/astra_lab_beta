// Command line (scripts/astra-cli.mjs): argument parsing, input checks, dates, full-precision CSV and a reproduced run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseValue, parseRange, loadInputs, applySets, applyDate, telemetryCSV, main } from '../scripts/astra-cli.mjs';
import { TEMPLATE_BY_ID } from '../data/templates.js';
import { dateToEpoch } from '../physics/mission-design.js';

const CLI = fileURLToPath(new URL('../scripts/astra-cli.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'astra cli '));   // a space in the path, like the install folders
const write = (name, obj) => { const f = path.join(tmp, name); fs.writeFileSync(f, typeof obj === 'string' ? obj : JSON.stringify(obj)); return f; };
const quiet = async (fn) => { const log = console.log, lines = []; console.log = (s) => lines.push(String(s)); try { return { code: await fn(), lines }; } finally { console.log = log; } };

test('cli: arguments, values and ranges', () => {
  const { pos, opt } = parseArgs(['run', 'a.json', '--set', 'settings.j2=true', '--set', 'environment.densityScale=1.1', '--weather', '--out', 'o']);
  assert.deepEqual(pos, ['run', 'a.json']);
  assert.deepEqual(opt.set, ['settings.j2=true', 'environment.densityScale=1.1']);
  assert.equal(opt.weather, true); assert.equal(opt.out, 'o');
  assert.throws(() => parseArgs(['run', '--out']), /needs a value/);
  assert.equal(parseValue('true'), true); assert.equal(parseValue('1.5'), 1.5); assert.equal(parseValue('Earth'), 'Earth');
  assert.deepEqual(parseRange('0:1:3'), [0, 0.5, 1]);
  assert.throws(() => parseRange('0:1:1'), /count >= 2/);
  assert.throws(() => parseRange('a:b:c'), /from:to:count/);
});

test('cli: refuses files without a vehicle or mission, and bad --set', () => {
  assert.throws(() => loadInputs(write('bad.json', '{not json')), /Cannot read/);
  assert.throws(() => loadInputs(write('nov.json', { mission: {} })), /components/);
  const { vehicle, mission } = TEMPLATE_BY_ID['small-launcher'].make();
  assert.throws(() => loadInputs(write('nom.json', { vehicle })), /no mission/);
  const { inputs } = loadInputs(write('ok.json', { vehicle, mission }));
  assert.deepEqual(inputs.settings, {}, 'no setting is added to plain inputs (results stay identical to the app)');
  applySets(inputs, ['settings.j2=true']);
  assert.equal(inputs.settings.j2, true);
  assert.throws(() => applySets(inputs, ['settings.j2']), /path=value/);
  assert.throws(() => applySets(inputs, ['nowhere.x=1']), /Unknown parameter root/);
});

test('cli: a project bundle gives the simulator the same settings as the window', () => {
  const { vehicle, mission } = TEMPLATE_BY_ID['small-launcher'].make();
  const f = write('b.json', { format: 'astra.bundle/1', project: { activeVehicle: 'v', activeMission: 'm' }, vehicles: { v: vehicle }, missions: { m: mission },
    environment: { epoch: 5 }, settings: { units: 'metric', accuracy: 'high', dt: 0.01, recordMax: 20000, j2: true, slosh: false, flex: false } });
  const { inputs } = loadInputs(f);
  assert.deepEqual(inputs.settings, { accuracy: 'high', dt: 0.01, recordMax: 20000, j2: true, slosh: false, flex: false });
  assert.equal(inputs.environment.epoch, 5);
});

test('cli: --date is UTC and also moves a mission that carries its own epoch', () => {
  const inp = { mission: { environment: { epoch: 0 } }, environment: {} };
  applyDate(inp, '2026-11-21T12:00');   // no zone given: still UTC, not the computer's local time
  assert.equal(inp.environment.epoch, dateToEpoch('2026-11-21T12:00Z'));
  assert.equal(inp.mission.environment.epoch, inp.environment.epoch);
  const plain = { mission: {} };
  applyDate(plain, '2000-01-01T12:00:00Z');   // the epoch is TDB seconds after J2000: noon UTC that day is ~64.18 s (physics/time.js)
  assert.equal(plain.environment.epoch, dateToEpoch('2000-01-01T12:00:00Z')); assert.ok(Math.abs(plain.environment.epoch - 64.184) < 0.01);
  assert.equal(plain.mission.environment, undefined);
  assert.throws(() => applyDate({ mission: {} }, 'yesterday'), /UTC date/);
});

test('cli: telemetry CSV reads back to the exact doubles', () => {
  const cols = { t: [0, 0.1 + 0.2], alt: [1 / 3, 6378137.123456789] };
  const csv = telemetryCSV({ count: 2, column: (id) => cols[id] }, ['t', 'alt']).split('\n');
  assert.match(csv[0], /^t \[s\],alt \[m\]$/);
  assert.deepEqual(csv[2].split(',').map(Number), [cols.t[1], cols.alt[1]]);
  assert.throws(() => telemetryCSV({ count: 0, column: () => [] }, ['nope']), /Unknown telemetry channel/);
});

test('cli: a run writes its files, the saved record reproduces, a changed record does not (exit 3)', async () => {
  const { vehicle, mission } = TEMPLATE_BY_ID['small-launcher'].make();
  const f = write('launcher.json', { vehicle, mission });
  const out = path.join(tmp, 'run1');
  const first = await quiet(() => main(['run', f, '--out', out]));
  assert.ok([0, 2].includes(first.code));
  for (const n of ['run.json', 'metrics.json', 'telemetry.csv', 'trajectory.oem']) assert.ok(fs.existsSync(path.join(out, n)), n);
  assert.match(fs.readFileSync(path.join(out, 'telemetry.csv'), 'utf8').split('\n')[0], /^t \[s\],alt \[m\]/);
  assert.match(fs.readFileSync(path.join(out, 'trajectory.oem'), 'utf8'), /CCSDS_OEM_VERS/);
  const again = await quiet(() => main(['run', path.join(out, 'run.json')]));
  assert.ok(again.lines.some((l) => l.startsWith('REPRODUCED')), again.lines.join('\n'));
  assert.equal(again.code, first.code);
  // the real entry point, from a folder path with spaces: a tampered fingerprint gives NOT REPRODUCED and exit code 3
  const rec = JSON.parse(fs.readFileSync(path.join(out, 'run.json'), 'utf8'));
  rec.fingerprint.results = 'tampered';
  const r = spawnSync(process.execPath, [CLI, 'run', write('tampered.json', rec)], { encoding: 'utf8' });
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(r.stdout, /NOT REPRODUCED/);
});
