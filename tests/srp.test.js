// 2.9 solar radiation pressure (ported from the 2.4 fork): opt-in settings.srp, cannonball model, cylindrical shadow, flux falls with distance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getBody } from '../physics/bodies.js';
import { AU } from '../physics/constants.js';
import { SRP_PRESSURE_1AU, sunForSrp, inShadow, srpAccel, srpSettings } from '../physics/gravity.js';
import { Simulation } from '../physics/simulation.js';
import { buildRunRecord } from '../src/core/project.js';
import { TEMPLATE_BY_ID } from '../data/templates.js';
import { probeOperationsMission } from '../src/missions/generator.js';

const E = getBody('earth');
const near = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg}: ${a} vs ${b}`);

test('SRP: 4.54e-6 N/m^2 at 1 AU, scaled with distance, pushes away from the Sun, none in the shadow', () => {
  near(SRP_PRESSURE_1AU, 4.54e-6, 0.005, 'pressure at 1 AU');   // 1361 W/m^2 / c
  const sun = sunForSrp('earth', 0);
  assert.ok(Math.abs(Math.hypot(...sun.sHat) - 1) < 1e-12);
  near(sun.p, SRP_PRESSURE_1AU, 0.04, 'Earth is within 1.7 % of 1 AU');
  const mars = sunForSrp('mars', 0); assert.ok(mars.p < 0.6 * SRP_PRESSURE_1AU, 'weaker at Mars (1.38-1.67 AU)');
  assert.equal(sunForSrp('sun', 0), null);
  const lit = sun.sHat.map((c) => c * 7000e3), dark = sun.sHat.map((c) => -c * 7000e3), side = [sun.sHat[1] * 7000e3, -sun.sHat[0] * 7000e3, 0];
  const a = srpAccel(sun, E.radius, ...lit, 1.3 * 0.02, [0, 0, 0]);
  near(Math.hypot(...a), 1.3 * 0.02 * sun.p, 1e-12, 'magnitude Cr p A/m');
  assert.ok(a[0] * sun.sHat[0] + a[1] * sun.sHat[1] + a[2] * sun.sHat[2] < 0, 'away from the Sun');
  assert.ok(inShadow(E.radius, ...dark, sun.sHat) && !inShadow(E.radius, ...side, sun.sHat));
  assert.deepEqual(srpAccel(sun, E.radius, ...dark, 0.026, [0, 0, 0]), [0, 0, 0]);
  assert.ok(Math.hypot(...srpAccel(sun, E.radius, ...side, 0.026, [0, 0, 0])) > 0, 'lit beside the planet');
  assert.deepEqual(srpSettings({ srp: false, srpCr: 1.5 }), {});
  assert.deepEqual(srpSettings({ srp: true, srpCr: '1.5', srpArea: 0 }), { srp: true, srpCr: 1.5 });
});

// a satellite in a 700 km orbit flown for 3 hours (about two orbits), with and without SRP
const flySat = (settings) => {
  const { vehicle } = TEMPLATE_BY_ID['satellite'].make();
  const m = probeOperationsMission(vehicle, { altitude: 700e3, inclination: 51.6, duration: 3 * 3600 });
  m.events = []; m.objective = { type: 'survive', duration: 3 * 3600 }; m.maxTime = 4 * 3600;
  const sim = new Simulation({ vehicle, mission: m, settings });
  while (!sim.finished && sim.t < 3 * 3600) sim.step();
  return { rec: buildRunRecord(sim), r: [sim.y[0], sim.y[1], sim.y[2]] };
};

test('SRP in the simulator: off is bit-identical, on moves a small satellite by a small amount and is labelled', () => {
  const base = flySat({}), off = flySat(srpSettings({ srp: false })), on = flySat({ srp: true, srpArea: 20 });
  assert.ok(!('srp' in off.rec.settings) && !('srpCr' in off.rec.settings), 'switch off is not even stored, so input fingerprints are unchanged');
  assert.equal(off.rec.fingerprint.results, base.rec.fingerprint.results);
  assert.deepEqual(off.r, base.r);
  assert.equal(base.rec.engine.gravity, 'point mass');
  assert.equal(on.rec.engine.gravity, 'point mass + solar radiation pressure');
  const d = Math.hypot(on.r[0] - base.r[0], on.r[1] - base.r[1], on.r[2] - base.r[2]);
  assert.ok(d > 0.1 && d < 5e3, `SRP moved the satellite ${d} m in 3 h`);   // ~1e-7..1e-6 m/s^2 -> metres to hundreds of metres
});
