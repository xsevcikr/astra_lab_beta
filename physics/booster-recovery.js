// Booster recovery (opt-in, 2.9): the separated first stage is flown as its own guided vehicle instead of a passive debris track.
// Same force models as the debris propagator and the simulator: point-mass gravity, US76 atmosphere (body.atmosphereModel), drag in the
// rotating atmosphere, plus engine thrust with the Isp-vs-pressure law of physics/propulsion.js, the engine's minimum throttle and its
// number of ignitions (each burn uses one restart), and a small grid-fin lift force for steering in the air.
// Burns: optional boostback (aim the predicted impact point at the target), entry burn (from entryAlt down to entryEndAlt or entryEndSpeed),
// landing burn (one engine, "hoverslam": throttle chosen so a predicted fall with drag ends at touchdown speed + explicit-guidance divert to
// the pad, a = -6 dp/T^2 - 4 dv/T as in the Moon landing guidance). Grid fins steer the predicted impact point onto the target in between. The whole flight is computed once at separation (deterministic), then served by DebrisTrack.stateAt for drawing.
import { DebrisTrack } from './debris.js';
import { surfacePointInertial, latLonFromInertial, localFrame } from './bodies.js';
import { ispAtPressure } from './propulsion.js';
import { G0 } from './constants.js';
import { qFromXAxis } from './vec.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const madd = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const horiz = (a, up) => madd(a, up, -dot(a, up));

/** Point on the sphere at great-circle distance d [m] along azimuth az [rad] from (lat, lon) [rad]. */
export function destination(lat, lon, az, d, R) {
  const c = d / R;
  const la = Math.asin(Math.sin(lat) * Math.cos(c) + Math.cos(lat) * Math.sin(c) * Math.cos(az));
  return { lat: la, lon: lon + Math.atan2(Math.sin(az) * Math.sin(c) * Math.cos(lat), Math.cos(c) - Math.sin(lat) * Math.sin(la)) };
}

export class BoosterTrack extends DebrisTrack {
  constructor(d) {
    super(d);
    this.Q = [[...d.q]];
    this.events = [];
    this._fly();
  }
  _extend() { /* flown completely in the constructor */ }
  _targetAt(t) { const k = this.d.recovery; return surfacePointInertial(this.body.id, k.target.lat, k.target.lon, k.epoch + t, this.body.radius); }
  /** acceleration with thrust F [N] along dir, lift fraction lf (0..1 of the grid-fin L/D) along liftDir, mass m */
  _accB(r, v, m, F, dir, lf, liftDir) {
    const b = this.body, k = this.d.recovery, rr = len(r), g = -b.mu / (rr * rr * rr);
    let a = [g * r[0], g * r[1], g * r[2]];
    const alt = rr - b.radius, atm = b.atmosphereModel;
    if (atm?.hasAtmosphere && alt < atm.height) {
      const vr = sub(v, cross(this.spin, r)), sp = len(vr);
      const D = 0.5 * atm.density(Math.max(alt, 0)) * sp * sp * k.cd * k.area / m;
      if (sp > 1e-6) a = madd(a, vr, -D / sp);
      if (lf) a = madd(a, liftDir, lf * k.ld * D);
    }
    return F ? madd(a, dir, F / m) : a;
  }
  _rk4(r, v, m, dt, F = 0, dir = null, lf = 0, ld = null) {
    const A = (rr, vv) => this._accB(rr, vv, m, F, dir, lf, ld);
    const a1 = A(r, v), r2 = madd(r, v, dt / 2), v2 = madd(v, a1, dt / 2);
    const a2 = A(r2, v2), r3 = madd(r, v2, dt / 2), v3 = madd(v, a2, dt / 2);
    const a3 = A(r3, v3), r4 = madd(r, v3, dt), v4 = madd(v, a3, dt);
    const a4 = A(r4, v4);
    return [r.map((x, i) => x + (dt / 6) * (v[i] + 2 * v2[i] + 2 * v3[i] + v4[i])), v.map((x, i) => x + (dt / 6) * (a1[i] + 2 * a2[i] + 2 * a3[i] + a4[i]))];
  }
  _thrust(n, alt) {
    const e = this.d.recovery.engine, atm = this.body.atmosphereModel, p = atm?.hasAtmosphere ? atm.query(Math.max(alt, 0)).p : 0;
    return n * e.thrustVac * ispAtPressure(e.ispVac, e.ispSl ?? e.ispVac, p) / e.ispVac;
  }
  /** Height [m] at which a vertical fall (speed w down) stops with a fraction f of n engines' thrust plus drag. */
  _stopHeight(h, w, m, n, f, vEnd = 0) {
    const b = this.body, k = this.d.recovery, e = k.engine, atm = b.atmosphereModel, dt = h < 300 ? 0.02 : 0.1;
    let i = 0;
    for (; i < 5000 && w > vEnd; i++) {
      const D = atm?.hasAtmosphere ? 0.5 * atm.density(Math.max(h, 0)) * w * w * k.cd * k.area : 0, g = b.mu / (b.radius + h) ** 2;
      w -= ((f * this._thrust(n, h) + D) / m - g) * dt; h -= w * dt; m -= f * n * e.thrustVac / (e.ispVac * G0) * dt;
    }
    this._tStop = i * dt;
    return h;
  }
  /** Lift-free impact prediction (with the planned entry burn when prop > 0): horizontal miss vector [m] from the target at impact. */
  _miss(r, v, t, m, prop = 0) {
    const R = this.body.radius, k = this.d.recovery, e = k.engine, nE = k.entryEngines ?? 3;
    let entry = prop > 0 ? 'wait' : 'done';
    for (let n = 0; n < 8000; n++) {
      const alt = len(r) - R, vrel = sub(v, cross(this.spin, r));
      if (entry === 'wait' && alt <= k.entryAlt && dot(vrel, r) < 0) entry = 'on';
      if (entry === 'on' && (alt <= k.entryEndAlt || len(vrel) <= k.entryEndSpeed || prop <= 0)) entry = 'done';
      const dt = entry === 'on' ? 0.25 : alt > 90e3 ? 2 : alt > 5e3 ? 1 : 0.25;
      let F = 0;
      if (entry === 'on') { const dm = Math.min(nE * e.thrustVac / (e.ispVac * G0) * dt, prop); F = this._thrust(nE, alt) * dm / (nE * e.thrustVac / (e.ispVac * G0) * dt); prop -= dm; m -= dm; }
      const [r1, v1] = this._rk4(r, v, m, dt, F, unit(vrel.map((x) => -x)));
      if (len(r1) - R <= 0) break;
      r = r1; v = v1; t += dt;
    }
    const up = unit(r);
    return horiz(sub(r, this._targetAt(t)), up);
  }
  _fly() {
    const d = this.d, k = d.recovery, e = k.engine, b = this.body, R = b.radius;
    let r = [...d.r], v = [...d.v], t = d.t0, m = d.mass, prop = k.prop, ignitions = e.ignitions ?? 1;
    let phase = k.boostback ? 'coast1' : 'coast2', burn = null, lastMiss = Infinity, cutAt = Infinity, nextPredict = 0, lf = 0, liftDir = [0, 0, 0], dir = unit(sub(cross(this.spin, r), v));
    const ev = (name) => this.events.push({ t, name, alt: len(r) - R, speed: len(sub(v, cross(this.spin, r))), prop });
    const thrustMax = (n, alt) => this._thrust(n, alt);
    const light = (name, n) => { if (ignitions <= 0 || prop <= 0) { ev(`${name} skipped (${ignitions <= 0 ? 'no ignitions left' : 'no propellant'})`); return null; } ignitions--; ev(`${name} start`); return { n, name }; };
    let land = null;
    for (let step = 0; step < 400000 && !land; step++) {
      const rr = len(r), alt = rr - R, up = unit(r), vrel = sub(v, cross(this.spin, r)), vUp = dot(vrel, up);
      const dt = phase === 'landing' && alt < 2000 ? 0.02 : 0.1;
      let F = 0, throttle = 0;
      if (phase === 'coast1' && t >= d.t0 + (k.boostbackDelay ?? 10)) { burn = light('Boostback burn', k.boostbackEngines ?? 3); phase = burn ? 'boostback' : 'coast2'; }
      if (phase === 'boostback') {
        if (t >= cutAt || prop <= 0) { ev('Boostback burn end'); phase = 'coast2'; burn = null; }
        else if (t >= nextPredict) {
          // cut off when the predicted impact point (entry burn included) reaches the target: timed from the rate the miss shrinks
          const miss = this._miss(r, v, t, m, prop), mm = len(miss), rate = (lastMiss - mm) / 0.5;
          if (mm > lastMiss) cutAt = t;
          else { dir = unit(miss.map((x) => -x)); if (lastMiss < Infinity && rate > 0 && mm / rate < 0.5) cutAt = t + mm / rate; lastMiss = mm; nextPredict = t + 0.5; }
        }
        if (burn) throttle = 1;
      }
      if (phase === 'coast2' || phase === 'aero') dir = unit(vrel.map((x) => -x));   // engines first
      if (phase === 'coast2' && vUp < 0 && alt <= k.entryAlt) { burn = light('Entry burn', k.entryEngines ?? 3); phase = burn ? 'entry' : 'aero'; }
      if (phase === 'entry') {
        dir = unit(vrel.map((x) => -x)); throttle = 1;
        if (alt <= k.entryEndAlt || len(vrel) <= k.entryEndSpeed || prop <= 0) { ev('Entry burn end'); phase = 'aero'; burn = null; throttle = 0; }
      }
      const n1 = k.landingEngines ?? 1;
      if (phase === 'aero') {
        if (t >= nextPredict) {   // grid fins: steer the lift-free impact point onto the target
          const miss = this._miss(r, v, t, m), vd = unit(vrel);
          liftDir = unit(madd(miss.map((x) => -x), vd, dot(miss, vd)));
          lf = Math.min(1, len(miss) / (k.finGainM ?? 2000)); nextPredict = t + 1;
        }
        // landing-burn ignition: a vertical fall predicted with drag and the ignition fraction of one engine's thrust would stop at the ground
        if (vUp < 0 && alt < 20e3 && this._stopHeight(alt, len(vrel), m, n1, k.landingIgnition ?? 0.75) <= 0) { burn = light('Landing burn', n1); phase = burn ? 'landing' : 'fall'; lf = 0; }
      }
      if (phase === 'landing') {
        // vertical: throttle found by bisection so that a fall predicted with drag (as for the ignition) ends at touchdownSpeed at h = 0;
        // horizontal: explicit guidance (a = -6 dp/T^2 - 4 dv/T, as for the Moon landing) to the pad, pure velocity nulling for the last 50 m
        const h = Math.max(alt, 0.05), vT = k.touchdownSpeed ?? 1, vDown = Math.max(-vUp, 0), Tm = thrustMax(n1, alt), fMin = e.minThrottle ?? 0;
        let lo = fMin, hi = 1;
        if (this._stopHeight(h, vDown, m, n1, hi, vT) <= 0) lo = 1;
        else if (this._stopHeight(h, vDown, m, n1, lo, vT) >= 0) hi = lo;
        for (let i = 0; i < 12 && hi - lo > 1e-3; i++) { const f = (lo + hi) / 2; if (this._stopHeight(h, vDown, m, n1, f, vT) > 0) hi = f; else lo = f; }
        this._stopHeight(h, vDown, m, n1, Math.max((lo + hi) / 2, fMin), vT);
        const p = horiz(sub(r, this._targetAt(t)), up), vh = horiz(vrel, up), tgo = Math.max(this._tStop - (k.divertLeadS ?? 3), 0.5);   // sideways motion done a few seconds before touchdown
        const ah = h > 50 ? madd(p.map((x) => -6 * x / (tgo * tgo)), vh, -4 / tgo) : vh.map((x) => -x / 1.5);
        const tiltMax = ((k.maxTiltDeg ?? 30) - 20 * Math.max(0, 1 - h / 200)) * Math.PI / 180;   // nearly upright for the last 200 m
        const aDrag = sub(this._accB(r, v, m, 0, null, 0, null), up.map((x) => -x * b.mu / (rr * rr)));   // drag only
        const Tv = Math.max((lo + hi) / 2, fMin) * Tm * Math.cos(Math.min(tiltMax, 0.2));
        let Th = horiz(madd(ah, aDrag, -1), up).map((x) => x * m); const thm = len(Th), thMax = Tv * Math.tan(tiltMax);
        if (thm > thMax) Th = Th.map((x) => x * thMax / thm);
        const Tvec = madd(Th, up, Tv);
        throttle = Math.min(1, Math.max(fMin, len(Tvec) / Tm)); dir = unit(Tvec);
      }
      if (burn && throttle > 0 && prop > 0) {
        const mdot = throttle * burn.n * e.thrustVac / (e.ispVac * G0), dm = Math.min(mdot * dt, prop);
        F = throttle * thrustMax(burn.n, alt) * (dm / (mdot * dt));
        prop -= dm; m -= dm;
        if (prop <= 0) ev('Propellant exhausted');
      }
      const [r1, v1] = this._rk4(r, v, m, dt, F, dir, phase === 'aero' ? lf : 0, liftDir);
      const a0 = alt, a1 = len(r1) - R;
      if (a1 <= 0) {   // touchdown (or impact)
        const f = a0 > 0 ? a0 / (a0 - a1) : 0, ri = madd(r, sub(r1, r), f), vi = madd(v, sub(v1, v), f), ti = t + f * dt;
        const upi = unit(ri), vg = sub(vi, cross(this.spin, ri)), ll = latLonFromInertial(b.id, ri, k.epoch + ti);
        const tilt = Math.acos(Math.min(1, Math.max(-1, dot(dir, upi)))) * 180 / Math.PI;
        const speed = len(vg), err = len(horiz(sub(ri, this._targetAt(ti)), upi));
        t = ti; ev(phase === 'landing' ? 'Touchdown' : 'Impact');
        land = { t: ti, r: ri, speed, vVert: -dot(vg, upi), vHoriz: len(horiz(vg, upi)), error: err, tilt, propLeft: prop, lat: ll.lat, lon: ll.lon,
          landed: phase === 'landing' && speed <= (k.maxTouchdownSpeed ?? 6) && tilt <= (k.maxTiltTouchdownDeg ?? 10) };
        this.T.push(ti); this.P.push(ri); this.V.push([0, 0, 0]); this.Q.push(qFromXAxis(dir, localFrame(ri).north));
        break;
      }
      r = r1; v = v1; t += dt;
      this.T.push(t); this.P.push(r); this.V.push(v); this.Q.push(qFromXAxis(dir, localFrame(r).north));
      if (t - d.t0 > 3600) break;
    }
    this.impact = land ? { t: land.t, r: land.r, speed: land.speed, landed: land.landed } : null;
    this.report = land ? { mode: k.mode, ...land, r: undefined, events: this.events, propAtSeparation: k.prop, target: k.target } : { mode: k.mode, landed: false, events: this.events };
  }
  stateAt(t) {
    const s = super.stateAt(t);
    if (!s) return s;
    const te = this.impact ? Math.min(t, this.impact.t) : t;
    let lo = 0, hi = this.T.length - 1;
    while (hi - lo > 1) { const mi = (lo + hi) >> 1; if (this.T[mi] <= te) lo = mi; else hi = mi; }
    s.q = this.Q[te >= this.T[hi] ? hi : lo];
    // a landed booster stands on the (rotating) ground
    if (this.impact?.landed && t > this.impact.t) s.r = surfacePointInertial(this.body.id, this.report.lat, this.report.lon, this.d.recovery.epoch + t, this.body.radius);
    return s;
  }
}
