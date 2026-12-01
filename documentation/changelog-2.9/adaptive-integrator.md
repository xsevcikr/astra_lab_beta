# Adaptive coast integrator (Dormand-Prince RK5(4)), opt-in

Ported from the 2.5 fork line (commit 21e1c16 and the follow-up in 9b0df71) onto 2.8.

* New setting `integrator: "dp45"` (with `tolerance`, default 1e-13). Unpowered coast steps are integrated with
  error-controlled Dormand-Prince RK5(4) substeps (7 stages, FSAL) instead of one fixed RK4 step. Powered flight,
  dense atmosphere (q > 0.05 Pa), landing and ground handling keep the fixed 0.02 s RK4.
* The derivative is the 2.8 coast derivative itself: point mass, J2-J4 (`j2`), Sun/Moon pull (`thirdBody`) and the
  free-molecular drag computed up to 1000 km. Drag is a smooth function of altitude, so it stays inside the
  error-controlled step (no separate "above the atmosphere only" rule is needed and no drag region is skipped).
* A step is never longer than the larger of the fixed-step coast step and the telemetry interval, and it still stops
  at timed events, event conditions (time to apo/periapsis, altitude) and the mission time limit.
* Neither setting is in `DEFAULT_SETTINGS`: runs without them are bit-identical to 2.8 (checked on three coast runs:
  same step count, telemetry count, events and final state bits).
* The run record names the integrator (`RK4 + Dormand-Prince 5(4) coast`).
* Tests: `tests/dp45.test.js` (8 tests).

Measured on one PC (shared with other jobs, wall times are indicative):

| Case | Fixed RK4 (2 s cap) | dp45 |
|---|---|---|
| 300 x 12000 km ellipse, 10 periods, error vs Kepler | 0.98 mm, 69,777 steps, 8.0 s | 1e-13: 5.0 mm, 7,127 steps, 0.63 s; 1e-15: 0.04 mm, 17,273 steps, 4.6 s |
| Same ellipse, 100 periods | | 1e-10: 155 m; 1e-12: 5.0 m |
| 400 km LEO, 6000 s, J2-J4 + Sun/Moon + drag, vs RK4 0.5 s | 12,000 steps | 0.02 mm apart, 617 steps |
| 250 km orbit decay over 20,000 s, semi-major axis loss | RK4 0.5 s: 5378.5 m, 40,000 steps | 5378.5 m, 2,121 steps |
