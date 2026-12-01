// 2D ground-track map (equirectangular canvas): recorded track, current position, predicted track, launch site, ground stations
// with visibility circles, and the day/night terminator. Offline: Earth uses the bundled texture, other bodies a plain map.
import { listBodies, getBody } from '../../physics/bodies.js';
import { splitTrack, coverageHalfAngleDeg, circlePoints, subsolarPoint, terminatorLats, trackFromTelemetry, predictTrack, stationsFor, elevationDeg } from '../../src/core/groundtrack.js';

let earthImg = null; const waiting = new Map();   // canvases drawn before the texture arrived
function earthTexture() {
  if (!earthImg) {
    earthImg = new Image();
    earthImg.onload = () => { for (const [c, a] of waiting) drawGroundMap(c, a); waiting.clear(); };
    earthImg.src = new URL('../../assets/textures/earth-color.jpg', import.meta.url).href;
  }
  return earthImg.complete && earthImg.naturalWidth ? earthImg : null;
}
const PLAIN = { moon: '#3a3d42', mars: '#5a3424' };
// Colours come from the 2.8 design tokens (ui/theme.css), read once per draw so the three looks apply; fallbacks = Deep space.
function tokens(el) {
  const cs = getComputedStyle(el), v = (k, d) => cs.getPropertyValue(k).trim() || d;
  return { accent: v('--accent', '#4cc6ea'), ok: v('--ok', '#4fd18b'), warn: v('--warn', '#f2b84b'), user: '#ff7a45', font: v('--font', 'system-ui, sans-serif') };
}

/**
 * Draw the map. args: { tel, frame (telemetry row of "now"), env (record/sim environment), predictOrbits (0 = none) }.
 * Only the samples flown around the body of `frame` are drawn (a Moon flight shows the Moon's lat/lon on a plain map).
 */
export function drawGroundMap(canvas, args) {
  const { tel, frame, env = {}, predictOrbits = 2 } = args;
  const dpr = Math.min(window.devicePixelRatio || 1, 2), w = canvas.clientWidth, hgt = canvas.clientHeight;
  if (!w || !hgt) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hgt * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr); }
  const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const X = (lon) => ((lon + 180) / 360) * w, Y = (lat) => ((90 - lat) / 180) * hgt;
  const bodyId = frame ? listBodies()[Math.round(frame.primary)]?.id ?? env.body ?? 'earth' : env.body ?? 'earth';
  const body = getBody(bodyId), tk = tokens(canvas);
  // ---- background
  const img = bodyId === 'earth' ? earthTexture() : null;
  if (img) g.drawImage(img, 0, 0, w, hgt);
  else { g.fillStyle = PLAIN[bodyId] ?? '#20303a'; g.fillRect(0, 0, w, hgt); if (bodyId === 'earth') waiting.set(canvas, args); }
  // ---- night side
  const tAbs = (env.epoch ?? 0) + (frame?.t ?? 0);
  const sub = subsolarPoint(bodyId, tAbs);
  const lons = []; for (let x = 0; x <= w; x += 3) lons.push((x / w) * 360 - 180);
  const lats = terminatorLats(sub, lons);
  g.beginPath(); lons.forEach((lon, i) => (i ? g.lineTo(X(lon), Y(lats[i])) : g.moveTo(X(lon), Y(lats[i]))));
  const pole = sub.lat >= 0 ? -90 : 90;           // the pole that is in darkness
  g.lineTo(w, Y(pole)); g.lineTo(0, Y(pole)); g.closePath();
  g.fillStyle = 'rgba(0, 4, 18, 0.62)'; g.fill();
  g.fillStyle = tk.warn; g.beginPath(); g.arc(X(sub.lon), Y(sub.lat), 4, 0, 7); g.fill();
  // ---- grid
  g.strokeStyle = 'rgba(148,172,214,0.16)'; g.lineWidth = 1; g.beginPath();
  for (let lon = -150; lon < 180; lon += 30) { g.moveTo(X(lon), 0); g.lineTo(X(lon), hgt); }
  for (let lat = -60; lat <= 60; lat += 30) { g.moveTo(0, Y(lat)); g.lineTo(w, Y(lat)); }
  g.stroke();
  const line = (pts, color, width, dash = []) => {
    g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash);
    for (const seg of splitTrack(pts)) { g.beginPath(); seg.forEach(([la, lo], i) => (i ? g.lineTo(X(lo), Y(la)) : g.moveTo(X(lo), Y(la)))); g.stroke(); }
    g.setLineDash([]);
  };
  // ---- stations and their visibility circles for the current altitude
  const alt = Math.max(frame?.alt ?? 0, 0), minEl = env.groundStation?.minElevationDeg ?? 5;
  if (bodyId === 'earth') {
    const lam = coverageHalfAngleDeg(alt, body.radius, minEl);
    g.font = `500 10.5px ${tk.font}`;
    for (const st of stationsFor(env)) {
      const inView = frame && alt > 0 && elevationDeg(st, frame.lat, frame.lon, alt, body.radius) >= minEl;
      const col = st.id === 'user' ? tk.user : inView ? tk.ok : 'rgba(148,172,214,0.6)';
      if (lam > 0) line(circlePoints(st.lat, st.lon, lam, 72), col, inView ? 1.6 : 0.8);
      g.fillStyle = col; g.fillRect(X(st.lon) - 2.5, Y(st.lat) - 2.5, 5, 5);
      if (w >= 520) g.fillText(st.name.replace(/ \(.*\)$/, ''), X(st.lon) + 4, Y(st.lat) - 3);
    }
  }
  // ---- launch site
  const site = env.site && (env.body ?? 'earth') === bodyId ? env.site : null;
  if (site && Number.isFinite(site.lat)) {
    const sx = X(site.lon), sy = Y(site.lat);
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(sx, sy - 6); g.lineTo(sx - 5, sy + 4); g.lineTo(sx + 5, sy + 4); g.closePath(); g.fill();
  }
  // ---- recorded track up to now, predicted track, current position
  if (tel?.count) {
    const tr = trackFromTelemetry(tel, bodyId), tNow = frame?.t ?? Infinity, pts = [];
    for (let i = 0; i < tr.t.length && tr.t[i] <= tNow; i++) pts.push([tr.lat[i], tr.lon[i]]);
    if (frame) pts.push([frame.lat, frame.lon]);
    line(pts, tk.accent, 2);
  }
  if (frame && predictOrbits > 0 && alt > 0) {
    const p = predictTrack(bodyId, [frame.x, frame.y, frame.z], [frame.vx, frame.vy, frame.vz], tAbs, { orbits: predictOrbits, perOrbit: 160 });
    if (p) line(p.lat.map((la, i) => [la, p.lon[i]]), tk.warn, 1.2, [5, 4]);
  }
  if (frame) { g.fillStyle = '#ffffff'; g.strokeStyle = tk.accent; g.lineWidth = 2; g.beginPath(); g.arc(X(frame.lon), Y(frame.lat), 5, 0, 7); g.fill(); g.stroke(); }
}

/** Legend text under the map (what the colours mean). */
export const MAP_LEGEND = 'Blue line: flown track · dashed amber: next two orbits (Kepler + J2 drift) · white triangle: launch site · squares: ground stations (orange = yours, green = in view) with their visibility circles · amber dot: Sun overhead · shaded: night.';

/** Small map in the corner of the 3D view (Mission Control, Replay) with a show / hide button; the choice is remembered. */
export function mapOverlay(h) {
  let on = true; try { on = localStorage.getItem('astra.groundMap') !== '0'; } catch { /* private window */ }
  const canvas = h('canvas', { id: 'gt-map', class: 'gt-canvas' });
  const el = h('div', { class: 'gt-overlay std-only', title: MAP_LEGEND }, canvas);   // placed by theme.css: bottom-left, above the cockpit strip
  const button = h('button', { class: 'btn std-only', id: 'gt-toggle', title: 'Show or hide the ground-track map' });
  const apply = () => { el.style.display = on ? 'block' : 'none'; button.textContent = on ? 'Hide map' : 'Map'; };
  button.onclick = () => { on = !on; try { localStorage.setItem('astra.groundMap', on ? '1' : '0'); } catch { /* private window */ } apply(); };
  apply();
  return { el, canvas, button, draw: (args) => { if (on) drawGroundMap(canvas, args); } };
}
