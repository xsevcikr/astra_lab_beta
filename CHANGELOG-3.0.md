# ASTRA LAB 3.0: real data and flights that work

## 3.0.1 (2026-12-23)
* **Updates:** the text "Restart ASTRA LAB to install it" made people close and reopen the app, which installs nothing. It now names the button. A downloaded update is offered again at the next check, an automatic check no longer disturbs a download, "Check now" no longer hides "Restart and install", and an installer that does not start is reported.
* **Settings:** two saves at the same moment no longer fail with "settings not saved".

One release that joins the open 2.9, Credibility and Optimiser branches and then closes the gap between the simulator and real flights. No new
screens were added. The scorecard (documentation/SCORECARD.md) shows the points before and after, with the evidence.

## Rockets reach orbit the way real ones do
* **Closed-loop guidance** (`physics/predictive-guidance.js`): from the second stage on, the flight computer predicts where the engines will leave the rocket and corrects the steering. All nine validation rockets now succeed (seven before), and small errors in thrust, mass or air no longer lose the flight.
* **A drag bug fixed:** a battery or computer placed inside the rocket could hide the nose cone and make the model fly a blunt body.
* **Saturn V** uses the flown masses, thrust and times of NASA's flight evaluation report and is compared with the flown trajectory, not the press kit's plan.
* **Orbit plane:** launchers steer to the chosen inclination.

## Real positions, real directions, real dates
* **Official orientation** (`physics/orientation.js`): the Earth uses the IAU 2006 precession, the main nutation terms and the Earth rotation angle; the Moon and Mars use their official IAU poles and prime meridians. Latitude and longitude now mean the same as on NASA maps.
* **Apollo 11 flies on its real date**, 16 July 1969. The launch time that the geometry asks for is 8 minutes from the real one. The way to the Moon and back is planned with the pull of Earth, Moon and Sun together.
* **Curiosity** starts from the entry state JPL reconstructed, with the air of its landing day, and lands near its real longitude.
* **Space weather:** "The real Sun on the flight date" uses the measured solar flux and geomagnetic index of each day from 1957 to 2025.
* **Mars** is drawn from the USGS Viking colour mosaic and the MOLA height map instead of a painted texture.

## Checked by someone else's code
* `tests/crosscheck.test.js` compares the simulator with JPL Horizons positions, the IAU ERFA library, the original NRLMSISE-00 Fortran, an independent standard atmosphere and orbits integrated by SciPy with JPL DE421.
* `documentation/CONVERGENCE.md`: three launches flown with five step sizes.
* The Credibility page now has error bars for the Mars and Apollo cases too.

## Simpler to use
* Screens that were empty for a beginner say what to do next and have one button for it.
* The 3D picture no longer starts at a quarter of its size, and the Earth in the builder no longer stays pink until you touch it.

## What did not get solved
See documentation/KNOWN-LIMITATIONS.md, "Added in 3.0", and the scorecard.

## Changed results
The physics changed, so every flight has a new fingerprint and the regression baseline and the reference flight of the booster test were approved again. Stored runs of older versions are still readable, but flying them again gives slightly different numbers.
