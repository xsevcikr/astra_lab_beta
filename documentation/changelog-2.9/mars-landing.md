# Mars landing (Curiosity, 2012) in the main simulator

Ported from the 2.3-based line (fork commit aa06529) onto 2.8.

## Added
- Template **Mars landing (Curiosity)** (`mars-landing`): entry at 125 km, 5.845 km/s, -15.5 deg; lifting entry steered by the Apollo-style bank law; supersonic parachute at Mach 1.7; heat shield off; backshell off at 1.7 km above the ground; powered descent on eight throttled engines; the last 20 m at a constant 0.75 m/s standing in for the sky crane.
- `src/vehicles/msl.js` (vehicle, sourced masses and the assumptions marked as such) and `src/missions/mars.js` (event timeline).
- Validation case `msl-sim` (Validation > Does it match real missions?): 7 of 11 graded rows within band, 4 documented misses (peak entry deceleration, parachute height, parachute opening load, heat-shield separation time). Rows and sources are in VALIDATION.md.
- `tests/mars-landing.test.js`.

## Changed
- Landing guidance (`physics/guidance.js`) accepts an optional `startPhase` parameter. Without it the guidance behaves exactly as before, so existing missions do not change.

## Not done
- The sky crane is one rigid body; there is no divert or range target; the bank law is not Curiosity's range-control guidance. See KNOWN-LIMITATIONS.md, "Added in 2.9: Mars landing".
