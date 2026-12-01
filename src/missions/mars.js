// Mars entry, descent and landing in the main simulator (2.9), Curiosity-style. DATA ONLY (an event timeline); the simulator decides
// what happens. Sequence: entry interface -> guided lifting entry (bank-angle steering) -> supersonic parachute at Mach 1.7 -> heat shield
// off -> backshell off -> powered descent on eight throttled engines -> constant-velocity final descent standing in for the sky crane.
// SIMPLIFICATION: the sky crane is not two bodies. The rover and descent stage stay one rigid vehicle; the last 20 m are flown at a
// constant 0.75 m/s (the published rover lowering speed), and the descent stage's fly-away is only logged.
import { surfacePointInertial, localFrame } from '../../physics/bodies.js';
import { add, scale } from '../../physics/vec.js';
import { ev } from './apollo.js';

/**
 * Inputs from the mission (never graded). Entry interface 125 km and 5.845 km/s inertial (Way 2013,
 * https://ntrs.nasa.gov/api/citations/20130011617/downloads/20130011617.pdf); flight-path angle -15.5 deg (NASA press kit value used since 2.0);
 * parachute deploy near Mach 1.7 (Schoenenberger et al. 2013, https://ntrs.nasa.gov/api/citations/20130010088/downloads/20130010088.pdf);
 * backshell separation 1.7 km above the ground (Munk et al. 2013, https://ntrs.nasa.gov/api/citations/20170002212/downloads/20170002212.pdf);
 * rover separation about 20 m up, touchdown 0.75 m/s (NASA, https://science.nasa.gov/resource/final-minutes-of-curiositys-arrival-at-mars);
 * landing site Bradbury Landing, Gale crater, 4.59 S 137.44 E, about 4.5 km below the Mars datum.
 * ASSUMED: heat-shield separation at Mach 0.8, entry heading due east, the entry point 10 deg of longitude west of the site (no range target).
 */
export const MSL_EDL = { entryAlt: 125000, entrySpeed: 5845, gammaDeg: -15.5, chuteMach: 1.7, heatShieldMach: 0.8, backshellAlt: 1700, skyCraneAlt: 20, lowerSpeed: 0.75,
  site: { lat: -4.59, lon: 137.44 }, siteDepth: 4500, uprangeDeg: 10,
  epoch: (Date.UTC(2012, 7, 6, 5, 10, 45.7) - Date.UTC(2000, 0, 1, 12, 0, 0)) / 1000 };   // entry interface, 6 Aug 2012 05:10:45.7 UTC (spacecraft time), s after J2000

export function marsLandingMission(vehicle, o = {}) {
  const P = { ...MSL_EDL, ...o }, DEG = Math.PI / 180;
  const r = surfacePointInertial('mars', P.site.lat * DEG, (P.site.lon - P.uprangeDeg) * DEG, P.epoch, 3389500 + P.entryAlt);
  const fr = localFrame(r), g = P.gammaDeg * DEG;
  const v = scale(add(scale(fr.east, Math.cos(g)), scale(fr.up, Math.sin(g))), P.entrySpeed);
  const ID = (id) => ({ id });
  const events = [
    ev('Entry interface (125 km): heat shield first, guided lifting entry', { type: 'time', value: 0 }, { type: 'SET_GUIDANCE', mode: 'lifting_entry', params: { gTarget: o.gTarget ?? 4 } }, ID('entry')),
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
    guidance: { mode: 'lifting_entry', params: { gTarget: o.gTarget ?? 4 } },
    events, faults: [],
    environment: { body: 'mars', site: { ...P.site }, epoch: P.epoch },
    maxTime: 1200,
    meta: { generator: 'marsLandingMission' },
  };
}
