// Ground track map helpers: date-line splitting, visibility circles, terminator, ISS-like track prediction, communication windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitTrack, coverageHalfAngleDeg, elevationDeg, circlePoints, centralAngleDeg, subsolarPoint, terminatorLats, predictTrack, j2Rates, ascendingNodes, commWindows, GROUND_STATIONS, stationsFor, trackFromTelemetry } from '../src/core/groundtrack.js';
import { getBody } from '../physics/bodies.js';
import { circularOrbitState, elementsFromState } from '../physics/orbital.js';
import { TelemetryRecorder } from '../physics/telemetry.js';
import { commWindowsForRun } from '../src/core/run-analysis.js';

const R = getBody('earth').radius, DEG = Math.PI / 180;

test('track is split at the date line with interpolated edge points', () => {
  const segs = splitTrack([[0, 170], [2, 178], [4, -176], [6, -170]]);
  assert.equal(segs.length, 2);
  assert.deepEqual(segs[0].at(-1).map((x) => +x.toFixed(6)), [2.666667, 180]);
  assert.deepEqual(segs[1][0].map((x) => +x.toFixed(6)), [2.666667, -180]);
  // westward crossing
  const w = splitTrack([[10, -179], [10, 179]]);
  assert.equal(w.length, 2); assert.equal(w[0].at(-1)[1], -180); assert.equal(w[1][0][1], 180);
  // no crossing, and gaps from non-finite samples
  assert.equal(splitTrack([[0, -10], [1, 10], [2, 30]]).length, 1);
  assert.equal(splitTrack([[0, 0], [NaN, NaN], [1, 1]]).length, 2);
});

test('visibility circle radius matches the textbook formula', () => {
  // SMAD (Wertz) form: sin(rho) = R / (R + h), sin(eta) = sin(rho) cos(eps), lambda = 90 - eps - eta
  const smad = (h, eps) => { const rho = Math.asin(R / (R + h)); return 90 - eps - Math.asin(Math.sin(rho) * Math.cos(eps * DEG)) / DEG; };
  for (const h of [200e3, 400e3, 800e3, 20200e3]) for (const e of [0, 5, 10, 30]) assert.ok(Math.abs(coverageHalfAngleDeg(h, R, e) - smad(h, e)) < 1e-9, `${h} ${e}`);
  // ISS at 400 km: horizon 19.8 deg (about 2 200 km of ground radius), 5 deg mask 15.4 deg, 10 deg mask 12.1 deg
  assert.ok(Math.abs(coverageHalfAngleDeg(400e3, R, 0) - 19.78) < 0.01);
  const l5 = coverageHalfAngleDeg(400e3, R, 5), l10 = coverageHalfAngleDeg(400e3, R, 10);
  assert.ok(Math.abs(l5 - 15.38) < 0.01, String(l5)); assert.ok(Math.abs(l10 - 12.08) < 0.01, String(l10));
  // GEO, 0 deg: 81.3 deg
  assert.ok(Math.abs(coverageHalfAngleDeg(35786e3, R, 0) - 81.3) < 0.1);
  // grows with altitude, shrinks with elevation mask, 0 on the ground
  assert.ok(coverageHalfAngleDeg(800e3, R, 5) > l5 && l10 < l5);
  assert.equal(coverageHalfAngleDeg(0, R, 5), 0);
  // consistency: a point on the circle edge is seen at exactly the minimum elevation
  const st = { lat: 28.57, lon: -80.65 };
  const edge = circlePoints(st.lat, st.lon, l5, 36);
  for (const [la, lo] of edge) { assert.ok(Math.abs(centralAngleDeg(st.lat, st.lon, la, lo) - l5) < 1e-6); assert.ok(Math.abs(elevationDeg(st, la, lo, 400e3, R) - 5) < 1e-6); }
});

test('visibility circle around a polar station wraps the pole', () => {
  const sval = GROUND_STATIONS.find((s) => s.id === 'sgs');
  const pts = circlePoints(sval.lat, sval.lon, coverageHalfAngleDeg(800e3, R, 5));
  const segs = splitTrack(pts);
  assert.ok(segs.length >= 2, 'crosses the date line');
  assert.ok(Math.min(...pts.map((p) => p[0])) > 50);   // whole circle stays in the far north
  assert.ok(pts.every((p) => p[1] >= -180 && p[1] <= 180));
});

test('built-in stations match the cited official coordinates', () => {
  const dms = (d, m, sec) => d + m / 60 + sec / 3600, at = (id) => GROUND_STATIONS.find((x) => x.id === id);
  const ref = { dss14: [dms(35, 25, 33.24312), dms(243, 6, 37.66244) - 360], dss43: [-dms(35, 24, 8.72724), dms(148, 58, 52.56231)], dss63: [dms(40, 25, 52.3551), dms(355, 45, 7.16924) - 360],
    sgs: [dms(78, 13, 51), dms(15, 23, 22)], wgs: [dms(37, 55, 28), -dms(75, 28, 35)], mgs: [-dms(77, 50, 21), dms(166, 40, 1)], asf: [dms(64, 51, 31), -dms(147, 51, 27)], wsc: [dms(32, 32, 27), -dms(106, 36, 44)] };
  for (const [id, [la, lo]] of Object.entries(ref)) { assert.ok(Math.abs(at(id).lat - la) < 1e-4 && Math.abs(at(id).lon - lo) < 1e-4, id); }
  assert.equal(GROUND_STATIONS.length, 12);
});

test('terminator follows the seasons (sub-solar latitude = Sun declination)', () => {
  const jan1 = subsolarPoint('earth', 0);            // 1 Jan 2000: declination about -23.0 deg
  assert.ok(Math.abs(jan1.lat + 23.0) < 0.3, String(jan1.lat));
  // 12:00 UT with the equation of time -3.3 min: the Sun is overhead 0.8 deg east of Greenwich (real GMST / rotation angle)
  assert.ok(Math.abs(jan1.lon - 0.83) < 0.3, String(jan1.lon));
  const jun = subsolarPoint('earth', 172 * 86400);  // ~21 June: +23.4
  assert.ok(Math.abs(jun.lat - 23.44) < 0.3, String(jun.lat));
  // the terminator passes 90 deg of arc from the sub-solar point everywhere
  const lons = [-180, -120, -60, 0, 60, 120, 180];
  terminatorLats(jun, lons).forEach((la, i) => assert.ok(Math.abs(centralAngleDeg(jun.lat, jun.lon, la, lons[i]) - 90) < 1e-6));
});

test('ISS-like orbit: ~15.5 orbits a day, J2 node regression adds ~0.3 deg/orbit to the westward shift', () => {
  const E = getBody('earth'), s = circularOrbitState(E.mu, R + 400e3, 51.64 * DEG, 0, 0);
  const shifts = (tr) => { const nd = ascendingNodes(tr); return { nd, d: nd.slice(1).map((x, i) => { let d = x.lon - nd[i].lon; if (d > 180) d -= 360; if (d < -180) d += 360; return d; }) }; };
  // two-body: shift = 360 deg * T / sidereal day = 23.20 deg at 400 km
  const kep = shifts(predictTrack('earth', s.r, s.v, 0, { duration: 86400, perOrbit: 360, j2: false }));
  const T0 = 2 * Math.PI * Math.sqrt((R + 400e3) ** 3 / E.mu);
  for (const d of kep.d) assert.ok(Math.abs(-d - (360 * T0) / E.rotationPeriod) < 0.02, `two-body shift ${d}`);
  // with J2 (default): shift = (earth rate - node rate) * nodal period; analytic secular rates (Vallado eq. 9-41)
  const tr = predictTrack('earth', s.r, s.v, 0, { duration: 86400, perOrbit: 360 });
  const { nd: nodes, d: dj } = shifts(tr);
  const el = elementsFromState(E.mu, s.r, s.v), { dRaan, dArgp, dM } = j2Rates(E, el);
  const Tn = (2 * Math.PI) / (el.n + dArgp + dM), expect = ((2 * Math.PI / E.rotationPeriod - dRaan) * Tn) / DEG;
  assert.ok(dRaan < 0 && Math.abs(dRaan / DEG * 86400 + 5.0) < 0.1, `node regression ${dRaan / DEG * 86400} deg/day`);
  for (const d of dj) assert.ok(Math.abs(-d - expect) < 0.02 && Math.abs(-d - 23.51) < 0.05, `J2 shift ${d} vs ${expect}`);
  assert.ok(Math.abs(nodes[1].t - nodes[0].t - Tn) < 2, 'nodal period');
  const perDay = 86400 / (nodes[1].t - nodes[0].t);
  assert.ok(Math.abs(perDay - 15.5) < 0.2, `orbits per day ${perDay}`);
  assert.ok(nodes.length >= 15 && nodes.length <= 16);
  // max latitude = inclination
  assert.ok(Math.abs(Math.max(...tr.lat) - 51.64) < 0.1);
  // pass prediction over Wallops: several passes, each a few minutes, never longer than the geometric maximum (~10 min at 5 deg)
  const wins = commWindows(tr, GROUND_STATIONS.filter((x) => x.id === 'wgs'), { radius: R, minElevDeg: 5 });
  assert.ok(wins.length >= 3 && wins.length <= 8, `passes ${wins.length}`);
  for (const w of wins) { assert.ok(w.duration > 0 && w.duration < 11 * 60, String(w.duration)); assert.ok(w.maxElev >= 5 && w.maxElev <= 90); }
  // sub-orbital or escaping states have no predicted track
  assert.equal(predictTrack('earth', [R + 100e3, 0, 0], [0, 2000, 0], 0), null);
});

test('communication windows from recorded telemetry (only samples around Earth)', () => {
  const tel = new TelemetryRecorder();
  const st = { id: 'x', name: 'X', lat: 0, lon: 0 };
  for (let k = 0; k <= 120; k++) tel.push({ t: k * 10, lat: 0, lon: -60 + k, alt: 400e3, primary: k > 110 ? 2 : 1 });
  const tr = trackFromTelemetry(tel, 'earth');
  assert.equal(tr.t.length, 111);
  const w = commWindows(tr, [st], { radius: R, minElevDeg: 5 });
  assert.equal(w.length, 1);
  const lam = coverageHalfAngleDeg(400e3, R, 5);
  assert.ok(Math.abs(w[0].duration - 2 * Math.floor(lam) * 10) <= 20, String(w[0].duration));
  assert.ok(Math.abs(w[0].maxElev - 90) < 1e-6);
  // run-analysis wrapper: the project's station first, Moon runs have no windows
  assert.equal(stationsFor({ groundStation: { lat: 1, lon: 2 } })[0].id, 'user');
  const rec = { environment: { body: 'earth', groundStation: { lat: 0, lon: 0, minElevationDeg: 5 } } };
  const ws = commWindowsForRun(rec, tel);
  assert.ok(ws.some((x) => x.station === 'user'));
  const moonTel = new TelemetryRecorder();
  for (let k = 0; k <= 20; k++) moonTel.push({ t: k * 10, lat: 0, lon: k, alt: 100e3, primary: 2 });
  assert.deepEqual(commWindowsForRun({ environment: { body: 'moon' } }, moonTel), []);
});

test('a real flight to orbit: track starts at the launch site, your station sees the launch, report has map and windows', async () => {
  const { designLauncher, buildProbe } = await import('../src/vehicles/builders.js');
  const { designVerifiedLauncher } = await import('../src/missions/tuner.js');
  const { buildRunRecord } = await import('../src/core/project.js');
  const { buildReport, reportToHTML, commWindowRows } = await import('../src/core/report.js');
  const r = await designVerifiedLauncher({ payloadVehicle: buildProbe({ mass: 100 }), targetAltitude: 200000 }, { designLauncher });
  assert.ok(r.ok);
  const record = buildRunRecord(r.sim), tel = r.sim.telemetry;
  const tr = trackFromTelemetry(tel, 'earth'), site = record.environment.site;
  assert.ok(Math.abs(tr.lat[0] - site.lat) < 0.05 && Math.abs(tr.lon[0] - site.lon) < 0.05, `${tr.lat[0]} ${tr.lon[0]}`);
  const mine = commWindowsForRun(record, tel).find((w) => w.station === 'user');
  assert.ok(mine && mine.start < 60 && mine.duration > 60, JSON.stringify(mine));
  const rep = buildReport(record, tel);
  assert.equal(rep.groundTrack.body, 'earth');
  assert.match(reportToHTML(rep), /Ground track and communication windows/);
  assert.ok(commWindowRows(rep.commWindows).every((row) => row.length === 5));
});
