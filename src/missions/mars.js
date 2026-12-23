// Mars entry, descent and landing in the main simulator (2.9), Curiosity-style. DATA ONLY (an event timeline); the simulator decides
// what happens. Sequence: entry interface -> guided lifting entry (bank-angle steering) -> supersonic parachute at Mach 1.7 -> heat shield
// off -> backshell off -> powered descent on eight throttled engines -> constant-velocity final descent standing in for the sky crane.
// SIMPLIFICATION: the sky crane is not two bodies. The rover and descent stage stay one rigid vehicle; the last 20 m are flown at a
// constant 0.75 m/s (the published rover lowering speed), and the descent stage's fly-away is only logged.
import { surfacePointInertial, localFrame, getBody } from '../../physics/bodies.js';
import { add, scale } from '../../physics/vec.js';
import { ev } from './apollo.js';

/**
 * Inputs from the mission (never graded). Entry interface: JPL's reconstructed flight path of the
 * spacecraft (Horizons object -76, Mars-centred ICRF vectors around 2012-08-06T05:12 TDB), brought to 05:10:45.7 UTC and into the turning Mars
 * frame: radius 3,522.14 km, 5,844.3 m/s and -16.13 deg relative to the planet (6,083.5 m/s and -15.48 deg inertial), heading 93.35 deg, at 3.92 S
 * 126.73 E; 126.1 km above the 3,396 km ellipsoid there. It agrees with Way 2013 (5.845 km/s, which 2.9 wrongly took as the inertial speed;
 * https://ntrs.nasa.gov/api/citations/20130011617/downloads/20130011617.pdf); phases of the entry guidance from the same paper;
 * parachute deploy near Mach 1.7 (Schoenenberger et al. 2013, https://ntrs.nasa.gov/api/citations/20130010088/downloads/20130010088.pdf);
 * backshell separation 1.7 km above the ground (Munk et al. 2013, https://ntrs.nasa.gov/api/citations/20170002212/downloads/20170002212.pdf);
 * rover separation about 20 m up, touchdown 0.75 m/s (NASA, https://science.nasa.gov/resource/final-minutes-of-curiositys-arrival-at-mars);
 * landing site Bradbury Landing, Gale crater, 4.59 S 137.44 E, about 4.5 km below the Mars datum.
 * FITTED: the range-control bank (62 deg), so that the flight covers the real distance and comes down at the longitude of Bradbury Landing, which is the job the
 * real guidance did. ASSUMED: 15 deg of bank in heading alignment (the real computer stays inside 30 deg).
 */
export const MSL_EDL = { entry: { alt: 126100, speed: 5844.3, gammaDeg: -16.133, azimuthDeg: 93.347, lat: -3.9216, lon: 126.7318 }, heatShieldMach: 0.62, rangeBank: 62, alignBank: 15, alignSpeed: 1100, sufrMach: 2.0, reversals: [4900, 2500, 1300], backshellAlt: 1700, skyCraneAlt: 20, lowerSpeed: 0.75,
  site: { lat: -4.59, lon: 137.44 }, siteDepth: 4920, chuteMach: 1.75,
  epoch: (Date.UTC(2012, 7, 6, 5, 10, 45.7) - Date.UTC(2000, 0, 1, 12, 0, 0)) / 1000 };   // entry interface, 6 Aug 2012 05:10:45.7 UTC (spacecraft time), s after J2000

/**
 * The air over Gale crater on the landing day: 695 Pa at the ground (Curiosity's own weather station) and the temperatures of the MMM5 weather model below
 * 7 km (Cruz et al. 2013, figure 6; the densities it gives, 0.0075 kg/m3 at 4.2 km and 0.0125 at -2.5 km, come out within 3 %). ASSUMED above 10 km: a
 * typical Martian afternoon profile. Heights above the ellipsoid; the ground is at -4,920 m.
 */
export const GALE_DAY = { p0: 695, h0: -4920, T: [[-4920, 243], [-3700, 240], [-200, 230], [3600, 220], [10000, 210], [20000, 195], [30000, 182], [40000, 170], [60000, 155], [80000, 145], [130000, 145]], R: 188.92, gamma: 1.29 };

export function marsLandingMission(vehicle, o = {}) {
  const P = { ...MSL_EDL, ...o }, DEG = Math.PI / 180;
  const E = P.entry, R = 3389500 + E.alt, r = surfacePointInertial('mars', E.lat * DEG, E.lon * DEG, P.epoch, R);
  const fr = localFrame(r), g = E.gammaDeg * DEG, az = E.azimuthDeg * DEG;
  // the entry state is relative to the turning planet (and its air); the simulator integrates in the non-rotating frame
  const rot = getBody('mars').omega * Math.hypot(r[0], r[1]);
  const v = add(scale(add(scale(add(scale(fr.east, Math.sin(az)), scale(fr.north, Math.cos(az))), Math.cos(g)), scale(fr.up, Math.sin(g))), E.speed), scale(fr.east, rot));
  const ID = (id) => ({ id });
  const entry = { rangeBank: P.rangeBank, alignBank: P.alignBank, alignSpeed: P.alignSpeed, sufrSpeed: P.sufrMach * 240, reversals: P.reversals };
  const events = [
    ev('Entry interface (126 km): heat shield first, guided lifting entry', { type: 'time', value: 0 }, { type: 'SET_GUIDANCE', mode: 'lifting_entry', params: entry }, ID('entry')),
    ev('Straighten up: entry balance masses thrown off', { type: 'all', conditions: [{ type: 'event', id: 'entry', delay: 30 }, { type: 'mach', op: '<=', value: P.sufrMach }] }, { type: 'SEPARATE', group: 'balance' }, ID('sufr')),
    ev('Supersonic parachute opens', { type: 'all', conditions: [{ type: 'event', id: 'entry', delay: 30 }, { type: 'mach', op: '<=', value: P.chuteMach }] }, { type: 'DEPLOY_PARACHUTE', id: 'chute' }, ID('chute')),
    ev('Heat shield separation', { type: 'all', conditions: [{ type: 'event', id: 'chute', delay: 5 }, { type: 'mach', op: '<=', value: P.heatShieldMach }] }, { type: 'SEPARATE', group: 'heatshield' }, ID('heatshield')),
    ev('Backshell separation: powered descent starts', { type: 'all', conditions: [{ type: 'event', id: 'heatshield' }, { type: 'radarAltitude', op: '<=', value: P.backshellAlt }] }, { type: 'SEPARATE', group: 'backshell' }, ID('backshell')),
    ev('Powered descent: eight engines throttle to the descent profile', { type: 'event', id: 'backshell' }, { type: 'LAND', group: 'descent', params: { startPhase: 'terminal', touchdownSpeed: P.lowerSpeed, finalHeight: P.skyCraneAlt, maxTilt: 20 } }, ID('pd')),
    ev('Sky crane: the rover is lowered on its cables (constant 0.75 m/s)', { type: 'all', conditions: [{ type: 'event', id: 'pd' }, { type: 'radarAltitude', op: '<=', value: P.skyCraneAlt }] }, { type: 'LOG', message: 'Sky crane phase: constant-velocity final descent (one rigid body in this model)' }, ID('skycrane')),
    ev('Touchdown: Curiosity is on Mars', { type: 'all', conditions: [{ type: 'event', id: 'pd' }, { type: 'landed' }] }, { type: 'LOG', message: 'Touchdown confirmed; cables cut, the descent stage flies away (not simulated)' }, ID('touchdown')),
    ev('End of the simulated landing', { type: 'event', id: 'touchdown', delay: 5 }, { type: 'END_MISSION', status: 'success' }, ID('endAll')),
  ];
  return {
    name: o.name ?? 'Mars landing (Curiosity)',
    description: 'Curiosity arrives at Mars: a steered entry behind the heat shield, a supersonic parachute, rocket descent and the sky-crane touchdown.',
    objective: { type: 'landing', body: 'mars' },
    initial: { type: 'state', r, v, attitude: 'retrograde', datum: P.siteDepth },
    guidance: { mode: 'lifting_entry', params: entry },
    events, faults: [],
    environment: { body: 'mars', atmosphereLayers: GALE_DAY, site: { ...P.site }, epoch: P.epoch },
    maxTime: 1200,
    meta: { generator: 'marsLandingMission' },
  };
}
