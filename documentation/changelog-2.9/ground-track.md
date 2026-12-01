# Ground-track map (2.9)

Ported from the 2.5 fork (commit a2104b8) onto 2.8. Display and analysis only: no physics result changes.

## Added
- **Ground-track map** (`ui/lib/groundmap.js`, helpers in `src/core/groundtrack.js`): flown track split at the date line, current position, launch site, day/night terminator and Sun subpoint (from `sunDirection` and `rotationAngle`, so they follow the real time of day and season), the next two predicted orbits, and ground stations with visibility circles for the current altitude and minimum elevation.
- **Places:** a *Ground track* panel in Flight data (with *Export track CSV*: t, lat, lon, alt, primary), and a corner map over the 3D view in Mission Control and Replay. The *Map* / *Hide map* button is remembered (`localStorage astra.groundMap`). The corner map is hidden in Beginner mode.
- **Communication windows** per station (start, end, duration, max elevation) in Engineering Analysis > Metrics & timeline (`commWindowsForRun` in `run-analysis.js`), and a new HTML report section "Ground track and communication windows" with an SVG map and the table.
- **Stations:** your project's ground station plus 12 real ones, checked against official sources (cited in `groundtrack.js`):
  - DSN: JPL 810-005 module 301 Rev. K, Table 5 (WGS 84 geodetic).
  - NASA Near Earth Network: GSFC 453-NENUG Rev. 4, station location lines.
  - ESTRACK: NAIF/ESA frame kernel `estrack_v01.tf`.
  The fork's values from memory were within about 0.04 deg. The largest fix was White Sands, which moved from 32.50 N to 32.54 N.

## Changed compared with the fork
- **Prediction:** Kepler motion plus the secular J2 drift of the node, perigee and mean anomaly (Vallado eq. 9-41; `j2: false` gives pure two-body). For a 400 km, 51.64 deg orbit, the westward shift per orbit is 23.51 deg with J2 and 23.20 deg two-body. The node regression is about -5.0 deg/day and adds the extra 0.3 deg. Westward shift = (Earth rate - node rate) x nodal period, so J2 makes it larger. A value of 22.9 deg would need an orbit near 350 km.
- **Look:** follows the 2.8 design system. Colours come from the theme tokens (`--accent` track, `--warn` prediction and Sun, `--ok` station in view) and the font from `--font`. The panel and overlay styles live in `ui/theme.css`. The corner map sits bottom-left and moves above the cockpit strip when the cockpit is on, so it never covers the instruments.
- **Report:** the section number of "Data labels and assumptions" now stays 9 when a run has no ground track.

## Tests
- `tests/groundtrack.test.js` has 8 tests:
  - date-line split
  - visibility circle against the SMAD formula
  - polar circle
  - station coordinates against the cited values
  - terminator latitude and Sun subpoint longitude at J2000 (0.83 deg E, equation of time)
  - ISS two-body and J2 shift against the analytic rates
  - communication windows from telemetry
  - a real flight to orbit with the report
