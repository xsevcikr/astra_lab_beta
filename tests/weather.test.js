// 2.9: Open-Meteo request/answer (recorded fixture, no network) turned into the sounding format, and the launch weather GO / CAUTION / NO-GO rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openMeteoUrl, parseOpenMeteo, launchHour, weatherHour, OPEN_METEO_HOST } from '../src/core/weather.js';
import { parseSounding } from '../src/core/sounding.js';
import { evaluateLaunchWeather, maxShear, cloudLayers, DEFAULT_LIMITS } from '../src/core/launch-rules.js';
import { runSimulation } from '../src/core/runner.js';
import { buildRunRecord } from '../src/core/project.js';
import { TEMPLATE_BY_ID } from '../data/templates.js';

const FIX = JSON.parse(fs.readFileSync(new URL('./fixtures/open-meteo-ksc.json', import.meta.url), 'utf8'));
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);

test('Open-Meteo request: only https://api.open-meteo.com with latitude, longitude and the launch hour', () => {
  const u = new URL(openMeteoUrl({ lat: 28.5729, lon: -80.649, time: '2026-11-21T15:20:00Z' }));
  assert.equal(u.protocol, 'https:'); assert.equal(u.hostname, OPEN_METEO_HOST); assert.equal(u.port, '');
  assert.deepEqual([...u.searchParams.keys()].sort(), ['end_hour', 'hourly', 'latitude', 'longitude', 'start_hour', 'timezone', 'wind_speed_unit']);
  assert.equal(u.searchParams.get('latitude'), '28.573'); assert.equal(u.searchParams.get('start_hour'), '2026-11-21T15:00');
  assert.equal(launchHour('2026-11-21T15:40:00Z'), '2026-11-21T16:00');
  assert.throws(() => openMeteoUrl({ lat: 95, lon: 0, time: 0 }));
});

test('the weather hour is the mission launch date when forecastable, otherwise the current hour', () => {
  const now = Date.parse('2026-11-22T10:10:00Z');
  assert.deepEqual(weatherHour(new Date('2026-11-25T14:50:00Z'), now), { hour: '2026-11-25T15:00', fromMission: true });
  assert.deepEqual(weatherHour(new Date('2000-01-01T12:00:00Z'), now), { hour: '2026-11-22T10:00', fromMission: false }, 'the J2000 default epoch is not a real launch date');
  assert.deepEqual(weatherHour(new Date('2027-03-01T00:00:00Z'), now).fromMission, false, 'beyond the 16-day forecast');
  assert.deepEqual(weatherHour(null, now), { hour: '2026-11-22T10:00', fromMission: false });
});

test('Open-Meteo answer becomes the same sounding as a loaded sounding file, plus source, times and surface values', () => {
  const s = parseOpenMeteo(FIX, { time: '2026-11-21T15:10:00Z', url: 'u', fetchedAt: 'f' });
  assert.equal(s.schema, 'astra.sounding/1');
  assert.equal(s.validTime, '2026-11-21T15:00Z'); assert.equal(s.url, 'u'); assert.equal(s.fetchedAt, 'f'); assert.match(s.source, /Open-Meteo/);
  assert.equal(s.points.length, 11); assert.equal(s.winds.length, 11); assert.equal(s.topM, 20641); assert.equal(s.surfaceT, 23.8);
  assert.deepEqual(s.points[0], { h: 2, T: 296.95, pres: 101310 }); assert.deepEqual(s.winds[0], { h: 2, speed: 4.42, fromDeg: 196 });
  assert.equal(s.surface.gust, 9.7); assert.equal(s.surface.cape, 1700); assert.equal(s.surface.lightningPotential, null); assert.equal(s.surface.freezingLevelM, 4070);
  assert.equal(s.levels.length, 10); assert.equal(s.levels[0].pHPa, 1000);
  // same keys as parseSounding gives for a file
  const csv = 'height_m,temp_c,wind_ms,from_deg\n' + s.points.map((p, i) => `${p.h},${(p.T - 273.15).toFixed(2)},${s.winds[i].speed},${s.winds[i].fromDeg}`).join('\n');
  const file = parseSounding(csv);
  for (const k of Object.keys(file)) assert.ok(k in s, k);
  assert.deepEqual(file.winds, s.winds);
  assert.equal(parseOpenMeteo(FIX, { time: '2026-11-21T15:50:00Z' }).surfaceT, 24.6, 'nearest hour');
  assert.throws(() => parseOpenMeteo({ error: true, reason: 'out of range' }), /out of range/);
  assert.throws(() => parseOpenMeteo('{}'), /hourly/);
});

test('real weather drives the flight through the sounding path, deterministically; without it results are unchanged', async () => {
  const BASE = TEMPLATE_BY_ID['sounding-rocket'].make();
  const fly = async (env) => { const { vehicle, mission } = JSON.parse(JSON.stringify(BASE)); return buildRunRecord(await runSimulation({ vehicle, mission, environment: env })); };
  const calm = await fly({});
  const sounding = parseOpenMeteo(FIX, { fetchedAt: 'f' });
  const a = await fly({ sounding }), b = await fly({ sounding: JSON.parse(JSON.stringify(sounding)) });
  assert.equal(a.fingerprint.results, b.fingerprint.results, 'the stored numbers reproduce the flight offline');
  assert.notEqual(a.fingerprint.results, calm.fingerprint.results);
  assert.equal(a.engine.weather, true); assert.equal(calm.engine.weather, false);
  assert.equal(a.environment.sounding.url, null); assert.equal(a.environment.sounding.validTime, '2026-11-21T15:00Z');
});

// ---------------------------------------------------------------- GO / CAUTION / NO-GO rules
const env = (surface = {}, levels = [], extra = {}) => ({ sounding: { surface: { windSpeed: 5, gust: 8, tempC: 20, precipMm: 0, cape: 100, ...surface }, levels, ...extra } });
const ruleOf = (e, id, lim) => evaluateLaunchWeather(e, lim).rules.find((r) => r.id === id);

test('rules: no weather data at all gives "na" and no verdict', () => {
  const r = evaluateLaunchWeather({}); assert.equal(r.status, 'na'); assert.ok(r.rules.every((x) => x.status === 'na' && x.source));
});
test('rule: peak surface wind (gust preferred) against the vehicle limit', () => {
  assert.equal(ruleOf(env({ gust: 15 }), 'surface_wind').status, 'go');
  assert.equal(ruleOf(env({ gust: 16 }), 'surface_wind').status, 'nogo');
  assert.equal(ruleOf(env({ gust: 16 }), 'surface_wind', { surfaceWindPeakMs: 20 }).status, 'go', 'per-vehicle limit');
  assert.equal(ruleOf(env({ gust: null, windSpeed: 17 }), 'surface_wind').status, 'nogo');
});
test('rule: upper-level wind shear per km (thin layers count as 1 km), illustrative default', () => {
  const prof = (dv) => ({ sounding: { winds: [{ h: 5000, speed: 10, fromDeg: 270 }, { h: 6000, speed: 10 + dv, fromDeg: 270 }] } });
  assert.equal(ruleOf(prof(10), 'upper_shear').status, 'go');
  assert.equal(ruleOf(prof(20), 'upper_shear').status, 'nogo');
  near(maxShear([{ alt: 0, speed: 0, fromDeg: 0 }, { alt: 100, speed: 5, fromDeg: 0 }]).perKm, 5);
  assert.match(ruleOf({}, 'upper_shear').source, /illustrative/);
  assert.equal(ruleOf({}, 'upper_shear').status, 'na');
});
test('rule: precipitation', () => {
  assert.equal(ruleOf(env({ precipMm: 0 }), 'precipitation').status, 'go');
  assert.equal(ruleOf(env({ precipMm: 0.2 }), 'precipitation').status, 'nogo');
});
test('rule: thick cloud layer between 0 and -20 C', () => {
  const lv = (cover, t) => [{ alt: 2000, cloudCover: 0, tempC: 5 }, { alt: 3000, cloudCover: cover, tempC: t }, { alt: 4000, cloudCover: cover, tempC: t - 6 }, { alt: 5000, cloudCover: 0, tempC: t - 12 }];
  assert.equal(cloudLayers(lv(80, -2))[0].thickness, 2000);
  assert.equal(ruleOf(env({}, lv(80, -2)), 'thick_cloud').status, 'nogo');
  assert.equal(ruleOf(env({}, lv(80, 15)), 'thick_cloud').status, 'go', 'warm cloud');
  assert.equal(ruleOf(env({}, lv(20, -2)), 'thick_cloud').status, 'go', 'thin cover');
  assert.equal(ruleOf(env({}, lv(80, -2)), 'thick_cloud', { thickCloudM: 2500 }).status, 'go');
  assert.equal(ruleOf(env(), 'thick_cloud').status, 'na');
});
test('rule: lightning within 10 nmi / 30 min (observation wins, CAPE only a hint)', () => {
  assert.equal(ruleOf(env({}, [], { lightning30min: true }), 'lightning').status, 'nogo');
  assert.equal(ruleOf(env({ cape: 3000 }, [], { lightning30min: false }), 'lightning').status, 'go');
  assert.equal(ruleOf(env({ cape: 3000 }), 'lightning').status, 'caution');
  assert.equal(ruleOf(env({ cape: 200 }), 'lightning').status, 'go');
  assert.equal(ruleOf(env({ cape: null }), 'lightning').status, 'na');
});
test('rule: temperature range', () => {
  assert.equal(ruleOf(env({ tempC: 1 }), 'temperature').status, 'nogo');
  assert.equal(ruleOf(env({ tempC: 38 }), 'temperature').status, 'nogo');
  assert.equal(ruleOf(env({ tempC: 1 }), 'temperature', { tempMinC: -10 }).status, 'go');
});
test('overall verdict: NO-GO beats CAUTION beats GO, with reasons', () => {
  const c = evaluateLaunchWeather(env({ cape: 3000 })); assert.equal(c.status, 'caution'); assert.match(c.text, /CAUTION/); assert.equal(c.reasons.length, 1);
  const g = evaluateLaunchWeather(env()); assert.equal(g.status, 'go'); assert.equal(g.reasons.length, 0);
  const bad = evaluateLaunchWeather(env({ gust: 30, precipMm: 1, cape: 3000 })); assert.equal(bad.status, 'nogo'); assert.equal(bad.reasons.length, 2); assert.match(bad.text, /NO-GO/);
  const real = evaluateLaunchWeather({ sounding: parseOpenMeteo(FIX) });
  assert.equal(real.rules.filter((r) => r.status === 'na').length, 0, 'the recorded sample feeds every rule');
  assert.equal(DEFAULT_LIMITS.thickCloudM, 1372);
});
test('rules also work with a sounding file: shear, ground temperature and ground wind; no cloud data', () => {
  const lines = ['height_m,temp_c,wind_ms,from_deg', '10,-5,20,270', '1000,-8,22,270', '3000,-20,30,270', '6000,-35,40,270', '9000,-50,45,270', '12000,-56,60,270'];
  const r = evaluateLaunchWeather({ sounding: parseSounding(lines.join('\n')) });
  const st = Object.fromEntries(r.rules.map((x) => [x.id, x.status]));
  assert.deepEqual(st, { surface_wind: 'nogo', upper_shear: 'go', precipitation: 'na', thick_cloud: 'na', lightning: 'na', temperature: 'nogo' });
  assert.equal(r.status, 'nogo');
});
