// NRLMSISE-00 empirical atmosphere (Picone, Hedin, Drob, J. Geophys. Res. 107(A12), 1468, 2002): neutral temperature and
// densities of He, O, N2, O2, Ar, H, N and anomalous O from the ground to the exosphere, as functions of day of year, UT,
// position, local solar time, F10.7 (daily and 81-day mean) and Ap. Line-by-line port of the public-domain C release by
// Dominik Brodowski (release 20151122) of NRL's FORTRAN NRLMSISE-00.DIST17; the coefficient tables are in nrlmsise00-data.js.
// Units as in the C code: altitude km, number densities cm^-3, mass density g/cm^3, temperatures K (switch 0 = cgs).
// Not ported: GHP7 (output at a given pressure) and the "metric" switch; the caller converts units.
import { pt, pd, ps, pdl, ptm, pdm, ptl, pma, pavgm } from './nrlmsise00-data.js';

// shared state of the C version (PARMB, DMIX, MESO7, LPOLY common blocks)
let gsurf = 0, re = 0;
let dm04 = 0, dm16 = 0, dm28 = 0, dm32 = 0, dm40 = 0, dm01 = 0, dm14 = 0;
const meso_tn1 = [0, 0, 0, 0, 0], meso_tn2 = [0, 0, 0, 0], meso_tn3 = [0, 0, 0, 0, 0];
const meso_tgn1 = [0, 0], meso_tgn2 = [0, 0], meso_tgn3 = [0, 0];
let dfa = 0;
const plg = [new Array(9).fill(0), new Array(9).fill(0), new Array(9).fill(0), new Array(9).fill(0)];
let ctloc = 0, stloc = 0, c2tloc = 0, s2tloc = 0, s3tloc = 0, c3tloc = 0;
let apdf = 0;
const apt = [0, 0, 0, 0];
// scratch arrays (the model is not re-entrant, as in the C version): no allocation per call
const XS = new Array(10), YS = new Array(10), Y2 = new Array(10), U = new Array(10), T15 = new Array(15);

/** switches: 24 entries (0 = cgs units, 1..23 = model terms, 9 = -1 selects the 3-hour Ap history). Returns {sw, swc}. */
function tselec(switches) {
  const sw = new Array(24), swc = new Array(24);
  for (let i = 0; i < 24; i++) {
    if (i !== 9) { sw[i] = switches[i] === 1 ? 1 : 0; swc[i] = switches[i] > 0 ? 1 : 0; }
    else { sw[i] = switches[i]; swc[i] = switches[i]; }
  }
  return { sw, swc };
}

function glatf(lat) {
  const dgtr = 1.74533E-2, c2 = Math.cos(2.0 * dgtr * lat);
  gsurf = 980.616 * (1.0 - 0.0026373 * c2);
  re = 2.0 * gsurf / (3.085462E-6 + 2.27E-9 * c2) * 1.0E-5;
}

function ccor(alt, r, h1, zh) {
  let e = (alt - zh) / h1;
  if (e > 70) return Math.exp(0);
  if (e < -70) return Math.exp(r);
  e = r / (1.0 + Math.exp(e));
  return Math.exp(e);
}

function ccor2(alt, r, h1, zh, h2) {
  const e1 = (alt - zh) / h1, e2 = (alt - zh) / h2;
  if (e1 > 70 || e2 > 70) return Math.exp(0);
  if (e1 < -70 && e2 < -70) return Math.exp(r);
  return Math.exp(r / (1.0 + 0.5 * (Math.exp(e1) + Math.exp(e2))));
}

function scalh(alt, xm, temp) {
  const rgas = 831.4, g = gsurf / Math.pow(1.0 + alt / re, 2.0);
  return rgas * temp / (g * xm);
}

function dnet(dd, dm, zhm, xmm, xm) {
  let a = zhm / (xmm - xm);
  if (!(dm > 0 && dd > 0)) {
    if (dd === 0 && dm === 0) dd = 1;
    if (dm === 0) return dd;
    if (dd === 0) return dm;
  }
  const ylog = a * Math.log(dm / dd);
  if (ylog < -10) return dd;
  if (ylog > 10) return dm;
  a = dd * Math.pow(1.0 + Math.exp(ylog), 1.0 / a);
  return a;
}

function splini(xa, ya, y2a, n, x) {
  let yi = 0, klo = 0, khi = 1;
  while (x > xa[klo] && khi < n) {
    let xx = x;
    if (khi < n - 1) xx = x < xa[khi] ? x : xa[khi];
    const h = xa[khi] - xa[klo], a = (xa[khi] - xx) / h, b = (xx - xa[klo]) / h, a2 = a * a, b2 = b * b;
    yi += ((1.0 - a2) * ya[klo] / 2.0 + b2 * ya[khi] / 2.0 + ((-(1.0 + a2 * a2) / 4.0 + a2 / 2.0) * y2a[klo] + (b2 * b2 / 4.0 - b2 / 2.0) * y2a[khi]) * h * h / 6.0) * h;
    klo++; khi++;
  }
  return yi;
}

function splint(xa, ya, y2a, n, x) {
  let klo = 0, khi = n - 1;
  while (khi - klo > 1) { const k = (khi + klo) >> 1; if (xa[k] > x) khi = k; else klo = k; }
  const h = xa[khi] - xa[klo], a = (xa[khi] - x) / h, b = (x - xa[klo]) / h;
  return a * ya[klo] + b * ya[khi] + ((a * a * a - a) * y2a[klo] + (b * b * b - b) * y2a[khi]) * h * h / 6.0;
}

function spline(x, y, n, yp1, ypn, y2) {
  const u = U;
  if (yp1 > 0.99E30) { y2[0] = 0; u[0] = 0; }
  else { y2[0] = -0.5; u[0] = (3.0 / (x[1] - x[0])) * ((y[1] - y[0]) / (x[1] - x[0]) - yp1); }
  for (let i = 1; i < n - 1; i++) {
    const sig = (x[i] - x[i - 1]) / (x[i + 1] - x[i - 1]), p = sig * y2[i - 1] + 2.0;
    y2[i] = (sig - 1.0) / p;
    u[i] = (6.0 * ((y[i + 1] - y[i]) / (x[i + 1] - x[i]) - (y[i] - y[i - 1]) / (x[i] - x[i - 1])) / (x[i + 1] - x[i - 1]) - sig * u[i - 1]) / p;
  }
  let qn, un;
  if (ypn > 0.99E30) { qn = 0; un = 0; }
  else { qn = 0.5; un = (3.0 / (x[n - 1] - x[n - 2])) * (ypn - (y[n - 1] - y[n - 2]) / (x[n - 1] - x[n - 2])); }
  y2[n - 1] = (un - qn * u[n - 2]) / (qn * y2[n - 2] + 1.0);
  for (let k = n - 2; k >= 0; k--) y2[k] = y2[k] * y2[k + 1] + u[k];
}

const zeta = (zz, zl) => ((zz - zl) * (re + zl)) / (re + zz);

/** Lower-atmosphere temperature and density profiles. Returns {d, tz} (d = tz when xm == 0, as in the C code). */
function densm(alt, d0, xm, mn3, zn3, tn3, tgn3, mn2, zn2, tn2, tgn2) {
  const xs = XS, ys = YS, y2out = Y2, rgas = 831.4;
  let tz = 0, densm_tmp = d0;
  if (alt > zn2[0]) return { d: xm === 0 ? tz : d0, tz };
  // stratosphere / mesosphere temperature
  let z = alt > zn2[mn2 - 1] ? alt : zn2[mn2 - 1];
  let mn = mn2, z1 = zn2[0], z2 = zn2[mn - 1], t1 = tn2[0], t2 = tn2[mn - 1];
  let zg = zeta(z, z1), zgdif = zeta(z2, z1);
  for (let k = 0; k < mn; k++) { xs[k] = zeta(zn2[k], z1) / zgdif; ys[k] = 1.0 / tn2[k]; }
  let yd1 = -tgn2[0] / (t1 * t1) * zgdif, yd2 = -tgn2[1] / (t2 * t2) * zgdif * Math.pow((re + z2) / (re + z1), 2.0);
  spline(xs, ys, mn, yd1, yd2, y2out);
  let x = zg / zgdif, y = splint(xs, ys, y2out, mn, x);
  tz = 1.0 / y;
  if (xm !== 0.0) {
    const glb = gsurf / Math.pow(1.0 + z1 / re, 2.0), gamm = xm * glb * zgdif / rgas;
    let expl = gamm * splini(xs, ys, y2out, mn, x);
    if (expl > 50.0) expl = 50.0;
    densm_tmp = densm_tmp * (t1 / tz) * Math.exp(-expl);
  }
  if (alt > zn3[0]) return { d: xm === 0 ? tz : densm_tmp, tz };
  // troposphere / stratosphere temperature
  z = alt; mn = mn3; z1 = zn3[0]; z2 = zn3[mn - 1]; t1 = tn3[0]; t2 = tn3[mn - 1];
  zg = zeta(z, z1); zgdif = zeta(z2, z1);
  for (let k = 0; k < mn; k++) { xs[k] = zeta(zn3[k], z1) / zgdif; ys[k] = 1.0 / tn3[k]; }
  yd1 = -tgn3[0] / (t1 * t1) * zgdif; yd2 = -tgn3[1] / (t2 * t2) * zgdif * Math.pow((re + z2) / (re + z1), 2.0);
  spline(xs, ys, mn, yd1, yd2, y2out);
  x = zg / zgdif; y = splint(xs, ys, y2out, mn, x);
  tz = 1.0 / y;
  if (xm !== 0.0) {
    const glb = gsurf / Math.pow(1.0 + z1 / re, 2.0), gamm = xm * glb * zgdif / rgas;
    let expl = gamm * splini(xs, ys, y2out, mn, x);
    if (expl > 50.0) expl = 50.0;
    densm_tmp = densm_tmp * (t1 / tz) * Math.exp(-expl);
  }
  return { d: xm === 0 ? tz : densm_tmp, tz };
}

/** Thermosphere temperature and density profiles (Bates profile above za, spline below). Returns {d, tz}. */
function densu(alt, dlb, tinf, tlb, xm, alpha, zlb, s2, mn1, zn1, tn1, tgn1) {
  const rgas = 831.4, xs = XS, ys = YS, y2out = Y2;
  let tz, densu_temp, mn = 0, z1 = 0, t1 = 0, zgdif = 0, x = 0;
  const za = zn1[0];
  let z = alt > za ? alt : za;
  const zg2 = zeta(z, zlb);
  const tt = tinf - (tinf - tlb) * Math.exp(-s2 * zg2), ta = tt;
  tz = tt; densu_temp = tz;
  if (alt < za) {
    const dta = (tinf - ta) * s2 * Math.pow((re + zlb) / (re + za), 2.0);
    tgn1[0] = dta; tn1[0] = ta;
    z = alt > zn1[mn1 - 1] ? alt : zn1[mn1 - 1];
    mn = mn1; z1 = zn1[0];
    const z2 = zn1[mn - 1];
    t1 = tn1[0];
    const t2 = tn1[mn - 1], zg = zeta(z, z1);
    zgdif = zeta(z2, z1);
    for (let k = 0; k < mn; k++) { xs[k] = zeta(zn1[k], z1) / zgdif; ys[k] = 1.0 / tn1[k]; }
    const yd1 = -tgn1[0] / (t1 * t1) * zgdif, yd2 = -tgn1[1] / (t2 * t2) * zgdif * Math.pow((re + z2) / (re + z1), 2.0);
    spline(xs, ys, mn, yd1, yd2, y2out);
    x = zg / zgdif;
    tz = 1.0 / splint(xs, ys, y2out, mn, x);
    densu_temp = tz;
  }
  if (xm === 0) return { d: densu_temp, tz };
  // density above za
  let glb = gsurf / Math.pow(1.0 + zlb / re, 2.0);
  const gamma = xm * glb / (s2 * rgas * tinf);
  let expl = Math.exp(-s2 * gamma * zg2);
  if (expl > 50.0) expl = 50.0;
  if (tt <= 0) expl = 50.0;
  densu_temp = dlb * Math.pow(tlb / tt, 1.0 + alpha + gamma) * expl;
  if (alt >= za) return { d: densu_temp, tz };
  // density below za
  glb = gsurf / Math.pow(1.0 + z1 / re, 2.0);
  const gamm = xm * glb * zgdif / rgas;
  expl = gamm * splini(xs, ys, y2out, mn, x);
  if (expl > 50.0) expl = 50.0;
  if (tz <= 0) expl = 50.0;
  densu_temp = densu_temp * Math.pow(t1 / tz, 1.0 + alpha) * Math.exp(-expl);
  return { d: densu_temp, tz };
}

// 3-hour magnetic activity functions, eq. A24a-d
const g0 = (a, p) => a - 4.0 + (p[25] - 1.0) * (a - 4.0 + (Math.exp(-Math.sqrt(p[24] * p[24]) * (a - 4.0)) - 1.0) / Math.sqrt(p[24] * p[24]));
const sumex = (ex) => 1.0 + (1.0 - Math.pow(ex, 19.0)) / (1.0 - ex) * Math.pow(ex, 0.5);
const sg0 = (ex, p, ap) => (g0(ap[1], p) + (g0(ap[2], p) * ex + g0(ap[3], p) * ex * ex + g0(ap[4], p) * Math.pow(ex, 3.0)
  + (g0(ap[5], p) * Math.pow(ex, 4.0) + g0(ap[6], p) * Math.pow(ex, 12.0)) * (1.0 - Math.pow(ex, 8.0)) / (1.0 - ex))) / sumex(ex);

/** Legendre polynomials and local-time harmonics of globe7 (they depend only on the input: computed once per call). */
function lpoly(input, sw) {
  const dgtr = 1.74533E-2, hr = 0.2618, tloc = input.lst;
  const c = Math.sin(input.g_lat * dgtr), s = Math.cos(input.g_lat * dgtr), c2 = c * c, c4 = c2 * c2, s2 = s * s;
  plg[0][1] = c;
  plg[0][2] = 0.5 * (3.0 * c2 - 1.0);
  plg[0][3] = 0.5 * (5.0 * c * c2 - 3.0 * c);
  plg[0][4] = (35.0 * c4 - 30.0 * c2 + 3.0) / 8.0;
  plg[0][5] = (63.0 * c2 * c2 * c - 70.0 * c2 * c + 15.0 * c) / 8.0;
  plg[0][6] = (11.0 * c * plg[0][5] - 5.0 * plg[0][4]) / 6.0;
  plg[1][1] = s;
  plg[1][2] = 3.0 * c * s;
  plg[1][3] = 1.5 * (5.0 * c2 - 1.0) * s;
  plg[1][4] = 2.5 * (7.0 * c2 * c - 3.0 * c) * s;
  plg[1][5] = 1.875 * (21.0 * c4 - 14.0 * c2 + 1.0) * s;
  plg[1][6] = (11.0 * c * plg[1][5] - 6.0 * plg[1][4]) / 5.0;
  plg[2][2] = 3.0 * s2;
  plg[2][3] = 15.0 * s2 * c;
  plg[2][4] = 7.5 * (7.0 * c2 - 1.0) * s2;
  plg[2][5] = 3.0 * c * plg[2][4] - 2.0 * plg[2][3];
  plg[2][6] = (11.0 * c * plg[2][5] - 7.0 * plg[2][4]) / 4.0;
  plg[2][7] = (13.0 * c * plg[2][6] - 8.0 * plg[2][5]) / 5.0;
  plg[3][3] = 15.0 * s2 * s;
  plg[3][4] = 105.0 * s2 * s * c;
  plg[3][5] = (9.0 * c * plg[3][4] - 7.0 * plg[3][3]) / 2.0;
  plg[3][6] = (11.0 * c * plg[3][5] - 8.0 * plg[3][4]) / 3.0;

  if (!(sw[7] === 0 && sw[8] === 0 && sw[14] === 0)) {
    stloc = Math.sin(hr * tloc); ctloc = Math.cos(hr * tloc);
    s2tloc = Math.sin(2.0 * hr * tloc); c2tloc = Math.cos(2.0 * hr * tloc);
    s3tloc = Math.sin(3.0 * hr * tloc); c3tloc = Math.cos(3.0 * hr * tloc);
  }
}

/** G(L) function of the upper thermosphere. */
function globe7(p, input, flags) {
  const t = T15.fill(0), sw = flags.sw, swc = flags.swc;
  const sr = 7.2722E-5, dgtr = 1.74533E-2, dr = 1.72142E-2, hr = 0.2618;
  const tloc = input.lst;
  const cd32 = Math.cos(dr * (input.doy - p[31])), cd18 = Math.cos(2.0 * dr * (input.doy - p[17]));
  const cd14 = Math.cos(dr * (input.doy - p[13])), cd39 = Math.cos(2.0 * dr * (input.doy - p[38]));

  // F10.7 effect
  const df = input.f107 - input.f107A;
  dfa = input.f107A - 150.0;
  t[0] = p[19] * df * (1.0 + p[59] * dfa) + p[20] * df * df + p[21] * dfa + p[29] * Math.pow(dfa, 2.0);
  const f1 = 1.0 + (p[47] * dfa + p[19] * df + p[20] * df * df) * swc[1];
  const f2 = 1.0 + (p[49] * dfa + p[19] * df + p[20] * df * df) * swc[1];
  // time independent
  t[1] = (p[1] * plg[0][2] + p[2] * plg[0][4] + p[22] * plg[0][6]) + (p[14] * plg[0][2]) * dfa * swc[1] + p[26] * plg[0][1];
  t[2] = p[18] * cd32;                                         // symmetrical annual
  t[3] = (p[15] + p[16] * plg[0][2]) * cd18;                   // symmetrical semiannual
  t[4] = f1 * (p[9] * plg[0][1] + p[10] * plg[0][3]) * cd14;   // asymmetrical annual
  t[5] = p[37] * plg[0][1] * cd39;                             // asymmetrical semiannual
  if (sw[7]) {   // diurnal
    const t71 = (p[11] * plg[1][2]) * cd14 * swc[5], t72 = (p[12] * plg[1][2]) * cd14 * swc[5];
    t[6] = f2 * ((p[3] * plg[1][1] + p[4] * plg[1][3] + p[27] * plg[1][5] + t71) * ctloc + (p[6] * plg[1][1] + p[7] * plg[1][3] + p[28] * plg[1][5] + t72) * stloc);
  }
  if (sw[8]) {   // semidiurnal
    const t81 = (p[23] * plg[2][3] + p[35] * plg[2][5]) * cd14 * swc[5], t82 = (p[33] * plg[2][3] + p[36] * plg[2][5]) * cd14 * swc[5];
    t[7] = f2 * ((p[5] * plg[2][2] + p[41] * plg[2][4] + t81) * c2tloc + (p[8] * plg[2][2] + p[42] * plg[2][4] + t82) * s2tloc);
  }
  if (sw[14]) {  // terdiurnal
    t[13] = f2 * ((p[39] * plg[3][3] + (p[93] * plg[3][4] + p[46] * plg[3][6]) * cd14 * swc[5]) * s3tloc + (p[40] * plg[3][3] + (p[94] * plg[3][4] + p[48] * plg[3][6]) * cd14 * swc[5]) * c3tloc);
  }
  // magnetic activity
  if (sw[9] === -1) {
    const ap = input.ap_a;
    if (p[51] !== 0) {
      let exp1 = Math.exp(-10800.0 * Math.sqrt(p[51] * p[51]) / (1.0 + p[138] * (45.0 - Math.sqrt(input.g_lat * input.g_lat))));
      if (exp1 > 0.99999) exp1 = 0.99999;
      if (p[24] < 1.0E-4) p[24] = 1.0E-4;
      apt[0] = sg0(exp1, p, ap);
      if (sw[9]) {
        t[8] = apt[0] * (p[50] + p[96] * plg[0][2] + p[54] * plg[0][4] + (p[125] * plg[0][1] + p[126] * plg[0][3] + p[127] * plg[0][5]) * cd14 * swc[5]
          + (p[128] * plg[1][1] + p[129] * plg[1][3] + p[130] * plg[1][5]) * swc[7] * Math.cos(hr * (tloc - p[131])));
      }
    }
  } else {
    const apd = input.ap - 4.0, p45 = p[44];
    let p44 = p[43];
    if (p44 < 0) p44 = 1.0E-5;
    apdf = apd + (p45 - 1.0) * (apd + (Math.exp(-p44 * apd) - 1.0) / p44);
    if (sw[9]) {
      t[8] = apdf * (p[32] + p[45] * plg[0][2] + p[34] * plg[0][4] + (p[100] * plg[0][1] + p[101] * plg[0][3] + p[102] * plg[0][5]) * cd14 * swc[5]
        + (p[121] * plg[1][1] + p[122] * plg[1][3] + p[123] * plg[1][5]) * swc[7] * Math.cos(hr * (tloc - p[124])));
    }
  }
  if (sw[10] && input.g_long > -1000.0) {
    if (sw[11]) {   // longitudinal
      t[10] = (1.0 + p[80] * dfa * swc[1])
        * ((p[64] * plg[1][2] + p[65] * plg[1][4] + p[66] * plg[1][6] + p[103] * plg[1][1] + p[104] * plg[1][3] + p[105] * plg[1][5]
          + swc[5] * (p[109] * plg[1][1] + p[110] * plg[1][3] + p[111] * plg[1][5]) * cd14) * Math.cos(dgtr * input.g_long)
          + (p[90] * plg[1][2] + p[91] * plg[1][4] + p[92] * plg[1][6] + p[106] * plg[1][1] + p[107] * plg[1][3] + p[108] * plg[1][5]
          + swc[5] * (p[112] * plg[1][1] + p[113] * plg[1][3] + p[114] * plg[1][5]) * cd14) * Math.sin(dgtr * input.g_long));
    }
    if (sw[12]) {   // ut and mixed ut, longitude
      t[11] = (1.0 + p[95] * plg[0][1]) * (1.0 + p[81] * dfa * swc[1]) * (1.0 + p[119] * plg[0][1] * swc[5] * cd14)
        * ((p[68] * plg[0][1] + p[69] * plg[0][3] + p[70] * plg[0][5]) * Math.cos(sr * (input.sec - p[71])));
      t[11] += swc[11] * (p[76] * plg[2][3] + p[77] * plg[2][5] + p[78] * plg[2][7]) * Math.cos(sr * (input.sec - p[79]) + 2.0 * dgtr * input.g_long) * (1.0 + p[137] * dfa * swc[1]);
    }
    if (sw[13]) {   // ut, longitude magnetic activity
      if (sw[9] === -1) {
        if (p[51]) {
          t[12] = apt[0] * swc[11] * (1.0 + p[132] * plg[0][1]) * ((p[52] * plg[1][2] + p[98] * plg[1][4] + p[67] * plg[1][6]) * Math.cos(dgtr * (input.g_long - p[97])))
            + apt[0] * swc[11] * swc[5] * (p[133] * plg[1][1] + p[134] * plg[1][3] + p[135] * plg[1][5]) * cd14 * Math.cos(dgtr * (input.g_long - p[136]))
            + apt[0] * swc[12] * (p[55] * plg[0][1] + p[56] * plg[0][3] + p[57] * plg[0][5]) * Math.cos(sr * (input.sec - p[58]));
        }
      } else {
        t[12] = apdf * swc[11] * (1.0 + p[120] * plg[0][1]) * ((p[60] * plg[1][2] + p[61] * plg[1][4] + p[62] * plg[1][6]) * Math.cos(dgtr * (input.g_long - p[63])))
          + apdf * swc[11] * swc[5] * (p[115] * plg[1][1] + p[116] * plg[1][3] + p[117] * plg[1][5]) * cd14 * Math.cos(dgtr * (input.g_long - p[118]))
          + apdf * swc[12] * (p[83] * plg[0][1] + p[84] * plg[0][3] + p[85] * plg[0][5]) * Math.cos(sr * (input.sec - p[75]));
      }
    }
  }
  let tinf = p[30];
  for (let i = 0; i < 14; i++) tinf += Math.abs(sw[i + 1]) * t[i];
  return tinf;
}

/** Version of globe7 for the lower atmosphere. */
function glob7s(p, input, flags) {
  const sw = flags.sw, swc = flags.swc, pset = 2.0, t = new Array(14).fill(0), dr = 1.72142E-2, dgtr = 1.74533E-2;
  if (p[99] === 0) p[99] = pset;
  if (p[99] !== pset) throw new Error('NRLMSISE-00: wrong parameter set for glob7s');
  const cd32 = Math.cos(dr * (input.doy - p[31])), cd18 = Math.cos(2.0 * dr * (input.doy - p[17]));
  const cd14 = Math.cos(dr * (input.doy - p[13])), cd39 = Math.cos(2.0 * dr * (input.doy - p[38]));
  t[0] = p[21] * dfa;
  t[1] = p[1] * plg[0][2] + p[2] * plg[0][4] + p[22] * plg[0][6] + p[26] * plg[0][1] + p[14] * plg[0][3] + p[59] * plg[0][5];
  t[2] = (p[18] + p[47] * plg[0][2] + p[29] * plg[0][4]) * cd32;
  t[3] = (p[15] + p[16] * plg[0][2] + p[30] * plg[0][4]) * cd18;
  t[4] = (p[9] * plg[0][1] + p[10] * plg[0][3] + p[20] * plg[0][5]) * cd14;
  t[5] = (p[37] * plg[0][1]) * cd39;
  if (sw[7]) {
    const t71 = p[11] * plg[1][2] * cd14 * swc[5], t72 = p[12] * plg[1][2] * cd14 * swc[5];
    t[6] = (p[3] * plg[1][1] + p[4] * plg[1][3] + t71) * ctloc + (p[6] * plg[1][1] + p[7] * plg[1][3] + t72) * stloc;
  }
  if (sw[8]) {
    const t81 = (p[23] * plg[2][3] + p[35] * plg[2][5]) * cd14 * swc[5], t82 = (p[33] * plg[2][3] + p[36] * plg[2][5]) * cd14 * swc[5];
    t[7] = (p[5] * plg[2][2] + p[41] * plg[2][4] + t81) * c2tloc + (p[8] * plg[2][2] + p[42] * plg[2][4] + t82) * s2tloc;
  }
  if (sw[14]) t[13] = p[39] * plg[3][3] * s3tloc + p[40] * plg[3][3] * c3tloc;
  if (sw[9]) {
    if (sw[9] === 1) t[8] = apdf * (p[32] + p[45] * plg[0][2] * swc[2]);
    if (sw[9] === -1) t[8] = p[50] * apt[0] + p[96] * plg[0][2] * apt[0] * swc[2];
  }
  if (!(sw[10] === 0 || sw[11] === 0 || input.g_long <= -1000.0)) {
    t[10] = (1.0 + plg[0][1] * (p[80] * swc[5] * Math.cos(dr * (input.doy - p[81])) + p[85] * swc[6] * Math.cos(2.0 * dr * (input.doy - p[86])))
      + p[83] * swc[3] * Math.cos(dr * (input.doy - p[84])) + p[87] * swc[4] * Math.cos(2.0 * dr * (input.doy - p[88])))
      * ((p[64] * plg[1][2] + p[65] * plg[1][4] + p[66] * plg[1][6] + p[74] * plg[1][1] + p[75] * plg[1][3] + p[76] * plg[1][5]) * Math.cos(dgtr * input.g_long)
        + (p[90] * plg[1][2] + p[91] * plg[1][4] + p[92] * plg[1][6] + p[77] * plg[1][1] + p[78] * plg[1][3] + p[79] * plg[1][5]) * Math.sin(dgtr * input.g_long));
  }
  let tt = 0;
  for (let i = 0; i < 14; i++) tt += Math.abs(sw[i + 1]) * t[i];
  return tt;
}

/** Thermospheric part (alt > 72.5 km). */
function gts7(input, flags) {
  const sw = flags.sw, out = { d: new Array(9).fill(0), t: [0, 0] };
  const zn1 = [120.0, 110.0, 100.0, 90.0, 72.5], mn1 = 5, dgtr = 1.74533E-2, dr = 1.72142E-2;
  const alpha = [-0.38, 0.0, 0.0, 0.0, 0.17, 0.0, -0.38, 0.0, 0.0];
  const altl = [200.0, 300.0, 160.0, 250.0, 240.0, 450.0, 320.0, 450.0];
  const za = pdl[1][15];
  zn1[0] = za;
  lpoly(input, sw);
  const tinf = input.alt > zn1[0] ? ptm[0] * pt[0] * (1.0 + sw[16] * globe7(pt, input, flags)) : ptm[0] * pt[0];
  out.t[0] = tinf;
  const g0v = input.alt > zn1[4] ? ptm[3] * ps[0] * (1.0 + sw[19] * globe7(ps, input, flags)) : ptm[3] * ps[0];
  const tlb = ptm[1] * (1.0 + sw[17] * globe7(pd[3], input, flags)) * pd[3][0];
  const s = g0v / (tinf - tlb);
  if (input.alt < 300.0) {
    meso_tn1[1] = ptm[6] * ptl[0][0] / (1.0 - sw[18] * glob7s(ptl[0], input, flags));
    meso_tn1[2] = ptm[2] * ptl[1][0] / (1.0 - sw[18] * glob7s(ptl[1], input, flags));
    meso_tn1[3] = ptm[7] * ptl[2][0] / (1.0 - sw[18] * glob7s(ptl[2], input, flags));
    meso_tn1[4] = ptm[4] * ptl[3][0] / (1.0 - sw[18] * sw[20] * glob7s(ptl[3], input, flags));
    meso_tgn1[1] = ptm[8] * pma[8][0] * (1.0 + sw[18] * sw[20] * glob7s(pma[8], input, flags)) * meso_tn1[4] * meso_tn1[4] / Math.pow(ptm[4] * ptl[3][0], 2.0);
  } else {
    meso_tn1[1] = ptm[6] * ptl[0][0]; meso_tn1[2] = ptm[2] * ptl[1][0]; meso_tn1[3] = ptm[7] * ptl[2][0]; meso_tn1[4] = ptm[4] * ptl[3][0];
    meso_tgn1[1] = ptm[8] * pma[8][0] * meso_tn1[4] * meso_tn1[4] / Math.pow(ptm[4] * ptl[3][0], 2.0);
  }
  const g28 = sw[21] * globe7(pd[2], input, flags);
  const zhf = pdl[1][24] * (1.0 + sw[5] * pdl[0][24] * Math.sin(dgtr * input.g_lat) * Math.cos(dr * (input.doy - pt[13])));
  out.t[0] = tinf;
  const xmm = pdm[2][4], z = input.alt;
  const du = (zz, dlb, xm, al) => densu(zz, dlb, tinf, tlb, xm, al, ptm[5], s, mn1, zn1, meso_tn1, meso_tgn1);
  let r;

  // N2
  const db28 = pdm[2][0] * Math.exp(g28) * pd[2][0];
  r = du(z, db28, 28.0, alpha[2]); out.d[2] = r.d; out.t[1] = r.tz;
  const zh28 = pdm[2][2] * zhf, zhm28 = pdm[2][3] * pdl[1][5], xmd = 28.0 - xmm;
  const b28 = du(zh28, db28, xmd, alpha[2] - 1.0).d;
  if (sw[15] && z <= altl[2]) {
    dm28 = du(z, b28, xmm, alpha[2]).d;
    out.d[2] = dnet(out.d[2], dm28, zhm28, xmm, 28.0);
  }
  // He
  const g4 = sw[21] * globe7(pd[0], input, flags), db04 = pdm[0][0] * Math.exp(g4) * pd[0][0];
  r = du(z, db04, 4.0, alpha[0]); out.d[0] = r.d; out.t[1] = r.tz;
  if (sw[15] && z < altl[0]) {
    const zh04 = pdm[0][2];
    r = du(zh04, db04, 4.0 - xmm, alpha[0] - 1.0); const b04 = r.d; out.t[1] = r.tz;
    r = du(z, b04, xmm, 0.0); dm04 = r.d; out.t[1] = r.tz;
    out.d[0] = dnet(out.d[0], dm04, zhm28, xmm, 4.0);
    const rl = Math.log(b28 * pdm[0][1] / b04), zc04 = pdm[0][4] * pdl[1][0], hc04 = pdm[0][5] * pdl[1][1];
    out.d[0] *= ccor(z, rl, hc04, zc04);
  }
  // O
  const g16 = sw[21] * globe7(pd[1], input, flags), db16 = pdm[1][0] * Math.exp(g16) * pd[1][0];
  r = du(z, db16, 16.0, alpha[1]); out.d[1] = r.d; out.t[1] = r.tz;
  if (sw[15] && z <= altl[1]) {
    const zh16 = pdm[1][2];
    r = du(zh16, db16, 16.0 - xmm, alpha[1] - 1.0); const b16 = r.d; out.t[1] = r.tz;
    r = du(z, b16, xmm, 0.0); dm16 = r.d; out.t[1] = r.tz;
    out.d[1] = dnet(out.d[1], dm16, zhm28, xmm, 16.0);
    const rl = pdm[1][1] * pdl[1][16] * (1.0 + sw[1] * pdl[0][23] * (input.f107A - 150.0));
    const hc16 = pdm[1][5] * pdl[1][3], zc16 = pdm[1][4] * pdl[1][2], hc216 = pdm[1][5] * pdl[1][4];
    out.d[1] *= ccor2(z, rl, hc16, zc16, hc216);
    const hcc16 = pdm[1][7] * pdl[1][13], zcc16 = pdm[1][6] * pdl[1][12], rc16 = pdm[1][3] * pdl[1][14];
    out.d[1] *= ccor(z, rc16, hcc16, zcc16);
  }
  // O2
  const g32 = sw[21] * globe7(pd[4], input, flags), db32 = pdm[3][0] * Math.exp(g32) * pd[4][0];
  r = du(z, db32, 32.0, alpha[3]); out.d[3] = r.d; out.t[1] = r.tz;
  if (sw[15]) {
    if (z <= altl[3]) {
      const zh32 = pdm[3][2];
      r = du(zh32, db32, 32.0 - xmm, alpha[3] - 1.0); const b32 = r.d; out.t[1] = r.tz;
      r = du(z, b32, xmm, 0.0); dm32 = r.d; out.t[1] = r.tz;
      out.d[3] = dnet(out.d[3], dm32, zhm28, xmm, 32.0);
      const rl = Math.log(b28 * pdm[3][1] / b32), hc32 = pdm[3][5] * pdl[1][7], zc32 = pdm[3][4] * pdl[1][6];
      out.d[3] *= ccor(z, rl, hc32, zc32);
    }
    const hcc32 = pdm[3][7] * pdl[1][22], hcc232 = pdm[3][7] * pdl[0][22], zcc32 = pdm[3][6] * pdl[1][21];
    const rc32 = pdm[3][3] * pdl[1][23] * (1.0 + sw[1] * pdl[0][23] * (input.f107A - 150.0));
    out.d[3] *= ccor2(z, rc32, hcc32, zcc32, hcc232);
  }
  // Ar
  const g40 = sw[21] * globe7(pd[5], input, flags), db40 = pdm[4][0] * Math.exp(g40) * pd[5][0];
  r = du(z, db40, 40.0, alpha[4]); out.d[4] = r.d; out.t[1] = r.tz;
  if (sw[15] && z <= altl[4]) {
    const zh40 = pdm[4][2];
    r = du(zh40, db40, 40.0 - xmm, alpha[4] - 1.0); const b40 = r.d; out.t[1] = r.tz;
    r = du(z, b40, xmm, 0.0); dm40 = r.d; out.t[1] = r.tz;
    out.d[4] = dnet(out.d[4], dm40, zhm28, xmm, 40.0);
    const rl = Math.log(b28 * pdm[4][1] / b40), hc40 = pdm[4][5] * pdl[1][9], zc40 = pdm[4][4] * pdl[1][8];
    out.d[4] *= ccor(z, rl, hc40, zc40);
  }
  // H
  const g1 = sw[21] * globe7(pd[6], input, flags), db01 = pdm[5][0] * Math.exp(g1) * pd[6][0];
  r = du(z, db01, 1.0, alpha[6]); out.d[6] = r.d; out.t[1] = r.tz;
  if (sw[15] && z <= altl[6]) {
    const zh01 = pdm[5][2];
    r = du(zh01, db01, 1.0 - xmm, alpha[6] - 1.0); const b01 = r.d; out.t[1] = r.tz;
    r = du(z, b01, xmm, 0.0); dm01 = r.d; out.t[1] = r.tz;
    out.d[6] = dnet(out.d[6], dm01, zhm28, xmm, 1.0);
    const rl = Math.log(b28 * pdm[5][1] * Math.sqrt(pdl[1][17] * pdl[1][17]) / b01), hc01 = pdm[5][5] * pdl[1][11], zc01 = pdm[5][4] * pdl[1][10];
    out.d[6] *= ccor(z, rl, hc01, zc01);
    const hcc01 = pdm[5][7] * pdl[1][19], zcc01 = pdm[5][6] * pdl[1][18], rc01 = pdm[5][3] * pdl[1][20];
    out.d[6] *= ccor(z, rc01, hcc01, zcc01);
  }
  // N
  const g14 = sw[21] * globe7(pd[7], input, flags), db14 = pdm[6][0] * Math.exp(g14) * pd[7][0];
  r = du(z, db14, 14.0, alpha[7]); out.d[7] = r.d; out.t[1] = r.tz;
  if (sw[15] && z <= altl[7]) {
    const zh14 = pdm[6][2];
    r = du(zh14, db14, 14.0 - xmm, alpha[7] - 1.0); const b14 = r.d; out.t[1] = r.tz;
    r = du(z, b14, xmm, 0.0); dm14 = r.d; out.t[1] = r.tz;
    out.d[7] = dnet(out.d[7], dm14, zhm28, xmm, 14.0);
    const rl = Math.log(b28 * pdm[6][1] * Math.sqrt(pdl[0][2] * pdl[0][2]) / b14), hc14 = pdm[6][5] * pdl[0][1], zc14 = pdm[6][4] * pdl[0][0];
    out.d[7] *= ccor(z, rl, hc14, zc14);
    const hcc14 = pdm[6][7] * pdl[0][4], zcc14 = pdm[6][6] * pdl[0][3], rc14 = pdm[6][3] * pdl[0][5];
    out.d[7] *= ccor(z, rc14, hcc14, zcc14);
  }
  // anomalous O
  const g16h = sw[21] * globe7(pd[8], input, flags), db16h = pdm[7][0] * Math.exp(g16h) * pd[8][0], tho = pdm[7][9] * pdl[0][6];
  r = densu(z, db16h, tho, tho, 16.0, alpha[8], ptm[5], s, mn1, zn1, meso_tn1, meso_tgn1); out.t[1] = r.tz;
  const zsht = pdm[7][5], zmho = pdm[7][4], zsho = scalh(zmho, 16.0, tho);
  out.d[8] = r.d * Math.exp(-zsht / zsho * (Math.exp(-(z - zmho) / zsht) - 1.0));
  // total mass density (without anomalous O, as GTD7)
  out.d[5] = 1.66E-24 * (4.0 * out.d[0] + 16.0 * out.d[1] + 28.0 * out.d[2] + 32.0 * out.d[3] + 40.0 * out.d[4] + out.d[6] + 14.0 * out.d[7]);
  // temperature at altitude
  out.t[1] = densu(Math.abs(input.alt), 1.0, tinf, tlb, 0.0, 0.0, ptm[5], s, mn1, zn1, meso_tn1, meso_tgn1).tz;
  return out;
}

const DEFAULT_SWITCHES = [0, ...new Array(23).fill(1)], DEFAULT_FLAGS = tselec(DEFAULT_SWITCHES);

/**
 * NRLMSISE-00 GTD7. input = {doy, sec, alt (km), g_lat, g_long (deg), lst (h), f107A, f107, ap, ap_a? (7 values)};
 * switches: 24 values (default: cgs units, all terms on; set switches[9] = -1 with ap_a for the 3-hour Ap history).
 * Returns {d: [He, O, N2, O2, Ar, rho (g/cm^3, without anomalous O), H, N, anomalous O] in cm^-3, t: [Texo, T(alt)]}.
 */
export function gtd7(input, switches = DEFAULT_SWITCHES) {
  const flags = switches === DEFAULT_SWITCHES ? DEFAULT_FLAGS : tselec(switches), sw = flags.sw;
  const out = { d: new Array(9).fill(0), t: [0, 0] };
  const mn3 = 5, zn3 = [32.5, 20.0, 15.0, 10.0, 0.0], mn2 = 4, zn2 = [72.5, 55.0, 45.0, 32.5], zmix = 62.5;
  glatf(sw[2] === 0 ? 45.0 : input.g_lat);
  const xmm = pdm[2][4];
  const soutput = gts7({ ...input, alt: input.alt > zn2[0] ? input.alt : zn2[0] }, flags);
  const dm28m = sw[0] ? dm28 * 1.0E6 : dm28;
  out.t[0] = soutput.t[0]; out.t[1] = soutput.t[1];
  if (input.alt >= zn2[0]) { for (let i = 0; i < 9; i++) out.d[i] = soutput.d[i]; return out; }
  // lower mesosphere / upper stratosphere: temperature at the nodes, inverse temperature linear in spherical harmonics
  meso_tgn2[0] = meso_tgn1[1];
  meso_tn2[0] = meso_tn1[4];
  meso_tn2[1] = pma[0][0] * pavgm[0] / (1.0 - sw[20] * glob7s(pma[0], input, flags));
  meso_tn2[2] = pma[1][0] * pavgm[1] / (1.0 - sw[20] * glob7s(pma[1], input, flags));
  meso_tn2[3] = pma[2][0] * pavgm[2] / (1.0 - sw[20] * sw[22] * glob7s(pma[2], input, flags));
  meso_tgn2[1] = pavgm[8] * pma[9][0] * (1.0 + sw[20] * sw[22] * glob7s(pma[9], input, flags)) * meso_tn2[3] * meso_tn2[3] / Math.pow(pma[2][0] * pavgm[2], 2.0);
  meso_tn3[0] = meso_tn2[3];
  if (input.alt < zn3[0]) {
    meso_tgn3[0] = meso_tgn2[1];
    meso_tn3[1] = pma[3][0] * pavgm[3] / (1.0 - sw[22] * glob7s(pma[3], input, flags));
    meso_tn3[2] = pma[4][0] * pavgm[4] / (1.0 - sw[22] * glob7s(pma[4], input, flags));
    meso_tn3[3] = pma[5][0] * pavgm[5] / (1.0 - sw[22] * glob7s(pma[5], input, flags));
    meso_tn3[4] = pma[6][0] * pavgm[6] / (1.0 - sw[22] * glob7s(pma[6], input, flags));
    meso_tgn3[1] = pma[7][0] * pavgm[7] * (1.0 + sw[22] * glob7s(pma[7], input, flags)) * meso_tn3[4] * meso_tn3[4] / Math.pow(pma[6][0] * pavgm[6], 2.0);
  }
  // linear transition to full mixing below zn2[0]
  const dmc = input.alt > zmix ? 1.0 - (zn2[0] - input.alt) / (zn2[0] - zmix) : 0;
  const dz28 = soutput.d[2];
  let dmr = soutput.d[2] / dm28m - 1.0;
  out.d[2] = densm(input.alt, dm28m, xmm, mn3, zn3, meso_tn3, meso_tgn3, mn2, zn2, meso_tn2, meso_tgn2).d * (1.0 + dmr * dmc);
  dmr = soutput.d[0] / (dz28 * pdm[0][1]) - 1.0;
  out.d[0] = out.d[2] * pdm[0][1] * (1.0 + dmr * dmc);
  out.d[1] = 0; out.d[8] = 0;
  dmr = soutput.d[3] / (dz28 * pdm[3][1]) - 1.0;
  out.d[3] = out.d[2] * pdm[3][1] * (1.0 + dmr * dmc);
  dmr = soutput.d[4] / (dz28 * pdm[4][1]) - 1.0;
  out.d[4] = out.d[2] * pdm[4][1] * (1.0 + dmr * dmc);
  out.d[6] = 0; out.d[7] = 0;
  out.d[5] = 1.66E-24 * (4.0 * out.d[0] + 16.0 * out.d[1] + 28.0 * out.d[2] + 32.0 * out.d[3] + 40.0 * out.d[4] + out.d[6] + 14.0 * out.d[7]);
  if (sw[0]) out.d[5] /= 1000;
  out.t[1] = densm(input.alt, 1.0, 0, mn3, zn3, meso_tn3, meso_tgn3, mn2, zn2, meso_tn2, meso_tgn2).tz;
  return out;
}

/** GTD7D: as gtd7, but d[5] is the effective mass density for drag, including anomalous oxygen (matters above ~500 km). */
export function gtd7d(input, switches = DEFAULT_SWITCHES) {
  const o = gtd7(input, switches), d = o.d;
  d[5] = 1.66E-24 * (4.0 * d[0] + 16.0 * d[1] + 28.0 * d[2] + 32.0 * d[3] + 40.0 * d[4] + d[6] + 14.0 * d[7] + 16.0 * d[8]);
  return o;
}
