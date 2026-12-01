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
