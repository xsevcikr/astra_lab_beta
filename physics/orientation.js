// Official orientation of the Earth, the Moon and Mars (3.0): where the pole and the prime meridian point at a date, in ICRF (equatorial J2000) axes.
//
//  * Earth: IAU 2006 precession and the four largest nutation terms (the CIP coordinates X, Y of the IERS Conventions 2010, eq. 5.16 and tables 5.2a/b) and
//    the IAU 2000 Earth rotation angle of UT1. Left out: the smaller nutation terms (together under 0.2 arcsec, 6 m on the ground), the CIO locator s
//    (under 0.01 arcsec) and polar motion (0.3 arcsec, 10 m), which has to be measured and can not be predicted.
//  * Moon and Mars: pole (right ascension, declination) and prime meridian W of the IAU Working Group on Cartographic Coordinates and Rotational
//    Elements (Archinal et al. 2018, Celest. Mech. Dyn. Astr. 130:22; the Moon with its 13 libration terms from the 2009 report, the mean-Earth/polar-axis
//    frame that lunar maps use; Mars with the linear terms, its trigonometric terms are under 0.001 deg).
// Checked against ERFA (the IAU's own SOFA library) and against JPL Horizons in tests/orientation.test.js.
import { earthRotationAngle } from './time.js';

const D = Math.PI / 180, AS = D / 3600, DAY = 86400;

/** Earth: unit axes of the turning Earth. */
function earthAxes(t) {
  const T = t / (36525 * DAY);
  const Om = (125.04455501 - 1934.1362891 * T) * D, L2 = 2 * (218.3166 + 481267.8813 * T) * D, S2 = 2 * (280.4665 + 36000.7698 * T) * D;   // node of the Moon, twice the mean longitudes of Moon and Sun
  const X = (-0.016617 + T * (2004.191898 + T * (-0.4297829 - 0.19861834 * T)) - 6.844318 * Math.sin(Om) - 0.523908 * Math.sin(S2) - 0.090552 * Math.sin(L2) + 0.082169 * Math.sin(2 * Om)) * AS;
  const Y = (-0.006951 + T * (-0.025896 + T * (-22.4072747 + 0.00190059 * T)) + 9.205236 * Math.cos(Om) + 0.573033 * Math.cos(S2) + 0.097847 * Math.cos(L2) - 0.089618 * Math.cos(2 * Om)) * AS;
  const Z = Math.sqrt(1 - X * X - Y * Y), a = 1 / (1 + Z), th = earthRotationAngle(t), c = Math.cos(th), s = Math.sin(th);
  const u = [1 - a * X * X, -a * X * Y, -X], v = [-a * X * Y, 1 - a * Y * Y, -Y];   // directions of the celestial intermediate frame's x and y axes
  return [[c * u[0] + s * v[0], c * u[1] + s * v[1], c * u[2] + s * v[2]], [-s * u[0] + c * v[0], -s * u[1] + c * v[1], -s * u[2] + c * v[2]], [X, Y, Z]];
}

/** Axes from the IAU angles: pole right ascension and declination, prime meridian W [deg]. */
function fromAngles(ra, dec, w) {
  const a = ra * D, d = dec * D, W = w * D, ca = Math.cos(a), sa = Math.sin(a), cd = Math.cos(d), sd = Math.sin(d);
  const z = [cd * ca, cd * sa, sd], q = [-sa, ca, 0], m = [-sd * ca, -sd * sa, cd];   // pole; node of the equator on the ICRF equator; z x q
  const c = Math.cos(W), s = Math.sin(W);
  return [[c * q[0] + s * m[0], c * q[1] + s * m[1], c * q[2] + s * m[2]], [-s * q[0] + c * m[0], -s * q[1] + c * m[1], -s * q[2] + c * m[2]], z];
}

const MOON_E = [[125.045, -0.0529921], [250.089, -0.1059842], [260.008, 13.0120009], [176.625, 13.3407154], [357.529, 0.9856003], [311.589, 26.4057084], [134.963, 13.0649930],
  [276.617, 0.3287146], [34.226, 1.7484877], [15.134, -0.1589763], [119.743, 0.0036096], [239.961, 0.1643573], [25.053, 12.9590088]];
const MOON_RA = [-3.8787, -0.1204, 0.0700, -0.0172, 0, 0.0072, 0, 0, 0, -0.0052, 0, 0, 0.0043], MOON_DEC = [1.5419, 0.0239, -0.0278, 0.0068, 0, -0.0029, 0.0009, 0, 0, 0.0008, 0, 0, -0.0009];
const MOON_W = [3.5610, 0.1208, -0.0642, 0.0158, 0.0252, -0.0066, -0.0047, -0.0046, 0.0028, 0.0052, 0.0040, 0.0019, -0.0044];
/** IAU pole and prime meridian [deg] of the Moon or Mars at t [TDB s after J2000]: {ra, dec, w}; null for other bodies. */
export function iauAngles(id, t) {
  const d = t / DAY, T = d / 36525;
  if (id === 'mars') return { ra: 317.68143 - 0.1061 * T, dec: 52.88650 - 0.0609 * T, w: 176.630 + 350.89198226 * d };
  if (id !== 'moon') return null;
  let ra = 269.9949 + 0.0031 * T, dec = 66.5392 + 0.0130 * T, w = 38.3213 + 13.17635815 * d - 1.4e-12 * d * d;
  MOON_E.forEach(([e0, e1], i) => { const e = (e0 + e1 * d) * D; ra += MOON_RA[i] * Math.sin(e); dec += MOON_DEC[i] * Math.cos(e); w += MOON_W[i] * Math.sin(e); });
  return { ra, dec, w };
}

/** Body-fixed axes [x, y, z] in ICRF axes at t, or null when the body has no official model here. */
export function officialAxes(id, t) {
  if (id === 'earth') return earthAxes(t);
  const q = iauAngles(id, t);
  return q ? fromAngles(q.ra, q.dec, q.w) : null;
}
