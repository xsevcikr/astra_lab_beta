// Ground track: pure helpers for the 2D world map (telemetry lat/lon -> map lines), ground-station visibility, the day/night
// terminator, predicted future track and communication windows. No DOM; the map itself is drawn by ui/lib/groundmap.js.
import { getBody, latLonFromInertial, sunDirection, listBodies } from '../../physics/bodies.js';
import { propagateKepler, elementsFromState } from '../../physics/orbital.js';

const DEG = Math.PI / 180;

/**
 * Real tracking stations (antenna reference points, geodetic WGS 84, rounded to 0.0001 deg = about 10 m). Verified sources:
 * DSN: JPL DSN Telecommunications Link Design Handbook 810-005, module 301 Rev. K (2016), Table 5 "Geodetic Coordinates for DSN
 *      Stations With Respect to the WGS 84 Ellipsoid" (DSS 14: 35 25 33.24 N, 243 6 37.66 E; DSS 43: 35 24 8.73 S, 148 58 52.56 E;
 *      DSS 63: 40 25 52.36 N, 355 45 7.17 E). https://deepspace.jpl.nasa.gov/dsndocs/810-005/301/301K.pdf
 * NSN: NASA GSFC 453-NENUG Near Earth Network Users' Guide Rev. 4 (2019), station "Location" lines: SG1 Svalbard 78 13 51 N 15 23 22 E,
 *      WG1 Wallops 37 55 28 N 75 28 35 W, MG1 McMurdo 77 50 21 S 166 40 01 E, AS1 Fairbanks (ASF) 64 51 31 N 147 51 27 W,
 *      WS1 White Sands 32 32 27 N 106 36 44 W. https://explorers.larc.nasa.gov/2021APMIDEX/pdf_files/453-UG-002905.pdf
 * ESTRACK: NAIF/ESA frame kernel estrack_v01.tf (positions from ESA; 0.001 deg). https://naif.jpl.nasa.gov/pub/naif/JUICE/kernels/fk/estrack_v01.tf
 */
export const GROUND_STATIONS = [
  { id: 'dss14', name: 'Goldstone (DSN)', net: 'DSN', lat: 35.4259, lon: -116.8895 },
  { id: 'dss63', name: 'Madrid (DSN)', net: 'DSN', lat: 40.4312, lon: -4.2480 },
  { id: 'dss43', name: 'Canberra (DSN)', net: 'DSN', lat: -35.4024, lon: 148.9813 },
  { id: 'wsc', name: 'White Sands (NSN)', net: 'NSN', lat: 32.5408, lon: -106.6122 },
  { id: 'wgs', name: 'Wallops (NSN)', net: 'NSN', lat: 37.9244, lon: -75.4764 },
  { id: 'asf', name: 'Fairbanks (NSN)', net: 'NSN', lat: 64.8586, lon: -147.8575 },
  { id: 'sgs', name: 'Svalbard (NSN/KSAT)', net: 'NSN', lat: 78.2308, lon: 15.3894 },
  { id: 'mgs', name: 'McMurdo (NSN)', net: 'NSN', lat: -77.8392, lon: 166.6669 },
  { id: 'kir', name: 'Kiruna (ESTRACK)', net: 'ESTRACK', lat: 67.857, lon: 20.964 },
  { id: 'kou', name: 'Kourou (ESTRACK)', net: 'ESTRACK', lat: 5.251, lon: -52.805 },
  { id: 'nno', name: 'New Norcia (ESTRACK)', net: 'ESTRACK', lat: -31.048, lon: 116.192 },
  { id: 'mlg', name: 'Malargue (ESTRACK)', net: 'ESTRACK', lat: -35.776, lon: -69.398 },
];

/** The project's own station first, then the built-in list. */
export function stationsFor(env = {}) {
  const gs = env.groundStation;
  return gs && Number.isFinite(gs.lat) && Number.isFinite(gs.lon) ? [{ id: 'user', name: 'Your ground station', net: 'user', lat: gs.lat, lon: gs.lon }, ...GROUND_STATIONS] : [...GROUND_STATIONS];
}

const wrapLon = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;

/** Split a [[lat, lon], ...] line into segments that never jump across the map edge; edge points are interpolated on +/-180. */
export function splitTrack(points) {
  const segs = []; let cur = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) { if (cur.length) segs.push(cur); cur = []; continue; }
    const prev = cur[cur.length - 1];
    if (prev && Math.abs(p[1] - prev[1]) > 180) {
      const edge = prev[1] > 0 ? 180 : -180;                       // the side the line leaves through
      const lon2 = p[1] + (edge > 0 ? 360 : -360);                  // unwrapped next longitude
      const f = (edge - prev[1]) / ((lon2 - prev[1]) || 1);
      const latE = prev[0] + (p[0] - prev[0]) * f;
      cur.push([latE, edge]); segs.push(cur); cur = [[latE, -edge]];
    }
    cur.push(p);
  }
  if (cur.length) segs.push(cur);
  return segs;
}

/** Earth central angle [deg] of the visibility circle (textbook: lambda = acos(R cos(eps) / (R + h)) - eps). */
export function coverageHalfAngleDeg(alt, radius, minElevDeg = 0) {
  if (!(alt > 0)) return 0;
  const e = minElevDeg * DEG;
  return Math.max(0, (Math.acos((radius * Math.cos(e)) / (radius + alt)) - e) / DEG);
}

/** Great-circle central angle [deg] between two lat/lon points [deg]. */
export function centralAngleDeg(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * DEG, p2 = lat2 * DEG, dl = (lon2 - lon1) * DEG;
  return Math.acos(Math.max(-1, Math.min(1, Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(dl)))) / DEG;
}

/** Elevation [deg] of a craft at (lat, lon, alt) seen from a station on a sphere of `radius`. */
export function elevationDeg(st, lat, lon, alt, radius) {
  const g = centralAngleDeg(st.lat, st.lon, lat, lon) * DEG;
  if (g * radius < 2 && alt > -1) return 90;   // on or right above the station: the stored longitude is only good to about a metre
  return Math.atan2(Math.cos(g) - radius / (radius + alt), Math.sin(g)) / DEG;
}

/** Small circle of angular radius `angDeg` around (lat, lon) as [[lat, lon], ...] (closed). */
export function circlePoints(lat, lon, angDeg, n = 96) {
  const p = lat * DEG, l = lon * DEG, d = angDeg * DEG, out = [];
  for (let k = 0; k <= n; k++) {
    const b = (2 * Math.PI * k) / n;
    const p2 = Math.asin(Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(b));
    const l2 = l + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p), Math.cos(d) - Math.sin(p) * Math.sin(p2));
    out.push([p2 / DEG, wrapLon(l2 / DEG)]);
  }
  return out;
}

/** Sub-solar point [deg] on body `id` at absolute time t (uses the body's real spin axis, so it moves with the seasons). */
export function subsolarPoint(id, t) {
  const ll = latLonFromInertial(id, sunDirection(id, t), t);
  return { lat: ll.lat / DEG, lon: ll.lon / DEG };
}

/** Terminator latitude [deg] at each longitude in `lons` for a sub-solar point (points where the Sun is on the horizon). */
export function terminatorLats(sub, lons) {
  const ps = Math.max(Math.abs(sub.lat), 1e-6) * Math.sign(sub.lat || 1) * DEG;   // equinox: the terminator is a meridian pair, keep it finite
  return lons.map((lon) => Math.atan(-Math.cos((lon - sub.lon) * DEG) / Math.tan(ps)) / DEG);
}

/** Track samples of one body from telemetry: {t, lat, lon, alt} arrays (samples flown around another body are dropped). */
export function trackFromTelemetry(tel, bodyId) {
  const n = tel?.count ?? 0, out = { t: [], lat: [], lon: [], alt: [] };
  if (!n) return out;
  const idx = listBodies().findIndex((b) => b.id === bodyId);
  const T = tel.column('t'), LA = tel.column('lat'), LO = tel.column('lon'), AL = tel.column('alt'), PR = tel.column('primary');
  for (let i = 0; i < n; i++) { if (Math.round(PR[i]) !== idx) continue; out.t.push(T[i]); out.lat.push(LA[i]); out.lon.push(LO[i]); out.alt.push(AL[i]); }
  return out;
}

/**
 * Predicted ground track from the state (r, v in the body's inertial frame, +Z = spin axis) at absolute time t0: two-body Kepler
 * motion plus the secular J2 drifts of the node, perigee and mean anomaly (Vallado, Fundamentals of Astrodynamics, 4th ed., eq. 9-41),
 * so an ISS-like track regresses westward like the real one. j2: false gives pure two-body. Display only.
 * Returns {t (relative), lat, lon, alt} arrays, or null when the orbit is not closed or dips into the surface.
 */
export function predictTrack(bodyId, r, v, t0, { orbits = 2, perOrbit = 180, duration = null, j2 = true } = {}) {
  const b = getBody(bodyId);
  const el = elementsFromState(b.mu, r, v);
  if (!(el.e < 1) || !(el.rp > b.radius) || !Number.isFinite(el.period)) return null;
  const { dRaan, dArgp, dM } = j2Rates(b, el, j2);
  const span = duration ?? orbits * el.period, n = Math.max(2, Math.ceil((span / el.period) * perOrbit));
  const hu = [el.hVec[0] / el.h, el.hVec[1] / el.h, el.hVec[2] / el.h];
  const out = { t: [], lat: [], lon: [], alt: [] };
  for (let k = 0; k <= n; k++) {
    const dt = (span * k) / n;
    let p = propagateKepler(b.mu, r, v, dt * (1 + dM / el.n)).r;            // mean-motion correction = a slightly faster clock
    p = rotate(rotate(p, hu, dArgp * dt), [0, 0, 1], dRaan * dt);            // perigee turns in the plane, the plane turns about the pole
    const ll = latLonFromInertial(bodyId, p, t0 + dt);
    out.t.push(dt); out.lat.push(ll.lat / DEG); out.lon.push(ll.lon / DEG); out.alt.push(ll.r - b.radius);
  }
  return out;
}

/** Secular J2 rates [rad/s] of the node, argument of perigee and mean anomaly (0 when the body has no J2 or j2 is off). */
export function j2Rates(b, el, on = true) {
  const J2 = on ? b.j2 ?? 0 : 0;
  if (!J2) return { dRaan: 0, dArgp: 0, dM: 0 };
  const k = 1.5 * el.n * J2 * (b.radius / el.p) ** 2, c = Math.cos(el.i);
  return { dRaan: -k * c, dArgp: 0.5 * k * (5 * c * c - 1), dM: 0.5 * k * Math.sqrt(1 - el.e * el.e) * (3 * c * c - 1) };
}

/** Rodrigues rotation of vector p by angle a about unit axis u. */
function rotate(p, u, a) {
  if (!a) return p;
  const c = Math.cos(a), s = Math.sin(a), d = (u[0] * p[0] + u[1] * p[1] + u[2] * p[2]) * (1 - c);
  return [p[0] * c + (u[1] * p[2] - u[2] * p[1]) * s + u[0] * d, p[1] * c + (u[2] * p[0] - u[0] * p[2]) * s + u[1] * d, p[2] * c + (u[0] * p[1] - u[1] * p[0]) * s + u[2] * d];
}

/** Times [s] at which the track crosses the equator northbound, with the longitude there. */
export function ascendingNodes(track) {
  const out = [];
  for (let i = 1; i < track.t.length; i++) {
    const a = track.lat[i - 1], c = track.lat[i];
    if (a < 0 && c >= 0) {
      const f = -a / (c - a); let dl = track.lon[i] - track.lon[i - 1]; if (dl > 180) dl -= 360; else if (dl < -180) dl += 360;
      out.push({ t: track.t[i - 1] + f * (track.t[i] - track.t[i - 1]), lon: wrapLon(track.lon[i - 1] + f * dl) });
    }
  }
  return out;
}

/**
 * Communication windows: stretches where the craft is at least minElevDeg above a station's horizon.
 * track = {t, lat, lon, alt} arrays; returns [{station, name, start, end, duration, maxElev}] sorted by start.
 */
export function commWindows(track, stations, { radius, minElevDeg = 5 } = {}) {
  const out = [];
  for (const st of stations) {
    let open = null;
    for (let i = 0; i < track.t.length; i++) {
      const el = track.alt[i] > -1 ? elevationDeg(st, track.lat[i], track.lon[i], track.alt[i], radius) : -90;
      if (el >= minElevDeg) { if (!open) open = { station: st.id, name: st.name, start: track.t[i], maxElev: el }; open.end = track.t[i]; open.maxElev = Math.max(open.maxElev, el); }
      else if (open) { out.push(open); open = null; }
    }
    if (open) out.push(open);
  }
  for (const w of out) w.duration = w.end - w.start;
  return out.sort((a, b) => a.start - b.start);
}
