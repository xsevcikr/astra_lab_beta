// Opt-in Falcon 9 first-stage return (physics/booster-recovery.js): RTLS and droneship landings, payload cost, expendable flight unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import './helpers.js';
import { runValidationFlight } from '../src/core/validation.js';
import { BoosterTrack } from '../physics/booster-recovery.js';

const fingerprint = (r) => {
  const s = r.sim.result.summary;
  const data = JSON.stringify({ rows: r.rows.map((x) => [x.id, x.sim]), end: r.sim.result.endTime, status: r.sim.result.status, steps: s.steps, orbit: s.finalOrbit, n: r.sim.telemetry.count, mass: s.finalMass });
  return createHash('sha256').update(data).digest('hex').slice(0, 16);
};

// Reference = the same flight on main WITHOUT the booster code: 74701e7dc497fb11 at 4451cda (2.8); a66a882fd0eaf441 at c5c2b7a
// (DE440 ephemeris and UT1 Earth rotation changed every Earth launch).
// 3.0 changed the flight itself (closed-loop second stage, nose drag, precession, official rotation), so the reference is now the 3.0 flight: any later change to an expendable flight shows up here.
test('expendable Falcon 9 validation flight is bit-identical to the same flight without booster recovery (3.0 reference)', () => {
  const r = runValidationFlight('falcon-9');
  assert.equal(fingerprint(r), '9612c7a9fd319a60');
  assert.equal(r.sim.result.summary.recovery, undefined);
  assert.equal(r.reached, true);
});

for (const mode of ['rtls', 'asds']) {
  test(`${mode}: the first stage flies its burns and lands upright, < 2 m/s, < 50 m from the target`, () => {
    const r = runValidationFlight('falcon-9', { recovery: mode });
    const rec = r.sim.result.summary.recovery;
    assert.ok(rec?.landed, `landed (${JSON.stringify({ ...rec, events: undefined })})`);
    assert.ok(rec.speed < 2, `touchdown speed ${rec.speed.toFixed(2)} m/s`);
    assert.ok(rec.error < 50, `landing error ${rec.error.toFixed(1)} m`);
    assert.ok(rec.tilt < 10, `tilt ${rec.tilt.toFixed(1)} deg`);
    assert.ok(rec.propLeft > 0 && rec.propLeft < rec.propAtSeparation, 'propellant left is positive and below the reserve');
    const names = rec.events.map((e) => e.name);
    for (const n of ['Entry burn start', 'Entry burn end', 'Landing burn start', 'Touchdown']) assert.ok(names.includes(n), n);
    if (mode === 'rtls') assert.ok(names.includes('Boostback burn start'));
    // the drawn track (same data as the run) reproduces the landing and stays on the ground afterwards
    const sep = r.sim.result.summary.separations.find((s) => s.debris?.recovery);
    const tr = new BoosterTrack(sep.debris);
    assert.equal(tr.report.t, rec.t);
    assert.ok(Math.abs(tr.stateAt(rec.t + 60).alt) < 1);
    assert.ok(r.metrics.landingT > 0 && r.rows.length > 0);
  });
}

test('the recovery reserve costs payload: 22.8 t still reaches orbit expendable, but not with RTLS or droneship recovery', () => {
  for (const mode of ['rtls', 'asds']) {
    const r = runValidationFlight('falcon-9', { recovery: mode, payloadKg: 22800 });
    assert.equal(r.metrics.reachedOrbit, 0, `${mode}: peak periapsis ${(r.metrics.peakPeriapsis / 1e3).toFixed(0)} km`);
    // the upper stage flies without the booster's reserve: the separated stage carries it
    const sep = r.sim.result.summary.separations.find((s) => s.group === 'stage1');
    assert.ok(sep.debris.recovery.prop > 0.9 * r.V.recovery[mode].reserve * 410900);
  }
});
