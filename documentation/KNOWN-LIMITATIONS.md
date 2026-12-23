# Known limitations

Read this before you rely on any number. ASTRA LAB is a simplified engineering laboratory. The sections are in the order they were written; where an older note and *Added in 3.0* disagree, 3.0 is right.

## Added in 3.0
* **Curiosity:** the peak heating comes about 8 s late and the peak deceleration is about 11 g instead of 12.6 g; touchdown is about 28 s early (no divert manoeuvre). The air above 30 km is an assumed typical profile.
* **Apollo 11:** entry to splashdown is about a minute shorter than flown (the crew steered to a point farther away to avoid a storm; the model has no such target), and the lunar orbit insertion burn is about 2 % smaller. The burn home is about 10 % larger than flown (1,106 against 1,001 m/s), just outside its band.
* **Input data:** only the Saturn V (NASA flight evaluation report) and Electron (maker's payload guide) take their main masses and thrust from the maker or a flight report. The other seven use the numbers on Wikipedia pages, which are linked in the app.
* **New Shepard** has two throttle values tuned to its published apogee and top speed. It flies only 6 km above the 100 km line, so about a quarter of the slightly weaker or heavier copies stay below it.
* **First stages** still fly a stored pitch table, as real rockets do in thick air. The tables of the Saturn V, Electron and Vega are fitted or tuned; the others are plain round numbers.
* **Orientation:** nutation has only the main terms (good to about an arcsecond) and polar motion (up to 15 m on the ground) is not modelled. The Moon uses the IAU mean-axis formula, not the DE440 libration angles.
* **Space weather** is stored per day; the 3-hour changes inside a storm are not used. After the last stored day the user has to type in a value.
* No outside engineer has reviewed the simulator and it has not yet predicted a launch before it flew.

## What was and was not verified

* **The Windows installer (.exe) could not be built or run in the environment where this code was written** (no Windows machine and no access to the Electron download there). The packaging configuration (`package.json`, `src/main/*.cjs`, `installer-builder/BUILD-WINDOWS.bat`, the GitHub workflow) follows electron-builder's documented setup, and the main-process security logic is unit-tested against a mock of Electron, but **the first real build on Windows is the first real test of the packaging**. If something fails, the log file `Documents\ASTRA-LAB\logs\astra-lab.log` and the messages of `npm run dist` say why.
* The user interface was tested in headless Chromium (software WebGL) with 25 automated checks (`tests/ui-smoke.mjs`) and by inspecting screenshots, not on a Windows GPU. 3D performance on very old integrated graphics is unmeasured; use *Settings → 3D quality: Low* and 20 fps if it is slow.
* The online AI connection (Anthropic and OpenAI-compatible) was tested against local mock servers that speak the real wire formats, **not against the live services**.
* Windows 7 and 8 are no longer supported (since 2.7.1). Electron 22, the last line for them, crashed at start on Windows 11 24H2 / Server 2025 (GPU and renderer access violation in its Chromium 108 sandbox) and no longer received security updates. The app now uses Electron 44 and serves its files with `protocol.handle`.
* The installer is not code-signed (Windows SmartScreen will warn).

## Physics scope

* Bodies: Sun, Earth, Moon, Mars only, with JPL DE440 positions for 1950-2100 (Keplerian elements outside that span) and patched-conic transfers. No other planets, no N-body dynamics, no solar-radiation pressure.
* Monte Carlo covers thrust, Isp, propellant, structural and payload mass. There are no winds, density variations, guidance or sensor errors, so a high success probability here does not mean a high real-world reliability.
* Rigid bodies. No structural flexing, propellant slosh, engine chamber dynamics, combustion instability, wind, weather or turbulence.
* Aerodynamics are engineering-level tables and slender-body formulas, not CFD or wind-tunnel data. Heating is stagnation-point Sutton–Graves with lumped thermal capacity. Structural load is a ratio against per-component strength, not a finite-element analysis.
* Mars entry-descent-landing: since 2.9 the main simulator flies Curiosity's complete sequence (template "Mars landing (Curiosity)", validation case `msl-sim`); see *Added in 2.9* for what is simplified. The AI engineer still does not design Mars landers (it flags them as limited).
* Rover: procedural terrain, simplified traction model. A rover anomaly can produce a recorded failure record while the mission objective is still reported as reached.
* Geostationary transfer orbits and interplanetary trajectories can be simulated by hand-made missions but the AI's automatic design does not target them.

## AI engineer

* The offline engineer designs **two-stage launchers for payloads up to about 1500 kg** to circular orbits (first designs use a 5 % delta-v margin and are flagged as unverified estimates until simulated); heavier payloads often need a manual design. It builds probes, satellites, rovers and Moon landers from templates.
* It understands English only, by rules, not by a language model. Free-form conversation needs the optional online model.
* Automatic ascent tuning tries up to 12 pitch programmes (each a full simulation; a failing launcher can take about 30 s on a slow computer).

## User interface

* You can select a part in the 3D view, drag it along the vehicle and drag length / diameter handles. Free 3D placement is not offered: the vehicle is a stack, so position follows the order of the parts, and parts cannot be dragged into another stage (use the stage list).
* The imperial unit system converts displays and the common design fields (mass, length, force, area, speed, pressure); temperatures in the inspector stay in Kelvin.
* Separated stages and fairings are drawn and propagated as debris (nominal separation velocity, tumbling drag, no winds, no lift). Impact points are estimates, not range-safety clearances. Debris that separated from a rover or lander mission is not tracked.
* Experiments are limited to 120 cases per run.
* The demo project is computed live when you press the button (about 40 s), it is not a stored recording.
* User interface language: English.

## Student-friendly mode and Academy (1.2.0)

* Beginner mode hides information; it does not change any physics. The AI Helper's long answers are folded in Beginner mode (headline and first explanation visible).
* Not done in 1.2.0 (requests from the design brief that are still open): photorealistic planets (clouds, atmosphere shader, craters), free-flying camera with floating origin for multi-scale zoom, follow-camera on separated stages/probes, separated probe/rover as independently simulated and drawn objects with their own trajectory lines, Mars entry-descent-landing, more celestial bodies than Sun/Earth/Moon/Mars, drag-and-drop design comparison boards, a version-history browser with restore/rename UI, command palette and sound, graphics-quality LOD beyond the existing Low/Medium/High setting.
* The offline AI Helper understands teaching questions about the 44 lessons and 29 parts, but free-form requests written by lesson authors under *Challenge ideas* may need rewording (it is rule-based).
* Text size uses CSS zoom; on very small screens use *Normal* text size in Settings.

## Graphics and new screens (1.3.0)

* The Earth, Moon and Mars surfaces are procedural, not photographs or survey data: continents are coarse hand-written outlines, craters and Mars features are approximate. They are visual only and never touch the physics.
* The graphics were checked with software rendering only (about 8 frames per second in the test container, which has no graphics card). Speed on your laptop depends on its GPU; choose *Low* in Settings > 3D quality if it is slow.
* Still not done: free-flying camera with floating origin, the probe/rover as separately simulated objects, Mars landing, bodies beyond Sun/Earth/Moon/Mars, shadows and eclipses, a version-history browser.
* Known bug found but outside the simple builder: the AI tool `ADD_PAYLOAD` fails when a payload already exists (it removes the payload and then its computer twice). The simple builder uses its own safe payload code.

## Added in 1.4.0
- Graphics were checked only with software rendering in a container; frame rate on a real laptop GPU is untested.
- Parachutes are drawn stowed only (no open canopy); no shadows on the ground; planet textures are hand-made, not real maps.
- The "Fix it for me" button cannot repair a rocket that would need more than 33 engines to lift off; it shows where to change it instead.
- The thresholds of the flight report card stars (6 g, strength, heat, 3% spare fuel) are our own teaching choices, not an official standard.
- Windows .bat files and the .exe build are still untested on a real Windows PC.

## Added in 1.5.0
- Validation: the model reproduces most Saturn V and Falcon 9 numbers within the stated bands, but misses some (Saturn V max-Q altitude and speed, Falcon 9 vehicle height, Electron burn timing). The Falcon 9 and Electron pitch tables are fitted to reach the published orbit and labelled so. See documentation/VALIDATION.md.
- Ascent guidance ignores the launch azimuth for non-eastward launches from low-latitude sites, so a sun-synchronous orbit from Cape Canaveral does not work.
- Mars entry-descent-landing is not simulated (reusable booster landing: opt-in since 2.9, see the booster note at the end). The "Mars transfer" challenge is a delta-v budget check only.
- Cost figures in trade studies and the cost challenge are built from illustrative catalog prices, not real prices.
- Czech covers the app shell and main screens only. Lessons, glossary and AI replies are English.
- Teacher mode works with files only. Result hashes are not cheat-proof.
- At very small windows the text zoom is capped so the layout fits (about 1000 x 620 CSS px minimum).

## Added in 1.6.1
- "Fix it and fly again" fixed 14 of 19 failing rockets in our test run; the others end with an honest reason. In a small test, 1 of 13 rockets with all-green lights still failed in a real flight (8 %, before: 25 %). Green is a prediction; only a flight proves it.
- Watch live flies the saved flight path only after you launched or fixed that design once; otherwise it uses the default path.

## Moon rocket (1.8)
* Earth-to-Moon flights use patched conics: the Earth leg is two-body (no Moon gravity until the Moon's sphere of influence, no J2, no Sun), so the planner's launch time is an estimate that two on-board course corrections tidy up. The simulator integrates the real result.
* No return to Earth, no docking or turn-around of the lunar module, no free-return trajectory. The crew cabin is a mass only (no crew, air, life support). The landing site is wherever the lunar orbit leads.
* The launch date is chosen by the planner (stored in `data/moon-plans.js`); re-run `scripts/update-moon-plans.mjs` after changing the rocket or the physics. A flight takes about 5 simulated days and needs high time warp.

## Apollo 11 Moon rocket (1.9)
* The transposition/docking after TLI and the final docking in lunar orbit are scripted sequences that the 3D view plays back; physics keeps one rigid vehicle during them. The CSM is a passive companion while the LM flies. The replay screen does not play these sequences.
* Planning uses patched conics. The crew is mass only. Apollo-class masses, thrusts and the water-sublimator thermal model (lumped) are Estimated, not Real.
* Splashdown is simulated since 2.3 (service module drop, lifting entry, drogue and main parachutes, splashdown at 3 to 12 m/s). The bank law has no sideways targeting, so the landing point is not steered; the heat shield is one lump (since 2.9 its ablation and recession are computed at the stagnation point only). The trip home takes about 52 h with a 1146 m/s TEI (Apollo: about 59 h).
* The launch time comes from the planner and is at about dawn (sun -6 deg at the pad), not Apollo's date. The adapter is drawn see-through. Verified in headless Chromium, not in a real Electron window.

## Added in 2.0
- Real-mission checks: Curiosity touches down 43 s (10%) earlier than the real landing because the model has no divert manoeuvre and no sky-crane phase. Apollo 11 TEI is planned for the published 59.9 h trip, so it reproduces the burn size; the coast itself uses patched conics.
- Electron burn times remain outside their band (see VALIDATION.md). Saturn V Max-Q now matches (2.4).
- The Earth and Moon photo maps are 2048 x 1024 pixels, so close to the ground the generated detail takes over. `localStorage.setItem('astra.photoTex','0')` switches back to the fully generated planets. Mars and the other bodies are still generated.
- Share links rely on the `astralab://` protocol, which the installer (and the app on its first start) registers with Windows. When the app runs from source or the link is not clickable, paste the link or code into the Share dialog instead. Opening links was tested with simulated links, not on a real Windows desktop.
- The CI workflow needs the project in a GitHub repository; it was written and checked locally, not yet run on GitHub.
- Test bench verdicts use the same simulator as Launch, so they share all its simplifications.

## Added in 2.1
- The wind is one simple profile (20 % of the stated speed at the ground, the full speed at 12 km, none above 26 km) with two sine gusts. It is not a measured wind profile and has no turbulence model. There is no season- or site-dependent atmosphere: the air density is one scale factor.
- Precise gravity includes J2 only (no higher terms) and applies to the Earth and Mars. The Moon has no J2 in the model.
- Monte Carlo draws are independent; correlations between inputs are not modelled. A study of 500 flights can take 15 to 30 minutes.
- The fingerprints identify the inputs; they are not a security feature, and they change whenever any number of the vehicle, mission, weather or settings changes (including the random ids of a newly built design).
- Not added: engines with a thrust-versus-time curve, propellant slosh, structural flex, SPICE or CCSDS file import. These are the next steps toward agency-level use.


## Added in 2.3
* Slosh and flex are optional reduced-order models (first slosh mode per tank, one bending mode). They are off by default. No higher bending modes. Pogo (2.9) is a two-oscillator model that reports the shaking but does not feed it back into the trajectory.
* Saturn V validation: since the follow-up to 2.3 the S-IC centre engine is shut down at 135 s and a fitted pitch table (0 to 165 s) plus closed-loop steering reproduce Max-Q time and speed and the S-IC cutoff. The Max-Q altitude was 16% low until 2.4: the cause was the standard atmosphere, and a warm Florida day (tropical atmosphere) fixes it. The launch day's real sounding is not used.
* Atlas V 551, Ariane 5 ECA and New Shepard were added to Validation. They have few published trajectory numbers, so most rows check the build and the burn times. Atlas V: the core burn matches since 2.4 (the RD-180 throttles back, a tuned value); since 2.9 the Centaur burns twice (parking orbit, coast, circularisation) and ends at about 182 x 193 km. Ariane 5: GTO payload flown to a 200 km orbit only. New Shepard: Isp, propellant and dry mass are not published and were assumed; apogee is 59% too high. All of this is listed in VALIDATION.md.
* Correlated Monte Carlo uses Gaussian links between inputs; contradicting links are refused.
* CCSDS OEM/OPM/OMM and SPICE (text and binary SPK) exchange use a simplified EME2000 frame: the planet's spin axis is z, precession, nutation and polar motion are not modelled, and TEME (OMM) is read as EME2000. SPK segments in different frames cannot be chained (no frame rotation). UT1 is read as UTC. See documentation/DATA-EXCHANGE.md.
* Auto-update: tested with the real `electron-updater` against a local mock server on Linux (check, download, sha512 check, tampered file refused) and through the app's own IPC wrapper. NOT tested: the Windows installer, the restart-and-install step, a real internet server. The installer is not code-signed. See UPDATES.md.
* Windows: GitHub Actions builds the NSIS installer and portable exe on Windows, installs the installer silently, runs the installed app's smoke test (software rendering, the runners have no GPU) and uninstalls it. Real GPUs, the visible window and the auto-update download are not covered by CI.
* The Earth on the first page is visual only and falls back to a painted Earth without WebGL.

## Added in 2.4
* Warm tropical day (AFGL tropical atmosphere, a Planner switch): it is a typical Florida summer, not the real sounding of any launch. It moved the Saturn V Max-Q altitude from 11 km to 13 km. Earth only.
* Wind turning with height and one shear layer are simple shapes (a fixed turn reached at 12 km, one Gaussian layer), not measured profiles.
* Soyuz-2.1a was added to Validation (liquid strap-ons modelled at constant average thrust; the page's third-stage numbers disagree with its own burn time by 9%).
* Real satellite clouds are a fixed map; they do not move or match any date.

## Added in 2.9
* Real weather (Open-Meteo): a model forecast on 10 pressure levels up to about 20 km plus the ground, not a measured balloon sounding. It is used through the same sounding path, so above the top the standard atmosphere is blended in. Only the Open-Meteo forecast endpoint is allowed, so dates older than about 92 days or more than 16 days ahead fall back to the current hour; there is no historical weather archive. The desktop app only (the browser build never goes online).
* Launch weather rules: modelled on the NASA / Eastern Range lightning launch commit criteria and typical vehicle limits, simplified. The 15 m/s per km shear limit is illustrative, not a published vehicle value. Thick cloud is estimated from model cloud cover on pressure levels (only with Open-Meteo data); lightning needs your own observation, CAPE / lightning potential is only a hint. Anvil, debris-cloud, disturbed-weather, field-mill and triggered-lightning rules are not modelled. The rules read the project's environment, not a per-mission override.

## Added in 2.5
* Real weather: a balloon sounding replaces the standard atmosphere (temperature) and the simple wind. Pressure comes from the temperature profile by hydrostatic balance, so the ground pressure is the first level's when given. Above the file's top (30 km at most) the standard atmosphere is blended in. Turbulence is a simple gust on top of the measured wind; a sounding is one profile at one time and place, not the wind the rocket actually meets.
* Second slosh mode: classic cylindrical-tank formulas, but no coupling between tanks and no ring baffles other than the damping value.
* Mission-assurance review: the table of validated launchers is the state when the version was built (re-run `node scripts/update-validation-summary.mjs` after physics changes).
* Vega does not reach its published orbit in the model; PSLV-XL reaches its low point but not a circular orbit (single burn); Atlas V is circular since 2.9 (two Centaur burns). New Shepard's top speed is 31% high and its throttle value is tuned. Electron has 4 of 8 rows within band.
* Planet maps: Mars, the outer planets and the Moon are unchanged (no source of better maps could be reached from the build machine); only Earth got sharper maps and real clouds (2.4), which now drift.
* 2.9: radiative entry heating (Tauber-Sutton), ablation, fin leading-edge heating, pogo and a sampled flight computer are optional switches (Planner). All are engineering correlations or reduced-order models: heating is good to about a factor of 2, the fin model is one lumped edge per fin set, pogo has one structural and one feed-line mode, and the flight computer navigates attitude only (guidance still reads the true position and velocity).

## Added in 2.6
- Livery is bands and patterns only; no lettering or logos.
- Aurora is a static shader effect, visible on night-side Earth near the poles only.
- Daylight look is generated from the dark rules (`scripts/gen-daylight.py`); 3D views stay dark. Run the script again after changing dark panel colours in `ui/styles.css`.
- Engine rumble and countdown sounds are synthesised, not recorded.

## Added in 2.7 (fixes from the engineering audit, see CHANGELOG-2.7.md)
* Frames: the root frame is the J2000 ecliptic and every body has its own spin-axis frame, but there is still no precession or nutation and no polar motion: the Earth's axes are the J2000 equator (EME2000), so in 2026 a launch site sits about 0.36 deg away from where a full GCRF model puts it. Time scales UTC/TAI/TT/TDB/GPS/UT1 are handled (physics/time.js); the Earth rotation angle is the IAU ERA of UT1, with UT1 from a DeltaT table good to about 0.1 s unless a measured DUT1 is given. Mars and the Moon use the IAU mean pole with an arbitrary prime-meridian offset, so their longitudes are not the official ones.
* The Moon, Earth and Mars come from a compact fit of JPL DE440 (Moon within 40 m, Earth 90 m, Mars 0.6 km of the JPL kernel) for 1950-2100. Outside that span the old mean Kepler elements are used, and they are poor: by 2026 the Kepler Moon had drifted to the far side of its orbit (about 700,000 km off). Venus, Jupiter and Saturn positions are bundled but no body uses them yet.
* Drag is computed to 1000 km on Earth. In the long coast steps a fixed Cd of 2.2 on the end-on cross-section is used and the attitude is ignored; there is no solar-cycle or geomagnetic variation of the upper atmosphere (US76 is a mean). Orbit lifetime is therefore indicative.
* Precise gravity (J2, J3, J4) and the optional Sun and Moon pull (`settings.thirdBody`) are off by default. Third-body positions are held constant within a step. No higher harmonics, tides, solar radiation pressure or relativity.
* Pitch damping uses the same normal-force slope and centre of pressure as the static model. The body centre of pressure is still mid-length (a move to the nose broke validated launchers); a per-vehicle aero database is needed.
* The stored Apollo plan launches with the Sun 40 deg below the horizon (night): of the launch days within 60 days that reach the Moon with a 3-day trip, the only ones the course-correction solver can aim at the lunar equator are at night (or give a 63 h trip, which fails the 10% Mission Report check). The trip home is planned for 70 h (Apollo 11: 59.9 h) because the real Moon geometry at the planned date makes the 59.9 h trip cost about 1,150 m/s.
* Booster recovery (2.9, opt-in): the returning Falcon 9 first stage is a point mass with attitude taken from its thrust or velocity (no rotational dynamics, no flip manoeuvre time beyond the coast before boostback, no engine spool-up). Grid fins are a fixed lift-to-drag fraction (0.2, estimate); drag uses one constant coefficient (1.0, estimate) on the base area and is cut at the atmosphere's 200 km table height, not the 1000 km used for orbits (irrelevant below the ~90 km apogee of the return). No entry heating, no wind, no drone-ship motion; the drone ship is a fixed point 630 km downrange and RTLS lands at the launch pad (the real Landing Zone 1 is 15 km away). The reserve fractions (5 % droneship, 12 % RTLS) are estimates. The Starlink flight needs a short aiming burn that the real flight did not list, and the RTLS entry burn is only 0.7 s long because the stage is already near the estimated 1,000 m/s end speed. RTLS boostback and entry-burn start times miss the published CRS-12 timeline by 10-12 % (early MECO). The fitted Falcon 9 pitch table is for 22.8 t, so the lighter recovery payloads do not insert cleanly into the 200 km orbit and no maximum-payload search with recovery is offered. Recovery is available through the validation runner and mission data (`SEPARATE` with `recovery`); there is no button for it in the UI yet, but recovery runs draw the booster in the 3D view and replay and the debris report shows its landing point.

## Added in 2.9: Mars landing (Curiosity)
* The sky crane is NOT two bodies. Rover and descent stage stay one rigid vehicle; the last 20 m are flown at a constant 0.75 m/s and the descent stage's fly-away is only logged. There is no range target or divert manoeuvre, so the landing point is wherever the entry ends (the entry heading due east and the entry point 10 deg of longitude west of Gale crater are assumed).
* Mars still has an arbitrary prime-meridian offset (see 2.7 above), so "Gale crater, 137.44 E" is a longitude in the model's own Mars frame, not the official IAU one; the terrain under the vehicle is the generated terrain, shifted 4.5 km below the datum (it still varies by +/-0.5 km), not survey data.
* The entry is steered by the same simple g-target bank law as Apollo 11, not Curiosity's range-control guidance with bank reversals; the deceleration peak is therefore 8.4 g instead of 12.6 g. Four of 11 graded rows miss their band (peak deceleration, parachute height, parachute opening load, heat-shield separation time); see VALIDATION.md.
* Assumed (no source used): heat shield 385 kg, parachute drag coefficient 0.6 on 21.5 m with a 2 s inflation, heat-shield separation at Mach 0.8, engine Isp 220 s, the descent stage's attitude torque (the real stage steers by throttling its engines), the wheels' 1 m/s touchdown rating.
* Perseverance (2021) is not validated: its timeline and mass data were not gathered.

## Added in 2.9: NRLMSISE-00 (opt-in)
* `environment.atmosphere: 'msis'` needs space weather as input. The app is offline and has no file of historical F10.7/Ap, so a whole run uses one constant F10.7, 81-day F10.7 and daily Ap (the 3-hour Ap history mode is in the port but not wired to the simulator). Real storms last hours to days.
* Latitude is geocentric (the simulator's Earth is a sphere). Longitude comes from the Earth rotation angle, local solar time from the hour angle of the simulator's Sun (refreshed every 10 minutes, 0.04 deg). The epoch seconds are taken as UTC for day of year and UT (about 64 s off; negligible).
* Earth only, and only when chosen; Mars keeps its curve fit. Above 1000 km the density is zero. The speed of sound uses gamma = 1.4 at all heights.
* With a sounding or the warm tropical day: the table is used below its top, blended into NRLMSISE-00 over the next 20 km (density and pressure geometrically, temperature linearly), NRLMSISE-00 alone above. Jettisoned hardware ignores the sounding and uses NRLMSISE-00 at all heights (with the model off it likewise uses plain US76).
* Speed: one NRLMSISE-00 evaluation costs about 30 microseconds, so long coasts and debris tracks run several times slower with the model on (a launch to orbit: about 10 s instead of 6 s).
* ISS decay check: 127 m/day for a ballistic coefficient of 140 kg/m^2 at moderate activity is inside the commonly quoted 50-150 m/day; real ISS decay also depends on attitude and solar-array angle, which are not modelled.

## Added in 2.9: adaptive coast integrator
* `integrator: "dp45"` is opt-in. It covers unpowered coast only (also inside the thin upper atmosphere, with drag in its derivative); powered flight, q > 0.05 Pa, landing and ground stay fixed-step RK4. The tolerance is a per-step error: on a 300 x 12000 km orbit the error vs the analytic solution is 1.6 m after 10 periods at 1e-10 and 155 m after 100; 5 mm after 10 periods at the default 1e-13 (the fixed 2 s RK4 is 1 mm there with 10x the steps; 1e-15 gives 0.04 mm).
* The step is capped at the larger of the fixed-step coast step and the telemetry interval (at most 30 s near a planet; 0.1 s once the air density passes 1e-10 kg/m^3, so a decaying orbit falls back to the fixed-step length). SOI crossings are still detected after the step, as with RK4, not located exactly.
* Third-body positions and the vehicle mass in the drag term are held constant over each simulator step, as in the RK4 coast; with long dp45 steps (up to 30 s) this is the same approximation as before.
* With `dp45` the Moon rocket lands at a slightly different site than with RK4 (still soft): the trip is sensitive to small trajectory differences.

## Optimiser (added with the Optimiser screen)
See `documentation/OPTIMISATION.md`: the launch-path search is local and tunes only the `ascent` guidance law; transfer
burns are impulsive; staging uses the ideal rocket equation with constant structure ratios and ignores thrust-to-weight.
