# Using ASTRA LAB for studies (scientist guide)

ASTRA LAB's physics engine runs the same way in the window, in the tests and on the command line. Results are deterministic: the same inputs give bit-identical telemetry on every run with the same Node/Electron version.

Read `KNOWN-LIMITATIONS.md` before relying on a number. This is a design-study and teaching tool, **not** a certified flight-dynamics tool.

Other sections may be added below by other features; each is self-contained.

---

## Command line

Needs Node.js 18 or newer. Run it from the project folder (`scripts/astra-cli.mjs`; `npm run astra -- --help` prints the usage).

```
npm run astra -- list                                         # validation vehicles to start from
npm run astra -- inputs falcon-9 --out f9.json                # a ready-to-run inputs file
npm run astra -- run f9.json --out f9run                      # fly it
npm run astra -- run f9run/run.json                           # fly it again: REPRODUCED / NOT REPRODUCED
npm run astra -- run f9.json --set settings.j2=true --set settings.thirdBody=true
npm run astra -- run f9.json --date 2026-11-21T12:00Z         # launch on a real date (UTC)
npm run astra -- sweep f9.json --param "vehicle.kind[engine].thrustVac" --mode scale --range 0.95:1.05:5 --out sweep.csv
npm run astra -- mc f9.json --runs 200 --seed 7 --weather --out mc
npm run astra -- validate                                     # all vehicles against published data; exit 1 if a row fails
```

- **Inputs:** a JSON file with `{vehicle, mission, environment?, settings?}`, a project bundle (`astra.bundle/1`, exported from Projects) or a run record (`astra.run/1`). The vehicle format is the one the app saves (a `components` list). For a bundle the active vehicle and mission are flown with the same physics settings the window uses (`accuracy`, `dt`, `recordMax`, `j2`, `slosh`, `flex`). Plain inputs get no extra settings, so a CLI run equals an app run of the same inputs.
- **Paths** for `--set` and `--param` are the Experiment Lab paths: `settings.j2` (J2, J3, J4), `settings.thirdBody` (Sun and Moon), `settings.slosh`, `settings.flex`, `settings.dt`, `environment.densityScale`, `environment.wind.speed`, `vehicle.kind[engine].thrustVac`, `vehicle.group[stage1].propellantScale`, `mission.targetAltitude`. Values are read as JSON (`true`, `1.5`), otherwise as text.
- **`--date`** is UTC (a time without a zone is still read as UTC). It sets `environment.epoch` (seconds after J2000), which drives Earth rotation (GMST), the Sun and Moon positions and the third-body pull. A mission that carries its own epoch (Moon and Apollo plans) has that epoch moved as well, because a mission's own environment overrides the run's.
- **Outputs of `run --out`:** `run.json` (everything needed to re-run: inputs, settings, events, result, fingerprints), `metrics.json`, `telemetry.csv` (one column per channel, unit in the header, every value in full double precision: it reads back to the identical number; `--channels t,alt,speed` limits the columns), `trajectory.oem` (CCSDS OEM 2.0, simplified EME2000 frame, see `src/core/ccsds.js`).
- **`sweep`** writes one CSV row per value (key metrics, full precision, and the inputs fingerprint). **`mc`** uses the same Monte Carlo as the app (default dispersions of the vehicle, `--weather` adds wind and density); writes `montecarlo.json` and `montecarlo.csv`.
- **Reproducibility:** running a run record again (without `--set` or `--date`) compares the result fingerprint with the stored one. Manual commands recorded during a live run are replayed at their simulation times.
- **Exit codes:** 0 success, 1 error or a failed validation row, 2 the mission failed, 3 a re-run did not reproduce its fingerprint.
# Scientist guide

<!-- section: NRLMSISE-00 (port-msis). Other sections may be added by other 2.9 ports; keep this one separate when merging. -->
## NRLMSISE-00 atmosphere (2.9, opt-in)

| Switch | What it does | Check |
|---|---|---|
| `environment.atmosphere: "msis"`, `environment.spaceWeather` | NRLMSISE-00 for the Earth up to 1000 km: place, local solar time, day of year, F10.7, Ap; the drag density includes anomalous oxygen (GTD7D). Presets: quiet (70/4), moderate (150/15, default), active (250/50), storm (250/200), or `{f107, f107a, ap}`. Off: US Standard Atmosphere 1976 (drag to 1000 km) | All 17 published NRLMSISE-00 test outputs to 1e-6; ISS-like orbit (BC 140 kg/m^2, 400 km) loses 127 m/day at moderate activity (expected about 50-150); storm decay more than 4x quiet (`tests/msis.test.js`) |

* Inputs per sample: latitude and longitude from the position and the Earth rotation angle, local solar time from the hour angle of the Sun, day of year and UT from epoch + mission time.
* With a sounding file (or the warm tropical day): the table is used below its top, blended into NRLMSISE-00 over the next 20 km, and NRLMSISE-00 is used alone above.
* The run record shows `engine.atmosphere: "NRLMSISE-00"`. With the model off, results are bit-identical to runs without it.
* Space weather is constant over a run (offline, no historical F10.7/Ap file). Observed values: NOAA SWPC.
