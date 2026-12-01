// 2.9: launch weather GO / CAUTION / NO-GO. Checks the stored launch-day weather (environment.sounding: a loaded sounding file, src/core/sounding.js,
// or real weather from Open-Meteo, src/core/weather.js, which adds surface values and cloud on pressure levels)
// against launch commit criteria modelled on the published NASA / Eastern Range lightning launch commit criteria (LLCC) and typical vehicle
// limits. A prediction to inform the user, never a block: the user can always fly. Limits are adjustable per vehicle (vehicle.launchLimits).
// Each rule gives status 'go' | 'caution' | 'nogo' | 'na' (no data), the value it looked at, the limit, a plain reason and its source.
const KT = 0.514444;   // m/s per knot

export const DEFAULT_LIMITS = {
  surfaceWindPeakMs: 30 * KT,   // peak (gust) wind at the pad
  shearPerKm: 15,               // m/s of vector wind change per km (layers thinner than 1 km count as 1 km); illustrative, not a published vehicle value
  precipitationMm: 0,           // mm in the hour before the launch time
  thickCloudM: 1372,            // 4,500 ft
  cloudCoverPct: 50,            // a pressure level counts as "in cloud" from this cover
  cloudTempMaxC: 0, cloudTempMinC: -20,
  capeJkg: 1000,                // forecast instability above which thunderstorms are possible (proxy only)
  tempMinC: 1.7, tempMaxC: 37.2, // 35 F .. 99 F
};

export const LIMIT_INFO = {
  surfaceWindPeakMs: ['Peak surface wind', 'm/s'], shearPerKm: ['Upper-level wind shear (illustrative default)', 'm/s per km'], precipitationMm: ['Precipitation', 'mm/h'],
  thickCloudM: ['Thick cloud layer', 'm'], capeJkg: ['Thunderstorm potential (CAPE)', 'J/kg'], tempMinC: ['Lowest temperature', '°C'], tempMaxC: ['Highest temperature', '°C'],
};

const SOURCES = {
  surface_wind: 'Typical vehicle ground-wind limit (launch vehicles quote about 30 kt peak at the pad; the real value is vehicle- and direction-specific).',
  upper_shear: 'Typical upper-level wind check (day-of-launch wind and shear loads assessment from balloon soundings). The default limit is illustrative, not a published vehicle value.',
  precipitation: 'NASA / Eastern Range launch commit criteria: do not launch through precipitation (triggered lightning, rain erosion).',
  thick_cloud: 'NASA / Eastern Range lightning launch commit criteria, "thick cloud layers": no launch through a layer 4,500 ft or thicker with any part between 0 °C and -20 °C. Here estimated from model cloud cover on pressure levels.',
  lightning: 'NASA / Eastern Range lightning launch commit criteria: no launch for 30 minutes after any lightning flash within 10 nmi of the flight path. CAPE / lightning potential is only a forecast hint.',
  temperature: 'Space Shuttle launch commit criteria: no launch below 35 °F (1.7 °C) or above 99 °F (37.2 °C). Other vehicles have their own range.',
};

const f1 = (x) => (Math.round(x * 10) / 10).toString();
const rule = (id, name, status, reason, value = null, limit = null) => ({ id, name, status, reason, value, limit, source: SOURCES[id] });

/** Vector wind change per km between neighbouring profile points ([{alt, speed, fromDeg}]): the largest one and where. */
export function maxShear(profile) {
  const p = (profile ?? []).filter((r) => Number.isFinite(r?.alt) && Number.isFinite(r?.speed) && Number.isFinite(r?.fromDeg)).slice().sort((a, b) => a.alt - b.alt);
  const uv = (r) => { const a = r.fromDeg * Math.PI / 180; return [-r.speed * Math.sin(a), -r.speed * Math.cos(a)]; };
  let best = null;
  for (let i = 1; i < p.length; i++) {
    const [u0, v0] = uv(p[i - 1]), [u1, v1] = uv(p[i]), dz = Math.max(1000, p[i].alt - p[i - 1].alt);
    const s = Math.hypot(u1 - u0, v1 - v0) / (dz / 1000);
    if (!best || s > best.perKm) best = { perKm: s, from: p[i - 1].alt, to: p[i].alt };
  }
  return best;
}

/** Cloud layers from pressure levels ([{alt, tempC, cloudCover}]): contiguous cloudy levels, each level standing for half the gap to its neighbours. */
export function cloudLayers(levels, minCover = DEFAULT_LIMITS.cloudCoverPct) {
  const L = (levels ?? []).filter((l) => Number.isFinite(l?.alt)).slice().sort((a, b) => a.alt - b.alt), out = [];
  for (let i = 0; i < L.length; i++) {
    if (!(L[i].cloudCover >= minCover)) continue;
    let j = i; while (j + 1 < L.length && L[j + 1].cloudCover >= minCover) j++;
    const base = i > 0 ? (L[i - 1].alt + L[i].alt) / 2 : L[i].alt, top = j + 1 < L.length ? (L[j].alt + L[j + 1].alt) / 2 : L[j].alt;
    out.push({ base, top, thickness: top - base, temps: L.slice(i, j + 1).map((l) => l.tempC).filter(Number.isFinite) });
    i = j;
  }
  return out;
}

/** Surface values of a sounding: Open-Meteo gives them; for a sounding file the ground temperature and the lowest wind (within 50 m of the ground). */
function surfaceOf(W) {
  if (W.surface) return W.surface;
  const w0 = W.winds?.[0], ground = w0 && Number.isFinite(W.surfaceH) && w0.h <= W.surfaceH + 50;
  return { tempC: W.surfaceT ?? null, windSpeed: ground ? w0.speed : null };
}

/**
 * Evaluates the environment (project.environment) against the rules. `limits` overrides DEFAULT_LIMITS (vehicle.launchLimits).
 * Returns { status: 'go' | 'caution' | 'nogo' | 'na', text, rules, reasons } - 'na' when there is no weather data at all.
 */
export function evaluateLaunchWeather(env = {}, limits = {}) {
  const L = { ...DEFAULT_LIMITS, ...(limits ?? {}) }, W = env.sounding ?? {}, s = surfaceOf(W);
  const profile = (W.winds ?? []).map((w) => ({ alt: w.h, speed: w.speed, fromDeg: w.fromDeg }));
  const rules = [];
  // surface wind
  const peak = s.gust ?? s.windSpeed ?? null;
  rules.push(peak == null ? rule('surface_wind', 'Surface wind', 'na', 'No surface wind data.')
    : rule('surface_wind', 'Surface wind', peak > L.surfaceWindPeakMs ? 'nogo' : 'go', `Peak wind ${f1(peak)} m/s (${f1(peak / KT)} kt), limit ${f1(L.surfaceWindPeakMs)} m/s (${f1(L.surfaceWindPeakMs / KT)} kt).`, peak, L.surfaceWindPeakMs));
  // upper-level shear
  const sh = maxShear(profile);
  rules.push(!sh ? rule('upper_shear', 'Upper-level wind shear', 'na', 'No wind profile (get real weather or load a sounding file).')
    : rule('upper_shear', 'Upper-level wind shear', sh.perKm > L.shearPerKm ? 'nogo' : 'go', `Largest wind change ${f1(sh.perKm)} m/s per km between ${f1(sh.from / 1000)} and ${f1(sh.to / 1000)} km, limit ${f1(L.shearPerKm)}.`, sh.perKm, L.shearPerKm));
  // precipitation
  rules.push(s.precipMm == null ? rule('precipitation', 'Precipitation', 'na', 'No precipitation data.')
    : rule('precipitation', 'Precipitation', s.precipMm > L.precipitationMm ? 'nogo' : 'go', s.precipMm > 0 ? `${f1(s.precipMm)} mm in the last hour, limit ${f1(L.precipitationMm)} mm.` : 'No precipitation.', s.precipMm, L.precipitationMm));
  // thick cloud layers between 0 and -20 C
  const hasCloud = (W.levels ?? []).some((l) => Number.isFinite(l.cloudCover));
  const fz = s.freezingLevelM != null ? ` Freezing level ${f1(s.freezingLevelM / 1000)} km.` : '';
  if (!hasCloud) rules.push(rule('thick_cloud', 'Thick cloud layers', 'na', 'No cloud data on pressure levels (only real weather from Open-Meteo has it).'));
  else {
    const layers = cloudLayers(W.levels, L.cloudCoverPct), cold = (t) => t <= L.cloudTempMaxC && t >= L.cloudTempMinC;
    const bad = layers.find((c) => c.thickness >= L.thickCloudM && c.temps.some(cold)), thick = layers.reduce((m, c) => Math.max(m, c.thickness), 0);
    rules.push(rule('thick_cloud', 'Thick cloud layers', bad ? 'nogo' : 'go', bad ? `Cloud layer ${f1(bad.base / 1000)}-${f1(bad.top / 1000)} km (${Math.round(bad.thickness)} m thick) reaches between ${L.cloudTempMaxC} and ${L.cloudTempMinC} °C.${fz}`
      : layers.length ? `Thickest cloud layer ${Math.round(thick)} m; none ${L.thickCloudM} m or thicker between ${L.cloudTempMaxC} and ${L.cloudTempMinC} °C.${fz}` : `No cloud layer (cover below ${L.cloudCoverPct} % on every level).${fz}`, bad ? bad.thickness : thick, L.thickCloudM));
  }
  // lightning: an observation entered by the user wins; otherwise the forecast is only a hint
  const lp = s.lightningPotential, cape = s.cape;
  if (W.lightning30min === true) rules.push(rule('lightning', 'Lightning', 'nogo', 'Lightning within 10 nmi in the last 30 minutes (entered).'));
  else if (W.lightning30min === false) rules.push(rule('lightning', 'Lightning', 'go', 'No lightning within 10 nmi in the last 30 minutes (entered).'));
  else if (lp == null && cape == null) rules.push(rule('lightning', 'Lightning', 'na', 'No lightning observation and no forecast instability data.'));
  else {
    const risky = (lp != null && lp > 0) || (cape != null && cape > L.capeJkg);
    rules.push(rule('lightning', 'Lightning', risky ? 'caution' : 'go', `${risky ? 'Thunderstorms possible' : 'Thunderstorms unlikely'}: CAPE ${cape ?? '-'} J/kg (hint above ${L.capeJkg})${lp != null ? `, lightning potential ${lp} J/kg` : ''}. No lightning observation entered.`, cape, L.capeJkg));
  }
  // temperature
  rules.push(s.tempC == null ? rule('temperature', 'Temperature', 'na', 'No temperature data.')
    : rule('temperature', 'Temperature', s.tempC < L.tempMinC || s.tempC > L.tempMaxC ? 'nogo' : 'go', `${f1(s.tempC)} °C, allowed ${f1(L.tempMinC)} to ${f1(L.tempMaxC)} °C.`, s.tempC, [L.tempMinC, L.tempMaxC]));

  const nogo = rules.filter((r) => r.status === 'nogo'), caution = rules.filter((r) => r.status === 'caution'), checked = rules.filter((r) => r.status !== 'na');
  const status = !checked.length ? 'na' : nogo.length ? 'nogo' : caution.length ? 'caution' : 'go';
  const worst = nogo.length ? nogo : caution;
  const reasons = worst.map((r) => `${r.name}: ${r.reason}`);
  const unchecked = rules.length - checked.length;
  const text = status === 'na' ? 'No launch weather data.' : `Launch weather ${{ go: 'GO', caution: 'CAUTION', nogo: 'NO-GO' }[status]}${worst.length ? ` (${worst.map((r) => r.name.toLowerCase()).join(', ')})` : ''}${unchecked ? `; ${unchecked} rule(s) not checked (no data)` : ''}.`;
  return { status, text, rules, reasons };
}
