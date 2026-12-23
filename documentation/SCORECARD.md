# ASTRA LAB scorecard (out of 1000)

A self-assessment with a **fixed rubric**. The rubric below was written on 2026-12-23, *before* the 3.0 work, so that the score could not be
moved by changing the questions. It is a self-assessment by the people (and the AI) who built the app, not an official NASA rating. Points that
need somebody else (an outside expert, a launch predicted in advance) are kept in the rubric although we cannot award them to ourselves.

| # | Area | Points | How it is measured |
|---|---|---|---|
| A | Matches real flights | 200 | 120 x (independent predictions inside the 2-sigma error bars / all predictions, Credibility page) + 80 x (nominal rocket flights that succeed / 9) |
| B | Survives small changes | 100 | 100 x mean share of dispersed flights that still succeed (24 per rocket, Credibility page) |
| C | Space environment | 100 | 20 each: tested real air model and space weather; gravity harmonics + Sun/Moon + sunlight pressure; JPL ephemeris checked against JPL Horizons (< 10 km Moon, < 1000 km Mars); real wind/weather; precession and official IAU body orientation |
| D | Numerical proof | 100 | 25 each: all automated tests pass; documented step-size convergence of a launch; textbook checks all pass; an independent code or data set reproduces our numbers |
| E | Real input data | 100 | 40 x share of validation rockets whose main masses and thrust come from the maker or the flight report (not an encyclopedia); 20 real planet maps for Earth, Moon, Mars; 20 real space-weather history; 20 every published number has a source link |
| F | Guidance and vehicle physics | 100 | 25 each: closed-loop guidance to orbit; no upper stage flown on a fitted table; entry, heating, slosh, flex, pogo models; navigation errors / flight computer |
| G | Simple to use | 100 | 40 Beginner menu no longer than it was (10 entries); 30 all browser UI suites pass; 30 no dead ends or broken pictures in a screen-by-screen walk |
| H | Engineering tools | 100 | 20 each: optimiser; Monte Carlo; SPICE/CCSDS exchange; requirements trace; reports and command line |
| I | Software quality | 50 | 25 CI fully green on the released commit; 25 Windows installer built and smoke-tested by CI |
| J | Outside confirmation | 50 | 25 independent review by an aerospace engineer; 25 a launch predicted before it flew and compared afterwards |

## Result (2026-12-23)

"Before" is the open 2.9 branch as it was when the rubric was written. "After" is 3.0.0.

| # | Area | Max | Before | After | Evidence for the points after, and what is missing |
|---|---|---|---|---|---|
| A | Matches real flights | 200 | 104 | **180** | 25 of 30 predictions inside the error bars (100) and 9 of 9 rockets reach their goal (80), documentation/CREDIBILITY.md. Before: 9 of 26 and 7 of 9. |
| B | Survives small changes | 100 | 55 | **97** | 209 of 216 dispersed flights succeed. New Shepard 18 of 24, PSLV-XL 23 of 24, all others 24 of 24. |
| C | Space environment | 100 | 80 | **100** | tests/crosscheck.test.js: Moon within 1 km and planets within 100 km of JPL Horizons, IAU orientation, NRLMSISE-00 with the measured Sun. Before: no official orientation. |
| D | Numerical proof | 100 | 50 | **100** | Unit suite passes, documentation/CONVERGENCE.md (largest change 0.07 %), 10 of 10 textbook checks, cross-check against ERFA, SciPy and the original NRLMSISE-00. Before: tests failing on the open branch, no convergence study. |
| E | Real input data | 100 | 42 | **69** | Only 2 of 9 rockets (Saturn V, Electron) use maker or flight-report masses and thrust: 9 of 40. Real maps, space weather and source links: 60 of 60. **Missing 31:** the makers' user manuals for the other seven rockets. |
| F | Guidance and vehicle physics | 100 | 50 | **100** | Closed-loop guidance from the second stage on for all orbital rockets; entry, heating, slosh, flex, pogo; navigation errors and flight computer (optional switches). |
| G | Simple to use | 100 | 70 | **100** | Beginner menu 9 entries, 21 of 21 UI suites pass, empty screens and broken 3D pictures repaired. |
| H | Engineering tools | 100 | 80 | **100** | Optimiser joined; Monte Carlo, SPICE/CCSDS, requirements trace, reports and command line were there. |
| I | Software quality | 50 | 25 | **50** | Windows installer built and smoke-tested by CI (25). The other 25 count only while every check on the released commit is green; if one is red, subtract them. |
| J | Outside confirmation | 50 | 0 | **0** | Cannot be earned by ourselves. |
| | **Total** | **1000** | **556** | **896** | |

### How strong is this score?
* It is a self-assessment. An outside engineer could judge the same evidence differently.
* The error bars of the Apollo 11 case come from only 8 dispersed flights, two of which did not get all the way home, and they are wide. The size of the lunar orbit insertion burn counts as a match for that reason; without it the count is 24 of 29 and the total does not change by more than a point.
* Four misses remain and are not hidden: Curiosity's peak heating time, peak deceleration and touchdown time, and the time from entry to splashdown of Apollo 11. One more (Curiosity's backshell separation) is in tension.

### What would bring it past 950
1. **Maker's data for seven rockets (up to +31):** the user manuals of Falcon 9, Atlas V, Ariane 5, Soyuz, Vega and PSLV.
2. **A launch predicted before it flies (+25)** and compared afterwards.
3. **A review by an aerospace engineer (+25).**
4. **The remaining misses (up to +21)**, mostly Curiosity's guidance during entry.
