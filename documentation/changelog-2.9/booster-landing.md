# Falcon 9 first-stage return (opt-in) - 2.9

Ported from the 2.5 fork line (commit d1bdd4a) onto 2.8.

- `runValidationFlight('falcon-9', { recovery: 'rtls' | 'asds' })` cuts the first stage off with a recovery reserve (estimate: 12 % RTLS, 5 % droneship) left in its tanks; the upper stage flies on without it, so recovery costs payload.
- The separated stage is flown by `physics/booster-recovery.js` (`BoosterTrack extends DebrisTrack`): gravity, US76 drag in the rotating atmosphere, grid-fin lift, Merlin thrust vs pressure, minimum throttle and the engine's ignition count. Boostback aimed by impact prediction (3 engines), entry burn from 70 km to 40 km or 1,000 m/s (3 engines), 1-engine landing burn with predictive throttle and divert guidance.
- RTLS lands at 1.24 m/s, 0.5 m from the pad; droneship (630 km, Starlink June 2020) at 1.75 m/s, 15 m off.
- Landing speed, error, tilt, propellant left and the burn events are in `result.summary.recovery` and the `BOOSTER_RECOVERY` log entry.
- The 3D view and replay draw the booster with the debris renderer and leave it standing after landing; the debris report (`debrisReport`) gives its landing point instead of a ballistic impact.
- New validation rows against the Starlink and CRS-12 timelines: 5 of 7 pass, the RTLS boost-back and entry-burn start times miss by 10-12 % (see VALIDATION.md).
- The expendable Falcon 9 validation flight is bit-identical to 2.8 main 4451cda (fingerprint `74701e7dc497fb11`, asserted in `tests/booster-recovery.test.js`).
