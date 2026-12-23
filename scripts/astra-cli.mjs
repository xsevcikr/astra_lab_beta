#!/usr/bin/env node
// ASTRA LAB command line: run the physics engine without the window, for scripting, batch studies and CI.
// Every command uses the same engine as the app, so results are identical (deterministic) to a run in the window.
//
//   npm run astra -- list                                   validation vehicles you can start from
//   npm run astra -- inputs <validation-id> [--out f.json]  write a ready-to-run inputs file
//   npm run astra -- run <inputs> [--set path=value]... [--date 2026-11-21T12:00Z] [--out dir] [--channels t,alt,speed]
//   npm run astra -- sweep <inputs> --param path (--values a,b,c | --range from:to:n) [--mode set|scale|add] [--date ...] [--out f.csv]
//   npm run astra -- mc <inputs> [--runs 50] [--seed 1] [--weather] [--date ...] [--out dir]
//   npm run astra -- validate [id ...] [--json]
//
// <inputs> is a JSON file with {vehicle, mission, environment?, settings?}, a project bundle (astra.bundle/1) or a run record
// (astra.run/1, from the app or from `run --out`). A run record is flown again and its result fingerprint is checked.
// Paths for --set / --param are the Experiment Lab paths, e.g. settings.j2, settings.thirdBody, environment.densityScale,
// vehicle.kind[engine].thrustVac, mission.targetAltitude.
// Exit codes: 0 success, 1 error or failed validation row, 2 the mission failed, 3 a re-run did not reproduce its fingerprint.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSimulation } from '../src/core/runner.js';
import { buildRunRecord } from '../src/core/project.js';
import { applyParameter } from '../src/core/experiments.js';
import { runMetrics } from '../src/core/run-analysis.js';
import { runMonteCarlo, monteCarloToCSV, environmentFactors, defaultFactors } from '../src/core/montecarlo.js';
import { exportOEM } from '../src/core/ccsds.js';
import { resimulate } from '../src/core/recording.js';
import { dateToEpoch } from '../physics/mission-design.js';
import { CHANNELS, CHANNEL_META } from '../physics/telemetry.js';
import { VALIDATION_VEHICLES, buildFlight, runValidationFlight, summariseRows } from '../src/core/validation.js';

const HELP = fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1).filter((l, i, a) => a.slice(0, i + 1).every((x) => x.startsWith('//')))
  .map((l) => l.replace(/^\/\/ ?/, '')).join('\n');

export function parseArgs(argv) {
  const pos = [], opt = { set: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    const key = a.slice(2), next = argv[i + 1];
    if (['weather', 'json', 'help'].includes(key)) { opt[key] = true; continue; }
    if (next === undefined || next.startsWith('--')) throw new Error(`--${key} needs a value`);
    if (key === 'set') opt.set.push(next); else opt[key] = next;
    i++;
  }
  return { pos, opt };
}

/** "true" -> true, "1.5" -> 1.5, '{"a":1}' -> object, anything else stays text. */
export const parseValue = (s) => { try { return JSON.parse(s); } catch { return s; } };

export function parseRange(spec) {
  const [a, b, n] = spec.split(':').map(Number);
  if (![a, b, n].every(Number.isFinite) || n < 2 || !Number.isInteger(n)) throw new Error(`--range must be from:to:count with count >= 2, got "${spec}"`);
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

/** Read and check an inputs file. Returns {inputs, record?}. */
export function loadInputs(file) {
  let j;
  try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`Cannot read ${file}: ${e.message}`); }
  let inputs, record = null;
  if (j.format === 'astra.bundle/1') {
    const vId = j.project?.activeVehicle ?? Object.keys(j.vehicles ?? {})[0], mId = j.project?.activeMission ?? Object.keys(j.missions ?? {})[0];
    const P = j.settings ?? {};   // the same project settings the window passes to the simulator (ui/lib/app.js)
    inputs = { vehicle: j.vehicles?.[vId], mission: j.missions?.[mId], environment: { ...(j.environment ?? {}) },
      settings: { accuracy: P.accuracy, dt: P.dt, recordMax: P.recordMax, j2: !!P.j2, slosh: !!P.slosh, flex: !!P.flex } };
  } else if (j.schema === 'astra.run/1') {
    record = j;
    inputs = { vehicle: j.vehicle, mission: j.mission, environment: j.environment ?? {}, settings: j.settings ?? {}, commands: j.commands ?? [] };
  } else inputs = { vehicle: j.vehicle, mission: j.mission, environment: j.environment ?? {}, settings: j.settings ?? {} };
  if (!inputs.vehicle || !Array.isArray(inputs.vehicle.components)) throw new Error(`${file}: no vehicle with a "components" list found`);
  if (!inputs.mission || typeof inputs.mission !== 'object') throw new Error(`${file}: no mission found`);
  // TODO(ephemeris): this base has no ephemeris setting; newer main adds setEphemerisModel in physics/bodies.js. When merged, pick the
  // default for NEW inputs here (never for a run record: it must keep exactly what it was flown with, or it will not reproduce).
  return { inputs, record };
}

export function applySets(inputs, sets) {
  for (const s of sets) {
    const k = s.indexOf('=');
    if (k < 1) throw new Error(`--set needs path=value, got "${s}"`);
    applyParameter(inputs, s.slice(0, k).trim(), parseValue(s.slice(k + 1).trim()), 'set');
  }
  return inputs;
}

/** --date (UTC, ISO 8601) -> environment.epoch [s after J2000]; a mission that stores its own epoch (Moon, Apollo plans) gets it too. */
export function applyDate(inputs, date) {
  if (date == null) return inputs;
  // a time without a zone would be read as local time by Date.parse; the CLI promises UTC
  // physics/time.js throws on text it cannot read (older versions returned NaN): both give the same plain message
  let t; try { t = dateToEpoch(/T\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(date) ? `${date}Z` : date); } catch { t = NaN; }
  if (!Number.isFinite(t)) throw new Error(`--date must be a UTC date like 2026-11-21T12:00Z, got "${date}"`);
  inputs.environment = { ...(inputs.environment ?? {}), epoch: t };
  if (inputs.mission.environment?.epoch != null) inputs.mission.environment.epoch = t;   // the mission's own environment overrides the run's
  return inputs;
}

/** Telemetry as CSV with every value written in full double precision (shortest text that reads back to the same number). */
export function telemetryCSV(tel, ids) {
  const use = ids?.length ? ids : CHANNELS.map((c) => c[0]);
  const bad = use.find((id) => !CHANNEL_META[id]);
  if (bad) throw new Error(`Unknown telemetry channel "${bad}". Channels: ${CHANNELS.map((c) => c[0]).join(', ')}`);
  const cols = use.map((id) => tel.column(id));
  const lines = [use.map((id) => `${id} [${CHANNEL_META[id].unit}]`).join(',')];
  for (let i = 0; i < tel.count; i++) lines.push(cols.map((c) => String(c[i])).join(','));
  return lines.join('\n');
}

const clone = (o) => JSON.parse(JSON.stringify(o));
async function fly(inputs) {
  // manual commands recorded in the app (live runs) are replayed at their simulation times
  const sim = inputs.commands?.length ? resimulate(clone(inputs)) : await runSimulation(clone(inputs), { maxWallMs: 30 * 60 * 1000 });
  const rec = buildRunRecord(sim);
  return { sim, rec, metrics: runMetrics(rec, sim.telemetry) };
}
const fmt = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toPrecision(6)) : v == null ? '-' : String(v));
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const KEY_METRICS = ['endTime', 'maxAlt', 'finalPeri', 'finalApo', 'maxQ', 'maxG', 'propellantUsed', 'finalMass', 'touchdownVertical'];

async function cmdRun(pos, opt) {
  if (!pos[0]) throw new Error('run: give an inputs file');
  const { inputs, record } = loadInputs(pos[0]);
  applySets(inputs, opt.set); applyDate(inputs, opt.date);
  const channels = opt.channels ? opt.channels.split(',').map((s) => s.trim()) : undefined;
  if (channels) telemetryCSV({ count: 0, column: () => [] }, channels);   // check the names before a long flight
  const { sim, rec, metrics } = await fly(inputs);
  console.log(`${rec.result.status}: ${rec.result.reason}`);
  console.log(`end time ${fmt(rec.result.endTime)} s, ${sim.telemetry.count} samples, inputs ${rec.fingerprint.inputs}, results ${rec.fingerprint.results}`);
  for (const k of KEY_METRICS) if (Number.isFinite(metrics[k])) console.log(`  ${k.padEnd(18)} ${fmt(metrics[k])}`);
  let code = rec.result.status === 'SUCCESS' ? 0 : 2;
  if (record?.fingerprint?.results && !opt.set.length && opt.date == null) {
    const same = record.fingerprint.results === rec.fingerprint.results;
    console.log(same ? 'REPRODUCED: the result fingerprint matches the original run.' : `NOT REPRODUCED: original ${record.fingerprint.results}, now ${rec.fingerprint.results}`);
    if (!same) code = 3;
  }
  if (opt.out) {
    fs.mkdirSync(opt.out, { recursive: true });
    fs.writeFileSync(path.join(opt.out, 'run.json'), JSON.stringify(rec, null, 1));
    fs.writeFileSync(path.join(opt.out, 'metrics.json'), JSON.stringify(metrics, null, 1));
    fs.writeFileSync(path.join(opt.out, 'telemetry.csv'), telemetryCSV(sim.telemetry, channels));
    try { fs.writeFileSync(path.join(opt.out, 'trajectory.oem'), exportOEM(rec, sim.telemetry)); } catch (e) { console.warn(`(no OEM file: ${e.message})`); }
    console.log(`Written: ${path.resolve(opt.out)} (run.json, metrics.json, telemetry.csv, trajectory.oem)`);
  }
  return code;
}

async function cmdSweep(pos, opt) {
  if (!pos[0] || !opt.param) throw new Error('sweep: give an inputs file and --param');
  const values = opt.values ? opt.values.split(',').map(parseValue) : opt.range ? parseRange(opt.range) : null;
  if (!values) throw new Error('sweep: give --values a,b,c or --range from:to:count');
  const { inputs } = loadInputs(pos[0]);
  applySets(inputs, opt.set); applyDate(inputs, opt.date);
  const mode = opt.mode ?? 'set';
  if (!['set', 'scale', 'add'].includes(mode)) throw new Error(`--mode must be set, scale or add, got "${mode}"`);
  const lines = [['value', 'status', 'reason', ...KEY_METRICS, 'inputs_fingerprint'].join(',')];
  for (const v of values) {
    const inp = clone(inputs);
    applyParameter(inp, opt.param, v, mode);
    const { rec, metrics } = await fly(inp);
    lines.push([v, rec.result.status, rec.result.reason, ...KEY_METRICS.map((k) => metrics[k]), rec.fingerprint.inputs].map(csvCell).join(','));
    console.log(`${opt.param} = ${fmt(v)}: ${rec.result.status} (${rec.result.reason})`);
  }
  const out = opt.out ?? 'sweep.csv';
  fs.writeFileSync(out, lines.join('\n') + '\n');
  console.log(`Written: ${path.resolve(out)}`);
  return 0;
}

async function cmdMc(pos, opt) {
  if (!pos[0]) throw new Error('mc: give an inputs file');
  const { inputs } = loadInputs(pos[0]);
  applySets(inputs, opt.set); applyDate(inputs, opt.date);
  const runs = Number(opt.runs ?? 50), seed = Number(opt.seed ?? 1);
  if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a whole number >= 1');
  if (!Number.isFinite(seed)) throw new Error('--seed must be a number');
  const factors = [...defaultFactors(inputs.vehicle), ...(opt.weather ? environmentFactors() : [])];
  const mc = await runMonteCarlo({ runs, seed, factors }, inputs, { onProgress: ({ done, total }) => process.stderr.write(`\r${done}/${total}`) });
  process.stderr.write('\n');
  const a = mc.analysis;
  console.log(a.verdict);
  for (const s of a.sensitivity) console.log(`  ${s.factor.padEnd(32)} r(success) ${fmt(s.rSuccess)}  r(${a.metric}) ${fmt(s.rMetric)}`);
  if (opt.out) {
    fs.mkdirSync(opt.out, { recursive: true });
    fs.writeFileSync(path.join(opt.out, 'montecarlo.json'), JSON.stringify(mc, null, 1));
    fs.writeFileSync(path.join(opt.out, 'montecarlo.csv'), monteCarloToCSV(mc));
    console.log(`Written: ${path.resolve(opt.out)} (montecarlo.json, montecarlo.csv)`);
  }
  return 0;
}

function cmdValidate(pos, opt) {
  const ids = pos.length ? pos : VALIDATION_VEHICLES.map((v) => v.id);
  const unknown = ids.find((id) => !VALIDATION_VEHICLES.some((v) => v.id === id));
  if (unknown) throw new Error(`Unknown validation id "${unknown}". Run "list".`);
  const all = [];
  let failed = 0;
  for (const id of ids) {
    const r = runValidationFlight(id);
    const s = summariseRows(r.rows);
    failed += s.fail;
    all.push({ id, name: r.V.name, status: r.sim.result.status, summary: s, rows: r.rows.map(({ label, metric, value, sim, err, tol, status }) => ({ label, metric, published: value, simulated: sim, error: err, tolerance: tol, status })) });
    if (!opt.json) {
      console.log(`\n${r.V.name}: ${s.pass} of ${s.total} graded rows pass (${r.sim.result.status})`);
      for (const row of r.rows.filter((x) => x.status === 'fail')) console.log(`  FAIL ${row.label}: published ${fmt(row.value)}, simulated ${fmt(row.sim)} (${(100 * row.err).toFixed(1)} %, band ${(100 * row.tol).toFixed(0)} %)`);
    }
  }
  if (opt.json) console.log(JSON.stringify(all, null, 1));
  return failed ? 1 : 0;
}

function cmdInputs(pos, opt) {
  const id = pos[0];
  if (!id) throw new Error(`inputs: give a validation id (${VALIDATION_VEHICLES.map((v) => v.id).join(', ')})`);
  if (!VALIDATION_VEHICLES.some((v) => v.id === id)) throw new Error(`Unknown validation id "${id}". Run "list".`);
  const { vehicle, mission } = buildFlight(id);
  const text = JSON.stringify({ vehicle, mission, environment: {}, settings: {} }, null, 1);
  if (opt.out) { fs.writeFileSync(opt.out, text); console.log(`Written: ${path.resolve(opt.out)}`); } else console.log(text);
  return 0;
}

export async function main(argv) {
  const { pos, opt } = parseArgs(argv);
  const [cmd, ...rest] = pos;
  if (!cmd || opt.help) { console.log(HELP); return 0; }
  switch (cmd) {
    case 'list': for (const v of VALIDATION_VEHICLES) console.log(`${v.id.padEnd(16)} ${v.name}`); return 0;
    case 'inputs': return cmdInputs(rest, opt);
    case 'run': return cmdRun(rest, opt);
    case 'sweep': return cmdSweep(rest, opt);
    case 'mc': return cmdMc(rest, opt);
    case 'validate': return cmdValidate(rest, opt);
    default: throw new Error(`Unknown command "${cmd}". Run with --help.`);
  }
}

// fileURLToPath, not a URL string compare: the install folders contain spaces
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code ?? 0), (e) => { console.error(`Error: ${e.message}`); process.exit(1); });
}
