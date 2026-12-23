// 2.9 (ported from the 2.5 fork): error-controlled Dormand-Prince RK5(4) for unpowered coast (settings.integrator = 'dp45').
// Checked against the analytic Kepler solution, against the fixed-step RK4 coast, for drag, determinism, events and a Moon landing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ball } from './helpers.js';
import { Simulation, DEFAULT_SETTINGS } from '../physics/simulation.js';
import { propagateKepler } from '../physics/orbital.js';
import { getBody } from '../physics/bodies.js';
import { buildMoonRocket, MOON_VARIANTS } from '../src/vehicles/moonship.js';
import { moonMissionFromPlan } from '../src/missions/moon.js';
import { MOON_PLANS } from '../data/moon-plans.js';

const MU = getBody('vacearth').mu;
const ELLIPSE = { type: 'orbit', periapsis: 300e3, apoapsis: 12000e3, inclination: 28 };   // e = 0.47: the step must shrink at periapsis
const PERIOD = 2 * Math.PI * Math.sqrt(((2 * 6378137 + 12300e3) / 2) ** 3 / MU);
const invariants = (y) => {
  const r = Math.hypot(y[0], y[1], y[2]), h = [y[1] * y[5] - y[2] * y[4], y[2] * y[3] - y[0] * y[5], y[0] * y[4] - y[1] * y[3]];
  return { E: (y[3] ** 2 + y[4] ** 2 + y[5] ** 2) / 2 - MU / r, H: Math.hypot(...h) };
};
/** Coast the ellipse for `periods` and compare with the universal-variable Kepler solution at the same time. */
function coast(periods, settings) {
  const sim = new Simulation({ vehicle: ball(), mission: { name: 'coast', objective: { type: 'none' }, initial: ELLIPSE, maxTime: periods * PERIOD }, environment: { body: 'vacearth' }, settings });
  const r0 = [...sim.y.subarray(0, 3)], v0 = [...sim.y.subarray(3, 6)], i0 = invariants(sim.y);
  const t0 = performance.now();
  sim.run();
  const ms = performance.now() - t0, k = propagateKepler(MU, r0, v0, sim.t), i1 = invariants(sim.y);
  return {
    sim, ms, posErr: Math.hypot(sim.y[0] - k.r[0], sim.y[1] - k.r[1], sim.y[2] - k.r[2]),
    dE: Math.abs((i1.E - i0.E) / i0.E), dH: Math.abs((i1.H - i0.H) / i0.H),
  };
}

test('dp45 is opt-in: not in DEFAULT_SETTINGS, so runs without it keep their fingerprints and results', () => {
  assert.equal(DEFAULT_SETTINGS.integrator, undefined);
  assert.equal(DEFAULT_SETTINGS.tolerance, undefined);
});

for (const [periods, bounds] of [[10, { 1e-10: 10, 1e-12: 0.5, 1e-13: 0.05 }], [100, { 1e-10: 1000, 1e-12: 50 }]]) {
  test(`two-body ellipse, ${periods} periods: position error vs analytic Kepler stays below the bound and shrinks as the tolerance tightens`, { timeout: 120000 }, (t) => {
    let last = Infinity;
    for (const [tol, bound] of Object.entries(bounds)) {
      const c = coast(periods, { integrator: 'dp45', tolerance: Number(tol) });
      assert.ok(Math.abs(c.sim.t - periods * PERIOD) < 1e-6, 'run ends exactly at the requested time');
      t.diagnostic(`tolerance ${tol}: position error ${c.posErr.toExponential(2)} m (bound ${bound} m), ${c.sim.stepCount} steps, ${c.ms.toFixed(0)} ms`);
      assert.ok(c.posErr < bound, `tolerance ${tol}: ${c.posErr} m`);
      assert.ok(c.posErr < last, 'tighter tolerance, smaller error');
      last = c.posErr;
    }
  });
}

test('energy and angular-momentum drift: dp45 at tolerance 1e-15 beats the fixed-step RK4 coast with fewer steps', { timeout: 120000 }, (t) => {
  const rk = coast(10, {}), dp = coast(10, { integrator: 'dp45', tolerance: 1e-15 });
  t.diagnostic(`RK4 2 s cap: ${rk.sim.stepCount} steps ${rk.ms.toFixed(0)} ms, position error ${rk.posErr.toExponential(2)} m, dE/E ${rk.dE.toExponential(2)}, dH/H ${rk.dH.toExponential(2)}`);
  t.diagnostic(`DP5(4) 1e-15: ${dp.sim.stepCount} steps ${dp.ms.toFixed(0)} ms, position error ${dp.posErr.toExponential(2)} m, dE/E ${dp.dE.toExponential(2)}, dH/H ${dp.dH.toExponential(2)}`);
  assert.ok(dp.sim.stepCount < rk.sim.stepCount / 2, 'less work per orbit (steps dominate the wall time)');
  assert.ok(dp.posErr < rk.posErr && dp.dE < rk.dE, 'more accurate at the lower cost');
  assert.ok(dp.dH < 1e-13 && rk.dH < 1e-13);
});

test('determinism and force model: two dp45 runs with J2-J4, Sun/Moon pull and drag (400 km) are bit-identical and match the fine RK4 coast', { timeout: 120000 }, (t) => {
  const fly = (settings) => {
    const sim = new Simulation({ vehicle: ball(), mission: { name: 'leo', objective: { type: 'none' }, initial: { type: 'orbit', altitude: 400e3, inclination: 51.6 }, maxTime: 6000 }, environment: { body: 'earth', epoch: 1e7 }, settings });
    sim.run();
    return sim;
  };
  const pert = { j2: true, thirdBody: true };
  const a = fly({ integrator: 'dp45', ...pert }), b = fly({ integrator: 'dp45', ...pert });
  assert.deepEqual(a.telemetry.toBinary(), b.telemetry.toBinary());
  assert.ok([...a.y].every((v, i) => Object.is(v, b.y[i])));
  const fine = fly({ accuracy: 'high', ...pert }), plain = fly({ integrator: 'dp45' });
  const d = (s) => Math.hypot(s.y[0] - fine.y[0], s.y[1] - fine.y[1], s.y[2] - fine.y[2]);
  t.diagnostic(`dp45 vs RK4 0.5 s: ${d(a).toExponential(2)} m (${a.stepCount} vs ${fine.stepCount} steps); without J2/third body: ${d(plain).toExponential(2)} m`);
  assert.ok(d(a) < 1, `dp45 vs RK4 0.5 s with the same perturbations: ${d(a)} m`);
  assert.ok(d(plain) > 1000, `the perturbations are really in the dp45 derivative (point mass differs by ${d(plain)} m)`);
});

test('drag below 1000 km is in the dp45 derivative: a 250 km orbit decays like the fine RK4 coast', { timeout: 120000 }, (t) => {
  const fly = (settings) => {
    const sim = new Simulation({ vehicle: ball(20, 1), mission: { name: 'decay', objective: { type: 'none' }, initial: { type: 'orbit', altitude: 250e3, inclination: 51.6 }, maxTime: 20000 }, environment: { body: 'earth' }, settings });
    const r0 = Math.hypot(...sim.y.subarray(0, 3)), v0 = Math.hypot(...sim.y.subarray(3, 6)), a0 = 1 / (2 / r0 - v0 * v0 / sim.primary.mu);
    sim.run();
    const r = Math.hypot(...sim.y.subarray(0, 3)), v = Math.hypot(...sim.y.subarray(3, 6));
    return { sim, da: a0 - 1 / (2 / r - v * v / sim.primary.mu) };
  };
  const dp = fly({ integrator: 'dp45' }), fine = fly({ accuracy: 'high' });
  t.diagnostic(`semi-major axis loss: dp45 ${dp.da.toFixed(1)} m in ${dp.sim.stepCount} steps, RK4 0.5 s ${fine.da.toFixed(1)} m in ${fine.sim.stepCount} steps`);
  assert.ok(fine.da > 1000, 'the orbit really decays');
  assert.ok(Math.abs(dp.da - fine.da) < 0.01 * fine.da, 'same decay within 1 %');
});

test('timed events are never stepped over by the adaptive coast', () => {
  const sim = new Simulation({ vehicle: ball(), mission: { name: 'ev', objective: { type: 'none' }, initial: ELLIPSE, maxTime: 3000,
    events: [{ id: 'n', name: 'Note', condition: { type: 'time', value: 1234.5 }, action: { type: 'LOG', message: 'note at 1234.5' } }] }, environment: { body: 'vacearth' }, settings: { integrator: 'dp45' } });
  sim.run();
  const e = sim.events.find((x) => (x.message ?? '').endsWith('note at 1234.5'));
  assert.ok(e && Math.abs(e.t - 1234.5) < 1e-6, `event at ${e?.t}`);
  assert.ok(sim.stepCount < 3000 / 2, 'the coast really took long steps');
});

test('flight: the Moon rocket still lands softly with dp45 on', { timeout: 300000 }, () => {
  const id = 'moon-rocket-module', v = buildMoonRocket(MOON_VARIANTS[id]);
  const sim = new Simulation({ vehicle: v, mission: moonMissionFromPlan(v, MOON_PLANS[id], { name: id }), settings: { integrator: 'dp45' } });
  sim.run({ budgetMs: 600000 });
  assert.equal(sim.result.status, 'SUCCESS', `${sim.result.status}: ${sim.result.reason}`);
  const land = sim.events.find((e) => /Soft landing/.test(e.message ?? ''));
  assert.ok(land && Number(/([\d.]+) m\/s vertical/.exec(land.message)[1]) <= 5, land?.message);
  assert.ok(sim.events.some((e) => /Entered Moon sphere/.test(e.message ?? '')));
});
