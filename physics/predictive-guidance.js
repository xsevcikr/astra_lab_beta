// Predictive ascent guidance (3.0): closed-loop steering of every stage after the first, to a planned cutoff point.
//
// The same job as the Saturn V's Iterative Guidance Mode and the Space Shuttle's Powered Explicit Guidance: the thrust direction follows the
// linear-tangent law  tan(pitch) = k0 + k1 t  (the optimum for a burn in vacuum), and k0, k1 are solved again every second so that the vehicle
// arrives at the cutoff radius with zero vertical speed exactly when it reaches the wanted speed. IGM and PEG use closed-form thrust integrals;
// here the rest of the ascent is integrated numerically (vertical plane, point-mass gravity, no air), through the coming stage changes, coasts,
// engine cutoffs, thrust changes and jettisons, which needs no approximations about the later stages. A weaker or heavier vehicle than
// planned therefore gets a new path to the same orbit instead of flying the wrong one: that is what a fitted pitch table cannot do.
//
// References: Chandler & Smith, "Development of the Iterative Guidance Mode with its application to various vehicles and missions", J. Spacecraft 4(7),
// 1967; McHenry et al., "Space Shuttle Ascent Guidance, Navigation, and Control", J. Astronautical Sciences 27(1), 1979.
//
// What the guidance knows: the vehicle's own present thrust, mass and propellant, i.e. perfect sensors. Navigation errors are a separate model (gnc.js).

const STEPS_PER_PHASE = 14;

/**
 * Fly the rest of the ascent in a vertical plane.
 * s0 {r, vr, vt, m}; phases [{coast, F, mdot, T, drop}] in order (the last phase is stretched if its propellant is not enough, so that there is
 * always an answer to steer by); jettisons [{mass, r}] leave when that radius is passed. Returns {r, vr, tgo, short} at the moment vt = vtT.
 */
export function predictAscent(s0, phases, jettisons, mu, vtT, k0, k1) {
  let { r, vr, vt, m } = s0, t = 0, dropped = 0;
  const deriv = (rr, u, w, a, th) => { const s = Math.sin(th), c = Math.cos(th); return [u, a * s - mu / (rr * rr) + (w * w) / rr, a * c - (u * w) / rr]; };
  const advance = (h, F, mdot) => {
    const am = (dt) => (F > 0 ? F / Math.max(m - mdot * dt, 1) : 0), th = (dt) => Math.atan(k0 + k1 * (t + dt));
    const a1 = deriv(r, vr, vt, am(0), th(0));
    const a2 = deriv(r + (h / 2) * a1[0], vr + (h / 2) * a1[1], vt + (h / 2) * a1[2], am(h / 2), th(h / 2));
    const a3 = deriv(r + (h / 2) * a2[0], vr + (h / 2) * a2[1], vt + (h / 2) * a2[2], am(h / 2), th(h / 2));
    const a4 = deriv(r + h * a3[0], vr + h * a3[1], vt + h * a3[2], am(h), th(h));
    return [0, 1, 2].map((i) => (h / 6) * (a1[i] + 2 * a2[i] + 2 * a3[i] + a4[i]));
  };
  for (let i = 0; i < phases.length; i++) {
    const p = phases[i], last = i === phases.length - 1;
    if (p.coast > 0) { const n = Math.ceil(p.coast / 10), h = p.coast / n; for (let k = 0; k < n; k++) { const d = advance(h, 0, 0); r += d[0]; vr += d[1]; vt += d[2]; t += h; } }
    // the final phase may run past its propellant (down to 40 % of its starting mass): the answer is then flagged as short
    const tMax = last ? Math.max(p.T, (0.6 * m) / Math.max(p.mdot, 1e-6)) : p.T;
    const h0 = Math.max(p.T / STEPS_PER_PHASE, 0.5);
    let tp = 0;
    while (tp < tMax - 1e-6) {
      const h = Math.min(h0, tMax - tp), d = advance(h, p.F, p.mdot);
      if (vt + d[2] >= vtT) { const f = (vtT - vt) / Math.max(d[2], 1e-9); return { r: r + f * d[0], vr: vr + f * d[1], tgo: t + f * h, short: last && tp + f * h > p.T, mass: m - p.mdot * f * h }; }
      r += d[0]; vr += d[1]; vt += d[2]; t += h; tp += h; m -= p.mdot * h;
      if (r < s0.r * 0.985) return { r, vr, tgo: t, short: true, low: true, vt, mass: m };
      while (dropped < jettisons.length && r >= jettisons[dropped].r) { m -= jettisons[dropped].mass; dropped++; }
    }
    m -= p.drop ?? 0;
  }
  return { r, vr, tgo: t, short: true, low: true, vt, mass: m };
}

/** Solve k0, k1 for arrival at rT with zero vertical speed when vt = vtT. Newton steps with a numerical Jacobian and backtracking. */
export function solveAscent(s0, phases, jettisons, mu, rT, vtT, guess, maxIt = 12) {
  let [k0, k1] = guess;
  const err = (a, b) => { const p = predictAscent(s0, phases, jettisons, mu, vtT, a, b); const miss = p.low ? (vtT - p.vt) / 10 : 0; return { p, e: [(p.r - rT) / 1000, p.vr / 5], n: Math.hypot((p.r - rT) / 1000, p.vr / 5) + miss }; };
  let cur = err(k0, k1);
  let it = 0;
  for (; it < maxIt && cur.n > 0.02; it++) {
    const T = Math.max(cur.p.tgo, 5), d0 = 1e-4, d1 = 1e-4 / T;
    const A = err(k0 + d0, k1), B = err(k0, k1 + d1);
    const a = (A.e[0] - cur.e[0]) / d0, b = (B.e[0] - cur.e[0]) / d1, c = (A.e[1] - cur.e[1]) / d0, d = (B.e[1] - cur.e[1]) / d1;
    const det = a * d - b * c;
    if (!(Math.abs(det) > 1e-12)) break;
    let s0k = -(d * cur.e[0] - b * cur.e[1]) / det, s1k = -(-c * cur.e[0] + a * cur.e[1]) / det;
    const big = Math.max(Math.abs(s0k), Math.abs(s1k) * T) / 1.0; if (big > 1) { s0k /= big; s1k /= big; }
    let f = 1, next = null;
    for (let j = 0; j < 7; j++, f /= 2) { const q = err(k0 + f * s0k, k1 + f * s1k); if (q.n < cur.n) { next = q; break; } }
    if (!next) break;
    k0 += f * s0k; k1 += f * s1k; cur = next;
  }
  return { k0, k1, miss: cur.n, p: cur.p, it };
}

/**
 * Terminal phase: only the vertical speed at cutoff is controlled (a constant pitch tangent). Steering for the height as well becomes stiff when
 * little time is left (the Saturn V's IGM dropped its position constraint near the end for the same reason).
 */
function solveTerminal(s0, phases, mu, vtT, k0) {
  let a = k0, fa = predictAscent(s0, phases, [], mu, vtT, a, 0);
  for (let i = 0; i < 6 && Math.abs(fa.vr) > 0.01; i++) {
    const d = 1e-3, fb = predictAscent(s0, phases, [], mu, vtT, a + d, 0), slope = (fb.vr - fa.vr) / d;
    if (!(Math.abs(slope) > 1e-6)) break;
    const st = Math.max(-0.5, Math.min(0.5, -fa.vr / slope)); a += st; fa = predictAscent(s0, phases, [], mu, vtT, a, 0);
  }
  return { k0: a, k1: 0, miss: Math.abs(fa.vr) / 5, p: fa };
}

/**
 * One guidance cycle. g.memo keeps {k0, k1, tSolve}. c needs {t, mu, radius, r, vr, vt, mass, ascentPlan()}; returns {pitch [rad], tgo, short} or null
 * when no plan can be made (the caller then falls back to the altitude-hold law).
 */
export function predictiveSteering(g, c) {
  const p = g.params, m = g.memo;
  const rT = c.radius + (p.targetAlt ?? 200000), ra = c.radius + Math.max(p.apoAlt ?? 0, p.targetAlt ?? 200000);
  const vtT = Math.sqrt(c.mu * (2 / rT - 2 / (rT + ra)));
  const cycle = p.cycle ?? 1, freeze = p.freeze ?? 1.5;
  const due = m.tSolve == null || (c.t - m.tSolve >= cycle && m.tgo - (c.t - m.tSolve) > freeze);
  if (due) {
    const plan = c.ascentPlan?.();
    if (plan?.phases.length) {
      const s0 = { r: c.r, vr: c.vr, vt: c.vt, m: c.mass };
      const seeds = m.k0 != null ? [[m.k0 + m.k1 * (c.t - m.tSolve), m.k1]] : [];
      let best = null;
      if (m.tgo != null && plan.phases.length === 1 && m.tgo - (c.t - m.tSolve) < (p.terminal ?? 25)) best = solveTerminal(s0, plan.phases, c.mu, vtT, m.k0 + m.k1 * (c.t - m.tSolve));
      else for (const gs of [...seeds, [0.5, -0.0012], [0.9, -0.002], [0.2, -0.0004], [1.6, -0.004]]) {
        const s = solveAscent(s0, plan.phases, plan.jettisons, c.mu, rT, vtT, gs);
        if (!best || s.miss < best.miss) best = s;
        if (best.miss < 0.5) break;
      }
      if (best && best.miss < (p.maxMiss ?? 40)) { m.k0 = best.k0; m.k1 = best.k1; m.tSolve = c.t; m.tgo = best.p.tgo; m.short = !!best.p.short; m.miss = best.miss; m.massAtCutoff = best.p.mass; m.solves = (m.solves ?? 0) + 1; }
      else if (m.k0 == null) return null;
    } else if (m.k0 == null) return null;
  }
  const dt = c.t - m.tSolve;
  return { pitch: Math.atan(m.k0 + m.k1 * dt), tgo: Math.max(m.tgo - dt, 0), short: m.short, miss: m.miss };
}
