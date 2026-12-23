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
