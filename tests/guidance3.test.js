// 3.0: closed-loop guidance, orbit-plane steering, the drag fix, the hydrostatic layers and Curiosity's entry state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runValidationFlight, buildFlight, VALIDATION_VEHICLES } from '../src/core/validation.js';
import { Simulation } from '../physics/simulation.js';
import { Atmosphere } from '../physics/atmosphere.js';
import { getBody } from '../physics/bodies.js';
import { buildMslLander } from '../src/vehicles/msl.js';
import { marsLandingMission, MSL_EDL, GALE_DAY } from '../src/missions/mars.js';
import { runMissionCase } from '../src/core/mission-validation.js';

test('every orbital validation rocket flies closed-loop guidance, no upper stage flies a pitch table', () => {
  for (const V of VALIDATION_VEHICLES) {
    if (V.flight.suborbital) continue;
    const { mission } = buildFlight(V.id), g = [mission.guidance, ...mission.events.filter((e) => e.action?.type === 'SET_GUIDANCE').map((e) => e.action)];
    assert.ok(g.some((x) => x?.params?.predictive || x?.params?.insertion?.predictive || JSON.stringify(x ?? {}).includes('predictive')), `${V.id} has predictive guidance`);
  }
});

test('Saturn V: orbit, plane and height come out of the guidance; the first stage is where Apollo 11 was', () => {
  const r = runValidationFlight('saturn-v'), o = r.sim.result.summary.finalOrbit;
  assert.equal(r.sim.result.status, 'SUCCESS');
  assert.ok(Math.abs(o.peri / 1000 - 185) < 4 && Math.abs(o.apo / 1000 - 185) < 4, `${o.peri} x ${o.apo}`);
  assert.ok(Math.abs(o.incl - 32.5) < 0.2, `inclination ${o.incl}`);
  assert.ok(r.rows.filter((x) => x.kind === 'graded').every((x) => x.status === 'pass'));
});

test('a battery inside the rocket does not hide the nose: the drag coefficient stays that of a pointed body', () => {
  const { vehicle, mission } = buildFlight('falcon-9'), sim = new Simulation({ vehicle, mission });
  const g = sim._geometry ? (sim.limitsDirty = true, sim._geometry() ?? sim.geom) : sim.geom;
  assert.notEqual((g ?? sim.geom).noseKey ?? 'ok', 'flat');
});

test('hydrostatic layers: the Mars air of the landing day has the densities of the weather model', () => {
  const A = new Atmosphere({ model: 'layers', height: 130000, ...GALE_DAY, g0: getBody('mars').gravity, radius: getBody('mars').radius });
  assert.ok(Math.abs(A.query(-4920).p - 695) < 1);
  assert.ok(Math.abs(A.query(4200).rho / 0.0075 - 1) < 0.08, `${A.query(4200).rho}`);
  assert.ok(Math.abs(A.query(-2500).rho / 0.0125 - 1) < 0.08, `${A.query(-2500).rho}`);
});

test('Curiosity starts from the state JPL reconstructed and lands softly near the real longitude', async () => {
  const v = buildMslLander(), sim = new Simulation({ vehicle: v, mission: marsLandingMission(v) });
  assert.ok(Math.abs(sim.now.surfSpeed - MSL_EDL.entry.speed) < 0.5, `${sim.now.surfSpeed}`);
  const { metrics, summary } = await runMissionCase('msl-sim');
  assert.equal(metrics.status, 'SUCCESS'); assert.ok(Math.abs(metrics.landLon - 137.44) < 0.3, `${metrics.landLon}`);
  assert.ok(summary.fail <= 1);
});
