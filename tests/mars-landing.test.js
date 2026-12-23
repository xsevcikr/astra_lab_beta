// Mars entry, descent and landing in the main simulator (2.9): Curiosity's sequence flies and lands softly, and every timeline row
// is either inside its band or a documented miss (the row carries a note). Nothing here is tuned toward the published numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runMissionCase } from '../src/core/mission-validation.js';
import { TEMPLATE_BY_ID } from '../data/templates.js';
import { validateVehicle } from '../src/vehicles/analysis.js';

const KNOWN_MISSES = new Set(['msPeakHeatT', 'msPeakG', 'msChuteAlt', 'msChuteG', 'msHsT']);

test('Mars landing (Curiosity): the whole sequence flies in order and the rover touches down below 1 m/s', async () => {
  const r = await runMissionCase('msl-sim');
  const m = r.metrics;
  assert.equal(m.status, 'SUCCESS'); assert.ok(m.landed, 'soft landing');
  assert.ok(m.touchdownV > 0 && m.touchdownV < 1, `touchdown ${m.touchdownV} m/s`);
  assert.ok(m.peakHeatT < m.peakGT && m.peakGT < m.chuteT && m.chuteT < m.hsT && m.hsT < m.bsT && m.bsT < m.touchdownT, 'event order');
  assert.ok(m.touchdownT > 6 * 60 && m.touchdownT < 8 * 60, `entry to touchdown ${m.touchdownT} s (published about 7 minutes)`);
  for (const row of r.rows.filter((x) => x.kind === 'graded')) {
    if (row.status === 'pass') continue;
    assert.ok(KNOWN_MISSES.has(row.id) && row.note, `${row.id}: ${row.sim} vs ${row.value} is outside its band and not documented`);
  }
  assert.ok(r.summary.pass >= 7, JSON.stringify(r.summary));
});

test('Mars landing template validates and its mission is a landing on Mars', () => {
  const t = TEMPLATE_BY_ID['mars-landing'];
  const { vehicle, mission } = t.make();
  assert.equal(mission.environment.body, 'mars'); assert.equal(mission.objective.type, 'landing');
  const groups = new Set(vehicle.components.map((c) => c.group));
  for (const g of ['heatshield', 'descent', 'rover', 'backshell']) assert.ok(groups.has(g), g);
  const issues = validateVehicle(vehicle, { body: 'mars' }).filter((i) => i.severity === 'error' || i.level === 'error');
  assert.equal(issues.length, 0, JSON.stringify(issues.slice(0, 2)));
});
