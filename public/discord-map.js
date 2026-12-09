// 9.36.0 · Mitglieder-Karte (Discord). Aufruf nur mit persönlichem Link: /discord-map/view?t=…
// Eigene Kartendarstellung (Web-Mercator, Kacheln vom eigenen Server), verschieben per Ziehen, Zoomen per Mausrad,
// Knöpfen oder Doppelklick. Nahe Profilbilder werden zusammengefasst (Klick zoomt hinein); Namen beim Darüberfahren,
// ab näherem Zoom auch darunter. Banner oben: Hinweis auf die Freiwilligkeit (Text im Control Center einstellbar).
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const token = new URLSearchParams(location.search).get("t") || "";
const MIN_Z = 5, MAX_Z = 12, LABEL_Z = 9, SPREAD_Z = 10, TILES = "/discord-map/tiles/{z}/{x}/{y}.png";
let data = null, cam = null;

function norm(lat, lon) { const s = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180); return { x: (lon + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) }; }
const W = () => $("map").clientWidth, H = () => $("map").clientHeight;
const clampZ = z => Math.max(MIN_Z, Math.min(MAX_Z, z));
const scr = (p, c = cam) => { const n = 256 * 2 ** c.zoom; return { x: (p.x - c.x) * n + W() / 2, y: (p.y - c.y) * n + H() / 2 }; };
// Gesamtansicht Deutschland, passend zur Fenstergröße.
function homeView() {
  const a = norm(55.1, 5.8), b = norm(47.2, 15.1);
  const z = clampZ(Math.min(Math.log2(W() / ((b.x - a.x) * 256)), Math.log2(H() / ((b.y - a.y) * 256))) - 0.05);
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, zoom: z };
}

// Kacheln: eine Ebene je Zoomstufe, per CSS skaliert; die vorige bleibt darunter, bis die neue geladen ist.
const layers = [];
function layerFor(tz) {
  let l = layers.find(x => x.tz === tz);
  if (!l) { const el = document.createElement("div"); el.className = "layer"; l = { tz, el, imgs: new Map() }; layers.push(l); while (layers.length > 3) layers.shift().el.remove(); }
  $("tiles").appendChild(l.el); return l;
}
function paintTiles() {
  const tz = Math.round(clampZ(cam.zoom)), n = 2 ** tz, cur = layerFor(tz);
  for (const l of layers) { const s = 2 ** (cam.zoom - l.tz), cx = cam.x * 256 * 2 ** l.tz, cy = cam.y * 256 * 2 ** l.tz; l.el.style.transform = `translate(${W() / 2 - cx * s}px,${H() / 2 - cy * s}px) scale(${s})`; }
  const s = 2 ** (cam.zoom - tz), cx = cam.x * 256 * n, cy = cam.y * 256 * n;
  if (cur.imgs.size > 500) { cur.el.innerHTML = ""; cur.imgs.clear(); }
  for (let tx = Math.floor((cx - W() / 2 / s) / 256); tx <= Math.floor((cx + W() / 2 / s) / 256); tx++)
    for (let ty = Math.max(0, Math.floor((cy - H() / 2 / s) / 256)); ty <= Math.min(n - 1, Math.floor((cy + H() / 2 / s) / 256)); ty++) {
      const key = `${tx}/${ty}`; if (cur.imgs.has(key)) continue;
      const img = new Image(); img.alt = ""; img.draggable = false; img.style.left = `${tx * 256}px`; img.style.top = `${ty * 256}px`;
      img.src = TILES.replace("{z}", tz).replace("{x}", ((tx % n) + n) % n).replace("{y}", ty);
      cur.el.appendChild(img); cur.imgs.set(key, img);
    }
}

function cluster(points, radius) {
  const left = [...points], out = [];
  while (left.length) {
    const p = left.shift(), group = [p];
    for (let i = left.length - 1; i >= 0; i--) if (Math.hypot(left[i].x - p.x, left[i].y - p.y) <= radius) group.push(...left.splice(i, 1));
    out.push({ x: group.reduce((a, q) => a + q.x, 0) / group.length, y: group.reduce((a, q) => a + q.y, 0) / group.length, items: group });
  }
  return out;
}
// Marker bleiben als Elemente bestehen und werden nur verschoben.
const marks = new Map();
function paintMarks() {
  let pts = data.entries.map(e => ({ ...e, ...scr(norm(e.la, e.lo)) })).filter(p => p.x > -60 && p.y > -60 && p.x < W() + 60 && p.y < H() + 60);
  // Ab Nahansicht: Mitglieder desselben Ortes (gleicher Punkt) im Kreis um den Ort auffächern statt übereinander.
  const spread = cam.zoom >= SPREAD_Z;
  if (spread) {
    const same = new Map(); for (const p of pts) { const k = `${p.la},${p.lo}`; (same.get(k) || same.set(k, []).get(k)).push(p); }
    const size = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--size")) || 40;
    for (const list of same.values()) if (list.length > 1) {
      const r = size * 0.9 * Math.max(1, list.length / 6);
      list.forEach((p, i) => { const a = 2 * Math.PI * i / list.length - Math.PI / 2; p.x += r * Math.cos(a); p.y += r * Math.sin(a); });
    }
  }
  const groups = cluster(pts, spread ? 0 : 42), alive = new Set(), labels = cam.zoom >= LABEL_Z;
  for (const g of groups) {
    const one = g.items.length === 1, p = g.items[0];
    const key = one ? `p:${p.k}` : `c:${g.items.map(q => q.k).sort().join("|")}`;
    alive.add(key);
    let el = marks.get(key);
    if (!el) {
      el = document.createElement("div");
      if (one) {
        el.className = `m${p.a ? "" : " ini"}${p.k === data.self ? " me" : ""}`;
        if (p.a) { const img = new Image(); img.alt = ""; img.draggable = false; img.src = p.a; img.addEventListener("error", () => { img.remove(); el.classList.add("ini"); el.prepend(document.createTextNode((p.n || "?")[0].toUpperCase())); }, { once: true }); el.appendChild(img); }
        else el.textContent = (p.n || "?")[0].toUpperCase();
        const lbl = document.createElement("div"); lbl.className = "lbl"; lbl.textContent = p.n; el.appendChild(lbl);
        el.dataset.tip = `<b>${esc(p.n)}</b>${p.k === data.self ? " (du)" : ""}<br>${esc(p.p)}`;
      } else {
        el.className = "m cl"; el.textContent = String(g.items.length);
        const names = g.items.map(q => q.n), placesIn = [...new Set(g.items.map(q => q.p))];
        el.dataset.tip = `<b>${g.items.length} Mitglieder</b> · ${esc(placesIn.slice(0, 3).join(", "))}${placesIn.length > 3 ? " …" : ""}<br>${esc(names.slice(0, 8).join(", "))}${names.length > 8 ? " …" : ""}<br><small>Klicken zum Hineinzoomen</small>`;
        el.dataset.cluster = "1";
      }
      $("marks").appendChild(el); marks.set(key, el);
    }
    el.style.left = `${g.x.toFixed(1)}px`; el.style.top = `${g.y.toFixed(1)}px`;
    el._group = g;
    const lbl = el.querySelector(".lbl"); if (lbl) lbl.style.display = labels ? "" : "none";
  }
  for (const [k, el] of marks) if (!alive.has(k)) { el.remove(); marks.delete(k); }
}
let raf = 0;
function paint() { if (!data || !cam) return; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { paintTiles(); paintMarks(); }); }

// Bewegen und Zoomen
function zoomAt(z, sx = W() / 2, sy = H() / 2) {
  const nz = clampZ(z), n0 = 256 * 2 ** cam.zoom, n1 = 256 * 2 ** nz;
  const wx = cam.x + (sx - W() / 2) / n0, wy = cam.y + (sy - H() / 2) / n0;
  cam = { x: wx - (sx - W() / 2) / n1, y: wy - (sy - H() / 2) / n1, zoom: nz }; paint();
}
function flyTo(target, ms = 700) {
  const from = { ...cam }, t0 = performance.now();
  const step = now => { const t = Math.min(1, (now - t0) / ms), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    cam = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, zoom: from.zoom + (target.zoom - from.zoom) * e };
    paintTiles(); paintMarks(); if (t < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
const map = $("map"); let drag = null; const pointers = new Map();
// Zeiger erst beim tatsächlichen Ziehen festhalten, damit ein Klick auf ein Profilbild oder einen Sammelkreis ankommt.
map.addEventListener("pointerdown", ev => { pointers.set(ev.pointerId, ev); if (pointers.size === 1) { drag = { x: ev.clientX, y: ev.clientY, cam: { ...cam }, moved: false, id: ev.pointerId }; map.classList.add("drag"); } });
map.addEventListener("pointermove", ev => {
  if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, ev);
  if (pointers.size === 2) { // Zwei Finger: Abstand ändert den Zoom
    const [a, b] = [...pointers.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (drag?.pinch) zoomAt(drag.pinch.z + Math.log2(d / drag.pinch.d), (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2 - map.offsetTop);
    else drag = { ...(drag || {}), moved: true, pinch: { d, z: cam.zoom } };
    return;
  }
  if (!drag || drag.pinch) return;
  const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
  if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 3) { drag.moved = true; try { map.setPointerCapture(drag.id); } catch {} }
  if (!drag.moved) return;
  const n = 256 * 2 ** cam.zoom; cam = { ...cam, x: drag.cam.x - dx / n, y: Math.max(0, Math.min(1, drag.cam.y - dy / n)) }; paint();
});
const endDrag = ev => { pointers.delete(ev.pointerId); if (!pointers.size) { setTimeout(() => { drag = null; }, 0); map.classList.remove("drag"); } };
map.addEventListener("pointerup", endDrag); map.addEventListener("pointercancel", endDrag);
map.addEventListener("wheel", ev => { ev.preventDefault(); zoomAt(cam.zoom - Math.sign(ev.deltaY) * 0.5, ev.offsetX, ev.offsetY); }, { passive: false });
map.addEventListener("dblclick", ev => zoomAt(cam.zoom + 1, ev.offsetX, ev.offsetY));
$("marks").addEventListener("click", ev => {
  if (drag?.moved) return;
  const el = ev.target.closest(".m"); if (!el?._group) return;
  $("tip").style.display = "none";
  const g = el._group;
  if (g.items.length > 1) { // auf die Gruppe zoomen, bis sie sich auflöst
    const ps = g.items.map(q => norm(q.la, q.lo)), xs = ps.map(p => p.x), ys = ps.map(p => p.y);
    const spanX = Math.max(...xs) - Math.min(...xs), spanY = Math.max(...ys) - Math.min(...ys);
    const z = spanX || spanY ? Math.min(Math.log2(W() * 0.6 / (spanX * 256 || 1e-9)), Math.log2(H() * 0.6 / (spanY * 256 || 1e-9))) : SPREAD_Z + 1; // ein Ort: so nah, dass aufgefächert wird
    flyTo({ x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2, zoom: clampZ(Math.max(cam.zoom + 1, z)) });
  }
});
$("marks").addEventListener("pointermove", ev => { const el = ev.target.closest(".m"), tip = $("tip"); if (!el) { tip.style.display = "none"; return; } tip.innerHTML = el.dataset.tip || ""; tip.style.display = "block"; tip.style.left = `${Math.min(ev.clientX + 14, innerWidth - 270)}px`; tip.style.top = `${ev.clientY + 14}px`; });
$("marks").addEventListener("pointerleave", () => { $("tip").style.display = "none"; });
$("zin").onclick = () => zoomAt(Math.round(cam.zoom) + 1); $("zout").onclick = () => zoomAt(Math.round(cam.zoom) - 1); $("zhome").onclick = () => flyTo(homeView());
$("toggle").onclick = () => { $("panel").classList.toggle("closed"); $("toggle").textContent = $("panel").classList.contains("closed") ? "▸" : "▾"; };
addEventListener("resize", paint);
if (innerWidth <= 640) { $("panel").classList.add("closed"); $("toggle").textContent = "▸"; } // Handy: Liste zunächst eingeklappt

function renderPanel() {
  const until = new Date(data.expiresAt).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  $("sub").textContent = `${data.stats.total} ${data.stats.total === 1 ? "Mitglied" : "Mitglieder"} an ${data.stats.places} ${data.stats.places === 1 ? "Ort" : "Orten"} · Link gültig bis ${until} Uhr`;
  const byPlace = new Map();
  for (const e of data.entries) { const l = byPlace.get(e.p) || []; l.push(e); byPlace.set(e.p, l); }
  const rows = [...byPlace.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "de"));
  $("list").innerHTML = rows.length ? rows.map(([place, l], i) => `<div class="pl" data-i="${i}"><b><span>${esc(place)}</span><span>${l.length}</span></b><small>${esc(l.map(e => e.n).sort((a, b) => a.localeCompare(b, "de")).join(", "))}</small></div>`).join("")
    : '<div class="pl"><small>Noch niemand eingetragen. Wer möchte, trägt sich in Discord mit /karte ein.</small></div>';
  $("list").querySelectorAll(".pl[data-i]").forEach(el => el.addEventListener("click", () => { const e = rows[Number(el.dataset.i)][1][0], p = norm(e.la, e.lo); flyTo({ x: p.x, y: p.y, zoom: Math.max(cam.zoom, 10) }); }));
}
function renderBanner() {
  const b = $("banner"), t = String(data.banner?.text || "").trim();
  if (!t) { b.style.display = "none"; map.style.top = "0"; return; }
  b.className = data.banner.scroll ? "scroll" : "static";
  b.querySelector("span").textContent = t;
  b.style.setProperty("--dur", `${Math.max(14, Math.round(t.length / 6))}s`);
}
function fail(text) { const m = $("msg"); m.textContent = text; m.style.display = "flex"; $("panel").style.display = "none"; $("zoom").style.display = "none"; }
async function load() {
  if (!token) return fail("Diese Karte ist nur über einen persönlichen Link erreichbar. Bitte in Discord mit /karte einen Link anfordern.");
  try {
    const r = await fetch(`/api/discord-map/public/state?t=${encodeURIComponent(token)}`, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) return fail(j.error || "Die Karte ist gerade nicht erreichbar.");
    data = j;
  } catch { return fail("Die Karte ist gerade nicht erreichbar."); }
  renderBanner(); renderPanel();
  $("attr").textContent = `© OpenStreetMap-Mitwirkende · ${data.attribution || "PLZ: GeoNames"}`;
  if (!cam) cam = homeView();
  paint();
  const ms = Date.parse(data.expiresAt) - Date.now();
  if (ms > 0 && ms < 2 ** 31) setTimeout(() => fail("Der Link ist abgelaufen. Bitte in Discord mit /karte einen neuen anfordern."), ms);
}
load();
setInterval(() => { if (data && !document.hidden) load(); }, 120000);
