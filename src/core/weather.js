// 2.9: real weather at the launch site from Open-Meteo (free, no key). This module only builds the request and reads the answer; the
// request itself goes through the main process (allow-listed host, src/main/main.cjs). Only latitude, longitude and the launch hour are sent.
// The answer becomes the same sounding table as "Load a sounding file" (src/core/sounding.js), so one code path drives the simulation,
// plus the surface values and cloud on pressure levels that the launch weather rules need (src/core/launch-rules.js).
import { soundingFromLevels } from './sounding.js';

export const OPEN_METEO_HOST = 'api.open-meteo.com';
export const PRESSURE_LEVELS = [1000, 925, 850, 700, 500, 300, 250, 200, 100, 50];   // hPa, surface to about 20 km
const SURFACE = ['temperature_2m', 'surface_pressure', 'cloud_cover', 'precipitation', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'cape', 'lightning_potential', 'freezing_level_height'];
const LEVEL = ['wind_speed', 'wind_direction', 'geopotential_height', 'temperature', 'cloud_cover'];
const DAY = 86400e3;

/** The launch hour (UTC) as "YYYY-MM-DDTHH:00". `time` is a Date, an ISO text or milliseconds. */
export const launchHour = (time) => new Date(new Date(time).getTime() + 1800e3).toISOString().slice(0, 13) + ':00';

/**
 * The hour to ask for: the mission's launch date when Open-Meteo has a forecast for it (about 92 days back to 16 days ahead),
 * otherwise the current hour. Returns { hour, fromMission }. `launch` is a Date or null (no launch date set).
 */
export function weatherHour(launch, now = Date.now()) {
  const t = launch == null ? NaN : new Date(launch).getTime();
  const ok = Number.isFinite(t) && t >= now - 92 * DAY && t <= now + 16 * DAY;
  return { hour: launchHour(ok ? t : now), fromMission: ok };
}

/** The exact request URL: latitude, longitude, the launch hour and the list of wanted variables, nothing else. */
export function openMeteoUrl({ lat, lon, time }) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('Invalid launch site coordinates');
  const hour = launchHour(time);
  const vars = [...SURFACE, ...PRESSURE_LEVELS.flatMap((p) => LEVEL.map((v) => `${v}_${p}hPa`))].join(',');
  return `https://${OPEN_METEO_HOST}/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&hourly=${vars}&wind_speed_unit=ms&timezone=GMT&start_hour=${hour}&end_hour=${hour}`;
}

/**
 * Reads an Open-Meteo answer (JSON text or object) for the hour nearest `time` and returns a sounding (astra.sounding/1, as parseSounding)
 * with extra fields: source, url, fetchedAt, validTime, lat, lon, elevation, surface {...}, levels [{pHPa, alt, speed, fromDeg, tempC, cloudCover}].
 * Pressure levels below the ground (common at high sites) and missing values are left out. Throws a plain error when unusable.
 */
export function parseOpenMeteo(json, { time, url = null, fetchedAt = new Date().toISOString() } = {}) {
  const j = typeof json === 'string' ? JSON.parse(json) : json;
  if (j?.error) throw new Error(`Open-Meteo: ${j.reason ?? 'error'}`);
  const H = j?.hourly; if (!H || !Array.isArray(H.time) || !H.time.length) throw new Error('Open-Meteo: the answer has no hourly data');
  const ms = (s) => new Date(s + 'Z').getTime();
  const want = time == null ? ms(H.time[0]) : new Date(time).getTime();
  let k = 0; H.time.forEach((t, i) => { if (Math.abs(ms(t) - want) < Math.abs(ms(H.time[k]) - want)) k = i; });
  const v = (name) => { const x = H[name]?.[k]; return x == null || !Number.isFinite(+x) ? null : +x; };
  const elevation = Number.isFinite(+j.elevation) ? +j.elevation : 0;
  const surface = { windSpeed: v('wind_speed_10m'), windFromDeg: v('wind_direction_10m'), gust: v('wind_gusts_10m'), tempC: v('temperature_2m'), pressureHPa: v('surface_pressure'),
    cloudCover: v('cloud_cover'), precipMm: v('precipitation'), cape: v('cape'), lightningPotential: v('lightning_potential'), freezingLevelM: v('freezing_level_height') };
  const levels = PRESSURE_LEVELS.map((p) => ({ pHPa: p, alt: v(`geopotential_height_${p}hPa`), speed: v(`wind_speed_${p}hPa`), fromDeg: v(`wind_direction_${p}hPa`), tempC: v(`temperature_${p}hPa`), cloudCover: v(`cloud_cover_${p}hPa`) }))
    .filter((l) => l.alt != null && l.alt > elevation + 10).sort((a, b) => a.alt - b.alt);
  const N = (x) => (x == null ? NaN : x);
  // ground level first (as a balloon sounding starts at the station), then the pressure levels
  const raw = [{ h: elevation, T: N(surface.tempC) + 273.15, speed: N(surface.windSpeed), fromDeg: N(surface.windFromDeg), pres: N(surface.pressureHPa) * 100 },
    ...levels.map((l) => ({ h: l.alt, T: N(l.tempC) + 273.15, speed: N(l.speed), fromDeg: N(l.fromDeg), pres: l.pHPa * 100 }))];
  const validTime = H.time[k] + 'Z', lat = +j.latitude, lon = +j.longitude;
  const snd = soundingFromLevels(raw, `Open-Meteo forecast ${lat.toFixed(2)}, ${lon.toFixed(2)} ${validTime.replace('T', ' ')}`);
  return { ...snd, source: 'Open-Meteo forecast API (open-meteo.com, CC BY 4.0)', url, fetchedAt, validTime, lat, lon, elevation, surface, levels };
}
