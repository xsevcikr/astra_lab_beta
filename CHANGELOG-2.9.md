# ASTRA LAB 2.9

2.9 brings the features of a separate 2.4/2.5 development line onto 2.8, adapted to 2.8's frames, time scales (physics/time.js), JPL DE440 ephemeris and new physics. The physics additions released alongside (entry and fin heating, pogo, flight computer, two-burn Centaur) are described in CHANGELOG-2.9-physics.md.

Everything new is opt-in unless stated: runs that do not use a new feature give the same results as before.

## Command line for studies

- **Command line (`npm run astra`).** Run the physics engine without the window: `list`, `inputs`, `run`, `sweep`, `mc` (Monte Carlo), `validate`. Writes `run.json`, `metrics.json`, `telemetry.csv` (full double precision) and a CCSDS OEM trajectory. See `documentation/SCIENTIST-GUIDE.md`.
- Flying a saved run record again checks its result fingerprint: REPRODUCED, or NOT REPRODUCED with exit code 3. Exit codes 0 / 1 / 2 / 3 for scripts and CI.
- `--set path=value` uses the Experiment Lab paths; `--date` (UTC) sets the launch epoch, also for missions that carry their own epoch (Moon, Apollo).
- No change to any result: nothing is added to the default settings, and plain inputs fly exactly as in the app.

## NRLMSISE-00 atmosphere and space weather


* New: `environment.atmosphere: 'msis'` uses NRLMSISE-00 for the Earth's air from the ground to 1000 km. It depends on place, local solar time, day of year and space weather (`environment.spaceWeather`: `quiet` 70/4, `moderate` 150/15 (default), `active` 250/50, `storm` 250/200 as F10.7/Ap, or `{f107, f107a, ap}`). Planner > Weather and gravity has the model choice and the space-weather preset.
* `physics/nrlmsise00.js` and `physics/nrlmsise00-data.js` are a line-by-line port of the public-domain C NRLMSISE-00 (Brodowski, release 20151122). All 17 reference outputs match to 1e-6.
* Used everywhere the simulator evaluates air: forces (density, speed of sound, pressure, temperature), ambient pressure for engine thrust (in flight and on the pad), drag in long coast steps (2.8's Cd 2.2 end-on model, with NRLMSISE-00 density at the position and time), and jettisoned hardware.
* Sounding or tropical day with NRLMSISE-00 on: the table is used below its top. Over the next 20 km it blends into NRLMSISE-00 (density and pressure geometrically, temperature linearly), and NRLMSISE-00 is used alone above that. Debris ignores the sounding, as it does with the model off.
* The run record shows `engine.atmosphere: 'NRLMSISE-00'` when the model is on. With the model off, nothing is stored and results are bit-identical to before (US76 path unchanged).
* Checks (`tests/msis.test.js`): 17 reference cases, presets, an ISS-like orbit losing 127 m/day at moderate activity (expected 50-150), storm decay more than 4x quiet in the debris propagator and in the simulator, model off = identical results, continuity of the sounding blend.

## Real launch-site weather and go / no-go rules


- **Get real weather (online, opt-in).** Mission Planner > Environment: one request to Open-Meteo (`https://api.open-meteo.com/v1/forecast`) for the launch site's latitude and longitude at the mission's launch hour (current hour when the launch date is outside the forecast range). A consent dialog shows the exact address before the first request. The answer is converted into the same sounding table that *Load a sounding file* produces (`src/core/weather.js` -> `soundingFromLevels` in `src/core/sounding.js`), so one code path drives the air and wind of the simulation. Source, address, valid time and fetch time are stored with it in the project's environment and in every run record, so runs repeat offline.
- **Main-process bridge `weather:fetch`.** GET only, https, host `api.open-meteo.com`, default port, no user/password in the address, `credentials: 'omit'`, redirects re-checked against the same allow-list. The AI bridge now shares the same request code (behaviour unchanged).
- **Launch weather GO / CAUTION / NO-GO** (`src/core/launch-rules.js`): surface peak wind, upper-level shear (default 15 m/s per km, illustrative), precipitation, thick cloud between 0 and -20 Â°C, lightning within 10 nmi / 30 min (user-entered; CAPE is a hint), temperature range. Each rule has a source note; limits are editable per vehicle (`vehicle.launchLimits`). Works with sounding files for wind, shear and temperature. Shown in the Planner and on the Simulation screen, with a non-blocking warning at launch.
- Run records now mark `engine.weather: true` when a sounding (file or Open-Meteo) is used.
- Without real weather or a sounding nothing changes: results are bit-identical.
- Tests: `tests/weather.test.js` (13, recorded fixture `tests/fixtures/open-meteo-ksc.json`, no network); `tests/electron-main.test.js` weather bridge test (allow-list, no credentials, redirect re-check).

## Adaptive coast integrator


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

## Ground-track map and communication windows


Ported from the 2.5 fork (commit a2104b8) onto 2.8. Display and analysis only: no physics result changes.

- **Ground-track map** (`ui/lib/groundmap.js`, helpers in `src/core/groundtrack.js`): flown track split at the date line, current position, launch site, day/night terminator and Sun subpoint (from `sunDirection` and `rotationAngle`, so they follow the real time of day and season), the next two predicted orbits, and ground stations with visibility circles for the current altitude and minimum elevation.
- **Places:** a *Ground track* panel in Flight data (with *Export track CSV*: t, lat, lon, alt, primary), and a corner map over the 3D view in Mission Control and Replay. The *Map* / *Hide map* button is remembered (`localStorage astra.groundMap`). The corner map is hidden in Beginner mode.
- **Communication windows** per station (start, end, duration, max elevation) in Engineering Analysis > Metrics & timeline (`commWindowsForRun` in `run-analysis.js`), and a new HTML report section "Ground track and communication windows" with an SVG map and the table.
- **Stations:** your project's ground station plus 12 real ones, checked against official sources (cited in `groundtrack.js`):
  - DSN: JPL 810-005 module 301 Rev. K, Table 5 (WGS 84 geodetic).
  - NASA Near Earth Network: GSFC 453-NENUG Rev. 4, station location lines.
  - ESTRACK: NAIF/ESA frame kernel `estrack_v01.tf`.
  The fork's values from memory were within about 0.04 deg. The largest fix was White Sands, which moved from 32.50 N to 32.54 N.

- **Prediction:** Kepler motion plus the secular J2 drift of the node, perigee and mean anomaly (Vallado eq. 9-41; `j2: false` gives pure two-body). For a 400 km, 51.64 deg orbit, the westward shift per orbit is 23.51 deg with J2 and 23.20 deg two-body. The node regression is about -5.0 deg/day and adds the extra 0.3 deg. Westward shift = (Earth rate - node rate) x nodal period, so J2 makes it larger. A value of 22.9 deg would need an orbit near 350 km.
- **Look:** follows the 2.8 design system. Colours come from the theme tokens (`--accent` track, `--warn` prediction and Sun, `--ok` station in view) and the font from `--font`. The panel and overlay styles live in `ui/theme.css`. The corner map sits bottom-left and moves above the cockpit strip when the cockpit is on, so it never covers the instruments.
- **Report:** the section number of "Data labels and assumptions" now stays 9 when a run has no ground track.

- `tests/groundtrack.test.js` has 8 tests:
  - date-line split
  - visibility circle against the SMAD formula
  - polar circle
  - station coordinates against the cited values
  - terminator latitude and Sun subpoint longitude at J2000 (0.83 deg E, equation of time)
  - ISS two-body and J2 shift against the analytic rates
  - communication windows from telemetry
  - a real flight to orbit with the report

## Mars landing (Curiosity)


Ported from the 2.3-based line (fork commit aa06529) onto 2.8.

- Template **Mars landing (Curiosity)** (`mars-landing`): entry at 125 km, 5.845 km/s, -15.5 deg; lifting entry steered by the Apollo-style bank law; supersonic parachute at Mach 1.7; heat shield off; backshell off at 1.7 km above the ground; powered descent on eight throttled engines; the last 20 m at a constant 0.75 m/s standing in for the sky crane.
- `src/vehicles/msl.js` (vehicle, sourced masses and the assumptions marked as such) and `src/missions/mars.js` (event timeline).
- Validation case `msl-sim` (Validation > Does it match real missions?): 7 of 11 graded rows within band, 4 documented misses (peak entry deceleration, parachute height, parachute opening load, heat-shield separation time). Rows and sources are in VALIDATION.md.
- `tests/mars-landing.test.js`.

- Landing guidance (`physics/guidance.js`) accepts an optional `startPhase` parameter. Without it the guidance behaves exactly as before, so existing missions do not change.

- The sky crane is one rigid body; there is no divert or range target; the bank law is not Curiosity's range-control guidance. See KNOWN-LIMITATIONS.md, "Added in 2.9: Mars landing".

## Falcon 9 booster return and landing


Ported from the 2.5 fork line (commit d1bdd4a) onto 2.8.

- `runValidationFlight('falcon-9', { recovery: 'rtls' | 'asds' })` cuts the first stage off with a recovery reserve (estimate: 12 % RTLS, 5 % droneship) left in its tanks; the upper stage flies on without it, so recovery costs payload.
- The separated stage is flown by `physics/booster-recovery.js` (`BoosterTrack extends DebrisTrack`): gravity, US76 drag in the rotating atmosphere, grid-fin lift, Merlin thrust vs pressure, minimum throttle and the engine's ignition count. Boostback aimed by impact prediction (3 engines), entry burn from 70 km to 40 km or 1,000 m/s (3 engines), 1-engine landing burn with predictive throttle and divert guidance.
- RTLS lands at 1.24 m/s, 0.5 m from the pad; droneship (630 km, Starlink June 2020) at 1.75 m/s, 15 m off.
- Landing speed, error, tilt, propellant left and the burn events are in `result.summary.recovery` and the `BOOSTER_RECOVERY` log entry.
- The 3D view and replay draw the booster with the debris renderer and leave it standing after landing; the debris report (`debrisReport`) gives its landing point instead of a ballistic impact.
- New validation rows against the Starlink and CRS-12 timelines: 5 of 7 pass, the RTLS boost-back and entry-burn start times miss by 10-12 % (see VALIDATION.md).
- The expendable Falcon 9 validation flight is bit-identical to 2.8 main 4451cda (fingerprint `74701e7dc497fb11`, asserted in `tests/booster-recovery.test.js`).

## Fixes and small features


- **Solar radiation pressure (opt-in).** New Mission Planner switch "Sunlight pressure", next to Precise gravity (`settings.srp`, with `srpCr` default 1.3 and `srpArea` default the vehicle reference area). Cannonball model a = Cr (S0/c)(1 AU/d)^2 A/m pointing away from the Sun, zero in the cylindrical shadow of the primary (4.54e-6 N/m^2 at 1 AU). It acts in both force paths (the full step and the long coast step). Run records and reports say "+ solar radiation pressure" when it is on. When it is off, nothing is stored and results are bit-identical. `physics/gravity.js`, `tests/srp.test.js`.
- **Safer saves on Windows.** If antivirus or the search indexer briefly locks the file, the atomic save retries the rename (EPERM/EBUSY/EACCES) with back-off. If the save still fails, it deletes the `.tmp` file, writes the error to the log and leaves the old file untouched. `src/main/main.cjs`.
- **Version history size cap.** The history is now limited to 16 MB as well as by count. The oldest unnamed snapshots go first, archived branches before the main line. Named versions and the current version are always kept. `src/core/history.js`.
- **Test runner.** `npm test` runs half as many files at once as the machine has cores, so tests with wall-clock budgets no longer time out. `scripts/run-tests.mjs`.
- **Validation data, checked against the primary sources:**
  - Electron lift-off thrust is now 190 kN from the official Rocket Lab page. The 224.3 kN used before is the official *peak* thrust.
  - The Electron stage-2 ignition row is now L+162 s at about 82 km (Payload User Guide 7.0, example flight profile). The 184 s / 126 km used before is fairing separation. The coast between stages is now 7 s.
  - Electron: 4/8 -> 6/8 rows within their band.
  - Saturn V liftoff mass is now compared at holddown-arm release: 2,899,008 kg (flight evaluation report, Table 20-1). Until 2.8 it was compared at S-IC ignition (2,941,221 kg).
  - New Saturn V context row: the flown maximum dynamic pressure, 35.2 kPa (report Table 4-1).
  - Saturn V stays at 16/16.
  - Every tuned value is now labelled FITTED, both in the data file and in a new "Fitted (tuned) values" section of VALIDATION.md. These are the pitch tables, the Saturn V tropical atmosphere, the Atlas V throttle and the New Shepard throttle. None of these values was changed.
