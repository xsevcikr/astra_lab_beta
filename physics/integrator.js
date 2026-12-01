// Classical 4th-order Runge-Kutta integrator for autonomous-or-time-dependent ODE systems y' = f(t, y).
// `f(t, y, dy)` must fill the pre-allocated `dy` array. States are plain arrays or Float64Arrays.
export function rk4Step(f, t, y, h, work) {
  const n = y.length;
  const w = work || makeRk4Work(n);
  const { k1, k2, k3, k4, tmp } = w;
  f(t, y, k1);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + 0.5 * h * k1[i];
  f(t + 0.5 * h, tmp, k2);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + 0.5 * h * k2[i];
  f(t + 0.5 * h, tmp, k3);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + h * k3[i];
  f(t + h, tmp, k4);
  for (let i = 0; i < n; i++) y[i] += (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  return y;
}
export function makeRk4Work(n) {
  return { k1: new Float64Array(n), k2: new Float64Array(n), k3: new Float64Array(n), k4: new Float64Array(n), tmp: new Float64Array(n) };
}
/** Semi-implicit (symplectic) Euler, provided only for comparison tests of numerical order. */
export function eulerStep(f, t, y, h, work) {
  const n = y.length; const w = work || makeRk4Work(n);
  f(t, y, w.k1);
  for (let i = 0; i < n; i++) y[i] += h * w.k1[i];
  return y;
}

// Dormand-Prince RK5(4) (Dormand & Prince 1980; Hairer, Norsett & Wanner, Solving ODEs I, table 5.2): 7 stages, the last one is
// f(t+h, y5) and serves as k1 of the next step (FSAL). Error = RMS over components of (y5 - y4)_i / (atol_i + rtol*max(|Y|, |Y5|)),
// where Y is the block of `block` components holding y_i (block 3: position and velocity vectors are scaled by their length, so a
// component passing through zero does not force tiny steps).
const DP = {
  c: [0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1],
  a: [[], [1 / 5], [3 / 40, 9 / 40], [44 / 45, -56 / 15, 32 / 9], [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
    [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656], [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84]],
  e: [71 / 57600, 0, -71 / 16695, 71 / 1920, -17253 / 339200, 22 / 525, -1 / 40],   // b5 - b4
};
export function makeDp45Work(n) {
  return { k: Array.from({ length: 7 }, () => new Float64Array(n)), tmp: new Float64Array(n), y5: new Float64Array(n) };
}
/** One trial step. `w.k[0]` must hold f(t, y). Leaves y untouched; the 5th-order result is in `w.y5`, f(t+h, y5) in `w.k[6]`. Returns the error norm (accept when <= 1). */
export function dp45Step(f, t, y, h, w, rtol, atol, block = 1) {
  const n = y.length, { k, tmp, y5 } = w;
  for (let s = 1; s < 7; s++) {
    const a = DP.a[s], out = s === 6 ? y5 : tmp;
    for (let i = 0; i < n; i++) { let acc = 0; for (let j = 0; j < s; j++) acc += a[j] * k[j][i]; out[i] = y[i] + h * acc; }
    f(t + DP.c[s] * h, out, k[s]);
  }
  let sum = 0;
  for (let b = 0; b < n; b += block) {
    let ny = 0, n5 = 0;
    for (let i = b; i < b + block; i++) { ny += y[i] * y[i]; n5 += y5[i] * y5[i]; }
    const mag = Math.sqrt(Math.max(ny, n5));
    for (let i = b; i < b + block; i++) {
      let e = 0; for (let j = 0; j < 7; j++) e += DP.e[j] * k[j][i];
      sum += (h * e / (atol[i] + rtol * mag)) ** 2;
    }
  }
  return Math.sqrt(sum / n);
}
/** Standard step-size factor 0.9·err^(-1/5), limited to [0.2, 5] (to at most 1 right after a rejection). */
export function dp45Factor(err, rejected) {
  const f = err === 0 ? 5 : 0.9 * err ** -0.2;
  return Math.min(Math.max(f, 0.2), rejected ? 1 : 5);
}
