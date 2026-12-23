// The Sun on a real day (3.0): observed daily F10.7 and Ap since October 1957 (data/space-weather.js), as NRLMSISE-00 wants them: the flux of the day
// before, its 81-day average centred on the day, and the day's Ap.
import { SPACE_WEATHER } from '../data/space-weather.js';
import { convertTime } from './time.js';

const DAY = 86400, FIRST = Math.round((Date.parse(`${SPACE_WEATHER.start}T00:00:00Z`) - Date.UTC(2000, 0, 1, 12)) / 1000);
const FLARE_CAP = 380;   // a few readings were taken during a radio burst (up to 939); the quiet flux of the highest solar maximum stays below this
const at = (i, k) => parseInt(SPACE_WEATHER.data.slice(4 * i + 2 * k, 4 * i + 2 * k + 2), 36);
const flux = (i) => Math.min(at(i, 0), FLARE_CAP);

/** {f107, f107a, ap, date} observed on the day of simulator time t [TDB s after J2000], or null outside the record. */
export function observedSpaceWeather(t) {
  const i = Math.floor((convertTime(t, 'TDB', 'UTC') - FIRST) / DAY), n = SPACE_WEATHER.days;
  if (!(i >= 0 && i < n)) return null;
  let sum = 0, k = 0;
  for (let j = Math.max(0, i - 40); j <= Math.min(n - 1, i + 40); j++) { sum += flux(j); k++; }
  return { f107: flux(Math.max(0, i - 1)), f107a: Math.round(sum / k * 10) / 10, ap: at(i, 1), date: new Date(Date.parse(`${SPACE_WEATHER.start}T00:00:00Z`) + i * DAY * 1000).toISOString().slice(0, 10) };
}
