# 2.9: fixes and small features ported from the 2.4/2.5 line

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
