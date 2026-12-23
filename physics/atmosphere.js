// Configurable atmosphere models. Every model exposes query(altitude_m) -> {T, p, rho, a, gamma, R}.
// Models:  'us76'   - U.S. Standard Atmosphere 1976 (layers to 86 km, tabulated density/temperature above)
//          'glenn-mars' - NASA Glenn Mars atmosphere model (simple curve fit)
//          'exponential' - isothermal-scale-height model: rho = rho0 * exp(-h/H)
//          'none'   - vacuum
import { R_GAS } from './constants.js';
import { gtd7d } from './nrlmsise00.js';
import { epochToDate } from './time.js';

const US76_LAYERS = [
  // base geopotential altitude [m], base T [K], lapse rate [K/m], base pressure [Pa]
  [0, 288.15, -0.0065, 101325.0],
  [11000, 216.65, 0.0, 22632.06],
  [20000, 216.65, 0.001, 5474.889],
  [32000, 228.65, 0.0028, 868.0187],
  [47000, 270.65, 0.0, 110.9063],
  [51000, 270.65, -0.0028, 66.93887],
  [71000, 214.65, -0.002, 3.956420],
];
// Above 86 km: [geometric altitude km, density kg/m3, temperature K] (US76 / standard tabulation, log-interpolated).
const US76_HIGH = [
  [86, 6.958e-6, 186.87], [90, 3.416e-6, 186.87], [100, 5.604e-7, 195.08], [110, 9.708e-8, 240.0], [120, 2.222e-8, 360.0],
  [130, 8.152e-9, 469.3], [140, 3.831e-9, 559.6], [150, 2.076e-9, 634.4], [180, 5.194e-10, 799.2], [200, 2.541e-10, 854.6],
  [250, 6.073e-11, 941.3], [300, 1.916e-11, 976.0], [350, 7.014e-12, 990.1], [400, 2.803e-12, 995.8], [450, 1.184e-12, 998.0],
  [500, 5.215e-13, 999.2], [600, 1.137e-13, 999.9], [700, 3.070e-14, 1000], [800, 1.136e-14, 1000], [900, 5.759e-15, 1000], [1000, 3.561e-15, 1000],
];
const R0_US76 = 6356766; // geopotential reference radius [m]

function us76(h) {
  const R = 287.053, gamma = 1.4;
  if (h < 0) h = 0;
  if (h <= 86000) {
    const H = (R0_US76 * h) / (R0_US76 + h);
    let i = US76_LAYERS.length - 1;
    while (i > 0 && H < US76_LAYERS[i][0]) i--;
    const [Hb, Tb, L, pb] = US76_LAYERS[i];
    const T = Tb + L * (H - Hb);
    const g0 = 9.80665;
    const p = L === 0 ? pb * Math.exp((-g0 * (H - Hb)) / (R * Tb)) : pb * Math.pow(Tb / T, g0 / (R * L));
    const rho = p / (R * T);
    return { T, p, rho, a: Math.sqrt(gamma * R * T), gamma, R };
  }
  const km = h / 1000;
  const tab = US76_HIGH;
  if (km >= tab[tab.length - 1][0]) {
    // beyond 1000 km: continue with last scale height (~ effectively vacuum)
    const [k1, r1, T1] = tab[tab.length - 1];
    const rho = r1 * Math.exp(-(km - k1) / 200);
    const p = rho * R * T1;
    return { T: T1, p, rho, a: Math.sqrt(gamma * R * T1), gamma, R };
  }
  let i = 0;
  while (tab[i + 1][0] < km) i++;
  const [k0, r0, T0] = tab[i], [k1, r1, T1] = tab[i + 1];
  const f = (km - k0) / (k1 - k0);
  const rho = Math.exp(Math.log(r0) + f * (Math.log(r1) - Math.log(r0)));
  const T = T0 + f * (T1 - T0);
  const p = rho * R * T;
  return { T, p, rho, a: Math.sqrt(gamma * R * T), gamma, R };
}

// 2.4: AFGL tropical atmosphere (Anderson et al. 1986, AFGL-TR-86-0110): a warm tropical day such as a Florida summer launch.
// 2.5: the same machinery builds a day from a weather-balloon sounding. A temperature table every km (K) is turned into pressure by hydrostatic
// balance; above the table the standard atmosphere is blended in over 20 km so there is no jump.
const TROPICAL_T = [299.7, 293.7, 287.7, 283.7, 277.0, 270.3, 263.6, 257.0, 250.3, 243.6, 237.0, 230.1, 223.6, 217.0, 210.3, 203.7, 197.0, 194.8, 198.8, 202.7, 206.7, 210.7, 214.6, 217.0, 219.2, 221.4];
function profileModel(Tkm, p0) {
  const R = 287.053, g0 = 9.80665, top = Tkm.length - 1;                                     // table covers 0..top km
  const Tat = (k) => { const i = Math.max(0, Math.min(top - 1, Math.floor(k))); return Tkm[i] + (Tkm[i + 1] - Tkm[i]) * (k - i); };
  const P = [p0]; for (let k = 1; k <= top * 10; k++) P.push(P[k - 1] * Math.exp((-g0 * 100) / (R * Tat((k - 0.5) / 10))));
  const stdTop = us76((R0_US76 * top * 1000) / (R0_US76 - top * 1000)), kTop = P[top * 10] / stdTop.p, fade = 20;
  return Object.assign((h) => {
    const std = us76(h), H = Math.max(0, (R0_US76 * h) / (R0_US76 + h)), km = H / 1000;
    if (km >= top + fade) return std;
    let T, p;
    if (km <= top) { T = Tat(km); const f = H / 100, i = Math.min(top * 10 - 1, Math.floor(f)); p = P[i] * Math.pow(P[i + 1] / P[i], f - i); }
    else { p = std.p * (1 + (kTop - 1) * Math.max(0, 1 - (km - top) / fade)); T = std.T; }
    const rho = p / (R * T);
    return { T, p, rho, a: Math.sqrt(1.4 * R * T), gamma: 1.4, R };
  }, { top: top * 1000 });   // 2.9: top of the table [m], where NRLMSISE-00 takes over when it is on
}
let TROPICAL_Q = null;
function tropical(h) { return (TROPICAL_Q ??= profileModel(TROPICAL_T, 101325))(h); }

/** A day from a sounding {points:[{h,T,pres}]} (parseSounding in src/core/sounding.js): temperature by height, ground pressure from the first level when given. */
export function soundingModel(sounding) {
  const pts = sounding.points, top = Math.min(30, Math.floor(pts[pts.length - 1].h / 1000));
  const Tkm = []; for (let k = 0; k <= top; k++) {
    const hm = k * 1000; let i = pts.findIndex((q) => q.h >= hm);
    if (i <= 0) Tkm.push(pts[0].T); else Tkm.push(pts[i - 1].T + ((pts[i].T - pts[i - 1].T) * (hm - pts[i - 1].h)) / Math.max(pts[i].h - pts[i - 1].h, 1));
  }
  const p0 = pts[0].pres && pts[0].pres > 50000 ? pts[0].pres : 101325;
  return profileModel(Tkm, p0);
}

function glennMars(h) {
  const R = 188.92, gamma = 1.29;
  if (h < 0) h = 0;
  let Tc = h < 7000 ? -31 - 0.000998 * h : -23.4 - 0.00222 * h; // deg C
  let T = Tc + 273.15;
  if (T < 130) T = 130; // mesosphere floor (model fit invalid below)
  const pKPa = 0.699 * Math.exp(-0.00009 * h);
  const p = pKPa * 1000;
  const rho = p / (R * T);
  return { T, p, rho, a: Math.sqrt(gamma * R * T), gamma, R };
}

/**
 * 3.0 A day's atmosphere from a surface pressure and a temperature profile: p follows from hydrostatic balance (piecewise linear T, gravity falling
 * with height), density from the gas law. cfg {p0 [Pa] at h0 [m], T: [[h, K], ...] ascending, R, gamma, g0, radius}. Used for the Mars landing day.
 */
function layeredModel(cfg) {
  const { p0, T: tab, R, gamma, g0, radius } = cfg, h0 = cfg.h0 ?? tab[0][0];
  const temp = (h) => { if (h <= tab[0][0]) return tab[0][1]; for (let i = 1; i < tab.length; i++) if (h <= tab[i][0]) return tab[i - 1][1] + (tab[i][1] - tab[i - 1][1]) * (h - tab[i - 1][0]) / (tab[i][0] - tab[i - 1][0]); return tab[tab.length - 1][1]; };
  const STEP = 250, lnp = [Math.log(p0)], top = cfg.height ?? 200000;
  const slope = (h) => -(g0 * (radius / (radius + h)) ** 2) / (R * temp(h));
  for (let h = h0; h < top; h += STEP) lnp.push(lnp[lnp.length - 1] + (STEP / 6) * (slope(h) + 4 * slope(h + STEP / 2) + slope(h + STEP)));
  return (h) => {
    const x = (h - h0) / STEP, i = Math.max(0, Math.min(lnp.length - 2, Math.floor(x))), T = temp(h), p = Math.exp(lnp[i] + (lnp[i + 1] - lnp[i]) * (x - i));
    return { T, p, rho: p / (R * T), a: Math.sqrt(gamma * R * T), gamma, R };
  };
}

export class Atmosphere {
  /** @param {object} cfg {model, height, ...params} */
  constructor(cfg) {
    this.cfg = cfg || { model: 'none' };
    this.model = this.cfg.model || 'none';
    if (this.cfg.profile === 'sounding' && this.cfg.sounding) this._snd = soundingModel(this.cfg.sounding);
    this.height = this.cfg.height ?? (this.model === 'none' ? 0 : 200000); // altitude above which density is treated as 0 (also the 'is this a stable orbit' limit)
    this.dragHeight = this.cfg.dragHeight ?? this.height;
    this.profileTop = (this._snd ?? (this.cfg.profile === 'tropical' && this.model === 'us76' ? (TROPICAL_Q ??= profileModel(TROPICAL_T, 101325)) : null))?.top ?? 0;   // 2.9: m, 0 = no day profile                    // 2.7: altitude to which drag is still computed (Earth: 1000 km, so low orbits decay)
    if (this.model === 'layers') this._layers = layeredModel(this.cfg);
    if (this.model === 'exponential') {
      const c = this.cfg;
      this.rho0 = c.rho0; this.H = c.scaleHeight; this.T0 = c.T0 ?? 250; this.gamma = c.gamma ?? 1.4; this.Rg = c.R ?? 287;
    }
  }
  get hasAtmosphere() { return this.model !== 'none'; }
  query(alt) {
    switch (this.model) {
      case 'us76': return this.cfg.profile === 'tropical' ? tropical(alt) : this.cfg.profile === 'sounding' && this._snd ? this._snd(alt) : us76(alt);
      case 'glenn-mars': return glennMars(alt);
      case 'layers': return this._layers(alt);
      case 'exponential': {
        const rho = this.rho0 * Math.exp(-Math.max(alt, 0) / this.H);
        const T = this.T0;
        return { T, p: rho * this.Rg * T, rho, a: Math.sqrt(this.gamma * this.Rg * T), gamma: this.gamma, R: this.Rg };
      }
      default: return { T: 2.7, p: 0, rho: 0, a: 1e9, gamma: 1.4, R: 287 };
    }
  }
  density(alt) { return this.model === 'none' ? 0 : this.query(alt).rho; }
}
export const universalGas = R_GAS;

// 2.9: opt-in NRLMSISE-00 for the Earth (environment.atmosphere = 'msis'). Space weather is an input: the app is offline, so values come
// from presets or the user (observed F10.7 and Ap: NOAA SWPC, https://www.swpc.noaa.gov).
export const SPACE_WEATHER_PRESETS = {
  quiet: { f107: 70, f107a: 70, ap: 4 },
  moderate: { f107: 150, f107a: 150, ap: 15 },
  active: { f107: 250, f107a: 250, ap: 50 },
  storm: { f107: 250, f107a: 250, ap: 200 },
};
export const MSIS_TOP = 1000000;   // m: drag is evaluated up to here when the model is on (the Earth's dragHeight)
export const PROFILE_BLEND = 20000; // m: above the top of a sounding / tropical table the air blends into NRLMSISE-00 over this height
/** environment.spaceWeather -> {f107, f107a, ap}: a preset name, or an object (missing values from the moderate preset). */
export function resolveSpaceWeather(sw) {
  const base = SPACE_WEATHER_PRESETS[typeof sw === 'string' ? sw : sw?.preset] ?? SPACE_WEATHER_PRESETS.moderate;
  const o = sw && typeof sw === 'object' ? sw : {}, num = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);
  return { f107: num(o.f107, base.f107), f107a: num(o.f107a, base.f107a), ap: num(o.ap, base.ap) };
}
const _day = { k: NaN, doy: 0 };
/**
 * NRLMSISE-00 at altitude alt [m], latitude/longitude [rad], local solar time [h], tAbs [s from J2000, treated as UTC]
 * and space weather {f107, f107a, ap}. Returns the usual {T, p, rho, a, gamma, R} in SI; rho includes anomalous oxygen (GTD7D,
 * the drag density). R follows from the mean molar mass, so p = rho R T holds.
 */
export function msisQuery(alt, lat, lon, lst, tAbs, sw) {
  // the sim epoch is TDB seconds after J2000; NRLMSISE-00 wants UTC day of year and seconds of day (physics/time.js)
  const ms = epochToDate(tAbs).getTime(), day = Math.floor(ms / 86400000), sec = (ms - day * 86400000) / 1000;
  if (day !== _day.k) { const d = new Date(day * 86400000); _day.k = day; _day.doy = day - Date.UTC(d.getUTCFullYear(), 0, 1) / 86400000 + 1; }
  const doy = _day.doy;
  const o = gtd7d({ doy, sec, alt: Math.max(alt, 0) / 1000, g_lat: lat * 180 / Math.PI, g_long: lon * 180 / Math.PI, lst, f107A: sw.f107a, f107: sw.f107, ap: sw.ap });
  const n = o.d[0] + o.d[1] + o.d[2] + o.d[3] + o.d[4] + o.d[6] + o.d[7] + o.d[8];   // cm^-3
  const T = o.t[1], rho = o.d[5] * 1000, p = n * 1e6 * 1.380649e-23 * T, R = p / (rho * T), gamma = 1.4;
  return { T, p, rho, a: Math.sqrt(gamma * R * T), gamma, R };
}
/** Blend two atmosphere samples: weight w of b (0..1); density and pressure geometrically, temperature linearly. */
export function blendAtm(a, b, w) {
  const T = a.T + (b.T - a.T) * w, p = a.p ** (1 - w) * b.p ** w, rho = a.rho ** (1 - w) * b.rho ** w, R = p / (rho * T);
  return { T, p, rho, a: Math.sqrt(1.4 * R * T), gamma: 1.4, R };
}
