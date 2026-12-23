// Validation against REAL MISSIONS (2.0). src/core/validation.js checks three launchers; this module checks the rest of the physics:
//   * orbital mechanics: the orbit, escape and transfer numbers every mission planner uses, against published values;
//   * Curiosity (Mars Science Laboratory) entry, descent and landing, flown in the entry simulator, against NASA's EDL timeline;
//   * Curiosity again (2.9), the whole entry, descent and landing flown in the MAIN simulator, against the reconstructed flight data;
//   * Apollo 11, the whole mission flown in the main simulator (launch to splashdown), against the Apollo 11 Mission Report.
// Every published value carries its source. Inputs taken from the mission (entry speed, planned trip home ...) are listed as inputs and are
// never graded. A row that misses its band is reported as a miss; nothing here is tuned toward the answer.
import { getBody } from '../../physics/bodies.js';
import { orbitalPeriod, escapeSpeed, hohmann } from '../../physics/orbital.js';
import { Simulation } from '../../physics/simulation.js';
import { simulateEntry, ENTRY_VEHICLES } from '../engineering/flight/entry.js';
import { convertTime } from '../../physics/time.js';
import { yieldToLoop } from './runner.js';

const H = 3600, DAY = 86400, FT = 0.3048;
const get = (hms) => { const [h, m, s] = hms.split(':').map(Number); return h * H + m * 60 + s; };

const SRC_ISS = 'https://www.nasa.gov/reference/international-space-station/';
const SRC_EARTH = 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/earthfact.html';
const SRC_MARS = 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/marsfact.html';
const SRC_MOON = 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/moonfact.html';
const SRC_GEO = 'https://en.wikipedia.org/wiki/Geostationary_orbit';
const SRC_MSL = 'https://en.wikipedia.org/wiki/Mars_Science_Laboratory';
const SRC_MSL_EDL = 'https://science.nasa.gov/resource/final-minutes-of-curiositys-arrival-at-mars';
const SRC_MEDLI = 'https://ntrs.nasa.gov/api/citations/20170002212/downloads/20170002212.pdf';   // Munk et al. 2013, MEDLI: reconstructed EDL timeline
const SRC_WAY = 'https://ntrs.nasa.gov/api/citations/20130011617/downloads/20130011617.pdf';     // Way 2013, Preliminary assessment of the MSL EDL simulation
const SRC_A11 = 'https://www.nasa.gov/wp-content/uploads/static/history/afj/ap11fj/pdf/a11-postlaunch-rep.pdf';

const row = (id, label, metric, value, unit, tol, source, url, note) => ({ id, label, metric, value, unit, tol, kind: tol == null ? 'context' : 'graded', source, url, note });

// ---- orbital mechanics ----------------------------------------------------------------------------------------------
function runOrbits() {
  const E = getBody('earth'), M = getBody('mars'), L = getBody('moon'), S = getBody('sun');
  const rGeo = Math.cbrt(E.mu * (E.rotationPeriod / (2 * Math.PI)) ** 2);
  const rLeo = E.radius + 300e3;
  const leoGeo = hohmann(E.mu, rLeo, rGeo);
  const em = hohmann(S.mu, E.elements.a, M.elements.a);
  return {
    issPeriod: orbitalPeriod(E.mu, E.radius + 420e3),
    geoAlt: rGeo - E.radius,
    escEarth: escapeSpeed(E.mu, E.radius), escMars: escapeSpeed(M.mu, M.radius), escMoon: escapeSpeed(L.mu, L.radius),
    moonPeriod: orbitalPeriod(E.mu + L.mu, L.elements.a),
    leoGeoDv: leoGeo.dvTotal,
    marsTransfer: em.tof,
  };
}
const ORBIT_ROWS = [
  row('iss', 'Space station orbit time (circle 420 km up)', 'issPeriod', 92.9 * 60, 's', 0.02, 'NASA ISS facts and figures: about 92.9 minutes at about 420 km (the altitude varies by tens of km)', SRC_ISS),
  row('geo', 'Height of a geostationary orbit', 'geoAlt', 35786e3, 'm', 0.01, 'Geostationary orbit: 35,786 km above the equator', SRC_GEO),
  row('escE', 'Escape speed from the Earth', 'escEarth', 11186, 'm/s', 0.01, 'NASA Earth fact sheet: 11.186 km/s', SRC_EARTH),
  row('escM', 'Escape speed from Mars', 'escMars', 5027, 'm/s', 0.01, 'NASA Mars fact sheet: 5.027 km/s', SRC_MARS),
  row('escL', 'Escape speed from the Moon', 'escMoon', 2380, 'm/s', 0.01, 'NASA Moon fact sheet: 2.38 km/s', SRC_MOON),
  row('moonP', 'Time for the Moon to go round the Earth', 'moonPeriod', 27.3217 * DAY, 's', 0.01, 'NASA Moon fact sheet: sidereal orbit period 27.3217 days', SRC_MOON),
  row('leoGeo', 'Delta-v from a 300 km orbit to geostationary (Hohmann, no plane change)', 'leoGeoDv', 3890, 'm/s', 0.03, 'Textbook value (e.g. Curtis, Orbital Mechanics for Engineering Students): about 3.89 km/s', SRC_GEO),
  row('marsT', 'Earth to Mars trip (Hohmann) vs Curiosity\'s real cruise (26 Nov 2011 to 6 Aug 2012)', 'marsTransfer', 254 * DAY, 's', 0.10, 'Curiosity cruise: 254 days. A real trip is not an exact Hohmann transfer, so the band is 10%.', SRC_MSL),
];

// ---- Curiosity EDL --------------------------------------------------------------------------------------------------
// Inputs from the mission: the entry state JPL reconstructed (3.0: src/missions/mars.js MSL_EDL has the source; before, rounded press values and a landing on
// the average Mars sphere instead of the floor of Gale crater), 4.5 m aeroshell (vehicle 'mars-lander').
// The guided bank-angle history is not published in a usable form; a constant 45 deg bank is ASSUMED (not fitted).
export const MSL_INPUTS = { entryAlt: 126100, entrySpeed: 5844.3, gammaDeg: -16.133, bankDeg: 45, surfaceRadius: 3396000, groundAlt: -4920 };
function runMsl(opts = {}) {
  const r = simulateEntry('mars-lander', { body: 'mars', ...MSL_INPUTS, record: false, dispersions: opts.entryDispersion });
  const ev = r.timeline.events;
  const chute = ev.find((e) => e.type === 'parachute'), sep = ev.find((e) => e.type === 'separation');
  const num = (txt, re) => { const m = re.exec(txt ?? ''); return m ? Number(m[1]) : null; };
  return {
    outcome: r.outcome, text: r.text, success: r.success,
    chuteT: chute?.t ?? null, chuteAlt: chute ? num(chute.text, /at ([\d.]+) km/) * 1000 : null, chuteSpeed: chute ? num(chute.text, /km, (\d+) m\/s/) : null,
    touchdownT: r.success ? r.time : null, peakG: r.maxG, poweredT: sep?.t ?? null,
  };
}
const MSL_ROWS = [
  row('mslChuteT', 'Parachute opens (time after entry)', 'chuteT', 259.2, 's', 0.10, 'NASA timeline of the real landing: entry 10:10:45.7 PM PDT, parachute 10:15:04.9 PM', SRC_MSL_EDL),
  row('mslTouch', 'Touchdown (time after entry)', 'touchdownT', 431.6, 's', 0.10, 'NASA timeline of the real landing: touchdown 10:17:57.3 PM PDT ("seven minutes of terror")', SRC_MSL_EDL),
  row('mslChuteAlt', 'Height when the parachute opens', 'chuteAlt', 10000, 'm', null, 'NASA example case: about 10 km. Context only: height above the reference surface; the floor of Gale crater lies about 4.9 km lower.', SRC_MSL_EDL),
  row('mslChuteV', 'Speed when the parachute opens', 'chuteSpeed', 470, 'm/s', null, 'NASA example case: about 470 m/s. Context only (depends on the trigger rule).', SRC_MSL_EDL),
];

// ---- Curiosity EDL in the main simulator (2.9) ----------------------------------------------------------------------
// The vehicle (src/vehicles/msl.js) and the event timeline (src/missions/mars.js) list their inputs and assumptions with sources.
// Heights are radar altitudes above the ground under the vehicle (the published 1.7 km backshell separation, about 55 s before touchdown, is above the ground).
export function mslSimMetrics(sim) {
  const ev = (id) => sim.executor.byId.get(id), tel = sim.telemetry, c = (k) => tel.column(k);
  const at = (t) => { if (t == null) return -1; let j = 0; while (j < tel.count - 1 && c('t')[j] < t) j++; return j; };
  const chute = ev('chute'), hs = ev('heatshield'), bs = ev('backshell'), land = sim.events.find((e) => e.kind === 'LANDED');
  let peakG = 0, peakGT = null, peakHeat = 0, peakHeatT = null, chuteG = null;
  for (let i = 0; i < tel.count; i++) {
    const t = c('t')[i], g = c('gload')[i];
    if (chute?.tDone == null || t < chute.tDone) { if (g > peakG) { peakG = g; peakGT = t; } }
    else if (t < chute.tDone + 20) chuteG = Math.max(chuteG ?? 0, g);
    if (c('heatFlux')[i] > peakHeat) { peakHeat = c('heatFlux')[i]; peakHeatT = t; }
  }
  const val = (k, t) => { const j = at(t); return j < 0 ? null : c(k)[j]; };
  const near = (k, t) => { const j = tel.indexAt(t); return tel.count ? c(k)[j] : null; };
  return { status: sim.result?.status, v67: near('surfSpeed', 67.12), h67: near('alt', 67.12), v127: near('surfSpeed', 127.12), h127: near('alt', 127.12), landLon: tel.count ? c('lon')[tel.count - 1] : null, landed: !!sim.landedSafe, touchdownV: sim.touchdown?.vVert ?? null,
    peakG, peakGT, peakHeat, peakHeatT, chuteG,
    chuteT: chute?.tDone ?? null, chuteAlt: val('radarAlt', chute?.tDone), chuteSpeed: val('surfSpeed', chute?.tDone), chuteMach: val('mach', chute?.tDone),
    hsT: hs?.tDone ?? null, hsAlt: val('radarAlt', hs?.tDone), bsT: bs?.tDone ?? null, bsAlt: val('radarAlt', bs?.tDone), touchdownT: land?.t ?? null };
}
async function runMslSim(opts = {}) {
  const [{ buildMslLander }, { marsLandingMission }] = await Promise.all([import('../vehicles/msl.js'), import('../missions/mars.js')]);
  const v = buildMslLander();
  const mission = marsLandingMission(v);
  opts.prepare?.(v, mission);   // the credibility study's random errors
  const sim = new Simulation({ vehicle: v, mission });
  while (!sim.finished && sim.t < 1200) sim.step();
  return mslSimMetrics(sim);
}
const SRC_MSL_AERO = 'https://ntrs.nasa.gov/api/citations/20130010088/downloads/20130010088.pdf';
const SRC_MSL_CHUTE = 'https://ntrs.nasa.gov/api/citations/20130012763/downloads/20130012763.pdf';
const SRC_HORIZONS = 'https://ssd.jpl.nasa.gov/horizons/';
const JPL = (t) => `JPL Horizons, spacecraft -76 (Curiosity), Mars-centred vector at 2012-08-06 ${t} TDB, turned into the rotating Mars frame; height above the 3,396.1 km ellipsoid`;
const MSL_SIM_ROWS = [
  row('msJplV1', 'Speed 67.1 s after entry', 'v67', 5408.5, 'm/s', 0.05, JPL('05:13:00'), SRC_HORIZONS),
  row('msJplH1', 'Height above the Mars datum 67.1 s after entry', 'h67', 32600, 'm', 0.10, JPL('05:13:00'), SRC_HORIZONS),
  row('msJplV2', 'Speed 127.1 s after entry', 'v127', 1253.3, 'm/s', 0.10, JPL('05:14:00'), SRC_HORIZONS),
  row('msJplH2', 'Height above the Mars datum 127.1 s after entry', 'h127', 13270, 'm', 0.10, JPL('05:14:00'), SRC_HORIZONS),
  row('msPeakHeatT', 'Peak heating (time after entry)', 'peakHeatT', 63, 's', 0.10, 'MEDLI reconstructed timeline (Munk et al. 2013): peak heating E+63 s at 39.1 km', SRC_MEDLI,
    'KNOWN MISS (about 71 s): the heating formula peaks where it does for the density above 30 km, and the air up there is an assumed typical profile. The paper itself reports about 20 % more drag than expected above 50 km.'),
  row('msPeakGT', 'Peak deceleration (time after entry)', 'peakGT', 80.26, 's', 0.10, 'Way 2013: peak entry deceleration 80.26 s after entry interface', SRC_WAY),
  row('msPeakG', 'Peak deceleration during entry', 'peakG', 12.609, 'g', 0.15, 'Way 2013: measured peak entry deceleration 12.609 Earth g (the structure was rated for 15 g)', SRC_WAY,
    '3.0: from 8.4 g to about 11.2 g, after the entry speed was corrected (5.845 km/s is relative to the air, not inertial), the landing day\'s own air was used and the bank follows the real guidance phases.'),
  row('msChuteT', 'Parachute opens (time after entry)', 'chuteT', 259.2, 's', 0.10, 'NASA timeline of the real landing: entry 10:10:45.7 PM PDT, parachute 10:15:04.9 PM (MEDLI: E+259 s)', SRC_MSL_EDL),
  row('msChuteAlt', 'Height above the ground when the parachute opens', 'chuteAlt', 12100, 'm', 0.15, 'MEDLI reconstructed timeline: parachute deploy at 12.1 km, 406.3 m/s', SRC_MEDLI,
    'About 11.3 km in the model: one fixed bank angle stands in for the real computer, which corrected it all the way.'),
  row('msChuteV', 'Speed when the parachute opens', 'chuteSpeed', 406.3, 'm/s', 0.10, 'MEDLI reconstructed timeline: 406.3 m/s at parachute deploy', SRC_MEDLI),
  row('msChuteM', 'Mach number when the parachute opens (INPUT: the trigger)', 'chuteMach', 1.752, '-', null, 'Cruz et al. 2013, table 4: Mach 1.752 at mortar fire. Used as the trigger, so not graded.', SRC_MSL_CHUTE),
  row('msChuteG', 'Peak deceleration when the parachute opens', 'chuteG', 6.068, 'g', 0.15, 'Way 2013: measured peak parachute deceleration 6.068 Earth g, 260.96 s after entry', SRC_WAY,
    'The peak load of the parachute part comes from the measured opening force, so this is a consistency check.'),
  row('msHsT', 'Heat shield separation (time after entry)', 'hsT', 279, 's', 0.10, 'MEDLI reconstructed timeline: heat shield separation E+279 s at 10.0 km, 146 m/s', SRC_MEDLI,
    'Triggered at the flown Mach 0.62.'),
  row('msHsAlt', 'Height above the ground at heat shield separation', 'hsAlt', 10000, 'm', 0.15, 'MEDLI reconstructed timeline: 10.0 km', SRC_MEDLI),
  row('msBsT', 'Backshell separation and start of the powered descent (time after entry)', 'bsT', 376, 's', 0.10, 'MEDLI reconstructed timeline: backshell separation E+376 s at 1.7 km, 78.9 m/s; the engines start about 1 s later (Way 2013)', SRC_MEDLI),
  row('msBsAlt', 'Height at backshell separation (INPUT: the trigger)', 'bsAlt', 1700, 'm', null, 'MEDLI reconstructed timeline: 1.7 km. Used as the trigger, so not graded.', SRC_MEDLI),
  row('msTouch', 'Touchdown (time after entry)', 'touchdownT', 431.6, 's', 0.10, 'NASA timeline of the real landing: touchdown 10:17:57.3 PM PDT ("seven minutes of terror")', SRC_MSL_EDL),
  row('msLon', 'Longitude of the landing place (TUNED: the bank angle)', 'landLon', 137.4417, 'deg', null, 'NASA: Bradbury Landing, 4.5895 S, 137.4417 E. The bank angle of range control is tuned to it, so not graded.', SRC_MSL_EDL),
  row('msTouchV', 'Touchdown speed (INPUT: the sky-crane lowering speed)', 'touchdownV', 0.75, 'm/s', null, 'NASA: the rover touches down at about 0.75 m/s. The final descent is flown at this constant speed, so not graded.', SRC_MSL_EDL),
];

// ---- Apollo 11 ------------------------------------------------------------------------------------------------------
// Ground elapsed times from the Apollo 11 Mission Report (MSC-00171, Table 3-I / 7-I). Inputs: the stored launch plan and the planned
// 59.9 h trip home. Everything else is the flight.
const APOLLO_ROWS = [
  row('launchUtc', 'Launch time on 16 July 1969 found by the planner (hours UTC)', 'launchUtc', 13 + 32 / 60, 'h', null, 'Apollo 11 Mission Report: range zero 13:32:00 G.m.t. The planner knows only the day, the launch heading and the trip time.', SRC_A11),
  row('landLon', 'Longitude of the landing place (INPUT: Sun height at landing)', 'landLon', 23.47, 'deg', null, 'NASA: Tranquility Base, 0.67 N, 23.47 E. Follows from the planned height of the Sun and the time of day on the Moon, so not graded.', SRC_A11),
  row('splashLon', 'Longitude of the splashdown (degrees east)', 'splashLon', 190.85, 'deg', null, 'Apollo 11 Mission Report: 13.30 N, 169.15 W. Context: it moves 15 degrees with every hour of the trip home.', SRC_A11),
  row('tli', 'Burn toward the Moon ends (TLI cutoff)', 'tliT', get('2:50:03'), 's', 0.10, 'Apollo 11 Mission Report: TLI cutoff 002:50:03', SRC_A11),
  row('loi', 'Captured by the Moon (LOI-1 cutoff)', 'loiT', get('75:55:48'), 's', 0.10, 'Apollo 11 Mission Report: LOI-1 ignition 075:49:50, 357.5 s burn', SRC_A11),
  row('loiDv', 'Size of the lunar orbit insertion burn', 'loiDv', 2917 * FT, 'm/s', 0.10, 'Apollo 11 Mission Report: LOI-1 2,917 ft/s', SRC_A11),
  row('land', 'Lunar landing', 'landT', get('102:45:40'), 's', 0.10, 'Apollo 11 Mission Report: landing 102:45:40', SRC_A11),
  row('dock', 'Docking after liftoff from the Moon', 'dockT', get('128:03:00'), 's', 0.10, 'Apollo 11 Mission Report: docking 128:03:00', SRC_A11),
  row('teiDv', 'Size of the burn home (TEI)', 'teiDv', 3283.6 * FT, 'm/s', 0.10, 'Apollo 11 Mission Report: TEI 3,283.6 ft/s. The burn that gives the real 59.6 h trip home; its size depends on the plane of the lunar orbit, which is a few degrees off here.', SRC_A11),
  row('ei', 'Back at the top of Earth\'s atmosphere (entry interface)', 'entryT', get('195:03:06'), 's', 0.10, 'Apollo 11 Mission Report: entry interface 195:03:06', SRC_A11),
  row('splash', 'Entry interface to splashdown', 'entryToSplash', get('195:18:35') - get('195:03:06'), 's', 0.10, 'Apollo 11 Mission Report: splashdown 195:18:35, 15.5 minutes after entry interface. The simulator flies a lifting entry with parachutes (ASSUMED capsule lift-to-drag 0.34 and a simple bank law).', SRC_A11),
  row('entryG', 'Highest push on the crew during entry', 'entryPeakG', 6.5, 'g', 0.15, 'Apollo 11 entry: about 6.5 g (Apollo 11 Mission Report, entry flight data). The bank law here is a simple stand-in for the real guidance.', SRC_A11),
];
async function apolloModules() {
  const [{ buildApolloStack }, { apolloMissionFromPlan }, { APOLLO_PLANS }] = await Promise.all([import('../vehicles/apollo.js'), import('../missions/apollo.js'), import('../../data/apollo-plans.js')]);
  return { buildApolloStack, apolloMissionFromPlan, APOLLO_PLANS };
}
export function apolloMetrics(sim) {
  const done = (re) => sim.events.find((e) => e.kind === 'EVENT_DONE' && re.test(e.message));
  const dvOf = (e) => { const m = /delivered ([\d.]+) m\/s/.exec(e?.message ?? ''); return m ? Number(m[1]) : null; };
  const tli = done(/^Trans-lunar injection/), loi = done(/^Lunar orbit insertion 1/), tei = done(/^Trans-Earth injection/);
  const land = sim.events.find((e) => e.kind === 'LANDED');
  const dock = sim.events.find((e) => /Docked: command\/service module and lunar module/.test(e.message) && e.t > (land?.t ?? Infinity));
  const ei = sim.events.find((e) => /^Entry interface/.test(e.message));
  const splash = sim.events.find((e) => e.kind === 'LANDED' && ei && e.t > ei.t);
  let entryPeakG = null;
  if (ei) { const tel = sim.telemetry, tt = tel.column('t'), gg = tel.column('gload'); entryPeakG = 0; for (let i = 0; i < tel.count; i++) if (tt[i] >= ei.t && gg[i] > entryPeakG) entryPeakG = gg[i]; }
  const lonOf = (e) => { const m = /at (-?[\d.]+)°, (-?[\d.]+)°/.exec(e?.message ?? ''); return m ? (Number(m[2]) + 360) % 360 : null; };
  const launchUtc = (((convertTime(sim.env.epoch, 'TDB', 'UTC') / H + 12) % 24) + 24) % 24;
  return { status: sim.result?.status, message: sim.result?.message, launchUtc, landLon: lonOf(land), splashLon: lonOf(splash), entryToSplash: splash && ei ? splash.t - ei.t : null, entryPeakG, tliT: tli?.t ?? null, loiT: loi?.t ?? null, loiDv: dvOf(loi), landT: land?.t ?? null, dockT: dock?.t ?? null, teiT: tei?.t ?? null, teiDv: dvOf(tei), entryT: ei?.t ?? null };
}

// ---- orbit precession from the Earth's equatorial bulge (J2), flown in the main simulator -------------------------------
// A satellite is flown for one day with "precise gravity" on and the drift of its orbit plane (the node) is measured from the telemetry.
// A Sun-synchronous orbit is DEFINED by a node drift of one turn per year (0.9856 deg/day); the station's node regresses by about 5 deg/day.
async function runPrecession() {
  const { TEMPLATE_BY_ID } = await import('../../data/templates.js');
  const G = await import('../missions/generator.js');
  const { sunSynchronousInclination } = await import('../../physics/mission-design.js');
  const flyDay = (altitude, inclination) => {
    const { vehicle } = TEMPLATE_BY_ID.satellite.make();
    const m = G.probeOperationsMission(vehicle, { altitude, inclination, duration: DAY });
    m.events = []; m.objective = { type: 'survive', duration: DAY }; m.maxTime = 2 * DAY;
    const sim = new Simulation({ vehicle, mission: m, settings: { j2: true } });
    while (!sim.finished && sim.t < DAY + 1) sim.step();
    const tel = sim.telemetry, n = tel.count, c = (k) => tel.column(k);
    const node = (i) => { const r = [c('x')[i], c('y')[i], c('z')[i]], v = [c('vx')[i], c('vy')[i], c('vz')[i]]; return Math.atan2(r[1] * v[2] - r[2] * v[1], -(r[2] * v[0] - r[0] * v[2])) * 180 / Math.PI; };
    let d = node(n - 1) - node(0); d = ((d + 540) % 360) - 180;
    return d / ((c('t')[n - 1] - c('t')[0]) / DAY);
  };
  return { ssoDrift: flyDay(700e3, sunSynchronousInclination(700e3)), issDrift: flyDay(420e3, 51.6) };
}
const SRC_SSO = 'https://en.wikipedia.org/wiki/Sun-synchronous_orbit';
const SRC_PREC = 'https://en.wikipedia.org/wiki/Nodal_precession';
const PRECESSION_ROWS = [
  row('sso', 'Sun-synchronous orbit: the orbit plane turns with the Sun (700 km, 98.2 deg)', 'ssoDrift', 360 / 365.2422, 'deg/day', 0.02, 'By definition one turn per year: 360 / 365.2422 = 0.9856 deg/day (Sun-synchronous orbit, Wikipedia). The inclination is computed, not fitted.', SRC_SSO),
  row('issNode', 'Space station: the orbit plane turns backwards (420 km, 51.6 deg)', 'issDrift', -5.0, 'deg/day', 0.05, 'The station\'s ascending node regresses by about 5 deg/day (Nodal precession, Wikipedia; textbook J2 theory gives -5.0).', SRC_PREC),
];

export const MISSION_CASES = [
  { id: 'orbits', name: 'Orbits and escape speeds', summary: 'The orbit maths every mission is built on: space station, geostationary orbit, escape speeds, the Moon, a trip to Mars.', rows: ORBIT_ROWS, quick: true,
    inputs: ['Body masses (gravity constants), sizes, spin periods and orbits from NASA fact sheets (physics/bodies.js).'], model: 'Two-body Kepler orbits (physics/orbital.js).' },
  { id: 'precession', name: 'Orbit drift from the Earth\'s shape (J2)', summary: 'A satellite flown for one day with precise gravity: does its orbit plane turn at the rate a Sun-synchronous orbit needs, and like the space station\'s?', rows: PRECESSION_ROWS, quick: false,
    inputs: ['Earth gravity constant, radius and J2 = 1.08263e-3 (physics/bodies.js).', 'A 700 km orbit at the Sun-synchronous inclination computed from J2, and a 420 km, 51.6 deg station-like orbit.'], model: 'The main simulator with precise gravity on (point mass plus J2), flown for one day in the same code as a launch.' },
  { id: 'msl', name: 'Curiosity lands on Mars (2012)', summary: 'Entry at 5.8 km/s, heat shield, supersonic parachute, rocket descent to the ground, flown in the entry simulator.', rows: MSL_ROWS, quick: true,
    inputs: ['Entry state from JPL\'s flight path of the real spacecraft: 126.1 km, 5,844 m/s, -16.1 deg; ground at -4,920 m (Gale crater).', '4.5 m aeroshell, about 3,300 kg entry mass, lift-to-drag 0.24 (published, rounded).', 'ASSUMED: a constant 45 deg bank angle (the real guidance changed the bank during entry).'],
    model: 'Planar lifting entry with a Mars atmosphere, Mach-triggered parachute and throttled descent engines (src/engineering/flight/entry.js). Mars rotation and winds are not included.' },
  { id: 'msl-sim', name: 'Curiosity lands on Mars (2012), main simulator', summary: 'The whole entry, descent and landing in the same simulator as a launch: steered entry, supersonic parachute, heat shield and backshell off, rocket descent, sky-crane touchdown.', rows: MSL_SIM_ROWS, quick: true,
    inputs: ['Entry state from JPL\'s flight path of the real spacecraft (Horizons): 126 km, 5,844 m/s and -16.1 deg relative to the turning planet, at 3.92 S 126.73 E. Ground at -4,920 m.', 'The air of that day: 695 Pa at the ground (Curiosity\'s weather station) and the published temperature profile below 7 km; a typical profile above.', 'Drag coefficient measured in flight by the heat shield\'s pressure ports.', 'Rover 899 kg, EDL system 2,401 kg less 150 kg of balance masses dropped before entry, with 390 kg of propellant, descent stage 829 kg dry, 4.5 m aeroshell with L/D 0.24, eight 3,100 N engines (src/vehicles/msl.js).', 'Triggers: parachute at Mach 1.75, heat shield off at Mach 0.62, backshell at 1.7 km above the ground, sky crane from 20 m at 0.75 m/s.', 'TUNED: the bank angle during range control (62 deg), so that the flight covers the real distance.', 'ASSUMED: heat shield 385 kg, engine Isp 220 s, 15 deg of bank in heading alignment, the air above 10 km.'],
    model: 'Main simulator (6-DOF attitude, Mars rotation about its real spin axis, hydrostatic atmosphere of the landing day, capsule lift steered in the phases of the real entry guidance, parachute, separations, powered-descent guidance). SIMPLIFICATION: one fixed bank angle instead of a computer that keeps correcting it, no divert, and the sky crane is one rigid body flown at a constant 0.75 m/s for the last 20 m.' },
  { id: 'apollo11', name: 'Apollo 11 (1969), the whole mission', summary: 'Launch, Earth orbit, three days to the Moon, landing, rendezvous and the trip home, flown in the main simulator.', rows: APOLLO_ROWS, quick: false,
    inputs: ['Saturn V, CSM and LM masses and engines (src/vehicles/apollo.js).', 'The real launch day, launch heading and trip times (data/apollo-plans.js); the time of day and the burn times are found by the planner.', 'The planned trip home: 59.6 h (Apollo 11: TEI 135:24 to entry 195:03).'],
    model: 'Full 6-DOF-attitude point-mass flight with the Earth, the Moon and the Sun pulling together (JPL positions of July 1969), real burns and onboard course corrections. Takes about a minute.' },
];

function compare(C, m) {
  return C.rows.map((r) => {
    const sim = m[r.metric];
    const has = sim != null && Number.isFinite(sim);
    const err = has ? (sim - r.value) / r.value : null;
    const status = !has ? 'missing' : r.kind === 'context' ? 'context' : Math.abs(err) <= r.tol ? 'pass' : 'fail';
    return { ...r, sim: has ? sim : null, err, status };
  });
}
/** Rows for a case from metrics measured elsewhere (tests reuse one Apollo flight). */
export const missionRows = (id, metrics) => compare(MISSION_CASES.find((c) => c.id === id), metrics);
export function summarise(rows) {
  const g = rows.filter((r) => r.kind === 'graded');
  return { total: g.length, pass: g.filter((r) => r.status === 'pass').length, fail: g.filter((r) => r.status === 'fail').length, missing: g.filter((r) => r.status === 'missing').length };
}

/** Run one mission case. opts.onProgress({t, of}) for the long Apollo flight; async so the UI stays responsive. */
export async function runMissionCase(id, opts = {}) {
  const C = MISSION_CASES.find((c) => c.id === id);
  if (!C) throw new Error(`Unknown mission case ${id}`);
  let metrics;
  if (id === 'orbits') metrics = runOrbits();
  else if (id === 'msl') metrics = runMsl(opts);
  else if (id === 'msl-sim') metrics = await runMslSim(opts);
  else if (id === 'precession') metrics = await runPrecession();
  else {
    const A = await apolloModules();
    const v = A.buildApolloStack();
    const mission = A.apolloMissionFromPlan(v, A.APOLLO_PLANS.default);
    opts.prepare?.(v, mission);
    const sim = new Simulation({ vehicle: v, mission, settings: { thirdBody: true, j2: true } });   // 3.0: the Earth, the Moon and the Sun pull together
    const sync = opts.sync ?? (typeof window === 'undefined');
    while (!sim.finished && sim.t < 14 * DAY) {
      if (sync) sim.run({ untilT: sim.t + H, budgetMs: 120000 });
      else { sim.run({ untilT: sim.t + 4 * H, budgetMs: 30 }); opts.onProgress?.({ t: sim.t, of: 196 * H }); await yieldToLoop(); if (opts.shouldStop?.()) break; }
    }
    metrics = apolloMetrics(sim);
  }
  const rows = compare(C, metrics);
  return { C, metrics, rows, summary: summarise(rows) };
}
export { ENTRY_VEHICLES };
