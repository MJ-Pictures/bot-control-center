// 9.35.0 · Chat-Karte (OBS-Browserquelle). /chat-map/overlay · Vorschau mit Beispielpunkten und Kamerafahrten: ?test=1
// Zeichnet die Karte selbst (Web-Mercator, Kacheln vom eigenen Server) ohne fremde Bibliothek. Nahe Punkte werden
// zu einem Kreis mit Zahl zusammengefasst; neue Einträge springen kurz auf.
// Kamerafahrt: Einträge außerhalb der Gesamtansicht werden immer angeflogen, im Ausschnitt jeder n-te; danach geht
// die Karte zurück zur Gesamtansicht. Höchstens eine Fahrt je Pause (Einstellung), übrige Einträge erscheinen nur.
const params = new URLSearchParams(location.search);
const test = params.get("test") === "1";
const $ = id => document.getElementById(id);
const root = document.documentElement.style;
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const FLY_MS = 2600;
const seen = new Set(), known = new Set(); // seen: schon gezeichnet (Aufspringen), known: schon für die Kamerafahrt berücksichtigt
let state = null, first = true, cam = null, homeKey = "", flight = null, queued = null, lastFlightAt = -1e12, nearCount = 0, raf = 0, demoTimer = 0;

// Normierte Mercator-Koordinaten (0..1); Bildschirm-Pixel = normiert · 256 · 2^zoom.
function norm(lat, lon) {
  const s = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180);
  return { x: (lon + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
}
const view = () => state?.view || { lat: 51.2, lon: 10.4, zoom: 6, minZoom: 5, maxZoom: 9, farZoom: 5 };
const clampZ = z => Math.max(view().minZoom ?? 2, Math.min(view().maxZoom ?? 12, z));
function home() { const v = view(), p = norm(v.lat, v.lon); return { x: p.x, y: p.y, zoom: v.zoom }; }
function toScreen(p, c = cam) { const n = 256 * 2 ** c.zoom; return { x: (p.x - c.x) * n + innerWidth / 2, y: (p.y - c.y) * n + innerHeight / 2 }; }

// Gierige Gruppierung in Bildschirm-Pixeln; der angeflogene Eintrag bleibt immer einzeln.
function cluster(points, radius, keep) {
  const solo = points.filter(p => p.k === keep), left = points.filter(p => p.k !== keep), out = solo.map(p => ({ ...p, n: 1, items: [p] }));
  if (!radius) return out.concat(left.map(p => ({ ...p, n: 1, items: [p] })));
  while (left.length) {
    const p = left.shift(), group = [p];
    for (let i = left.length - 1; i >= 0; i--) if (Math.hypot(left[i].x - p.x, left[i].y - p.y) <= radius) group.push(...left.splice(i, 1));
    const x = group.reduce((a, q) => a + q.x, 0) / group.length, y = group.reduce((a, q) => a + q.y, 0) / group.length;
    out.push({ x, y, n: group.length, items: group });
  }
  return out;
}

// Kacheln: je ganzzahliger Zoomstufe eine Ebene, per CSS skaliert. Die vorige Ebene bleibt darunter, bis die neue geladen ist.
const layers = [];
function layerFor(tz) {
  let l = layers.find(x => x.tz === tz);
  if (!l) {
    const el = document.createElement("div"); el.className = "layer"; $("tiles").appendChild(el);
    l = { tz, el, imgs: new Map() }; layers.push(l);
    while (layers.length > 3) { const old = layers.shift(); old.el.remove(); }
  }
  $("tiles").appendChild(l.el); // aktuelle Ebene nach oben
  return l;
}
function paintTiles() {
  const tz = Math.max(view().minZoom ?? 2, Math.min(view().maxZoom ?? 12, Math.round(cam.zoom))), n = 2 ** tz, W = innerWidth, H = innerHeight;
  const cur = layerFor(tz);
  for (const l of layers) {
    const s = 2 ** (cam.zoom - l.tz), cx = cam.x * 256 * 2 ** l.tz, cy = cam.y * 256 * 2 ** l.tz;
    l.el.style.transform = `translate(${W / 2 - cx * s}px,${H / 2 - cy * s}px) scale(${s})`;
  }
  const s = 2 ** (cam.zoom - tz), cx = cam.x * 256 * n, cy = cam.y * 256 * n;
  const x0 = Math.floor((cx - W / 2 / s) / 256), x1 = Math.floor((cx + W / 2 / s) / 256), y0 = Math.floor((cy - H / 2 / s) / 256), y1 = Math.floor((cy + H / 2 / s) / 256);
  if (cur.imgs.size > 400) { cur.el.innerHTML = ""; cur.imgs.clear(); }
  for (let tx = x0; tx <= x1; tx++) for (let ty = Math.max(0, y0); ty <= Math.min(n - 1, y1); ty++) {
    const key = `${tx}/${ty}`; if (cur.imgs.has(key)) continue;
    const img = new Image(); img.alt = ""; img.style.left = `${tx * 256}px`; img.style.top = `${ty * 256}px`;
    img.src = state.tiles.replace("{z}", tz).replace("{x}", ((tx % n) + n) % n).replace("{y}", ty);
    cur.el.appendChild(img); cur.imgs.set(key, img);
  }
}

// Marker: Elemente bleiben bestehen und werden nur verschoben (flüssige Fahrt, Profilbilder laden nicht neu).
const marks = new Map();
function paintMarks() {
  const st = state.style || {}, W = innerWidth, H = innerHeight, focus = flight?.key || null;
  const pts = (state.entries || []).map(e => { const p = toScreen(norm(e.la, e.lo)); return { ...e, x: p.x, y: p.y }; }).filter(p => p.x > -80 && p.y > -80 && p.x < W + 80 && p.y < H + 80);
  const groups = cluster(pts, st.clusterRadius ?? 48, focus), alive = new Set();
  for (const g of groups) {
    const single = g.n === 1, p = g.items[0], key = single ? `p:${p.k}` : `c:${g.items.map(q => q.k).sort().join("|")}`;
    alive.add(key);
    let el = marks.get(key);
    if (!el) {
      el = document.createElement("div");
      const fresh = !first && g.items.some(q => !seen.has(q.k));
      el.className = `m${single ? (p.a ? "" : " ini") : " cl"}${fresh ? " new" : ""}`;
      if (!single) el.textContent = String(g.n);
      else if (p.a) { const img = new Image(); img.alt = ""; img.src = p.a; img.addEventListener("error", () => { el.classList.add("ini"); el.textContent = p.i || "?"; }, { once: true }); el.appendChild(img); }
      else el.textContent = p.i || "?";
      $("marks").appendChild(el); marks.set(key, el);
    }
    el.classList.toggle("focus", single && p.k === focus);
    el.style.left = `${g.x.toFixed(1)}px`; el.style.top = `${g.y.toFixed(1)}px`;
  }
  for (const [k, el] of marks) if (!alive.has(k)) { el.remove(); marks.delete(k); }
  for (const p of pts) seen.add(p.k);
  if (!flight) for (const e of state.entries || []) seen.add(e.k);
  first = false;
}
function paintStats() {
  const st = state.style || {}, box = $("stats");
  if (!st.showStats) { box.className = "hidden"; return; }
  const s = state.stats || { total: 0, countries: [] };
  box.className = st.statsPosition || "top-right";
  box.innerHTML = `${st.statsTitle ? `<div class="h">${esc(st.statsTitle)}</div>` : ""}<div class="r tot"><span>${esc(st.totalLabel || "Gesamt")}</span><span>${s.total}</span></div>`
    + (st.showCountries && s.countries.length ? `<div class="sub">Länder</div>${s.countries.slice(0, 12).map(([cc, n]) => `<div class="r"><span>${esc(cc)}</span><span>${n}</span></div>`).join("")}` : "");
}
// 9.36.1: Laufleiste. Dauer aus Textbreite und Geschwindigkeit (Pixel je Sekunde); nur neu setzen, wenn sich etwas ändert.
let tickerKey = "";
function paintTicker() {
  const t = state?.ticker || {}, box = $("ticker"), on = !!(t.enabled && t.text);
  $("map").classList.toggle("has-ticker", on); box.classList.toggle("hidden", !on);
  if (!on) { tickerKey = ""; return; }
  root.setProperty("--tbg", t.background || "#1f2a1a"); root.setProperty("--tfg", t.color || "#ffffff");
  const key = `${t.text}|${t.speed}`; if (key === tickerKey) return; tickerKey = key;
  box.querySelectorAll(".track span").forEach(sp => { sp.textContent = t.text; });
  const track = box.querySelector(".track"), half = track.scrollWidth / 2 || 1000;
  root.setProperty("--tdur", `${Math.max(5, half / Math.max(30, t.speed || 120)).toFixed(1)}s`);
  track.style.animation = "none"; void track.offsetWidth; track.style.animation = ""; // neu starten
}
function paint() {
  if (!state || state.enabled === false || !state.exists) { $("map").classList.add("hidden"); return; }
  $("map").classList.remove("hidden");
  const st = state.style || {};
  root.setProperty("--border", st.borderColor || "#d32f2f"); root.setProperty("--cluster", st.clusterColor || "#5fae3e");
  root.setProperty("--size", `${st.markerSize || 44}px`); root.setProperty("--dim", String((st.mapDim || 0) / 100));
  if (!cam) cam = home();
  paintTiles(); paintMarks();
}

// ---- Kamerafahrt ----
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function animate(to, ms) {
  return new Promise(done => {
    const from = { ...cam }, t0 = performance.now();
    const d = Math.hypot(to.x - from.x, to.y - from.y) * 256 * 2 ** Math.min(from.zoom, to.zoom);
    const bump = Math.max(0, Math.min(3, Math.log2(d / (innerWidth * 0.6)))); // bei weiten Wegen zwischendurch herauszoomen
    const step = now => {
      const t = Math.min(1, (now - t0) / ms), e = ease(t);
      cam = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, zoom: clampZ(from.zoom + (to.zoom - from.zoom) * e - bump * Math.sin(Math.PI * e)) };
      paint();
      if (t < 1) raf = requestAnimationFrame(step); else done();
    };
    cancelAnimationFrame(raf); raf = requestAnimationFrame(step);
  });
}
const wait = ms => new Promise(r => setTimeout(r, ms));
function insideHome(e) { const p = toScreen(norm(e.la, e.lo), home()); return p.x > 40 && p.y > 40 && p.x < innerWidth - 40 && p.y < innerHeight - 40; }
async function fly(e, kind) {
  const f = state.fly || {}, v = view(), p = norm(e.la, e.lo), id = state.sessionId;
  flight = { key: e.k }; lastFlightAt = Date.now();
  await animate({ x: p.x, y: p.y, zoom: clampZ(kind === "near" ? f.closeZoom || 9 : Math.min(v.farZoom ?? 5, v.zoom)) }, FLY_MS);
  await wait((f.holdSeconds || 6) * 1000);
  if (state.sessionId === id) await animate(home(), FLY_MS);
  flight = null; seen.add(e.k); paint();
  setTimeout(next, Math.max(0, (f.cooldownSeconds || 15) * 1000 - (Date.now() - lastFlightAt)) + 50);
}
function next() {
  if (flight || !queued || !state?.fly?.enabled) return;
  if (Date.now() - lastFlightAt < (state.fly.cooldownSeconds || 15) * 1000) { setTimeout(next, 1000); return; }
  const q = queued; queued = null;
  const e = (state.entries || []).find(x => x.k === q.k); if (e) fly(e, q.kind);
}
function considerNew(list) {
  if (!state.fly?.enabled) return;
  for (const e of list) {
    if (!insideHome(e)) queued = { k: e.k, kind: "far" };                  // Ausland/außerhalb: immer
    else if (++nearCount % (state.fly.everyN || 5) === 0 && queued?.kind !== "far") queued = { k: e.k, kind: "near" };
  }
  next();
}

function update(s) {
  const newSession = state && s.sessionId !== state.sessionId;
  if (newSession) { seen.clear(); known.clear(); first = true; queued = null; nearCount = 0; flight = null; cancelAnimationFrame(raf); cam = null; for (const el of marks.values()) el.remove(); marks.clear(); }
  const fresh = state && !newSession && !test ? (s.entries || []).filter(e => !known.has(e.k)) : [];
  for (const e of s.entries || []) known.add(e.k);
  state = s;
  const hk = JSON.stringify(s.view);
  if (hk !== homeKey) { homeKey = hk; if (!flight) cam = home(); }
  paintStats(); $("attr").textContent = state.attribution || "";
  paint();
  paintTicker(); // nach paint(), damit die Karte sichtbar ist und die Textbreite stimmt
  if (fresh.length) considerNew(fresh);
  if (test && !demoTimer && s.fly?.enabled) startDemo();
}
// Vorschau: abwechselnd ein Punkt im Ausschnitt (Nahansicht) und einer außerhalb (z. B. New York).
function startDemo() {
  let i = 0;
  const run = () => {
    if (!flight && state?.entries?.length) {
      const far = state.entries.filter(e => !insideHome(e)), near = state.entries.filter(e => insideHome(e));
      const useFar = i % 2 === 1 && far.length, list = useFar ? far : near;
      fly(list[Math.floor(i / 2) % list.length], useFar ? "far" : "near"); i++;
    }
  };
  demoTimer = setInterval(run, ((state.fly.holdSeconds || 6) + 2 * FLY_MS / 1000 + 3) * 1000); setTimeout(run, 2000);
}
async function bootstrap() { try { const r = await fetch(`/api/chat-map/public/state${test ? "?test=1" : ""}`, { cache: "no-store" }); update(await r.json()); } catch {} }
function connect() {
  const es = new EventSource(`/api/chat-map/public/stream${test ? "?test=1" : ""}`);
  es.addEventListener("state", ev => { try { update(JSON.parse(ev.data)); $("offline").style.display = "none"; } catch {} });
  es.onopen = () => { $("offline").style.display = "none"; };
  es.onerror = () => { $("offline").style.display = "block"; };
}
addEventListener("resize", () => paint());
bootstrap(); connect();
