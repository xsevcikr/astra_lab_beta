// Celestial body registry + analytic (Keplerian) ephemeris.
// New bodies can be added at runtime with registerBody(); every field below is a plain data value.
// Reference frames (2.7): the ROOT frame is the heliocentric ecliptic of J2000 (z = ecliptic north, x = vernal equinox). Orbit elements are
// referred to it. Every body also has its own inertial frame with +Z along its spin axis, given by the pole direction (right ascension and
// declination, IAU values) and turned from the root frame by frameMatrix(id). Earth's frame is the equatorial J2000 frame, so the Earth is
// tilted 23.44 deg against its orbit, and the Moon's orbit (5.145 deg to the ecliptic) is 18 to 29 deg from the Earth's equator, as in reality.
// bodyStateRelParent() returns the state in the PARENT's frame; bodyStateAbs() returns the heliocentric root-frame state.
// Body positions: the Earth, Moon and Mars come from the JPL DE440 ephemeris (physics/ephemeris.js, bundled offline, 1950-2100),
// with t = TDB seconds after J2000.0 (physics/time.js). Outside that span, for bodies without DE440 data, or with
// setEphemerisModel('kepler'), the two-body Kepler elements below are used (the Moon also has its secular node regression and
// apsidal advance). The orientation of the Earth, Moon and Mars at a date is the official one (physics/orientation.js).
import { DEG, AU, SOLAR_CONSTANT } from './constants.js';
import { Atmosphere, msisQuery } from './atmosphere.js';
import { ephemerisState, ephemerisCovers } from './ephemeris.js';
import { officialAxes } from './orientation.js';

/** dataSource: 'real' | 'estimated' | 'user' | 'fictional' (see documentation/DATA-LABELS.md) */
const BODY_DEFS = [
  {
    id: 'sun', name: 'Sun', type: 'star', parent: null, dataSource: 'real',
    mu: 1.32712440018e20, radius: 6.957e8, rotationPeriod: 2.19e6, atmosphere: { model: 'none' },
    surface: { temperature: 5772, albedo: 0, irFlux: 0, friction: 0.5, terrainAmplitude: 0 },
  },
  {
    id: 'earth', name: 'Earth', type: 'planet', parent: 'sun', dataSource: 'real',
    mu: 3.986004418e14, radius: 6378137, j2: 1.08263e-3, j3: -2.5327e-6, j4: -1.6196e-6, rotationPeriod: 86164.0905, pole: { ra: 0, dec: 90 }, rotation0: 280.46061837,   // ERA at J2000.0 UT1 (Kepler model); 'era' = IAU ERA of UT1 (DE440 model)
    orbit: { a: 1.495978707e11, e: 0.0167086, i: 0, raan: 0, argp: 102.94719, M0: 357.51716 }, ephemeris: 'earth',
    atmosphere: { model: 'us76', height: 150000, dragHeight: 1000000 },
    surface: { temperature: 288, tDay: 305, tNight: 275, albedo: 0.30, irFlux: 237, friction: 0.7, terrainAmplitude: 150, terrainWavelength: 30000 },
  },
  {
    id: 'moon', name: 'Moon', type: 'moon', parent: 'earth', dataSource: 'real',
    mu: 4.9028e12, radius: 1737400, rotationPeriod: 2360591.5, atmosphere: { model: 'none' },
    pole: { ra: 269.9949, dec: 66.5392 },   // IAU mean lunar pole (without the libration terms): within 0.03 deg of the ecliptic pole; the real axis is tilted 1.54 deg to it and precesses
    orbit: { a: 3.84399e8, e: 0.0549, i: 5.145, raan: 125.08, argp: 318.15, M0: 134.963, raanRate: -0.0529538, argpRate: 0.164357 }, ephemeris: 'moon',   // J2000 mean elements (Meeus), deg and deg/day; the node regresses once per 18.6 years

    surface: { temperature: 250, tDay: 390, tNight: 100, albedo: 0.12, irFlux: 1.3, friction: 0.55, rollingResistance: 0.16, roughness: 0.5, terrainAmplitude: 400, terrainWavelength: 20000, regolithCohesion: 500 },
  },
  {
    id: 'mars', name: 'Mars', type: 'planet', parent: 'sun', dataSource: 'real',
    mu: 4.2828372e13, radius: 3389500, j2: 1.96045e-3, rotationPeriod: 88642.66, pole: { ra: 317.68143, dec: 52.8865 },
    orbit: { a: 2.279392e11, e: 0.0934, i: 1.85, raan: 49.558, argp: 286.483, M0: 19.4125 }, ephemeris: 'mars',
    atmosphere: { model: 'glenn-mars', height: 120000 },
    surface: { temperature: 210, tDay: 280, tNight: 150, albedo: 0.25, irFlux: 55, friction: 0.6, rollingResistance: 0.13, roughness: 0.4, terrainAmplitude: 500, terrainWavelength: 15000, regolithCohesion: 800 },
  },
];

const registry = new Map();

/** Rows of the rotation root -> body frame for a pole {ra, dec} [deg, J2000 equatorial]. z = pole, x = ascending node of the body's equator on the ecliptic. null = same axes as the root frame. */
function poleFrame(pole) {
  if (!pole) return null;
  const ra = pole.ra * DEG, dec = pole.dec * DEG, eps = OBLIQUITY_J2000 * DEG;
  const ex = Math.cos(dec) * Math.cos(ra), ey = Math.cos(dec) * Math.sin(ra), ez = Math.sin(dec);                 // pole in equatorial axes
  const zb = [ex, ey * Math.cos(eps) + ez * Math.sin(eps), -ey * Math.sin(eps) + ez * Math.cos(eps)];                // ... in ecliptic (root) axes
  let xb = [zb[1], -zb[0], 0]; const xl = Math.hypot(xb[0], xb[1]); xb = xl > 1e-12 ? [xb[0] / xl, xb[1] / xl, 0] : [1, 0, 0];   // z_b x z_root
  const yb = [zb[1] * xb[2] - zb[2] * xb[1], zb[2] * xb[0] - zb[0] * xb[2], zb[0] * xb[1] - zb[1] * xb[0]];
  return [xb, yb, zb];
}
export const OBLIQUITY_J2000 = 23.4392911;   // deg, mean obliquity of the ecliptic at J2000 (IAU 2006)
/** A vector given in the root (ecliptic) axes, written in the axes of body `id`. */
export function fromRoot(id, v) {
  const f = registry.get(id)?.frame;
  return f ? [f[0][0] * v[0] + f[0][1] * v[1] + f[0][2] * v[2], f[1][0] * v[0] + f[1][1] * v[1] + f[1][2] * v[2], f[2][0] * v[0] + f[2][1] * v[1] + f[2][2] * v[2]] : v;
}
/** A vector in the axes of body `id`, written in the root (ecliptic) axes. */
export function toRoot(id, v) {
  const f = registry.get(id)?.frame;
  return f ? [f[0][0] * v[0] + f[1][0] * v[1] + f[2][0] * v[2], f[0][1] * v[0] + f[1][1] * v[1] + f[2][1] * v[2], f[0][2] * v[0] + f[1][2] * v[1] + f[2][2] * v[2]] : v;
}
/** Re-express a vector from the axes of body `from` in the axes of body `to`. */
export const convertFrame = (from, to, v) => (from === to ? v : fromRoot(to, toRoot(from, v)));

export function registerBody(def) {
  const b = { ...def };
  b.atmosphereModel = new Atmosphere(def.atmosphere);
  b.omega = def.rotationPeriod ? (2 * Math.PI) / def.rotationPeriod : 0;
  b.gravity = def.mu / (def.radius * def.radius);
  if (def.orbit) {
    const o = def.orbit;
    const perDay = DEG / 86400;
    b.elements = { a: o.a, e: o.e, i: o.i * DEG, raan: o.raan * DEG, argp: o.argp * DEG, M0: o.M0 * DEG, raanRate: (o.raanRate ?? 0) * perDay, argpRate: (o.argpRate ?? 0) * perDay };
  }
  b.frame = poleFrame(def.pole);
  b.children = [];
  registry.set(def.id, b);
  for (const other of registry.values()) other.children = [...registry.values()].filter((c) => c.parent === other.id).map((c) => c.id);
  // sphere of influence radius (Laplace): a (m/M)^(2/5)
  for (const x of registry.values()) {
    if (x.parent && registry.has(x.parent) && x.elements) x.soi = x.elements.a * Math.pow(x.mu / registry.get(x.parent).mu, 0.4);
    else x.soi = Infinity;
  }
  return b;
}
BODY_DEFS.forEach(registerBody);

export function getBody(id) {
  const b = registry.get(id);
  if (!b) throw new Error(`Unknown celestial body: ${id}`);
  return b;
}
export const listBodies = () => [...registry.values()];

/** Solve Kepler's equation M = E - e sin E for elliptic orbits (Newton iterations). */
export function solveKepler(M, e) {
  M = ((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let E = e < 0.8 ? M : Math.PI;
  for (let k = 0; k < 50; k++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-14) break;
  }
  return E;
}

/** Rotate perifocal vector into the reference frame using (raan, inc, argp). */
function perifocalToInertial(x, y, i, raan, argp) {
  const cO = Math.cos(raan), sO = Math.sin(raan), ci = Math.cos(i), si = Math.sin(i), cw = Math.cos(argp), sw = Math.sin(argp);
  const r11 = cO * cw - sO * sw * ci, r12 = -cO * sw - sO * cw * ci;
  const r21 = sO * cw + cO * sw * ci, r22 = -sO * sw + cO * cw * ci;
  const r31 = sw * si, r32 = cw * si;
  return [r11 * x + r12 * y, r21 * x + r22 * y, r31 * x + r32 * y];
}

// ---------- ephemeris model ----------
// 'de440' (default): JPL DE440 for bodies with an `ephemeris` key whose parent is the DE440 centre (Moon: Earth; planets: Sun), and the
// IAU Earth rotation angle of UT1. 'kepler': the analytic elements and the uniform rotation of 2.7 and earlier, for reproducing old runs.
const DE440_CENTRE = { moon: 'earth', earth: 'sun', mars: 'sun', venus: 'sun', jupiter: 'sun', saturn: 'sun', emb: 'sun' };
let ephemerisModel = 'de440';
export function setEphemerisModel(m) { if (m !== 'de440' && m !== 'kepler') throw new Error(`Unknown ephemeris model: ${m}`); ephemerisModel = m; }
export const getEphemerisModel = () => ephemerisModel;
/** Which model gives this body's position at time t: 'de440' | 'kepler' | 'fixed'. */
export function ephemerisSource(id, t) {
  const b = getBody(id);
  if (!b.parent) return 'fixed';
  return ephemerisModel === 'de440' && b.ephemeris && DE440_CENTRE[b.ephemeris] === b.parent && ephemerisCovers(t) ? 'de440' : (b.elements ? 'kepler' : 'fixed');
}

/** Position & velocity of a body relative to its parent at time t [TDB s after J2000], written in the parent's own axes. */
export function bodyStateRelParent(id, t) {
  const b = getBody(id);
  if (!b.parent) return { r: [0, 0, 0], v: [0, 0, 0] };
  if (ephemerisSource(id, t) === 'de440') {
    const s = ephemerisState(b.ephemeris, t);   // root (ecliptic) axes
    if (s) return { r: fromRoot(b.parent, s.r), v: fromRoot(b.parent, s.v) };
  }
  if (!b.elements) return { r: [0, 0, 0], v: [0, 0, 0] };
  const p = getBody(b.parent);
  const { a, e, i, M0 } = b.elements;
  const raan = b.elements.raan + b.elements.raanRate * t, argp = b.elements.argp + b.elements.argpRate * t;
  const n = Math.sqrt(p.mu / (a * a * a));
  const E = solveKepler(M0 + (n - b.elements.raanRate - b.elements.argpRate) * t, e);   // the mean longitude keeps advancing at n while the node and perigee turn
  const cE = Math.cos(E), sE = Math.sin(E);
  const rr = a * (1 - e * cE);
  const xp = a * (cE - e), yp = a * Math.sqrt(1 - e * e) * sE;
  const f = (Math.sqrt(p.mu * a) / rr);
  const vxp = -f * sE, vyp = f * Math.sqrt(1 - e * e) * cE;
  // elements are referred to the ecliptic; the result is written in the parent's own axes (Earth: equatorial)
  return { r: fromRoot(p.id, perifocalToInertial(xp, yp, i, raan, argp)), v: fromRoot(p.id, perifocalToInertial(vxp, vyp, i, raan, argp)) };
}

/** Heliocentric (root frame) state of a body. */
export function bodyStateAbs(id, t) {
  let r = [0, 0, 0], v = [0, 0, 0];
  let cur = getBody(id);
  while (cur.parent) {
    const s = bodyStateRelParent(cur.id, t), sr = toRoot(cur.parent, s.r), sv = toRoot(cur.parent, s.v);
    r = [r[0] + sr[0], r[1] + sr[1], r[2] + sr[2]];
    v = [v[0] + sv[0], v[1] + sv[1], v[2] + sv[2]];
    cur = getBody(cur.parent);
  }
  return { r, v };
}

/** Distance from the Sun [m] for the body (used for insolation). */
export function solarDistance(id, t) {
  let cur = getBody(id);
  while (cur.parent && cur.parent !== 'sun') cur = getBody(cur.parent);
  const s = bodyStateAbs(cur.id, t).r;
  return Math.hypot(s[0], s[1], s[2]);
}
export function solarFlux(id, t) {
  const d = solarDistance(id, t);
  return d > 0 ? SOLAR_CONSTANT * (AU / d) ** 2 : SOLAR_CONSTANT;
}
/** Unit vector from body-centred inertial origin toward the Sun (parent-frame approximation). */
export function sunDirection(id, t) {
  const b = getBody(id);
  if (id === 'sun') return [1, 0, 0];
  const s = bodyStateAbs(id, t).r; // heliocentric position of the body (root frame)
  const l = Math.hypot(s[0], s[1], s[2]) || 1;
  return fromRoot(id, [-s[0] / l, -s[1] / l, -s[2] / l]);   // written in the body's own axes, like its surface points
}

// ---------- body-fixed <-> inertial ----------
// 3.0: the official orientation of each body at any date (physics/orientation.js): Earth with IAU 2006 precession and the main nutation terms, the Moon
// and Mars with the pole and prime meridian of the IAU working group. The inertial frames above do not move; the body turns inside them. With
// setEphemerisModel('kepler'), and for any other body, the old model is used: a uniform spin about the frame's z axis.
const _axes = new Map();
/** The body-fixed axes [x (prime meridian), y, z (north pole)] at time t [TDB s after J2000], written in the body's inertial frame. */
export function bodyAxes(id, t) {
  const c = _axes.get(id);
  if (c && c.t === t && c.m === ephemerisModel) return c.A;
  let A;
  const J = ephemerisModel === 'de440' ? officialAxes(id, t) : null;                    // in ICRF (equatorial J2000) axes
  if (J) A = J.map((a) => (id === 'earth' ? a : fromRoot(id, toRoot('earth', a))));
  else { const b = getBody(id), th = (b.rotation0 ?? 0) * DEG + b.omega * t, cs = Math.cos(th), sn = Math.sin(th); A = [[cs, sn, 0], [-sn, cs, 0], [0, 0, 1]]; }
  _axes.set(id, { t, m: ephemerisModel, A });
  return A;
}
/** Rotation angle [rad] of the body's prime meridian from its frame's x axis at time t [TDB s after J2000]. */
export function rotationAngle(id, t, theta0 = 0) {
  const x = bodyAxes(id, t)[0];
  return theta0 + Math.atan2(x[1], x[0]);
}
/** Where a vector fixed to the turning body at time t0 points at time t1 (both in the body's inertial frame). */
export function turnWithBody(id, v, t0, t1) {
  const A = bodyAxes(id, t0), f = A.map((a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2]), B = bodyAxes(id, t1);
  return [0, 1, 2].map((k) => f[0] * B[0][k] + f[1] * B[1][k] + f[2] * B[2][k]);
}
/** Inertial position of a surface point (lat, lon in radians, radius r). */
export function surfacePointInertial(id, lat, lon, t, radius) {
  const R = radius ?? getBody(id).radius, A = bodyAxes(id, t);
  const x = R * Math.cos(lat) * Math.cos(lon), y = R * Math.cos(lat) * Math.sin(lon), z = R * Math.sin(lat);
  return [x * A[0][0] + y * A[1][0] + z * A[2][0], x * A[0][1] + y * A[1][1] + z * A[2][1], x * A[0][2] + y * A[1][2] + z * A[2][2]];
}
/** Spin vector [rad/s] at time t, in the body's inertial frame. */
export function spinVector(id, t) { const w = getBody(id).omega, z = bodyAxes(id, t)[2]; return [w * z[0], w * z[1], w * z[2]]; }
/** Velocity of the co-rotating surface (atmosphere) at inertial position r and time t. */
export function corotationVelocity(id, r, t) {
  const w = spinVector(id, t);
  return [w[1] * r[2] - w[2] * r[1], w[2] * r[0] - w[0] * r[2], w[0] * r[1] - w[1] * r[0]];
}
/** Latitude, longitude (body fixed), radius from inertial position. */
export function latLonFromInertial(id, r, t) {
  const A = bodyAxes(id, t), f = A.map((a) => a[0] * r[0] + a[1] * r[1] + a[2] * r[2]);
  const rr = Math.hypot(r[0], r[1], r[2]);
  return { lat: Math.asin(Math.max(-1, Math.min(1, f[2] / rr))), lon: Math.atan2(f[1], f[0]), r: rr };
}
/**
 * 2.9: NRLMSISE-00 sample at position r in the Earth's equatorial J2000 frame at tAbs [s from J2000], space weather sw = {f107, f107a, ap}.
 * Longitude from the Earth rotation angle, local solar time from the hour angle of the Sun (12 h under the Sun), day and UT from tAbs.
 */
const _sunQ = { k: NaN, ra: 0 };
export function msisAtPosition(r, tAbs, sw) {
  const k = Math.floor(tAbs / 600);   // shortcut: Sun direction refreshed every 10 min (0.04 deg of local time), enough for density
  if (k !== _sunQ.k) { const s = sunDirection('earth', k * 600); _sunQ.k = k; _sunQ.ra = Math.atan2(s[1], s[0]); }
  const ll = latLonFromInertial('earth', r, tAbs);
  const lst = (((12 + (Math.atan2(r[1], r[0]) - _sunQ.ra) * 12 / Math.PI) % 24) + 24) % 24;
  return msisQuery(ll.r - getBody('earth').radius, ll.lat, ll.lon, lst, tAbs, sw);
}
/** Local east/north/up unit vectors at inertial position r. */
export function localFrame(r) {
  const rr = Math.hypot(r[0], r[1], r[2]);
  const up = [r[0] / rr, r[1] / rr, r[2] / rr];
  let east = [-up[1], up[0], 0];
  const el = Math.hypot(east[0], east[1]);
  if (el < 1e-9) east = [0, 1, 0]; else east = [east[0] / el, east[1] / el, 0];
  const north = [up[1] * east[2] - up[2] * east[1], up[2] * east[0] - up[0] * east[2], up[0] * east[1] - up[1] * east[0]];
  return { up, east, north };
}

export const LAUNCH_SITES = [
  { id: 'cape', name: 'Cape Canaveral (28.57°N, 80.65°W)', body: 'earth', lat: 28.573, lon: -80.649, dataSource: 'real' },
  { id: 'kourou', name: 'Kourou (5.24°N, 52.77°W)', body: 'earth', lat: 5.236, lon: -52.775, dataSource: 'real' },
  { id: 'equator', name: 'Generic equatorial site (0°N, 0°E)', body: 'earth', lat: 0, lon: 0, dataSource: 'fictional' },
  { id: 'polar', name: 'Generic high-latitude site (65°N)', body: 'earth', lat: 65, lon: 20, dataSource: 'fictional' },
  { id: 'moon-site', name: 'Generic lunar site (0°N, 0°E)', body: 'moon', lat: 0, lon: 0, dataSource: 'fictional' },
  { id: 'mars-site', name: 'Generic Mars site (18°N, 77°E)', body: 'mars', lat: 18, lon: 77, dataSource: 'fictional' },
];

/** Sun elevation above the local horizon [deg] at a surface point and time. */
export function sunElevationDeg(id, latRad, lonRad, t) {
  const p = surfacePointInertial(id, latRad, lonRad, t, 1);
  const sd = sunDirection(id, t);
  return (Math.asin(Math.max(-1, Math.min(1, p[0] * sd[0] + p[1] * sd[1] + p[2] * sd[2]))) * 180) / Math.PI;
}
/** First time (s) at or after `from` at which the Sun is between [lo, hi] degrees above the horizon and rising (morning). */
export function findMorningEpoch(id, latRad, lonRad, { lo = 35, hi = 45, from = 0, span = null } = {}) {
  const b = getBody(id);
  const T = span ?? Math.max(2 * Math.PI / Math.max(b.omega, 1e-12), 1) * 1.05;
  const dt = Math.max(T / 6000, 20);
  let prev = sunElevationDeg(id, latRad, lonRad, from);
  for (let t = from + dt; t < from + T; t += dt) {
    const e = sunElevationDeg(id, latRad, lonRad, t);
    if (e >= lo && e <= hi && e > prev) return t;
    prev = e;
  }
  return from;
}
