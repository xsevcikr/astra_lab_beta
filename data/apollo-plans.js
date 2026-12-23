// Stored launch plan of the ready-made Apollo-style Moon rocket (data/templates.js). Written by scripts/update-apollo-plans.mjs; do not edit by hand.
// A plan is the launch epoch and the burn start found by flying the Saturn V ascent in the real simulator and searching the Earth-Moon launch window.
// tests/apollo.test.js re-plans the rocket and fails when these numbers have drifted, then flies the stored plan.
export const APOLLO_PLANS = { default: {
  "parkingAltitude": 185000,
  "aimAltitude": 110000,
  "ascent": {
    "azimuth": 72
  },
  "epoch": -961280374.2,
  "parkEnd": 678.9,
  "burnStart": 9880.8,
  "burnSeconds": 282.3,
  "apogeeAltitude": 543427775,
  "tofSeconds": 262785,
  "impulsiveDv": 3162.4,
  "missKm": 11.9,
  "sunElevationAtLaunch": 38,
  "targetInclination": 176,
  "correctionDv": 13.6,
  "parkingPeriKm": 184.6,
  "parkingApoKm": 193.2,
  "model": "Patched conics (Earth, then Moon) for the plan; the flight itself is integrated by the simulator."
} };
