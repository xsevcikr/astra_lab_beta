// NRLMSISE-00 thermosphere (ported to 2.9): the port against the 17 reference outputs distributed with the C release, and the
// simulator wiring (environment.atmosphere = 'msis' with environment.spaceWeather) on decaying low orbits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gtd7 } from '../physics/nrlmsise00.js';
import { resolveSpaceWeather, SPACE_WEATHER_PRESETS, msisQuery, PROFILE_BLEND } from '../physics/atmosphere.js';
import { DebrisTrack } from '../physics/debris.js';
import { Simulation } from '../physics/simulation.js';
import { buildRunRecord } from '../src/core/project.js';
import { TEMPLATE_BY_ID } from '../data/templates.js';
import { probeOperationsMission } from '../src/missions/generator.js';
import { dateToEpoch } from '../physics/time.js';

// Reference: DOCUMENTATION of the NRLMSISE-00 C package (D. Brodowski, release 20151122), section 7 "Testing output", which
// equals the official FORTRAN NRLMSISE-00.DIST17 output. Columns: He, O, N2, O2, Ar (cm^-3), rho (g/cm^3), H, N, anomalous O
// (cm^-3), Texo, T(alt) (K). Inputs as in nrlmsise-00_test.c.
const REF = [
  [6.665177E+05, 1.138806E+08, 1.998211E+07, 4.022764E+05, 3.557465E+03, 4.074714E-15, 3.475312E+04, 4.095913E+06, 2.667273E+04, 1.250540E+03, 1.241416E+03],
  [3.407293E+06, 1.586333E+08, 1.391117E+07, 3.262560E+05, 1.559618E+03, 5.001846E-15, 4.854208E+04, 4.380967E+06, 6.956682E+03, 1.166754E+03, 1.161710E+03],
  [1.123767E+05, 6.934130E+04, 4.247105E+01, 1.322750E-01, 2.618848E-05, 2.756772E-18, 2.016750E+04, 5.741256E+03, 2.374394E+04, 1.239892E+03, 1.239891E+03],
  [5.411554E+07, 1.918893E+11, 6.115826E+12, 1.225201E+12, 6.023212E+10, 3.584426E-10, 1.059880E+07, 2.615737E+05, 2.819879E-42, 1.027318E+03, 2.068878E+02],
  [1.851122E+06, 1.476555E+08, 1.579356E+07, 2.633795E+05, 1.588781E+03, 4.809630E-15, 5.816167E+04, 5.478984E+06, 1.264446E+03, 1.212396E+03, 1.208135E+03],
  [8.673095E+05, 1.278862E+08, 1.822577E+07, 2.922214E+05, 2.402962E+03, 4.355866E-15, 3.686389E+04, 3.897276E+06, 2.667273E+04, 1.220146E+03, 1.212712E+03],
  [5.776251E+05, 6.979139E+07, 1.236814E+07, 2.492868E+05, 1.405739E+03, 2.470651E-15, 5.291986E+04, 1.069814E+06, 2.667273E+04, 1.116385E+03, 1.112999E+03],
  [3.740304E+05, 4.782720E+07, 5.240380E+06, 1.759875E+05, 5.501649E+02, 1.571889E-15, 8.896776E+04, 1.979741E+06, 9.121815E+03, 1.031247E+03, 1.024848E+03],
  [6.748339E+05, 1.245315E+08, 2.369010E+07, 4.911583E+05, 4.578781E+03, 4.564420E-15, 3.244595E+04, 5.370833E+06, 2.667273E+04, 1.306052E+03, 1.293374E+03],
  [5.528601E+05, 1.198041E+08, 3.495798E+07, 9.339618E+05, 1.096255E+04, 4.974543E-15, 2.686428E+04, 4.889974E+06, 2.805445E+04, 1.361868E+03, 1.347389E+03],
  [1.375488E+14, 0, 2.049687E+19, 5.498695E+18, 2.451733E+17, 1.261066E-03, 0, 0, 0, 1.027318E+03, 2.814648E+02],
  [4.427443E+13, 0, 6.597567E+18, 1.769929E+18, 7.891680E+16, 4.059139E-04, 0, 0, 0, 1.027318E+03, 2.274180E+02],
  [2.127829E+12, 0, 3.170791E+17, 8.506280E+16, 3.792741E+15, 1.950822E-05, 0, 0, 0, 1.027318E+03, 2.374389E+02],
  [1.412184E+11, 0, 2.104370E+16, 5.645392E+15, 2.517142E+14, 1.294709E-06, 0, 0, 0, 1.027318E+03, 2.795551E+02],
  [1.254884E+10, 0, 1.874533E+15, 4.923051E+14, 2.239685E+13, 1.147668E-07, 0, 0, 0, 1.027318E+03, 2.190732E+02],
  [5.196477E+05, 1.274494E+08, 4.850450E+07, 1.720838E+06, 2.354487E+04, 5.881940E-15, 2.500078E+04, 6.279210E+06, 2.667273E+04, 1.426412E+03, 1.408608E+03],
  [4.260860E+07, 1.241342E+11, 4.929562E+12, 1.048407E+12, 4.993465E+10, 2.914304E-10, 8.831229E+06, 2.252516E+05, 2.415246E-42, 1.027318E+03, 1.934071E+02],
];

function referenceInputs() {
  const base = { doy: 172, sec: 29000, alt: 400, g_lat: 60, g_long: -70, lst: 16, f107A: 150, f107: 150, ap: 4 };
  const ins = Array.from({ length: 17 }, () => ({ ...base }));
  ins[1].doy = 81; ins[2].sec = 75000; ins[2].alt = 1000; ins[3].alt = 100;
  [0, 10, 30, 50, 70].forEach((a, k) => { ins[10 + k].alt = a; });
  ins[16].alt = 100; ins[4].g_lat = 0; ins[5].g_long = 0; ins[6].lst = 4; ins[7].f107A = 70; ins[8].f107 = 180; ins[9].ap = 40;
  ins[15].ap_a = ins[16].ap_a = new Array(7).fill(100);
  return ins;
}

test('msis: NRLMSISE-00 port reproduces all 17 published test outputs (densities, Texo, T) to 1e-6', () => {
  const sw = [0, ...new Array(23).fill(1)], swAp = [...sw];
  swAp[9] = -1;   // cases 16 and 17 use the 3-hour Ap history
  referenceInputs().forEach((inp, i) => {
    const o = gtd7(inp, i >= 15 ? swAp : sw), got = [...o.d, ...o.t];
    REF[i].forEach((ref, j) => {
      if (Math.abs(ref) < 1e-30) { assert.ok(Math.abs(got[j]) < 1e-30, `case ${i + 1} col ${j}: ${got[j]} vs 0`); return; }
      assert.ok(Math.abs(got[j] - ref) <= 1e-6 * Math.abs(ref), `case ${i + 1} col ${j}: ${got[j]} vs ${ref}`);
    });
  });
  // case 1 as quoted in the task: total mass density 4.074714e-15 g/cm^3 at 400 km
  assert.equal(gtd7(referenceInputs()[0]).d[5].toExponential(6), '4.074714e-15');
});

test('msis: space-weather presets and SI wrapper (p = n k T, rho in kg/m^3)', () => {
  assert.deepEqual(resolveSpaceWeather(undefined), { f107: 150, f107a: 150, ap: 15 });
  assert.deepEqual(resolveSpaceWeather('quiet'), { f107: 70, f107a: 70, ap: 4 });
  assert.deepEqual(resolveSpaceWeather({ preset: 'storm', f107: 180 }), { f107: 180, f107a: 250, ap: 200 });
  assert.deepEqual(resolveSpaceWeather({ ap: 30 }), { f107: 150, f107a: 150, ap: 30 });
  // reference case 1 through the SI wrapper: 2000-06-20 (day 172) 08:03:20 UT = 29000 s; rho (GTD7D) >= GTD7 rho
  // the sim epoch is TDB seconds after J2000, so the UTC reference instant is converted with physics/time.js
  const tAbs = dateToEpoch('2000-06-20T08:03:20Z'), a = msisQuery(400e3, 60 * Math.PI / 180, -70 * Math.PI / 180, 16, tAbs, { f107: 150, f107a: 150, ap: 4 });
  assert.ok(a.rho >= 4.074714e-12 && a.rho < 4.2e-12, `rho ${a.rho}`);
  assert.ok(Math.abs(a.T - 1241.416) < 0.01, `T ${a.T}`);
  assert.ok(Math.abs(a.p - a.rho * a.R * a.T) < 1e-9 * a.p);
  assert.ok(a.R > 287 * 1.5, 'mostly atomic oxygen at 400 km: specific gas constant well above sea-level air');
  const sea = msisQuery(0, 0.5, 0, 12, 0, SPACE_WEATHER_PRESETS.moderate);
  assert.ok(sea.rho > 1.1 && sea.rho < 1.35 && sea.p > 95000 && sea.p < 106000, `sea level ${sea.rho} ${sea.p}`);
});

// ISS-like object: 400 km circular, 51.6 deg, ballistic coefficient m/(Cd A) = 140 kg/m^2, propagated one day with the debris
// propagator (the same drag code the jettisoned stages use). Expected order: King-Hele / Vallado, da/dt = -rho sqrt(mu a) / BC;
// with rho ~ 3e-12 kg/m^3 (moderate activity, 400 km) that is ~ -100 m/day, and the ISS is reported to lose roughly
// 50-150 m/day (about 2 km a month) between reboosts at moderate solar activity (NASA ISS reboost notes).
const mu = 3.986004418e14, RE = 6378137;
function issTrack(preset, hours) {
  const r0 = RE + 400e3, v0 = Math.sqrt(mu / r0), inc = 51.6 * Math.PI / 180;
  const d = { id: 'iss', label: 'iss', groups: [], t0: 0, body: 'earth', r: [r0, 0, 0], v: [0, v0 * Math.cos(inc), v0 * Math.sin(inc)], q: [1, 0, 0, 0],
    mass: 140, area: 1, cd: 1, tumble: [0, 0, 0], atm: { model: 'msis', epoch: 0, ...SPACE_WEATHER_PRESETS[preset] } };
  const sma = (s) => 1 / (2 / Math.hypot(...s.r) - Math.hypot(...s.v) ** 2 / mu), tr = new DebrisTrack(d);
  return sma(tr.stateAt(0)) - sma(tr.stateAt(hours * 3600));
}

test('msis: ISS-like orbit (400 km, BC 140 kg/m^2) loses 50-150 m/day at moderate activity', { timeout: 120000 }, () => {
  const loss = issTrack('moderate', 24);
  assert.ok(loss > 50 && loss < 150, `moderate: ${loss.toFixed(1)} m/day`);
});

test('msis: the same orbit decays several times faster in a storm than in quiet conditions', { timeout: 120000 }, () => {
  const quiet = issTrack('quiet', 6), storm = issTrack('storm', 6);
  assert.ok(quiet > 0 && storm > 4 * quiet, `6 h: quiet ${quiet.toFixed(1)} m, storm ${storm.toFixed(1)} m`);
});

// ---- the main simulator: a small satellite at 400 km ----
const SAT = TEMPLATE_BY_ID.satellite.make();
function flySat(environment, hours = 3) {
  const vehicle = JSON.parse(JSON.stringify(SAT.vehicle));
  const m = probeOperationsMission(vehicle, { altitude: 400e3, inclination: 51.6, duration: hours * 3600 });
  m.events = []; m.objective = { type: 'survive', duration: hours * 3600 }; m.maxTime = (hours + 1) * 3600;
  const sim = new Simulation({ vehicle, mission: m, environment, settings: { accuracy: 'fast' } });
  const a0 = sim.now.sma;
  while (!sim.finished && sim.t < hours * 3600) sim.step();
  return { loss: a0 - sim.now.sma, rec: buildRunRecord(sim) };
}

test('msis in the simulator: off = bit-identical; on = drag that is stronger in a storm', { timeout: 300000 }, () => {
  const base = flySat({}), off = flySat({ spaceWeather: 'storm', atmosphere: undefined });
  assert.equal(off.rec.fingerprint.results, base.rec.fingerprint.results, 'model not chosen: bit-identical results (space weather ignored)');
  assert.equal(base.rec.engine.atmosphere, undefined);
  const quiet = flySat({ atmosphere: 'msis', spaceWeather: 'quiet' }), storm = flySat({ atmosphere: 'msis', spaceWeather: 'storm' });
  assert.equal(quiet.rec.engine.atmosphere, 'NRLMSISE-00');
  assert.ok(quiet.loss > 0.5, `quiet decay ${quiet.loss} m in 3 h`);
  assert.ok(storm.loss > 4 * quiet.loss, `storm ${storm.loss} m vs quiet ${quiet.loss} m`);
  assert.notEqual(quiet.rec.fingerprint.results, base.rec.fingerprint.results);
});

test('msis with a sounding: the sounding below its top, a smooth blend into NRLMSISE-00 above it', () => {
  // synthetic sounding to 25 km: 10 K warmer than the standard atmosphere
  const points = []; for (let h = 0; h <= 25000; h += 500) points.push({ h, T: 298.15 - 0.0065 * Math.min(h, 11000), pres: h ? null : 101325 });
  const env = { sounding: { points, winds: [] }, atmosphere: 'msis', spaceWeather: 'moderate' };
  const sim = new Simulation({ vehicle: JSON.parse(JSON.stringify(SAT.vehicle)), mission: probeOperationsMission(JSON.parse(JSON.stringify(SAT.vehicle)), { altitude: 400e3 }), environment: env });
  const am = sim.primary.atmosphereModel, top = am.profileTop, at = (h) => sim._msisAt(6378137 + h, 0, 0, h, 0);
  assert.equal(top, 25000);
  assert.deepEqual(at(10000), am.query(10000), 'below the top: exactly the sounding');
  const pure = msisQuery(top + PROFILE_BLEND + 1, 0, 0, 0, 0, SPACE_WEATHER_PRESETS.moderate);
  assert.ok(pure.rho > 0);
  // no jumps across the top and across the end of the blend: 100 m steps change density by well under 5 %
  for (const h0 of [top, top + PROFILE_BLEND]) {
    const a = at(h0 - 50), b = at(h0 + 50);
    assert.ok(Math.abs(b.rho / a.rho - 1) < 0.05, `jump at ${h0} m: ${a.rho} -> ${b.rho}`);
  }
});
