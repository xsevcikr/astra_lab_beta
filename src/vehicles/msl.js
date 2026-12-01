// Curiosity-style Mars entry vehicle (2.9): heat shield, descent stage with eight throttleable hydrazine engines, rover, backshell with a
// supersonic disk-gap-band parachute. Built from catalog parts with the same component schema as every other vehicle. Masses are published
// values where a source exists (MSL_MASSES); the rest is marked ASSUMED. Nothing here predicts an outcome: the simulator flies it.
import { makeTank, makeStructure, makeEngineCluster } from '../../data/components.js';
import { newVehicle, addComponent } from './vehicle.js';

/**
 * Inputs (kg, m). Sources: rover 899 kg and EDL system 2,401 kg including 390 kg of landing propellant (https://en.wikipedia.org/wiki/Mars_Science_Laboratory);
 * descent stage dry 829 kg (JPL MSL spacecraft page, 2008 allocation); 4.5 m aeroshell, L/D 0.24, nose radius 1.125 m (Edquist et al.,
 * https://ntrs.nasa.gov/api/citations/20070013895/downloads/20070013895.pdf); eight Mars Lander Engines of 400-3,100 N each (Wikipedia, above).
 * ASSUMED: heat shield 385 kg (the backshell gets the rest of the aeroshell), parachute drag coefficient 0.6 on a 21.5 m nominal diameter,
 * engine Isp 220 s, attitude torque of the descent stage (the real stage steers by throttling its engines differentially).
 */
export const MSL_MASSES = { rover: 899, edl: 2401, prop: 390, descentDry: 829, heatShield: 385, D: 4.5, liftToDrag: 0.24, noseRadius: 1.125, chuteD: 21.5, chuteCd: 0.6, engineThrust: 3100, engineCount: 8, engineIsp: 220 };
export const MSL_GROUPS = { heatshield: 'Heat shield', descent: 'Descent stage (sky crane)', rover: 'Rover', backshell: 'Backshell and parachute' };

const groupMass = (v, g) => v.components.filter((c) => c.group === g).reduce((s, c) => s + (c.mass ?? 0) * (c.count ?? 1), 0);
/** Make the dry mass of a group equal `target` by putting the difference into its main structure part. */
const topUp = (v, g, target, bus) => { bus.mass = Math.round((bus.mass + target - groupMass(v, g)) * 10) / 10; };

export function buildMslLander(G = MSL_MASSES) {
  const v = newVehicle({ name: 'Curiosity Mars lander', type: 'lander', description: 'Mars Science Laboratory-style entry vehicle: heat shield, backshell with a supersonic parachute, a rocket descent stage and the rover it lowers on cables.', dataSource: 'user' });
  // ---- heat shield (aft end: it leads during entry) ----
  addComponent(v, { catalogId: 'heat-shield', group: 'heatshield', name: 'Heat shield (4.5 m, PICA)', diameter: G.D, length: 0.6, mass: G.heatShield, tMax: 2800, noseRadius: G.noseRadius, liftToDrag: G.liftToDrag, dataSource: 'estimated' });
  // ---- descent stage: eight throttleable engines, hydrazine, attitude control ----
  const dbus = addComponent(v, { ...makeStructure('structural_section', 3.0, 1.2), group: 'descent', name: 'Descent stage structure', style: 'lm_descent' });
  const dk = (spec) => addComponent(v, { group: 'descent', parent: dbus.id, ...spec });
  dk({ ...makeEngineCluster('eng-mono200', G.engineCount, 'descent', { thrustVac: G.engineThrust, ispVac: G.engineIsp, ispSl: G.engineIsp - 5, minThrottle: 400 / 3100, gimbal: 0, spoolTime: 0.2, ignitions: 5, mass: 12, diameter: 0.4 }), mount: 'internal', name: `Mars Lander Engines x${G.engineCount} (throttleable hydrazine)`, dataSource: 'estimated' });
  dk({ ...makeTank('N2H4', G.prop, 1.2), mount: 'internal', name: 'Descent hydrazine tanks', dataSource: 'estimated' });
  dk({ catalogId: 'rcs-large', mount: 'radial', count: 4, name: 'Descent attitude control (stands in for differential throttling)', propellantMass: 20, torque: 4000, thrust: 600 });
  topUp(v, 'descent', G.descentDry - 20, dbus);   // the thruster propellant (20 + 30 kg) is taken out of the structure so the entry mass stays 899 + 2,401 kg
  // ---- rover (the computer and guidance live here, as on Curiosity) ----
  const rover = addComponent(v, { kind: 'payload', mount: 'stack', group: 'rover', name: 'Curiosity rover', diameter: 2.8, length: 1.4, mass: 600, maxAccelG: 20, dataSource: 'estimated' });
  const rk = (spec) => addComponent(v, { group: 'rover', parent: rover.id, ...spec });
  rk({ catalogId: 'computer-cdh', name: 'Rover compute element' });
  rk({ catalogId: 'guidance-gnc', name: 'Descent IMU and navigation' });
  rk({ catalogId: 'battery-2000', count: 2, name: 'Rover batteries' });
  // ASSUMED rating: the rover's six wheels and rocker-bogie suspension take the touchdown (0.75 m/s planned)
  rk({ catalogId: 'legs-4', name: 'Wheels and rocker-bogie suspension', deployable: false, legLength: 0.6, footprintRadius: 1.4, mass: 60, maxImpactVelocity: 1.0, maxHorizontal: 1.0 });
  topUp(v, 'rover', G.rover, rover);
  // ---- backshell with the supersonic parachute and the entry thrusters ----
  const bs = addComponent(v, { ...makeStructure('structural_section', G.D, 2.5), group: 'backshell', name: 'Backshell', diameterBottom: G.D, diameterTop: 1.6, tMax: 1200 });
  const bk = (spec) => addComponent(v, { group: 'backshell', parent: bs.id, ...spec });
  bk({ catalogId: 'chute-supersonic', stage: 'chute', name: `Disk-gap-band parachute (${G.chuteD} m)`, dragArea: Math.round(G.chuteCd * Math.PI * (G.chuteD / 2) ** 2), deployTime: 2, mass: 50, maxDeployQ: 1000, maxDeploySpeed: 650, maxLoad: 250000 });
  bk({ catalogId: 'rcs-large', mount: 'radial', count: 2, name: 'Entry attitude thrusters', propellantMass: 30, torque: 2000, thrust: 300 });
  topUp(v, 'backshell', G.edl - G.descentDry - G.prop - G.heatShield - 30, bs);
  v.meta = { role: 'lander', body: 'mars', mission: 'mars-landing', cfg: { D: G.D }, groupNames: { ...MSL_GROUPS } };
  return v;
}
