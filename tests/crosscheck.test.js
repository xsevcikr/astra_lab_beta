// 3.0: independent checks. (1) JPL Horizons (DE441) vectors, typed in from the service; (2) other people's codes, values made by scripts/crosscheck.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bodyStateRelParent, bodyStateAbs, toRoot, latLonFromInertial, surfacePointInertial, bodyAxes, corotationVelocity } from '../physics/bodies.js';
import { officialAxes, iauAngles } from '../physics/orientation.js';
import { convertTime } from '../physics/time.js';
import { Atmosphere, msisQuery } from '../physics/atmosphere.js';
import { observedSpaceWeather } from '../physics/space-weather.js';
import { Simulation } from '../physics/simulation.js';
import { TEMPLATE_BY_ID } from '../data/templates.js';
import * as G from '../src/missions/generator.js';

const X = JSON.parse(readFileSync(new URL('./fixtures/crosscheck.json', import.meta.url), 'utf8'));
const J0 = Date.UTC(2000, 0, 1, 12), tdb = (y, m = 7, d = 16) => (Date.UTC(y, m - 1, d) - J0) / 1000;   // calendar date read as TDB, like Horizons
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Geometric vectors, km, ecliptic and equinox of J2000, 16 July of each year, 00:00 TDB. https://ssd.jpl.nasa.gov/horizons/ (DE441)
const HORIZONS = {
  moon: { 1969: [-254866.983732439, 313602.9728855977, 24922.88826601209], 1987: [373889.8408595873, 1063.51738439599, -3026.355495232066], 2005: [-293451.3200264618, -244388.605197189, -12703.68781010852],
    2023: [-21718.3991167278, 398221.4855477058, 31086.38619240219], 2050: [70319.46821352205, 383574.5371547404, -18025.53076476647] },
  mars: { 1969: [21901943.26364863, -214738246.8546643, -5036342.896066278], 1996: [100613213.9777421, 201244020.7373402, 1741561.215050101], 2023: [-247066957.1574741, 15718237.71910821, 6389886.867731715],
    2050: [113205784.9336627, -176273179.7480533, -6465224.05649852] },
  earth: { 1969: [61157354.89252427, -139214610.0014033, -9379.72000080347], 2023: [59227680.21000086, -140055445.8254229, 6660.382850185037] },
};
test('the Moon, Mars and the Earth are where JPL Horizons puts them', () => {
  let worstMoon = 0, worstPlanet = 0;
  for (const [y, v] of Object.entries(HORIZONS.moon)) worstMoon = Math.max(worstMoon, dist(toRoot('earth', bodyStateRelParent('moon', tdb(+y)).r).map((x) => x / 1000), v));
  for (const id of ['mars', 'earth']) for (const [y, v] of Object.entries(HORIZONS[id])) worstPlanet = Math.max(worstPlanet, dist(bodyStateAbs(id, tdb(+y)).r.map((x) => x / 1000), v));
  assert.ok(worstMoon < 1, `Moon off by ${worstMoon} km`);
  assert.ok(worstPlanet < 100, `planet off by ${worstPlanet} km`);
});

test('the turning Earth agrees with ERFA (IAU 2006/2000A) within 0.15 arcsec, 1969 to 2026', () => {
  for (const c of X.earthAxes) {
    const A = officialAxes('earth', convertTime(c.ut1Days * 86400, 'UT1', 'TDB'));
    for (let k = 0; k < 3; k++) assert.ok(dist(A[k], c.axes[k]) * 206265 < 0.15, `day ${c.ut1Days}, axis ${k}: ${dist(A[k], c.axes[k]) * 206265} arcsec`);
  }
});

test('Moon and Mars turn as the IAU says: the near side faces the Earth, Curiosity\'s entry point has JPL\'s longitude', () => {
  // the Earth stands over the middle of the near side, within the optical libration of 8 deg (longitude) and 7 deg (latitude)
  for (let d = -11000; d < 11000; d += 611) {
    const t = d * 86400, m = bodyStateRelParent('moon', t).r, A = bodyAxes('moon', t), e = toRoot('earth', m.map((x) => -x));
    const f = A.map((a) => { const r = toRoot('moon', a); return r[0] * e[0] + r[1] * e[1] + r[2] * e[2]; });
    assert.ok(Math.abs(Math.atan2(f[1], f[0])) < 8.2 * Math.PI / 180 && Math.abs(Math.asin(f[2] / Math.hypot(...f))) < 6.95 * Math.PI / 180, `day ${d}`);
  }
  const w = iauAngles('mars', 0); assert.deepEqual([w.ra, w.dec, w.w], [317.68143, 52.8865, 176.63]);
  const r = surfacePointInertial('mars', 0.1, 0.2, 1e8), l = latLonFromInertial('mars', r, 1e8);
  assert.ok(Math.abs(l.lat - 0.1) < 1e-12 && Math.abs(l.lon - 0.2) < 1e-12);
  // the ground velocity is the time derivative of the ground position
  const a = surfacePointInertial('earth', 0.5, 1, 8e8 - 1), b = surfacePointInertial('earth', 0.5, 1, 8e8 + 1), v = corotationVelocity('earth', surfacePointInertial('earth', 0.5, 1, 8e8), 8e8);
  assert.ok(dist(v, b.map((x, i) => (x - a[i]) / 2)) < 1e-3);
});

test('standard atmosphere against the ussa1976 package, NRLMSISE-00 against the original Fortran', () => {
  const A = new Atmosphere({ model: 'us76', height: 150000 });
  for (const p of X.us76) { const q = A.query(p.alt); for (const k of ['T', 'p', 'rho']) assert.ok(Math.abs(q[k] / p[k] - 1) < 0.002, `${p.alt} m ${k}: ${q[k]} vs ${p[k]}`); }
  for (const p of X.msis) {
    const t = (Date.parse(`${p.date}Z`) - J0) / 1000, h = new Date(`${p.date}Z`).getUTCHours(), lst = (h + p.lon / 15 + 24) % 24;
    const q = msisQuery(p.altKm * 1000, p.lat * Math.PI / 180, p.lon * Math.PI / 180, lst, t, p);
    assert.ok(Math.abs(q.rho / p.rho - 1) < 0.03, `${p.date} ${p.altKm} km: ${q.rho} vs ${p.rho}`);
  }
});

test('two orbits under every pull at once against SciPy with JPL\'s older DE421', () => {
  for (const o of X.orbits) {
    const { vehicle } = TEMPLATE_BY_ID.satellite.make();
    const m = G.probeOperationsMission(vehicle, { altitude: 1200e3, inclination: 60, duration: o.seconds });
    m.events = []; m.objective = { type: 'survive', duration: o.seconds }; m.maxTime = o.seconds; m.initial = { type: 'state', r: o.r, v: o.v, attitude: 'prograde' };
    m.environment = { ...m.environment, epoch: o.epoch };
    const sim = new Simulation({ vehicle, mission: m, settings: { thirdBody: true, j2: o.j2 } });
    while (!sim.finished) sim.run({ budgetMs: 60000 });
    // compare at the simulator's own time: carry the reference the last fraction of a step
    const dt = sim.t - o.seconds, ref = o.end.slice(0, 3).map((x, i) => x + o.end[3 + i] * dt), miss = dist([sim.y[0], sim.y[1], sim.y[2]], ref);
    assert.ok(Math.abs(dt) < 5 && miss < 200, `${o.name}: ${miss.toFixed(1)} m apart after ${(sim.t / 3600).toFixed(1)} h (dt ${dt})`); if (process.env.SHOW) console.log(o.name, miss, dt);
  }
});

test('the real Sun: quiet Apollo 11 day, the storms of March 1989 and May 2024, nothing outside the record', () => {
  const on = (y, m, d) => observedSpaceWeather(convertTime((Date.UTC(y, m - 1, d, 12) - J0) / 1000, 'UTC', 'TDB'));
  assert.equal(on(1969, 7, 16).date, '1969-07-16'); assert.ok(on(1969, 7, 16).ap < 20);
  assert.equal(on(1989, 3, 13).ap, 246); assert.equal(on(2024, 5, 11).ap, 271);
  assert.equal(on(1950, 1, 1), null); assert.equal(on(2050, 1, 1), null);
});
