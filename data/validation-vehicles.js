// Validation vehicles: simplified models of three real launchers, built from published numbers, plus the published numbers
// they are compared with. EVERY published value carries its source URL. Values that could not be found are NOT included.
// Anything not published (structure strength, tank geometry, pitch programme, engine throttle history ...) is an assumption
// of this model and is listed in `assumptions`. Honest labelling rules: documentation/DATA-LABELS.md.
//
// How the published values were read: the figures were read through an automated text extraction of the cited pages on
// 2026-10-01. Where a source printed a number in a table we copy it; unit conversions (ft -> m, fps -> m/s) are done here in code.
import { newVehicle, addComponent } from '../src/vehicles/vehicle.js';
import { makeTank, makeNose, makeFairing } from './components.js';
import { sunSynchronousInclination } from '../physics/mission-design.js';

const FT = 0.3048;
const LBF = 4.4482216;
const G0 = 9.80665;

// ---- small helpers ---------------------------------------------------------------------------------------------
const kmOf = (ft) => (ft * FT) / 1000;
const mps = (fps) => fps * FT;

/** Engine spec in the same shape as the catalog entries (see data/components.js). mass is per engine. */
function engine(o) {
  return { kind: 'engine', mount: 'stack', count: 1, minThrottle: 0.6, gimbal: 5, spoolTime: 1, ignitions: 1, maxQ: 1e9, maxAccelG: 1e9, tMax: 1e5, tMin: 0, ...o };
}

/**
 * Add one stage: engine cluster + fuel tank + oxidizer tank. `stageDry` is the published stage dry mass INCLUDING engines;
 * what is left after the engines is spread over the two tanks in proportion to the propellant they hold.
 */
function addStage(v, { order, eng, count, fuelP, oxP, propellant, mixture, stageDry, D }) {
  const group = `stage${order}`;
  const fuel = propellant / (1 + mixture), ox = propellant - fuel;
  const shell = Math.max(stageDry - eng.mass * count, 1);
  const e = addComponent(v, { ...eng, count, group, diameter: D, name: count > 1 ? `${eng.name} x${count}` : eng.name });
  const tf = makeTank(fuelP, fuel, D, { group, name: `Stage ${order} ${fuelP} tank` });
  const to = makeTank(oxP, ox, D, { group, name: `Stage ${order} ${oxP} tank` });
  const w = fuel / propellant;
  tf.mass = shell * w; to.mass = shell * (1 - w);
  for (const t of [tf, to]) { t.strength = 1e12; t.maxQAlpha = 1e12; t.maxQ = 1e12; t.maxAccelG = 1e9; t.tMax = 1e5; }
  addComponent(v, tf); addComponent(v, to);
  if (!v.stages.some((s) => s.id === group)) v.stages.push({ id: group, name: `Stage ${order}`, order });
  v.stages.sort((a, b) => a.order - b.order);
  return e;
}
function addTop(v, { D, fairingMass, fairingLength, payloadMass, payloadName, noseLength }) {
  const top = v.stages[v.stages.length - 1].id;
  // the payload goes in first so that the nose is the top of the stack: on top of the nose (up to 2.9) it made the drag model see a flat plate, 2.6 x too much drag
  addComponent(v, { kind: 'payload', name: payloadName, mount: 'stack', group: 'payload', length: 0.3, diameter: D * 0.9, mass: payloadMass, maxQ: 1e9, maxQAlpha: 1e12, maxAccelG: 1e9, tMax: 1e5, tMin: 0, dataSource: 'estimated' });
  if (fairingMass) {
    const f = makeFairing(D, fairingLength, { mass: fairingMass, group: 'fairing', maxQ: 1e9, strength: 1e12, tMax: 1e5 });
    addComponent(v, f);
    addComponent(v, makeNose(D, noseLength ?? D * 1.2, 'ogive', { group: 'fairing', mass: 0.5, maxQ: 1e9, tMax: 1e5 }));
  } else {
    addComponent(v, makeNose(D, noseLength ?? D * 1.2, 'ogive', { group: top, mass: 0.5, maxQ: 1e9, tMax: 1e5 }));
  }
}
/** Avionics: needed so the vehicle can steer (real vehicles carry one; its mass is inside the published dry mass). */
function addAvionics(v, group) {
  addComponent(v, { catalogId: 'avionics-flight', group, name: 'Flight computer (mass counted in the stage dry mass)', mass: 0.1, tMax: 1e5, tMin: 0 });
  addComponent(v, { catalogId: 'battery-500', group, name: 'Battery (mass counted in the stage dry mass)', mass: 0.1, tMax: 1e5, tMin: 0 });
}

// ---- Saturn V (Apollo 11, AS-506) --------------------------------------------------------------------------------
const ATLAS_THROTTLE = globalThis.__ATH ?? 0.82;   // tuned so that the core burns for the published 253 s
const SRC_PRESSKIT = 'https://www.nasa.gov/wp-content/uploads/static/apollo50th/pdf/A11_PressKit.pdf';
const SRC_LVFEA = 'https://www.ibiblio.org/apollo/Documents/lvfea-AS506-Apollo11.pdf';
const SRC_SIC = 'https://en.wikipedia.org/wiki/S-IC';
const SRC_SII = 'https://en.wikipedia.org/wiki/S-II';
const SRC_SIVB = 'https://en.wikipedia.org/wiki/S-IVB';
const SRC_F1 = 'https://en.wikipedia.org/wiki/Rocketdyne_F-1';
const SRC_J2 = 'https://en.wikipedia.org/wiki/J-2_(rocket_engine)';

// 3.0: the vehicle is AS-506 AS FLOWN, from NASA's own flight evaluation report (MPR-SAT-FE-69-9). Before 3.0 the stage masses and engine
// figures were nominal values from encyclopedic pages. Masses: Tables 20-1, 20-3, 20-5 and 20-9 (actual). S-IC engines: Table 5-1 (reconstructed);
// S-II thrust: section 6.3; S-IVB: Table 7-1. Times: Table 2-2.
const KEEP = 0.004;   // the mission separates a stage at 0.4 % propellant left; tank and dry masses are split so that burnout mass is the reported one
const SATURN_INPUTS = {
  releaseMass: 2899008,                                   // Table 20-1, holddown arm release
  sic: { burned: 2069957, atCutoff: 168015,               // Table 20-9 "S-IC mainstage propellant"; Table 20-1 stage mass at OECO (dry + residuals)
    thrustSL: 6719.2e3, ispSl: 264.74,                    // mean of the five engines, Table 5-1 (standard sea level conditions)
    ispVac: 304,                                          // F-1 page (vacuum Isp is not in the report)
    flow: [[0, 1.0157], [170, 1.0366]],                   // flown / standard flow: the reported vehicle masses at release, CECO and OECO give 1.024 up to CECO and 1.034 after it (pump inlet pressure rises with the acceleration)
    ceco: 135.2 },
  interstage1: 614 + 610, interstage2: 3982,              // small S-IC/S-II interstage and ullage propellant go with the S-IC; the large ring leaves at 192.3 s
  sii: { ignition: 479706, atCutoff: 43564 + 3663,        // Table 20-3 (stage mass; the S-II/S-IVB interstage leaves with the stage)
    thrustVac: 5141516 / 5, isp: 4150.2 / G0,             // section 6.3: total thrust and stage specific impulse 61 s after start
    cecoAfter: 297.58, afterCeco: 4093107,                // section 6.3: centre engine shut down; thrust left
    emrAfter: 335, lowEmr: 3082769 },                     // section 6.3: change from high to low mixture ratio; thrust left
  sivb: { ignition: 118939, propellant: 87149 + 19731, thrustVac: 901223, isp: 4204 / G0 },   // Tables 20-5 and 7-1
  iu: 1939, spacecraft: 45693, escapeTower: 4042,         // Tables 20-5 and 20-9
};
export function buildSaturnV() {
  const S = SATURN_INPUTS;
  const v = newVehicle({ name: 'Saturn V (Apollo 11, AS-506 as flown) - simplified validation model', type: 'rocket', description: 'Simplified model built from the masses, thrust and Isp in NASA\'s Apollo 11 flight evaluation report. Not a real design.', dataSource: 'real' });
  const f1 = engine({ name: 'F-1 (flown thrust/Isp)', thrustVac: S.sic.thrustSL * (S.sic.ispVac / S.sic.ispSl), ispVac: S.sic.ispVac, ispSl: S.sic.ispSl, mixtureRatio: 2.26, propellants: ['LOX', 'RP-1'], mass: 8400, length: 5.6, spoolTime: 0.3 /* the hold-down arms release at full thrust */, minThrottle: 0.7, gimbal: 5.5, dataSource: 'real', thrustCurveTime: S.sic.flow });
  const j2 = engine({ name: 'J-2 (flown thrust/Isp)', thrustVac: S.sivb.thrustVac, ispVac: S.sivb.isp, ispSl: 200, mixtureRatio: 4.93, propellants: ['LOX', 'LH2'], mass: 1788, length: 3.4, spoolTime: 2.5, minThrottle: 0.8, gimbal: 7, ignitions: 2, vacuumOptimised: true, dataSource: 'real' });
  const tank = (burned) => burned / (1 - KEEP), dryOf = (atCutoff, burned) => atCutoff - KEEP * tank(burned);
  addStage(v, { order: 1, eng: f1, count: 4, fuelP: 'RP-1', oxP: 'LOX', propellant: tank(S.sic.burned), mixture: 2.26, stageDry: dryOf(S.sic.atCutoff, S.sic.burned) + S.interstage1 - 8400, D: 10 });
  addComponent(v, { ...f1, count: 1, group: 'stage1', diameter: 10, name: 'F-1 centre engine (flown thrust/Isp)', mass: 8400 });   // its own component so that it can be shut down early, as flown
  addAvionics(v, 'stage1');
  const burn2 = S.sii.ignition - (S.sii.atCutoff - 3663);
  const lowStep = S.sii.lowEmr / S.sii.afterCeco;
  const j2s2 = { ...j2, name: 'J-2 in the S-II (flown thrust/Isp)', thrustVac: S.sii.thrustVac, ispVac: S.sii.isp, mixtureRatio: 5.2, spoolTime: 2.2, ignitions: 1, thrustCurveTime: [[0, 1], [S.sii.cecoAfter - 1, 1], [S.sii.cecoAfter, S.sii.afterCeco / (4 * S.sii.thrustVac)], [S.sii.emrAfter - 2, S.sii.afterCeco / (4 * S.sii.thrustVac)], [S.sii.emrAfter + 2, (S.sii.afterCeco / (4 * S.sii.thrustVac)) * lowStep]] };
  addStage(v, { order: 2, eng: j2s2, count: 4, fuelP: 'LH2', oxP: 'LOX', propellant: tank(burn2), mixture: 5.2, stageDry: dryOf(S.sii.atCutoff, burn2) - 1788, D: 10 });
  addComponent(v, { ...j2s2, count: 1, group: 'stage2', diameter: 10, name: 'J-2 centre engine of the S-II (flown thrust/Isp)' });
  addStage(v, { order: 3, eng: j2, count: 1, fuelP: 'LH2', oxP: 'LOX', propellant: S.sivb.propellant, mixture: S.sivb.propellant ? 87149 / 19731 : 4.4, stageDry: S.sivb.ignition - S.sivb.propellant, D: 6.6 });
  addAvionics(v, 'stage3');
  addTop(v, { D: 6.6, payloadMass: S.iu + S.spacecraft, payloadName: 'Instrument unit and spacecraft (CSM, LM, adapter)', noseLength: 8 });
  const ring = { kind: 'payload', mount: 'internal', length: 0.1, diameter: 6, strength: 1e12, maxQ: 1e9, maxQAlpha: 1e12, maxAccelG: 1e9, tMax: 1e5, tMin: 0, dataSource: 'real' };
  const host = (g, k) => v.components.find((c) => c.group === g && c.kind === k).id;
  addComponent(v, { ...ring, parent: host('stage2', 'fuel_tank'), group: 'interstage', name: 'S-IC/S-II interstage (large ring)', mass: S.interstage2 });
  addComponent(v, { ...ring, parent: host('payload', 'payload'), group: 'escapetower', name: 'Launch escape tower', mass: S.escapeTower });
  v.meta = { role: 'launcher', body: 'earth', targetAltitude: 184800, validation: 'saturn-v' };
  return v;
}

// ---- Falcon 9 Full Thrust (v1.2) ---------------------------------------------------------------------------------
const SRC_F9FT = 'https://en.wikipedia.org/wiki/Falcon_9_Full_Thrust';
const SRC_F9 = 'https://en.wikipedia.org/wiki/Falcon_9';
const SRC_MERLIN = 'https://en.wikipedia.org/wiki/SpaceX_Merlin';
const SRC_F9TL = 'https://spaceflightnow.com/2020/06/03/timeline-for-falcon-9-launch-with-starlink-satellites/';
const SRC_CRS4 = 'https://www.nasa.gov/wp-content/uploads/2018/07/spacex_nasa_crs-4_presskit.pdf';

const F9_INPUTS = {
  s1: { lox: 287.4e3, rp1: 123.5e3, dry: 22.2e3, thrustSL: 7607e3, engines: 9, source: SRC_F9FT },
  s2: { lox: 75.2e3, rp1: 32.3e3, dry: 4.0e3, thrustVac: 981e3, ispVac: 348, source: SRC_F9FT },
  merlin: { thrustSL: 845e3, ispSl: 282, ispVac: 311, mass: 470, source: SRC_MERLIN },
  fairing: 1700, payload: 22800, D: 3.7,
};
export function buildFalcon9() {
  const F = F9_INPUTS;
  const v = newVehicle({ name: 'Falcon 9 Full Thrust - simplified validation model', type: 'rocket', description: 'Simplified model built from published masses, thrust and Isp. Not a real design.', dataSource: 'estimated' });
  // Merlin 1D: published sea-level thrust and Isp; vacuum thrust derived = SL thrust x (Isp_vac / Isp_SL)
  const merlin = engine({ name: 'Merlin 1D (published SL thrust/Isp)', thrustVac: F.merlin.thrustSL * (F.merlin.ispVac / F.merlin.ispSl), ispVac: F.merlin.ispVac, ispSl: F.merlin.ispSl, mixtureRatio: F.s1.lox / F.s1.rp1, propellants: ['LOX', 'RP-1'], mass: F.merlin.mass, length: 2.9, spoolTime: 2, minThrottle: 0.4, gimbal: 5, ignitions: 3, dataSource: 'estimated' });
  const mvac = engine({ name: 'Merlin 1D Vacuum (published thrust/Isp)', thrustVac: F.s2.thrustVac, ispVac: F.s2.ispVac, ispSl: 250, mixtureRatio: F.s2.lox / F.s2.rp1, propellants: ['LOX', 'RP-1'], mass: 470, length: 3.0, spoolTime: 2, minThrottle: 0.4, gimbal: 5, ignitions: 2, vacuumOptimised: true, dataSource: 'estimated' });
  addStage(v, { order: 1, eng: merlin, count: F.s1.engines, fuelP: 'RP-1', oxP: 'LOX', propellant: F.s1.lox + F.s1.rp1, mixture: F.s1.lox / F.s1.rp1, stageDry: F.s1.dry, D: F.D });
  addAvionics(v, 'stage1');
  addStage(v, { order: 2, eng: mvac, count: 1, fuelP: 'RP-1', oxP: 'LOX', propellant: F.s2.lox + F.s2.rp1, mixture: F.s2.lox / F.s2.rp1, stageDry: F.s2.dry, D: F.D });
  addAvionics(v, 'stage2');
  // published fairing: 13.1 m tall INCLUDING its ogive nose (2.0: was 13 m plus a separate 4 m nose, which made the model 9 m too tall)
  addTop(v, { D: F.D, fairingMass: F.fairing, fairingLength: 9.1, payloadMass: F.payload, payloadName: 'Payload (published maximum to LEO, expendable)', noseLength: 4 });
  v.meta = { role: 'launcher', body: 'earth', targetAltitude: 200000, validation: 'falcon-9' };
  return v;
}

// ---- Rocket Lab Electron -----------------------------------------------------------------------------------------
const SRC_ELEC_WIKI = 'https://en.wikipedia.org/wiki/Rocket_Lab_Electron';
const SRC_ELEC_PUG = 'https://rocketlabcorp.com/assets/Electron-Payload-User-Guide-7.0-v6.pdf';
const SRC_RUTH = 'https://en.wikipedia.org/wiki/Rutherford_(rocket_engine)';
const SRC_ELEC_SITE = 'https://rocketlabcorp.com/launch/electron/';   // official vehicle page (read 2026-11-21, re-read 2026-12-01)

const EL_INPUTS = {
  liftoff: 13000, payload: 200, fairing: 44, s2prop: 2000, D: 1.2,
  // 2.9: lift-off thrust 190 kN (43,000 lbf), official Electron page. The 224.3 kN used before (Wikipedia "SL: 224.3 kN") is the official PEAK thrust, 224 kN (50,600 lbf).
  thrustSL: 190e3, thrustPeak: 224e3, ispS1: 311, thrustRatio: 5800 / 5600, // vacuum/sea-level thrust ratio of the Rutherford (5,800 lbf / 5,600 lbf)
  s2: { thrustVac: 5800 * LBF, ispVac: 343 }, rutherfordMass: 35,
  // NOT published (estimates): dry masses of both stages
  s1dryEst: 950, s2dryEst: 250,
};
export function buildElectron() {
  const E = EL_INPUTS;
  const v = newVehicle({ name: 'Electron - simplified validation model', type: 'rocket', description: 'Simplified model built from published thrust, Isp and masses. Stage dry masses are estimates.', dataSource: 'estimated' });
  const ispVac1 = E.ispS1 * E.thrustRatio;               // derived (thrust ratio x Isp); the 311 s figure is quoted without a pressure condition
  const thrustVacEach = (E.thrustSL / 9) * (ispVac1 / E.ispS1);
  const ruth = engine({ name: 'Rutherford (published SL thrust/Isp)', thrustVac: thrustVacEach, ispVac: ispVac1, ispSl: E.ispS1, mixtureRatio: 2.6, propellants: ['LOX', 'RP-1'], mass: E.rutherfordMass, length: 0.8, spoolTime: 0.5, minThrottle: 0.5, gimbal: 5, ignitions: 1, dataSource: 'estimated' });
  const ruthVac = engine({ name: 'Rutherford Vacuum (published thrust/Isp)', thrustVac: E.s2.thrustVac, ispVac: E.s2.ispVac, ispSl: 200, mixtureRatio: 2.6, propellants: ['LOX', 'RP-1'], mass: E.rutherfordMass, length: 1.0, spoolTime: 0.5, minThrottle: 0.5, gimbal: 5, ignitions: 2, vacuumOptimised: true, dataSource: 'estimated' });
  const s1prop = E.liftoff - E.payload - E.fairing - E.s2prop - E.s2dryEst - E.s1dryEst;  // derived so that the total equals the published liftoff mass
  addStage(v, { order: 1, eng: ruth, count: 9, fuelP: 'RP-1', oxP: 'LOX', propellant: s1prop, mixture: 2.6, stageDry: E.s1dryEst, D: E.D });
  addAvionics(v, 'stage1');
  addStage(v, { order: 2, eng: ruthVac, count: 1, fuelP: 'RP-1', oxP: 'LOX', propellant: E.s2prop, mixture: 2.6, stageDry: E.s2dryEst, D: E.D });
  addAvionics(v, 'stage2');
  addTop(v, { D: E.D, fairingMass: E.fairing, fairingLength: 2.5, payloadMass: E.payload, payloadName: 'Payload (published nominal to 500 km SSO)', noseLength: 1.0 });
  v.meta = { role: 'launcher', body: 'earth', targetAltitude: 500000, validation: 'electron' };
  return v;
}

// =================================================================================================================
// Published values to compare with. `metric` names a quantity measured on the simulated flight (src/core/validation.js).
//   tol      relative tolerance for pass/fail (see TOLERANCE_NOTE); kind 'context' rows are shown but never graded.
//   url      the page/document the value was read from (all read on 2026-10-01).
// =================================================================================================================
export const TOLERANCE_NOTE = {
  input: { tol: 0.05, why: 'Inputs: the model was BUILT from published numbers, so these rows check that the build reproduces them. Anything beyond 5% means a mistake in the build (or sources that disagree with each other).' },
  flight: { tol: 0.10, why: 'Flight results: the simulator is a simplified point-mass-plus-attitude model (no engine throttle history, no real guidance software, fitted pitch programme). Real launchers differ from textbook performance by several percent flight to flight, so +/-10% is the band within which this model is considered consistent with the published number.' },
};
const IN = TOLERANCE_NOTE.input.tol, FL = TOLERANCE_NOTE.flight.tol;
const row = (id, label, metric, value, unit, tol, group, source, url, note) => ({ id, label, metric, value, unit, tol, group, source, url, note, kind: tol == null ? 'context' : 'graded' });

const FER = (t) => `Apollo 11 flight evaluation report (MPR-SAT-FE-69-9), ${t}`;
const SATURN_ROWS = [   // 3.0: every number is the FLOWN value; before, most rows were the press kit's pre-flight plan
  row('liftoffMass', 'Liftoff mass', 'liftoffMass', 2899008, 'kg', IN, 'build', FER('Table 20-1: total vehicle at holddown arm release'), SRC_LVFEA),
  row('liftoffThrust', 'Liftoff thrust (sea level)', 'liftoffThrust', 33596e3, 'N', IN, 'build', FER('Table 5-1: sum of the five reconstructed engine thrusts at standard sea level conditions'), SRC_LVFEA, 'The flown thrust is about 1.5 % above the standard-condition value because of the pump inlet pressure; the model includes that.'),
  row('maxQT', 'Max-Q time', 'maxQT', 83.0, 's', FL, 'trajectory', FER('Table 4-1'), SRC_LVFEA),
  row('maxQAlt', 'Max-Q altitude', 'maxQAlt', 13600, 'm', FL, 'trajectory', FER('Table 4-1: 13.6 km'), SRC_LVFEA, 'FITTED CHOICE: a warm Florida day (AFGL tropical atmosphere) is used, not the day\'s own sounding, so this is calibration, not prediction.'),
  row('maxQ', 'Maximum dynamic pressure', 'maxQ', 3.52e4, 'Pa', FL, 'trajectory', FER('Table 4-1: 3.52 N/cm2'), SRC_LVFEA),
  row('s1CutoffT', 'S-IC outboard engine cutoff time', 's1CutoffT', 161.63, 's', FL, 'trajectory', FER('Table 2-2'), SRC_LVFEA, 'The flow rate comes from the reported masses, so this follows from the inputs.'),
  row('s1CutoffAlt', 'S-IC cutoff altitude', 's1CutoffAlt', 66100, 'm', FL, 'trajectory', FER('Table 4-2'), SRC_LVFEA),
  row('s1CutoffSpeed', 'S-IC cutoff speed (space-fixed)', 's1CutoffSpeed', 2764.1, 'm/s', FL, 'trajectory', FER('Table 4-2'), SRC_LVFEA),
  row('s2CutoffT', 'S-II cutoff time', 's2CutoffT', 548.22, 's', FL, 'trajectory', FER('Table 2-2'), SRC_LVFEA, 'Follows from the reported masses, thrust and Isp of the S-II.'),
  row('s2CutoffAlt', 'S-II cutoff altitude', 's2CutoffAlt', 187300 - 5900, 'm', FL, 'trajectory', FER('Table 4-2: 187.3 km above the ellipsoid at about 32 deg N, where the Earth\'s radius is 5.9 km less than the 6,378 km sphere the simulator uses'), SRC_LVFEA, 'The report uses the same 6,378 km sphere for its perigee and apogee, which are 5 to 8 km lower than the altitude it gives at insertion (191.1 km).'),
  row('s2CutoffSpeed', 'S-II cutoff speed (space-fixed)', 's2CutoffSpeed', 6916.1, 'm/s', FL, 'trajectory', FER('Table 4-2'), SRC_LVFEA),
  row('s2Burn', 'S-II burn time', 's2Burn', 548.22 - 164.0, 's', FL, 'trajectory', FER('Table 2-2: ignition (solenoid) 164.0 s, cutoff 548.22 s'), SRC_LVFEA),
  row('finalCutoffT', 'S-IVB first-burn cutoff time (orbit insertion)', 'finalCutoffT', 699.34, 's', FL, 'trajectory', FER('Table 7 and section 7.4: cutoff command at 699.34 s'), SRC_LVFEA),
  row('finalCutoffSpeed', 'Speed at S-IVB cutoff (space-fixed)', 'finalCutoffSpeed', 7791.2, 'm/s', FL, 'trajectory', FER('Table 4-2'), SRC_LVFEA),
  row('finalMass', 'Mass at S-IVB cutoff', 'finalCutoffMass', 135182, 'kg', FL, 'trajectory', FER('Table 20-5: total vehicle at engine cutoff'), SRC_LVFEA, 'The best single number for the whole ascent: it is the propellant the rocket needed to reach orbit.'),
  row('orbitPeri', 'Parking orbit perigee altitude', 'orbitPeri', 183.2e3, 'm', FL, 'orbit', FER('Table 4-5 (6,378 km sphere)'), SRC_LVFEA),
  row('orbitApo', 'Parking orbit apogee altitude', 'orbitApo', 186.0e3, 'm', FL, 'orbit', FER('Table 4-5 (6,378 km sphere)'), SRC_LVFEA),
];
const F9_ROWS = [
  row('liftoffMassNoPayload', 'Liftoff mass (model without payload)', 'liftoffMassNoPayload', 549000, 'kg', IN, 'build', 'Falcon 9 Full Thrust: "Takeoff mass 549 t"', SRC_F9, 'The source does not say whether a payload is included. The model is compared without its payload.'),
  row('liftoffThrust', 'Liftoff thrust (sea level)', 'liftoffThrust', 7607e3, 'N', IN, 'build', 'Falcon 9 Full Thrust: "7,607 kN"', SRC_F9FT),
  row('height', 'Vehicle height', 'height', 69.8, 'm', 0.10, 'build', 'Falcon 9 Full Thrust: "69.8 m". The model has no fairing-length data, so this checks only that the tank geometry is plausible.', SRC_F9FT),
  row('s1Burn', 'First-stage burn time', 's1Burn', 162, 's', FL, 'trajectory', 'Falcon 9 Full Thrust: "Burn time 162 seconds"', SRC_F9FT, 'At constant full thrust the published propellant would burn out sooner. Real engines throttle down at times; the model holds full thrust.'),
  row('s2Burn', 'Second-stage burn time', 's2Burn', 397, 's', FL, 'trajectory', 'Falcon 9 Full Thrust: "Burn time 397 seconds"', SRC_F9FT),
  row('maxQT', 'Max-Q time', 'maxQT', 72, 's', FL, 'trajectory', 'Starlink launch timeline (Block 5, June 2020): Max Q T+0:01:12', SRC_F9TL, 'Single flight of a specific mission; other missions differ.'),
  row('s1CutoffT', 'MECO time', 's1CutoffT', 152, 's', FL, 'trajectory', 'Same timeline: MECO T+0:02:32', SRC_F9TL, 'Single flight of a specific mission; other missions differ.'),
  row('s2IgnitionT', 'Second-stage ignition time', 's2IgnitionT', 163, 's', FL, 'trajectory', 'Same timeline: Stage 2 ignition T+0:02:43', SRC_F9TL),
  row('s1CutoffAlt', 'MECO altitude (context only)', 's1CutoffAlt', 80e3, 'm', null, 'trajectory', 'SpaceX CRS-4 press kit: "Falcon 9 is 80 kilometers high" at MECO. This was the older Falcon 9 v1.1, so it is shown for context and not graded.', SRC_CRS4),
  row('s1CutoffMach', 'MECO speed in Mach (context only)', 's1CutoffMach', 10, '', null, 'trajectory', 'Same press kit: "traveling at 10 times the speed of sound" (v1.1; context only, not graded).', SRC_CRS4),
];
// ---- Falcon 9 first-stage return (opt-in recovery variants, 2.9) ---------------------------------------------------
// Published inputs: droneship distance, payload, engine counts per burn, the entry-burn altitude band, the separation-to-boostback gap.
// ESTIMATES (not published, labelled): recovery reserve, drag coefficient, grid-fin L/D, entry-burn end speed, landing-burn ignition margin.
const SRC_CRS12 = 'https://spaceflightnow.com/2017/08/13/timeline-for-spacexs-next-station-cargo-launch/';
const SRC_F9LT = 'https://en.wikipedia.org/wiki/Falcon_9_first-stage_landing_tests';
const DRAGON1 = 'https://en.wikipedia.org/wiki/SpaceX_Dragon_1';
const F9_BOOSTER = {
  entryAlt: 70e3, entryEndAlt: 40e3,               // published: "reentry burn (from approximately 70 to 40 km altitude)" (SRC_F9LT)
  entryEngines: 3, boostbackEngines: 3,            // published: "only three of the nine engines were used" for boost-back, reentry and landing tests (SRC_F9LT)
  landingEngines: 1,                               // published: landing burn "with only the first stage's center Merlin 1D engine firing" (SRC_CRS12)
  entryEndSpeed: 1000,                             // ESTIMATE: entry burn ends at 1,000 m/s air-relative speed (or at 40 km)
  cd: 1.0, ld: 0.2, finGainM: 2000,                // ESTIMATES: engines-first drag coefficient on the 3.7 m base, grid-fin lift-to-drag, steering gain
  landingIgnition: 0.75, touchdownSpeed: 1,        // ESTIMATES: landing burn lit when 75 % of one engine is needed; aimed touchdown 1 m/s
};
const F9_RECOVERY = {
  asds: {
    label: 'Droneship landing (Starlink, 3 June 2020)', reserve: 0.05, payloadKg: 60 * 260,   // payload published: 60 satellites of about 260 kg (SRC_F9TL); reserve ESTIMATE
    booster: { ...F9_BOOSTER, boostback: true, boostbackDelay: 13, downrangeKm: 630 },  // published: drone ship "nearly 400 miles (630 kilometers) northeast" (SRC_F9TL). The timeline lists no boostback; the model needs a short aiming burn (see KNOWN-LIMITATIONS)
    rows: [
      row('s1CutoffT', 'MECO time', 's1CutoffT', 152, 's', FL, 'trajectory', 'Starlink timeline: MECO T+0:02:32', SRC_F9TL),
      row('entryEndT', 'Entry burn complete', 'entryEndT', 424, 's', FL, 'trajectory', 'Same timeline: Stage 1 Entry Burn Complete T+0:07:04', SRC_F9TL),
      row('landingT', 'First-stage landing on the drone ship', 'landingT', 522, 's', FL, 'trajectory', 'Same timeline: Stage 1 Landing T+0:08:42', SRC_F9TL),
    ],
  },
  rtls: {
    label: 'Return to launch site (CRS-12, 14 August 2017)', reserve: 0.12, payloadKg: 4200 + 6400 * LBF / G0,   // ESTIMATE: Dragon 1 dry mass 4,200 kg (DRAGON1) + "around 6,400 pounds" of cargo (SRC_CRS12); trunk not included
    booster: { ...F9_BOOSTER, boostback: true, boostbackDelay: 13, downrangeKm: 0 },     // published: separation T+2:28, boost-back T+2:41 (SRC_CRS12); lands at the launch site (LZ-1 is 15 km from the pad: not modelled)
    rows: [
      row('s1CutoffT', 'MECO time', 's1CutoffT', 145, 's', FL, 'trajectory', 'CRS-12 timeline: MECO T+0:02:25', SRC_CRS12),
      row('boostbackStartT', 'Boost-back burn begins', 'boostbackStartT', 161, 's', FL, 'trajectory', 'Same timeline: T+2 min 41 s. The model starts it 13 s after separation, as published, so this mainly checks MECO.', SRC_CRS12),
      row('entryStartT', 'Entry burn begins', 'entryStartT', 369, 's', FL, 'trajectory', 'Same timeline: T+6 min 9 s', SRC_CRS12),
      row('landingT', 'First-stage landing at Landing Zone 1', 'landingT', 463, 's', FL, 'trajectory', 'Same timeline: T+7 min 43 s', SRC_CRS12),
    ],
  },
};
const EL_ROWS = [
  row('liftoffMass', 'Liftoff mass', 'liftoffMass', 13000, 'kg', IN, 'build', 'Electron Payload User Guide 7.0: "Liftoff mass 13,000 kg"', SRC_ELEC_PUG, 'Includes the 200 kg payload. The stage propellant mass is derived from this number (not published).'),
  row('liftoffThrust', 'Liftoff thrust (sea level)', 'liftoffThrust', 190e3, 'N', IN, 'build', 'Rocket Lab Electron page: "Lift-off Thrust: 190 kN (43,000 lbf)", "Peak Thrust: 224 kN (50,600 lbf)"', SRC_ELEC_SITE, 'Until 2.8 this row used the Wikipedia figure "SL: 224.3 kN", which is the official PEAK thrust. The model holds the lift-off value; the real engines reach the 224 kN peak later in the burn, which the model does not fly.'),
  row('s1CutoffT', 'Stage 1 engine cutoff time', 's1CutoffT', 155, 's', FL, 'trajectory', 'Payload User Guide 7.0, example flight profile: Stage 1 Engine cutoff L+155 s, Stage 1 separation L+155 s at about 78 km', SRC_ELEC_PUG, 'At the 224 kN PEAK thrust the 155 s would need about 11.4 t of propellant, which does not fit in a 13 t rocket. At the official 190 kN lift-off thrust it needs about 9.7 t, close to the derived 9.6 t. The match still rests on the ESTIMATED dry masses.'),
  row('s2IgnitionT', 'Stage 2 ignition time', 's2IgnitionT', 162, 's', FL, 'trajectory', 'Payload User Guide 7.0, example flight profile: Stage 2 Engine ignition L+162 s', SRC_ELEC_PUG, 'Until 2.8 this row said 184 s: that is the FAIRING SEPARATION time in the same figure. The coast between stages is now the published 7 s (stage 1 separation L+155 s to ignition L+162 s).'),
  row('s2IgnitionAlt', 'Stage 2 ignition altitude', 's2IgnitionAlt', 82e3, 'm', FL, 'trajectory', 'Same figure: Stage 2 Engine ignition "Altitude: ~82 km"', SRC_ELEC_PUG, 'Until 2.8 this row said 126 km: that is the fairing-separation altitude (L+184 s).'),
  row('finalCutoffT', 'Stage 2 engine cutoff time', 'finalCutoffT', 535, 's', FL, 'trajectory', 'Same figure: Stage 2 Engine Cutoff L+535 s (battery jettison L+388 s, kick stage separation L+539 s)', SRC_ELEC_PUG, 'Profile of a kick-stage mission; the model has no kick stage, so its second stage burns to apoapsis and restarts to circularise. 2,000 kg at the published stage-2 thrust and Isp lasts far less than the published 373 s (162 to 535 s): the real second stage does not run at full thrust all the time, or carries more propellant.'),
  row('orbitPeri', 'Orbit altitude reached (lowest point)', 'orbitPeri', 500e3, 'm', FL, 'orbit', 'Payload User Guide 7.0: nominal payload 200 kg to a 500 km Sun-synchronous orbit', SRC_ELEC_PUG),
  row('orbitApo', 'Orbit altitude reached (highest point)', 'orbitApo', 500e3, 'm', FL, 'orbit', 'Same source', SRC_ELEC_PUG),
  row('orbitIncl', 'Inclination for a Sun-synchronous orbit (computed, context only)', 'orbitIncl', sunSynchronousInclination(500e3), 'deg', null, 'orbit', 'Computed from the J2 formula for a 500 km orbit; not a published number. The launch azimuth is the simulator\'s own.', 'https://en.wikipedia.org/wiki/Sun-synchronous_orbit'),
];

// ---- Atlas V 551 -------------------------------------------------------------------------------------------------
const SRC_ATLAS = 'https://en.wikipedia.org/wiki/Atlas_V';
const ATLAS_INPUTS = {
  ccb: { propellant: 284089, dry: 21054, thrustSL: 3827e3, thrustVac: 4152e3, ispSL: 311.3, ispVac: 337.8, burn: 253, D: 3.81, source: SRC_ATLAS },
  srb: { count: 5, propellant: 42630, gross: 46697, thrustAvg: 1.27e6, thrustPeak: 1688.4e3, burn: 94, source: SRC_ATLAS },
  centaur: { propellant: 20830, dry: 2316, thrustVac: 99.2e3, ispVac: 450.5, burn: 842, source: SRC_ATLAS },
  payloadLEO: 18814, fairingEst: 4000,
};
/** A published solid strap-on motor group: propellant and gross mass are published, thrust is the average, Isp is DERIVED from impulse = average thrust x burn time. */
function addStrapOns(v, { name, count, propellant, gross, thrust, burn, D, length, group = 'booster' }) {
  const isp = (thrust * burn) / (propellant * G0);
  addComponent(v, engine({ name, kind: 'engine', solid: true, propellants: ['SOLID'], mount: 'radial', strapOn: true, group, count, thrustVac: thrust, ispVac: isp, ispSl: isp * 0.93, propellantMass: propellant, mass: gross - propellant, length, diameter: D, minThrottle: 1, gimbal: 0, spoolTime: 0.1, maxQ: 1e9 }));
  return isp;
}
export function buildAtlasV551() {
  const A = ATLAS_INPUTS;
  const v = newVehicle({ name: 'Atlas V 551 - simplified validation model', type: 'rocket', description: 'Simplified model built from published masses, thrust and Isp. Not a real design.', dataSource: 'estimated' });
  const rd180 = engine({ name: 'RD-180 (published thrust/Isp)', thrustVac: A.ccb.thrustVac, ispVac: A.ccb.ispVac, ispSl: A.ccb.ispSL, mixtureRatio: 2.72, propellants: ['LOX', 'RP-1'], mass: 5393, length: 3.6, spoolTime: 2, minThrottle: 0.47, gimbal: 8 });
  const rl10 = engine({ name: 'RL10A (published thrust/Isp)', thrustVac: A.centaur.thrustVac, ispVac: A.centaur.ispVac, ispSl: 200, mixtureRatio: 5.5, propellants: ['LOX', 'LH2'], mass: 167, length: 2.3, spoolTime: 2, minThrottle: 0.9, gimbal: 4, ignitions: 3 });
  addStage(v, { order: 1, eng: rd180, count: 1, fuelP: 'RP-1', oxP: 'LOX', propellant: A.ccb.propellant, mixture: 2.72, stageDry: A.ccb.dry, D: A.ccb.D });
  { const core = v.components.find((c) => /RD-180/.test(c.name)); if (core) core.thrustCurveTime = [[0, 1], [100, 1], [115, ATLAS_THROTTLE], [400, ATLAS_THROTTLE]]; }   // 2.4: the RD-180 throttles back after the boosters separate (the published 253 s burn needs about 90% average thrust)
  addAvionics(v, 'stage1');
  addStrapOns(v, { name: 'AJ-60A solid booster x5 (published propellant/mass/burn; thrust = average)', count: A.srb.count, propellant: A.srb.propellant, gross: A.srb.gross, thrust: A.srb.thrustAvg, burn: A.srb.burn, D: 1.58, length: 17 });
  addStage(v, { order: 2, eng: rl10, count: 1, fuelP: 'LH2', oxP: 'LOX', propellant: A.centaur.propellant, mixture: 5.5, stageDry: A.centaur.dry, D: 3.05 });
  addAvionics(v, 'stage2');
  addTop(v, { D: 5.4, fairingMass: A.fairingEst, fairingLength: 20.7, payloadMass: A.payloadLEO, payloadName: 'Payload (published 551 capacity to LEO)', noseLength: 4 });
  v.meta = { role: 'launcher', body: 'earth', targetAltitude: 185000, validation: 'atlas-v-551' };
  return v;
}
const ATLAS_ROWS = [
  row('s1Burn', 'Common Core Booster burn time', 's1CutoffT', 253, 's', FL, 'trajectory', 'Atlas V infobox: first stage "Burn time 253 s" (the body text says "about four minutes")', SRC_ATLAS, 'Measured as the time to core propellant depletion.'),
  row('boosterBurn', 'Solid booster (AJ-60A) burn time', 'boosterBurn', 94, 's', FL, 'trajectory', 'Atlas V infobox, solid rocket boosters: "Burn time 94 s"', SRC_ATLAS, 'Isp was derived from the average thrust, so this row checks the model and the burn-out logic, not the motor.'),
  row('reachedOrbit', 'Reaches low Earth orbit with the published 551 payload (1 = yes)', 'reachedOrbit', 1, '', 0.01, 'orbit', 'Atlas V configurations table: 551 to LEO "18,814 kg"', SRC_ATLAS, 'The reference orbit is NOT stated on the page; 185 km circular is assumed.'),
  row('liftoffMassCtx', 'Liftoff mass (context only)', 'liftoffMassNoPayload', 590000, 'kg', null, 'build', 'Atlas V infobox: "Mass 590,000 kg". This is the figure for the whole family, not the 551 alone.', SRC_ATLAS, 'The model with its payload weighs more or less than this; the figure is not specific to the 551.'),
];

// ---- Ariane 5 ECA ------------------------------------------------------------------------------------------------
const SRC_ARIANE = 'https://en.wikipedia.org/wiki/Ariane_5';
const ARIANE_INPUTS = {
  eap: { count: 2, gross: 273000, empty: 33000, thrustMax: 7080e3, burn: 140, ispAssumed: 275, source: SRC_ARIANE },
  epc: { gross: 184700, dry: 14700, thrustSL: 960e3, thrustVac: 1390e3, ispSL: 310, ispVac: 432, burn: 540, D: 5.4, source: SRC_ARIANE },
  esc: { dry: 4540, gross: 19440, thrustVac: 67e3, ispVac: 446, burn: 945, D: 5.4, source: SRC_ARIANE },
  payload: 10865, fairingEst: 2675,
};
export function buildAriane5ECA() {
  const A = ARIANE_INPUTS;
  const v = newVehicle({ name: 'Ariane 5 ECA - simplified validation model', type: 'rocket', description: 'Simplified model built from published masses, thrust and Isp. Not a real design.', dataSource: 'estimated' });
  const vulcain = engine({ name: 'Vulcain 2 (published thrust/Isp)', thrustVac: A.epc.thrustVac, ispVac: A.epc.ispVac, ispSl: A.epc.ispSL, mixtureRatio: 5.3, propellants: ['LOX', 'LH2'], mass: 2100, length: 3.5, spoolTime: 4, minThrottle: 0.8, gimbal: 6 });
  const hm7 = engine({ name: 'HM7B (published thrust/Isp)', thrustVac: A.esc.thrustVac, ispVac: A.esc.ispVac, ispSl: 200, mixtureRatio: 5.0, propellants: ['LOX', 'LH2'], mass: 165, length: 2.0, spoolTime: 2, minThrottle: 0.9, gimbal: 4 });
  const prop = A.eap.gross - A.eap.empty;
  const thrustAvg = (prop * A.eap.ispAssumed * G0) / A.eap.burn;   // average thrust for the assumed Isp and the published burn time
  addStage(v, { order: 1, eng: vulcain, count: 1, fuelP: 'LH2', oxP: 'LOX', propellant: A.epc.gross - A.epc.dry, mixture: 5.3, stageDry: A.epc.dry, D: A.epc.D });
  addAvionics(v, 'stage1');
  addStrapOns(v, { name: 'EAP solid booster x2 (published masses/burn; Isp assumed 275 s)', count: A.eap.count, propellant: prop, gross: A.eap.gross, thrust: thrustAvg, burn: A.eap.burn, D: 3.06, length: 31.6 });
  addStage(v, { order: 2, eng: hm7, count: 1, fuelP: 'LH2', oxP: 'LOX', propellant: A.esc.gross - A.esc.dry, mixture: 5.0, stageDry: A.esc.dry, D: A.esc.D });
  addAvionics(v, 'stage2');
  addTop(v, { D: 5.4, fairingMass: A.fairingEst, fairingLength: 14, payloadMass: A.payload, payloadName: 'Payload (published ECA capacity to GTO)', noseLength: 4 });
  v.meta = { role: 'launcher', body: 'earth', targetAltitude: 200000, validation: 'ariane-5-eca' };
  return v;
}
const ARIANE_ROWS = [
  row('boosterBurn', 'Solid booster burn time', 'boosterBurn', 140, 's', FL, 'trajectory', 'Ariane 5 infobox: boosters "Burn time 140 s" (the body text says 130 s)', SRC_ARIANE, 'Isp is assumed, so this row mostly checks the burn-out logic.'),
  row('s1Burn', 'Core stage (EPC) burn time', 's1CutoffT', 540, 's', FL, 'trajectory', 'Ariane 5 page, first stage: "Burn time 540 s"', SRC_ARIANE, 'Measured as the time to core propellant depletion; the real engine starts about 7 s before liftoff.'),
  row('reachedOrbit', 'Reaches a 200 km parking orbit with the published GTO payload (1 = yes)', 'reachedOrbit', 1, '', 0.01, 'orbit', 'Ariane 5 infobox: ECA payload to GTO "10,865 kg"', SRC_ARIANE, 'A necessary condition only: a GTO flight needs more energy than a 200 km orbit. The page gives no LEO figure for the ECA.'),
  row('liftoffMassCtx', 'Liftoff mass (context only)', 'liftoffMass', 777000, 'kg', null, 'build', 'Ariane 5 infobox: "Mass 777,000 kg" (marked "clarification needed" on the page; family value)', SRC_ARIANE),
];

// ---- Blue Origin New Shepard -------------------------------------------------------------------------------------
const SRC_NS = 'https://en.wikipedia.org/wiki/New_Shepard';
const NS_THROTTLE = globalThis.__NSTHR ?? 0.915;   // FITTED (tuned, not published): with full thrust the vehicle is 59 % too high; at this average throttle the apogee matches the published 106 km
const NS_INPUTS = { thrustSL: 490e3, burn: 141, launchMass: 35000, D: 3.8, height: 19.2, ispSlAssumed: 345, ispVacAssumed: 435, source: SRC_NS };
export function buildNewShepard() {
  const N = NS_INPUTS;
  const v = newVehicle({ name: 'New Shepard - simplified validation model', type: 'rocket', description: 'Simplified model built from published thrust, burn time and launch mass. Not a real design.', dataSource: 'estimated' });
  const be3 = engine({ name: 'BE-3PM (published sea-level thrust; Isp assumed)', thrustVac: N.thrustSL * (N.ispVacAssumed / N.ispSlAssumed), ispVac: N.ispVacAssumed, ispSl: N.ispSlAssumed, mixtureRatio: 5.5, propellants: ['LOX', 'LH2'], mass: 500, length: 2.5, spoolTime: 2, minThrottle: 0.2, gimbal: 5 });
  const fAvg = (8 + (N.burn - 8) * NS_THROTTLE) / N.burn;                     // average throttle over the burn
  const mdot = (N.thrustSL * fAvg) / (N.ispSlAssumed * G0), prop = mdot * N.burn;   // propellant that lasts exactly the published burn time at that average thrust
  const dry = N.launchMass - prop;                                          // everything else, capsule included (published launch mass 35,000 kg)
  addStage(v, { order: 1, eng: be3, count: 1, fuelP: 'LH2', oxP: 'LOX', propellant: prop, mixture: 5.5, stageDry: dry - 400, D: N.D });
  { const c = v.components.find((x) => /BE-3/.test(x.name)); if (c) c.thrustCurveTime = [[0, 1], [8, 1], [16, NS_THROTTLE], [400, NS_THROTTLE]]; }   // the real engine throttles (for Max-Q, and to land): full thrust at liftoff, less afterwards
  addAvionics(v, 'stage1');
  addComponent(v, makeNose(N.D, 2.5, 'ogive', { group: 'stage1', mass: 0.5, maxQ: 1e9, tMax: 1e5 }));
  addComponent(v, { kind: 'payload', name: 'Crew capsule (mass inside the dry mass)', mount: 'stack', group: 'payload', length: 0.3, diameter: N.D * 0.9, mass: 400, maxQ: 1e9, maxQAlpha: 1e12, maxAccelG: 1e9, tMax: 1e5, tMin: 0 });
  v.meta = { role: 'launcher', body: 'earth', targetAltitude: 100000, validation: 'new-shepard' };
  return v;
}
const NS_ROWS = [
  row('liftoffMass', 'Launch mass', 'liftoffMass', 35000, 'kg', IN, 'build', 'New Shepard page: "launch mass 35,000 kg"', SRC_NS),
  row('liftoffThrust', 'Liftoff thrust (sea level)', 'liftoffThrust', 490e3, 'N', IN, 'build', 'New Shepard page: BE-3PM "produces 490 kilonewtons (110,000 lbf) of thrust at liftoff"', SRC_NS),
  row('s1CutoffT', 'Main engine cutoff (burn time)', 's1CutoffT', 141, 's', FL, 'trajectory', 'New Shepard infobox: "Burn time 141 seconds" (the text also says about 110 s and about two and a half minutes)', SRC_NS, 'The propellant mass is derived from this burn time, so this row checks consistency. Real flights throttle the engine.'),
  row('maxAlt', 'Apogee (above the Karman line)', 'maxAlt', 106e3, 'm', FL, 'trajectory', 'New Shepard page: "just above the Karman Line at 100 km"; flights reached 101 km (NS-27), 106 km (NS-31), 106.7 km (NS-37); 106 km is used', SRC_NS, 'Flights differ; the tolerance covers 100 to 106.7 km only if it is not tighter than the flight-to-flight spread.'),
  row('maxSpeed', 'Maximum ascent speed', 'maxSpeed', 3568 / 3.6, 'm/s', FL, 'trajectory', 'New Shepard flight table, NS-11: "3,568 km/h"', SRC_NS, 'Compared with the simulator\'s Earth-fixed speed.'),
];

/** Predictive closed-loop guidance (physics/predictive-guidance.js) from the ignition event `after` to a cutoff at `alt`. */
function predictive(after, alt, mission, params = {}) {
  return { id: 'closedloop', name: 'Closed-loop guidance to orbit', condition: { type: 'event', id: after, delay: params.delay ?? 0 }, action: { type: 'SET_GUIDANCE', mode: 'insertion', params: { targetAlt: alt, azimuth: mission.meta.azimuth, predictive: true, pitchRate: 3, ...params } }, status: 'pending' };
}

const COMMON_ASSUMPTIONS = [
  'Structure strength, heat limits and component temperature limits are switched off (set very high): the real values are not published, and this page only tests performance.',
  'Tank length and diameter follow the propellant density and the published stage diameter. Stage dry mass is spread over the two tanks.',
  'Drag uses the simulator\'s generic ogive-nose drag curve, not the real vehicle\'s measured drag.',
  'The launch azimuth and the ascent guidance are the simulator\'s own, not the real vehicle\'s flight software.',
  'Wind and day-to-day atmosphere changes are not modelled (US Standard Atmosphere 1976, no wind).',
];
const COMMON_SIMPLIFIED = [
  'Engines run at constant full throttle (no throttle-down for Max-Q or at the end of the burn).',
  'Thrust changes with air pressure linearly between the published sea-level and vacuum Isp.',
  'Earth is a sphere with point-mass gravity (the J2 flattening term is off); no wind, no weather, no real navigation errors.',
  'Propellant sloshing, boil-off, residuals, ignition transients and tail-off thrust are not modelled.',
];

// ---- Soyuz-2.1a (2.4) ---------------------------------------------------------------------------------------------
const SRC_SOYUZ = 'https://en.wikipedia.org/wiki/Soyuz-2';
const SOYUZ_INPUTS = {
  core: { propellant: 90.1e3, dry: 6545, thrustSL: 792.5e3, thrustVac: 990.2e3, ispSL: 255, ispVac: 319, burn: 286, D: 2.95, source: SRC_SOYUZ },
  booster: { count: 4, propellant: 39160, gross: 44413, thrustSL: 838.5e3, thrustVac: 1021.3e3, burn: 118, D: 2.68, length: 19.6, source: SRC_SOYUZ },
  third: { propellant: 25.4e3, dry: 2355, thrustVac: 298.03e3, ispVac: 325, burn: 250, D: 2.66, source: SRC_SOYUZ },
  payloadLEO: 7430, fairingEst: 1200,
};
export function buildSoyuz21a() {
  const A = SOYUZ_INPUTS;
  const v = newVehicle({ name: 'Soyuz-2.1a - simplified validation model', type: 'rocket', description: 'Simplified model built from published masses, thrust and Isp. Not a real design.', dataSource: 'estimated' });
  const rd108 = engine({ name: 'RD-108A (published thrust/Isp)', thrustVac: A.core.thrustVac, ispVac: A.core.ispVac, ispSl: A.core.ispSL, mixtureRatio: 2.43, propellants: ['LOX', 'RP-1'], mass: 1250, length: 2.9, spoolTime: 2, minThrottle: 1, gimbal: 6 });
  const rd0110 = engine({ name: 'RD-0110 (published thrust/Isp)', thrustVac: A.third.thrustVac, ispVac: A.third.ispVac, ispSl: 200, mixtureRatio: 2.34, propellants: ['LOX', 'RP-1'], mass: 450, length: 2.2, spoolTime: 2, minThrottle: 1, gimbal: 6 });
  addStage(v, { order: 1, eng: rd108, count: 1, fuelP: 'RP-1', oxP: 'LOX', propellant: A.core.propellant, mixture: 2.43, stageDry: A.core.dry, D: A.core.D });
  addAvionics(v, 'stage1');
  // the four liquid strap-ons are modelled like the solid ones: constant average thrust (mean of the sea-level and vacuum figures); Isp derived from impulse
  addStrapOns(v, { name: 'Strap-on boosters x4 (RD-107A; average thrust, Isp derived)', count: A.booster.count, propellant: A.booster.propellant, gross: A.booster.gross, thrust: (A.booster.thrustSL + A.booster.thrustVac) / 2, burn: A.booster.burn, D: A.booster.D, length: A.booster.length });
  addStage(v, { order: 2, eng: rd0110, count: 1, fuelP: 'RP-1', oxP: 'LOX', propellant: A.third.propellant, mixture: 2.34, stageDry: A.third.dry, D: A.third.D });
  addAvionics(v, 'stage2');
  addTop(v, { D: 3.0, fairingMass: A.fairingEst, fairingLength: 9, payloadMass: A.payloadLEO, payloadName: 'Payload (published capacity to 240 km, 51.6 deg from Baikonur)', noseLength: 3 });
  v.meta = { role: 'launcher', body: 'earth', targetAltitude: 240000, validation: 'soyuz-2-1a' };
  return v;
}
const SOYUZ_ROWS = [
  row('boosterBurn', 'Strap-on booster burn time', 'boosterBurn', 118, 's', FL, 'trajectory', 'Soyuz-2 page, boosters (Blocks B, V, G, D): "Burn time 118 s"', SRC_SOYUZ, 'Isp was derived from the average thrust, so this row checks the model and the burn-out logic, not the engine.'),
  row('s1Burn', 'Core stage (Block A) burn time', 's1CutoffT', 286, 's', FL, 'trajectory', 'Soyuz-2 page, core stage: "Burn time 286 s"', SRC_SOYUZ, 'Measured as the time to core propellant depletion; the core is lit at liftoff together with the boosters.'),
  row('s2Burn', 'Third stage (Block I) burn time', 's2Burn', 250, 's', FL, 'trajectory', 'Soyuz-2 page, third stage 2.1a: "Burn time 250 s"', SRC_SOYUZ, 'The page\'s thrust (298 kN), Isp (325 s) and propellant (25.4 t) give 272 s, not 250 s; the model uses thrust and Isp, so it burns longer than the page says.'),
  row('reachedOrbit', 'Reaches a 240 km orbit with the published payload (1 = yes)', 'reachedOrbit', 1, '', 0.01, 'orbit', 'Soyuz-2 page: Soyuz-2.1a to LEO (240 km) from Baikonur at 51.6 deg: 7,430 kg', SRC_SOYUZ, 'The page does not say whether the figure uses a coast or a second burn; the model flies one burn.'),
  row('liftoffMassCtx', 'Liftoff mass (context only)', 'liftoffMass', 312000, 'kg', null, 'build', 'Soyuz-2 infobox: "Mass 312,000 kg" (whole family)', SRC_SOYUZ),
];

// ---- Vega (2.5) -----------------------------------------------------------------------------------------------------
const SRC_VEGA = 'https://en.wikipedia.org/wiki/Vega_(rocket)';
const VEGA_INPUTS = {
  p80: { propellant: 88365, gross: 95695, thrust: 2200e3, isp: 280, burn: 107, D: 3.0, source: SRC_VEGA },
  z23: { propellant: 24000, gross: 28850, thrust: 871e3, isp: 287.5, burn: 71.6, D: 1.9, source: SRC_VEGA },
  z9: { propellant: 10500, gross: 11815, thrust: 260e3, isp: 296, burn: 117, D: 1.9, source: SRC_VEGA },
  avum: { propellant: 550, gross: 697, thrust: 2.45e3, isp: 315, burn: 612.5, D: 1.9, source: SRC_VEGA },
  payload: 1430, fairing: 400,
};
/** A solid motor stage modelled as a constant-thrust engine with a propellant mass: thrust and Isp are published, so the burn time follows. */
function solidStage(v, order, M, name, dryOverride) {
  const e = engine({ name: `${name} (published average thrust/Isp, constant)`, thrustVac: M.thrust, ispVac: M.isp, ispSl: M.isp * 0.93, mixtureRatio: 2.0, propellants: ['LOX', 'RP-1'], mass: 1, length: 1, spoolTime: 0.5, minThrottle: 1, gimbal: 4 });
  addStage(v, { order, eng: e, count: 1, fuelP: 'RP-1', oxP: 'LOX', propellant: M.propellant, mixture: 2.0, stageDry: dryOverride ?? (M.gross - M.propellant), D: M.D });
  addAvionics(v, `stage${order}`);
}
export function buildVega() {
  const A = VEGA_INPUTS;
  const v = newVehicle({ name: 'Vega - simplified validation model', type: 'rocket', description: 'Simplified model built from published masses, thrust and Isp. Not a real design.', dataSource: 'estimated' });
  solidStage(v, 1, A.p80, 'P80'); solidStage(v, 2, A.z23, 'Zefiro 23'); solidStage(v, 3, A.z9, 'Zefiro 9');
  const avum = engine({ name: 'AVUM (published thrust/Isp)', thrustVac: A.avum.thrust, ispVac: A.avum.isp, ispSl: 200, mixtureRatio: 1.9, propellants: ['NTO', 'MMH'], mass: 20, length: 1.2, spoolTime: 1, minThrottle: 1, gimbal: 3 });
  addStage(v, { order: 4, eng: avum, count: 1, fuelP: 'MMH', oxP: 'NTO', propellant: A.avum.propellant, mixture: 1.9, stageDry: A.avum.gross - A.avum.propellant, D: A.avum.D });
  addAvionics(v, 'stage4');
  addTop(v, { D: 2.6, fairingMass: A.fairing, fairingLength: 7.8, payloadMass: A.payload, payloadName: 'Payload (published capacity to a 700 km polar orbit)', noseLength: 2 });
  v.meta = { role: 'launcher', body: 'earth', targetAltitude: 700000, validation: 'vega' };
  return v;
}
const VEGA_ROWS = [
  row('s1Burn', 'First stage (P80) burn time', 's1Burn', 107, 's', FL, 'trajectory', 'Vega infobox: P80FW "Burn time 107 s" (the stage table says 114 s)', SRC_VEGA, 'Thrust and Isp are published, so the burn time is a consequence: this row checks the numbers agree with each other.'),
  row('s2Burn', 'Second stage (Zefiro 23) burn time', 's2Burn', 71.6, 's', FL, 'trajectory', 'Vega infobox: Zefiro 23 "Burn time 71.6 s" (the table says 77 s)', SRC_VEGA),
  row('s3Burn', 'Third stage (Zefiro 9) burn time', 's3Burn', 117, 's', FL, 'trajectory', 'Vega infobox: Zefiro 9 "Burn time 117 s" (the table says 120 s)', SRC_VEGA),
  row('reachedOrbit', 'Reaches a 700 km polar orbit with the published payload (1 = yes)', 'reachedOrbit', 1, '', 0.01, 'orbit', 'Vega infobox: 1,430 kg to a 700 km polar orbit', SRC_VEGA, 'NOT matched. The AVUM pushes with only 2.45 kN and the real flight uses two burns with a long coast between them. Neither the one-burn flight nor a two-burn fit (apoapsis cutoff and circularisation) put the published payload in orbit in this model.'),
  row('liftoffMassCtx', 'Liftoff mass (context only)', 'liftoffMass', 137000, 'kg', null, 'build', 'Vega infobox: "Mass 137,000 kg"', SRC_VEGA),
];

// ---- PSLV-XL (2.5) -----------------------------------------------------------------------------------------------------
const SRC_PSLV = 'https://en.wikipedia.org/wiki/Polar_Satellite_Launch_Vehicle';
const PSLV_INPUTS = {
  strap: { count: 6, propellant: 12200, dryEst: 2800, isp: 262, burn: 70, D: 1.0, length: 12, source: SRC_PSLV },
  s1: { propellant: 138200, dry: 30200, isp: 269, burn: 110, D: 2.8, source: SRC_PSLV },
  s2: { propellant: 42000, dryEst: 5500, thrust: 803.7e3, isp: 293, burn: 151, D: 2.8, source: SRC_PSLV },
  s3: { propellant: 7600, dryEst: 1000, isp: 295, burn: 126.7, D: 2.0, source: SRC_PSLV },
  s4: { propellant: 2500, dryEst: 920, thrust: 14.66e3, isp: 308, burn: 525, D: 1.3, source: SRC_PSLV },
  payloadLEO: 3800, fairing: 1182,
};
export function buildPSLV() {
  const A = PSLV_INPUTS, g = G0;
  const v = newVehicle({ name: 'PSLV-XL - simplified validation model', type: 'rocket', description: 'Simplified model built from published masses, thrust and Isp. Not a real design.', dataSource: 'estimated' });
  solidStage(v, 1, { propellant: A.s1.propellant, thrust: (A.s1.propellant * A.s1.isp * g) / A.s1.burn, isp: A.s1.isp, D: A.s1.D }, 'S139', A.s1.dry);
  addStrapOns(v, { name: 'PSOM-XL strap-on motors x6 (average thrust derived from the published Isp and burn)', count: A.strap.count, propellant: A.strap.propellant, gross: A.strap.propellant + A.strap.dryEst, thrust: (A.strap.propellant * A.strap.isp * g) / A.strap.burn, burn: A.strap.burn, D: A.strap.D, length: A.strap.length });
  const vikas = engine({ name: 'Vikas (published thrust/Isp)', thrustVac: A.s2.thrust, ispVac: A.s2.isp, ispSl: 250, mixtureRatio: 1.7, propellants: ['NTO', 'MMH'], mass: 900, length: 2.5, spoolTime: 2, minThrottle: 1, gimbal: 4 });
  addStage(v, { order: 2, eng: vikas, count: 1, fuelP: 'MMH', oxP: 'NTO', propellant: A.s2.propellant, mixture: 1.7, stageDry: A.s2.dryEst, D: A.s2.D });
  addAvionics(v, 'stage2');
  solidStage(v, 3, { propellant: A.s3.propellant, thrust: (A.s3.propellant * A.s3.isp * g) / A.s3.burn, isp: A.s3.isp, D: A.s3.D }, 'HPS3', A.s3.dryEst);
  const ps4 = engine({ name: 'PS4 (published thrust/Isp)', thrustVac: A.s4.thrust, ispVac: A.s4.isp, ispSl: 200, mixtureRatio: 1.65, propellants: ['NTO', 'MMH'], mass: 30, length: 1.0, spoolTime: 1, minThrottle: 1, gimbal: 3 });
  addStage(v, { order: 4, eng: ps4, count: 1, fuelP: 'MMH', oxP: 'NTO', propellant: A.s4.propellant, mixture: 1.65, stageDry: A.s4.dryEst, D: A.s4.D });
  addAvionics(v, 'stage4');
  addTop(v, { D: 3.2, fairingMass: A.fairing, fairingLength: 8.3, payloadMass: A.payloadLEO, payloadName: 'Payload (published capacity to 200 km, 30 deg)', noseLength: 2 });
  v.meta = { role: 'launcher', body: 'earth', targetAltitude: 200000, validation: 'pslv-xl' };
  return v;
}
const PSLV_ROWS = [
  row('boosterBurn', 'Strap-on (PSOM-XL) burn time', 'boosterBurn', 70, 's', FL, 'trajectory', 'PSLV page, PSOM-XL: "Burn time 70 s"', SRC_PSLV, 'Isp is published, thrust is derived from it, so this row checks the burn-out logic.'),
  row('s1Burn', 'First stage (S139) burn time', 's1Burn', 110, 's', FL, 'trajectory', 'PSLV page, S139: "Burn time 110 s"', SRC_PSLV),
  row('s2Burn', 'Second stage (Vikas) burn time', 's2Burn', 151, 's', FL, 'trajectory', 'PSLV page, second stage: "Burn time 151 s" (the flight timeline says about 130 s)', SRC_PSLV),
  row('reachedOrbit', 'Reaches a 200 km orbit with the published payload (1 = yes)', 'reachedOrbit', 1, '', 0.01, 'orbit', 'PSLV page, PSLV-XL: payload to LEO "3,800 kg"', SRC_PSLV, 'The page gives 200 km, 30 degrees; the model flies that inclination.'),
  row('liftoffMassCtx', 'Liftoff mass (context only)', 'liftoffMass', 320000, 'kg', null, 'build', 'PSLV page, PSLV-XL: "Mass 320,000 kg"', SRC_PSLV, 'Stage empty masses are partly ESTIMATED (the page gives only the motor case of the first stage).'),
];

export const VALIDATION_VEHICLES = [
  {
    id: 'saturn-v', name: 'Saturn V (Apollo 11)', short: 'Saturn V', build: buildSaturnV, rows: SATURN_ROWS,
    flight: { altitude: 184.6e3, insertion: 'direct', kickAngle: 2, kickAlt: 150, insertionAlt: 90000, stageDelays: { stage2: 2.4, stage3: 4.0 }, maxTime: 1000, site: 'cape', azimuth: 72.058, periapsisFraction: 0.995,
      atmosphereProfile: 'tropical',   // FITTED (2.4): a warm Florida summer day (AFGL tropical) chosen to match the Max-Q altitude, not the day's measured air; moves Max-Q from 11 km to 13 km
      pitch: [[0,90],[13,89.12],[30,83.08],[50,74.17],[70,61.26],[90,47.58],[110,36.01],[135,27.8],[165,19.54]],
      extraEvents(mission, vehicle) {
        const centre = (re) => vehicle.components.find((c) => re.test(c.name))?.id;
        mission.events.push({ id: 'cec', name: 'S-IC centre engine cutoff', condition: { type: 'time', value: SATURN_INPUTS.sic.ceco }, action: { type: 'SHUTDOWN', engine: centre(/F-1 centre/) }, status: 'pending' });
        mission.events.push({ id: 'ring', name: 'S-IC/S-II interstage ring leaves', condition: { type: 'event', id: 'ign2', delay: 28.3 }, action: { type: 'SEPARATE', group: 'interstage' }, status: 'pending' });
        mission.events.push({ id: 'let', name: 'Launch escape tower leaves', condition: { type: 'event', id: 'ign2', delay: 33.9 }, action: { type: 'SEPARATE', group: 'escapetower' }, status: 'pending' });
        mission.events.push({ id: 'cec2', name: 'S-II centre engine cutoff', condition: { type: 'event', id: 'ign2', delay: SATURN_INPUTS.sii.cecoAfter - 1 }, action: { type: 'SHUTDOWN', engine: centre(/J-2 centre/) }, status: 'pending' });
        // like the real vehicle: a stored pitch table in the S-IC, closed-loop guidance (there: the Iterative Guidance Mode) from the S-II on
        mission.events.push(predictive('ign2', 184.6e3, mission, { pitchRate: 1 }));
      } },
    pitchLabel: 'Pitch table for the S-IC phase (0-165 s) FITTED to the flown altitude, speed and path angle at the two S-IC cutoffs (so those rows are calibration); closed-loop steering to orbit from the S-II on, nothing fitted there.',
    pitchProgram: { knots: [0, 13, 30, 50, 70, 90, 110, 135, 165], values: [90, 89.12, 83.08, 74.17, 61.26, 47.58, 36.01, 27.8, 19.54], freeFrom: 1 },
    summary: 'Three-stage kerolox/hydrolox rocket that flew Apollo 11 into a 185 km parking orbit.',
    assumptions: [
      'Stage masses and engine figures come from encyclopedic pages (nominal, not specific to AS-506); only liftoff mass and orbit-insertion mass are Apollo 11 specific.',
      'The mass above the S-IVB tanks (spacecraft, adapter, instrument unit, escape tower) is DERIVED: the published orbit-insertion mass (135,669 kg) minus the S-IVB dry mass and the propellant left after its 144.7 s first burn.',
      'S-II thrust is the stage value from the S-II page (4,400 kN) divided over five engines; the J-2 page quotes a higher figure (1,033 kN each).',
      'The escape tower is not modelled.',
      ...COMMON_ASSUMPTIONS,
    ],
    simplified: ['Mixture-ratio shift of the S-II is not modelled.', ...COMMON_SIMPLIFIED],
    dataSource: 'estimated',
  },
  {
    id: 'falcon-9', name: 'Falcon 9 Full Thrust (v1.2)', short: 'Falcon 9', build: buildFalcon9, rows: F9_ROWS, recovery: F9_RECOVERY,
    flight: { altitude: 200e3, insertion: 'direct', kickAngle: 3, kickAlt: 150, stageDelays: { stage2: 11 }, maxTime: 1000, site: 'cape', pitch: [[0,90],[10,90],[20,82],[40,62],[60,37.5],[80,35],[100,38],[120,37],[140,36],[152,39],[165,35],[200,28],[250,20],[300,17],[350,13],[400,10],[450,6],[500,3]] }, // re-fitted in 2.0 for the corrected fairing height
    pitchProgram: { knots: [0, 10, 20, 40, 60, 80, 100, 120, 140, 152, 165, 200, 250, 300, 350, 400, 450, 500], values: [90, 90, 80, 60, 40, 39, 38, 37, 36, 35, 33, 28, 20, 17, 13, 10, 6, 3], freeFrom: 2 },
    pitchLabel: 'Pitch programme FITTED to reach a 200 km orbit (not published data).',
    summary: 'Two-stage kerosene rocket, 22.8 t to low Earth orbit when not reused.',
    assumptions: [
      'Vacuum thrust of the Merlin 1D is derived from its published sea-level thrust and the ratio of the published vacuum to sea-level Isp.',
      'The upper-stage engine\'s sea-level Isp (250 s) is a placeholder; it only burns in near-vacuum so it hardly matters.',
      'Fairing length (13 m) is a guess; it only changes drag and the centre of gravity slightly.',
      'The payload is the published maximum to low Earth orbit; the source gives no altitude, so 200 km circular is assumed.',
      ...COMMON_ASSUMPTIONS,
    ],
    simplified: ['The validation flight is expendable; first-stage recovery is an opt-in variant (recovery: rtls / asds) with its own rows.', 'The pitch table is fitted for the 22.8 t payload only; the published maximum payload (22,800 kg expendable) is the load it is flown with, so lighter or heavier loads are not validated.', ...COMMON_SIMPLIFIED],
    dataSource: 'estimated',
  },
  {
    id: 'electron', name: 'Rocket Lab Electron', short: 'Electron', build: buildElectron, rows: EL_ROWS,
    flight: { altitude: 500e3, inclination: 97.4, insertion: 'hohmann', kickAngle: 3, kickAlt: 150, stageDelays: { stage2: 7 }, maxTime: 1800, site: { id: 'mahia', name: 'Launch site approximately 39.26 S, 177.86 E (not verified in this session)', lat: -39.26, lon: 177.86 }, pitch: [[0,90],[8,90],[15,79],[30,77],[50,58],[70,48],[90,39],[110,32],[130,26],[155,30],[184,26],[220,20],[270,15],[320,10],[380,6],[440,3],[500,1],[540,0]] },
    pitchProgram: { knots: [0, 8, 15, 30, 50, 70, 90, 110, 130, 155, 184, 220, 270, 320, 380, 440, 500, 540], values: [90, 90, 87, 77, 66, 56, 47, 40, 34, 30, 26, 20, 15, 10, 6, 3, 1, 0], freeFrom: 2 },
    pitchLabel: 'Pitch programme FITTED to reach a 500 km orbit (not published data).',
    summary: 'Small two-stage launcher: 200 kg to a 500 km Sun-synchronous orbit.',
    assumptions: [
      'Both stage dry masses are ESTIMATES (950 kg and 250 kg) because they were not found. The first-stage propellant (about 9.5 t) is DERIVED so the total equals the published 13,000 kg.',
      'First-stage thrust is the official LIFT-OFF thrust (190 kN), held constant. The official PEAK thrust (224 kN) is reached later in the real burn; no throttle history is published, so the model does not throttle up. The pitch programme was fitted with the old 224.3 kN and is NOT refitted.',
      'The 311 s first-stage Isp is quoted without a pressure condition; it is used as the sea-level value and the vacuum value is derived from the published 5,600/5,800 lbf thrust ratio.',
      'The second stage propellant (2,000 kg) is read from the User Guide text.',
      'There is no kick stage: the second stage restarts to circularise.',
      'The 97.4 degree Sun-synchronous inclination is computed from the J2 formula, not read from a source.',
      ...COMMON_ASSUMPTIONS,
    ],
    simplified: ['The first-stage engines run at constant thrust.', ...COMMON_SIMPLIFIED],
    dataSource: 'estimated',
  },
  {
    id: 'atlas-v-551', name: 'Atlas V 551', short: 'Atlas V', build: buildAtlasV551, rows: ATLAS_ROWS,
    flight: { altitude: 185e3, insertion: 'direct', kickAngle: 2, kickAlt: 150, insertionAlt: 90000, stageDelays: { stage2: 3 }, maxTime: 7200, site: 'cape',
      pitch: [[0,90],[10,90],[20,70],[40,52.3],[60,41.3],[80,35],[100,32],[120,30],[150,30],[180,29.5],[230,28]],
      extraEvents(mission) {   // strap-on solid boosters: lit with the core, jettisoned when they burn out
        mission.events.push({ id: 'bign', name: 'Solid boosters ignition', condition: { type: 'time', value: 0 }, action: { type: 'IGNITE', group: 'booster' }, status: 'pending' });
        mission.events.push({ id: 'bsep', name: 'Solid boosters burn out and separate', condition: { type: 'propellant', group: 'booster', op: '<=', value: 0.004 }, action: { type: 'SEPARATE', group: 'booster' }, status: 'pending' });

        // a stored pitch table while the core burns, closed-loop steering from the Centaur on (as on the real vehicle)
        // 2.9 TWO-BURN CENTAUR: burn 1 flies explicit guidance (reach 185 km with zero vertical speed; physics/guidance.js) into a 160 x 185 km
        // parking orbit, the stage coasts once around the Earth and burn 2 circularises at the high point. Before 2.9 the Centaur burned once
        // and the old altitude-hold law left a 182 x 427 km orbit.
        mission.events.push({ id: 'closedloop', name: 'Closed-loop steering to orbit (Centaur burn 1)', condition: { type: 'event', id: 'ign2' }, action: { type: 'SET_GUIDANCE', mode: 'insertion', params: { targetAlt: 185e3, azimuth: mission.meta.azimuth, holdUntilAccel: 0.3, pitchRate: 3, explicit: true, minSinPitch: -0.2 } }, status: 'pending' });
        const cut = mission.events.find((e) => e.id === 'cutoff');
        if (cut) { cut.name = 'Centaur first cutoff (MECO-1, parking orbit)'; cut.condition = { type: 'all', conditions: [{ type: 'event', id: 'ign2' }, { type: 'periapsis', op: '>=', value: 160e3 }] }; }
        mission.events.push({ id: 'circ', name: 'Centaur second burn (circularise at the high point)', condition: { type: 'all', conditions: [{ type: 'event', id: 'cutoff', delay: 60 }, { type: 'timeToApoapsis', op: '<=', value: 'halfBurn', burnGroup: 'stage2' }] },
          action: { type: 'BURN', group: 'stage2', direction: 'prograde', until: { type: 'periapsis', op: '>=', value: 185e3 * 0.985 } }, status: 'pending' });
      } },
    pitchLabel: 'Pitch table for the first 230 s FITTED so that the published 551 payload reaches orbit (not published data); closed-loop explicit steering from the Centaur on, two Centaur burns (2.9).',
    summary: 'Two-stage kerolox/hydrolox rocket with five solid strap-on boosters (551 configuration).',
    assumptions: [
      'Only masses, thrust, Isp and burn times from the Atlas V page are used. That page gives NO trajectory timeline for the 551, so there are no Max-Q or staging-altitude rows.',
      'The solid-booster thrust is the AVERAGE (1.27 MN, body text); the infobox gives a peak of 1,688 kN. The Isp is derived from average thrust x burn time / propellant.',
      'Fairing mass (4,000 kg) is an ESTIMATE; the page does not give it. The LEO reference orbit is not stated; 185 km circular is assumed.',
      ...COMMON_ASSUMPTIONS,
    ],
    simplified: ['Boosters burn at constant average thrust (the real motor has a thrust peak and a long tail-off).', 'The RD-180 throttles to 82% after 115 s (tuned so the core burns for the published 253 s; the real throttle history is not on the page).', 'The Centaur parking orbit (160 x 185 km) and the one-orbit coast are a choice of this model; the page gives no Centaur timeline.', ...COMMON_SIMPLIFIED],
    dataSource: 'estimated',
  },
  {
    id: 'ariane-5-eca', name: 'Ariane 5 ECA', short: 'Ariane 5', build: buildAriane5ECA, rows: ARIANE_ROWS,
    flight: { altitude: 200e3, inclination: 5.24, insertion: 'direct', kickAngle: 2, kickAlt: 150, insertionAlt: 90000, stageDelays: { stage2: 3 }, maxTime: 1500, site: { id: 'kourou', name: 'Kourou, about 5.24 N, 52.77 W (not verified in this session)', lat: 5.24, lon: -52.77 },
      extraEvents(mission) {   // strap-on solid boosters: lit with the core, jettisoned when they burn out
        mission.events.push({ id: 'bign', name: 'Solid boosters ignition', condition: { type: 'time', value: 0 }, action: { type: 'IGNITE', group: 'booster' }, status: 'pending' });
        mission.events.push({ id: 'bsep', name: 'Solid boosters burn out and separate', condition: { type: 'propellant', group: 'booster', op: '<=', value: 0.004 }, action: { type: 'SEPARATE', group: 'booster' }, status: 'pending' });
      } },
    pitchLabel: 'Generic gravity turn + closed-loop insertion of the simulator (nothing fitted).',
    summary: 'Hydrolox core stage with two large solid boosters and a restartable-class upper stage (single burn).',
    assumptions: [
      'The Ariane 5 page gives most figures for the whole family; the ECA values used here are the ones the page labels ECA (boosters, EPC, ESC-A).',
      'Solid-booster Isp (275 s) is ASSUMED (not on the page); thrust is derived from it, the propellant (gross minus empty) and the 140 s burn. The page also says 130 s and a peak thrust of 7,080 kN.',
      'EPC propellant is gross minus dry (170 t); the text says 175 t in one place and "about 189 t" total.',
      'Fairing mass (2,675 kg) is an ESTIMATE; the page does not give it. No LEO payload is published for the ECA; the flight goes to a 200 km orbit with the GTO payload, which is easier than a real GTO flight.',
      'The launch site coordinates were not verified.',
      ...COMMON_ASSUMPTIONS,
    ],
    simplified: ['Boosters burn at constant average thrust.', 'The real core engine ignites about 7 s before the boosters; here all start together.', ...COMMON_SIMPLIFIED],
    dataSource: 'estimated',
  },
  {
    id: 'soyuz-2-1a', name: 'Soyuz-2.1a', short: 'Soyuz', build: buildSoyuz21a, rows: SOYUZ_ROWS,
    flight: { altitude: 240e3, inclination: 51.6, insertion: 'direct', kickAngle: 2, kickAlt: 150, insertionAlt: 90000, stageDelays: { stage2: 2 }, maxTime: 1500, site: { id: 'baikonur', name: 'Baikonur, about 46.0 N, 63.6 E (not verified in this session)', lat: 46.0, lon: 63.56 },
      pitch: [[0,90],[10,90],[20,81],[40,70],[60,57],[80,47],[100,46],[118,38],[150,34],[200,27],[286,20],[400,4]],
      extraEvents(mission) {   // four strap-on boosters: lit with the core, jettisoned when they burn out
        mission.events.push({ id: 'bign', name: 'Strap-on boosters ignition', condition: { type: 'time', value: 0 }, action: { type: 'IGNITE', group: 'booster' }, status: 'pending' });
        mission.events.push({ id: 'bsep', name: 'Strap-on boosters burn out and separate', condition: { type: 'propellant', group: 'booster', op: '<=', value: 0.004 }, action: { type: 'SEPARATE', group: 'booster' }, status: 'pending' });
        mission.events.push({ id: 'closedloop', name: 'Closed-loop steering to orbit', condition: { type: 'event', id: 'ign2' }, action: { type: 'SET_GUIDANCE', mode: 'insertion', params: { targetAlt: 240e3, azimuth: mission.meta.azimuth, holdUntilAccel: 0.3, pitchRate: 3 } }, status: 'pending' });
      } },
    pitchLabel: 'Pitch table for the core burn FITTED so that the published payload reaches orbit (not published data); closed-loop steering from the third stage on.',
    summary: 'Two-and-a-half-stage kerolox rocket: four liquid strap-ons and a core stage lit together, then a third stage (Soyuz-2.1a).',
    assumptions: [
      'Masses, thrust, Isp and burn times come from the Soyuz-2 page (Soyuz-2.1a column). The page gives no launch timeline, so there are no Max-Q or staging-altitude rows.',
      'The four liquid strap-ons are modelled like solid ones: constant thrust equal to the mean of the sea-level and vacuum values; the Isp is derived from impulse.',
      'Fairing mass (1,200 kg) is an ESTIMATE. The Baikonur coordinates were not verified.',
      ...COMMON_ASSUMPTIONS,
    ],
    simplified: ['Boosters burn at constant average thrust.', 'The real third stage ignites in flight at core separation; here it starts 2 s after core cutoff.', ...COMMON_SIMPLIFIED],
    dataSource: 'estimated',
  },
  {
    id: 'vega', name: 'Vega', short: 'Vega', build: buildVega, rows: VEGA_ROWS,
    flight: { altitude: 700e3, inclination: 90, insertion: 'direct', kickAngle: 2, kickAlt: 150, insertionAlt: 90000, stageDelays: { stage2: 2, stage3: 2, stage4: 4 }, maxTime: 2500, site: 'kourou',
      pitch: [[0,90],[10,90],[20,84],[40,84],[60,67],[80,54],[100,44],[130,40],[170,12],[220,14],[330,-5]],
      extraEvents(mission) { mission.events.push({ id: 'closedloop', name: 'Closed-loop steering to orbit', condition: { type: 'event', id: 'ign4' }, action: { type: 'SET_GUIDANCE', mode: 'insertion', params: { targetAlt: 700e3, azimuth: mission.meta.azimuth, holdUntilAccel: 0.05, pitchRate: 2 } }, status: 'pending' }); } },
    pitchLabel: 'Pitch table for the three solid stages FITTED so that the published payload reaches orbit (not published data); closed-loop steering from the AVUM on.',
    summary: 'Three solid-propellant stages and a small liquid upper stage (AVUM).',
    assumptions: [
      'Masses, thrust, Isp and burn times come from the Vega page. Where the infobox and the stage table differ (burn times, empty masses) the infobox is used and the difference is stated in the row.',
      'The solid motors are modelled as constant average thrust (the real thrust peaks early and tails off) with the published average thrust and Isp.',
      'The stage empty masses are the gross mass minus the propellant. The page gives no launch timeline, so there are no Max-Q or staging-altitude rows.',
      ...COMMON_ASSUMPTIONS,
    ],
    simplified: ['Solid motors at constant average thrust.', 'The real AVUM restarts several times after a long coast; here it burns once.', ...COMMON_SIMPLIFIED],
    dataSource: 'estimated',
  },
  {
    id: 'pslv-xl', name: 'PSLV-XL', short: 'PSLV', build: buildPSLV, rows: PSLV_ROWS,
    flight: { altitude: 200e3, inclination: 30, insertion: 'direct', kickAngle: 2, kickAlt: 150, insertionAlt: 90000, stageDelays: { stage2: 0.5, stage3: 1, stage4: 4 }, maxTime: 2500, site: { id: 'sriharikota', name: 'Sriharikota, about 13.7 N, 80.2 E (not verified in this session)', lat: 13.72, lon: 80.23 },
      pitch: [[0,90],[10,90],[20,74],[40,56.3],[60,48],[80,40],[110,33],[150,22],[200,16],[262,20],[400,14]],
      extraEvents(mission) {
        mission.events.push({ id: 'bign', name: 'Strap-on motors ignition', condition: { type: 'time', value: 0 }, action: { type: 'IGNITE', group: 'booster' }, status: 'pending' });
        mission.events.push({ id: 'bsep', name: 'Strap-on motors burn out and separate', condition: { type: 'propellant', group: 'booster', op: '<=', value: 0.004 }, action: { type: 'SEPARATE', group: 'booster' }, status: 'pending' });
        mission.events.push({ id: 'closedloop', name: 'Closed-loop steering to orbit', condition: { type: 'event', id: 'ign3' }, action: { type: 'SET_GUIDANCE', mode: 'insertion', params: { targetAlt: 200e3, azimuth: mission.meta.azimuth, holdUntilAccel: 0.1, pitchRate: 2 } }, status: 'pending' });
      } },
    pitchLabel: 'Pitch table for the first stages FITTED so that the published payload reaches orbit (not published data); closed-loop steering from the third stage on.',
    summary: 'Four-stage solid / liquid / solid / liquid rocket with six solid strap-on motors (PSLV-XL).',
    assumptions: [
      'Propellant masses, Isp, thrust and burn times come from the PSLV page. The page gives only the first-stage motor case (30.2 t); the other empty masses (Vikas 5.5 t, third stage 1.0 t, PS4 0.92 t, strap-on motor 2.8 t) are ESTIMATES that make the liftoff mass come close to 320 t.',
      'Solid stages and strap-ons are modelled at constant average thrust: thrust is derived from the published Isp and burn time (the page gives only the peak thrust).',
      'All six strap-on motors burn from liftoff for 70 s; on the real vehicle two are lit in the air. The launch site coordinates were not verified.',
      ...COMMON_ASSUMPTIONS,
    ],
    simplified: ['Solid motors at constant average thrust.', 'Two of the six strap-ons are really air-lit.', 'The real PS4 burns twice with a coast; here it burns once.', ...COMMON_SIMPLIFIED],
    dataSource: 'estimated',
  },
  {
    id: 'new-shepard', name: 'Blue Origin New Shepard', short: 'New Shepard', build: buildNewShepard, rows: NS_ROWS,
    flight: { altitude: 100e3, suborbital: true, kickAngle: 0.3, kickAlt: 150, maxTime: 420, site: 'cape' },
    pitchLabel: 'Nearly vertical flight of the simulator (nothing fitted).',
    summary: 'Single-stage hydrogen/oxygen suborbital rocket that flies a capsule just above 100 km.',
    assumptions: [
      'The New Shepard page publishes thrust (490 kN at liftoff), burn time (141 s), launch mass (35,000 kg) and apogee, but NOT the Isp, the propellant mass or the dry mass. Isp (345 s at sea level, 435 s in vacuum) is ASSUMED, and the average throttle after the first 16 s (91.5 %) is TUNED so the apogee matches the published 106 km (the real engine does throttle; the values are not published); the propellant is derived so it lasts exactly 141 s at full sea-level thrust; everything else of the 35,000 kg is dry mass including the capsule.',
      'Launch site: the simulator uses its standard site, not the real one in west Texas. A different latitude changes the result only slightly for a vertical flight.',
      'The page gives different burn durations (141 s, about 110 s, about two and a half minutes).',
      ...COMMON_ASSUMPTIONS,
    ],
    simplified: ['The throttle history is a single tuned average, not the real one; the capsule does not separate and the whole vehicle flies to apogee.', ...COMMON_SIMPLIFIED],
    dataSource: 'estimated',
  },
];
