// 9.33.0 · Programm-Overlay (OBS-Browserquelle, transparent). /timetable/overlay?w=<Anzeige-ID>
// Der Server liefert Programmpunkte mit Startzeiten (Verspätung schon eingerechnet); was gerade läuft und was als
// Nächstes kommt, rechnet die Seite jede Sekunde selbst nach der Uhrzeit aus (Server-Zeitversatz berücksichtigt).
const params = new URLSearchParams(location.search);
const wid = (params.get("w") || "").slice(0, 24);
const root = document.documentElement.style;
const $ = id => document.getElementById(id);
let state = null, offset = 0;
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const hm = iso => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const rgba = (hex, a) => { const m = /^#([0-9a-f]{6})$/i.exec(hex || ""); const n = m ? parseInt(m[1], 16) : 0; return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
function nowNext(items, nowMs, manual) {
  if (!items.length) return { current: -1, next: -1 };
  if (Number.isInteger(manual) && manual >= 0 && manual < items.length) return { current: manual, next: manual + 1 < items.length ? manual + 1 : -1 };
  let current = -1;
  items.forEach((x, i) => { if (Date.parse(x.start) <= nowMs) current = i; });
  if (current >= 0 && items[current].end && Date.parse(items[current].end) <= nowMs) current = -1;
  return { current, next: items.findIndex(x => Date.parse(x.start) > nowMs) };
}
function countdown(ms) {
  const m = Math.ceil(ms / 60000);
  if (m <= 0) return "gleich";
  if (m < 60) return `in ${m} Min.`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `in ${h} Std. ${r} Min.` : `in ${h} Std.`;
}
function paint() {
  const board = $("board"), corner = $("corner");
  if (!state || state.enabled === false || !state.exists || !state.widget) { board.classList.add("hidden"); corner.classList.add("hidden"); return; }
  const w = state.widget, st = w.style || {}, items = state.items || [], nowMs = Date.now() + offset;
  root.setProperty("--text", st.textColor || "#fff"); root.setProperty("--accent", st.accentColor || "#fab70a"); root.setProperty("--muted", st.mutedColor || "#c8c8d0");
  root.setProperty("--box", rgba(st.boxColor || "#000000", (st.boxOpacity ?? 55) / 100)); root.setProperty("--fs", String((st.fontScale || 100) / 100));
  const nn = nowNext(items, nowMs, state.manualIndex);
  if (w.kind === "board") {
    corner.classList.add("hidden"); board.classList.remove("hidden");
    const s = w.show || {};
    let list = items.map((x, i) => ({ ...x, i }));
    if (!s.past) { const from = nn.current >= 0 ? nn.current : nn.next >= 0 ? nn.next : items.length; list = list.filter(x => x.i >= from); }
    list = list.slice(0, w.maxItems || 8);
    const rows = list.map(x => {
      const isNow = x.i === nn.current, isNext = x.i === nn.next, past = nn.current >= 0 ? x.i < nn.current : (nn.next >= 0 ? x.i < nn.next : true);
      const tag = s.markers ? (isNow ? `<span class="tag">${esc(w.labelNow || "JETZT")}</span>` : isNext ? `<span class="tag next">${esc(w.labelNext || "UP NEXT")}</span>` : "<span></span>") : "<span></span>";
      return `<div class="row${isNow ? " now" : ""}${past && !isNow ? " past" : ""}">${s.times ? `<div class="t">${hm(x.start)}</div>` : "<div></div>"}<div><div class="ti">${esc(x.title)}</div>${s.subtitle && x.subtitle ? `<div class="su">${esc(x.subtitle)}</div>` : ""}</div>${tag}</div>`;
    }).join("");
    if (!rows && w.hideWhenEmpty && !w.emptyText) { board.classList.add("hidden"); return; }
    board.innerHTML = `<div class="panel shadow">${s.eventTitle && state.eventTitle ? `<div class="ev">${esc(state.eventTitle)}</div>` : ""}${w.title ? `<h1>${esc(w.title)}</h1>` : ""}${rows || `<div class="empty">${esc(w.emptyText || "")}</div>`}</div>`;
    return;
  }
  // Ecke
  board.classList.add("hidden");
  const s = w.show || {}, blocks = [];
  const block = (label, x, withCd) => `<div class="blk"><div class="lab">${esc(label)}${withCd && s.countdown ? `<span class="cd">${countdown(Date.parse(x.start) - nowMs)}</span>` : ""}</div><div class="ti">${s.time ? `<span class="tm">${hm(x.start)}</span>` : ""}${esc(x.title)}</div>${s.subtitle && x.subtitle ? `<div class="su">${esc(x.subtitle)}</div>` : ""}</div>`;
  if (s.now && nn.current >= 0) blocks.push(block(w.labelNow || "JETZT", items[nn.current], false));
  if (s.next && nn.next >= 0) blocks.push(block(w.labelNext || "UP NEXT", items[nn.next], true));
  if (!blocks.length) {
    if (w.hideWhenEmpty || !w.emptyText) { corner.classList.add("hidden"); return; }
    blocks.push(`<div class="blk"><div class="ti">${esc(w.emptyText)}</div></div>`);
  }
  corner.className = `shadow ${w.position || "top-right"}`;
  corner.innerHTML = blocks.join("");
}
function update(s) { state = s; offset = new Date(s.serverNow || Date.now()).getTime() - Date.now(); paint(); }
async function bootstrap() { try { const r = await fetch(`/api/timetable/public/state?w=${encodeURIComponent(wid)}`, { cache: "no-store" }); update(await r.json()); } catch {} }
function connect() {
  const es = new EventSource(`/api/timetable/public/stream?w=${encodeURIComponent(wid)}`);
  es.addEventListener("state", ev => { try { update(JSON.parse(ev.data)); $("offline").style.display = "none"; } catch {} });
  es.onopen = () => { $("offline").style.display = "none"; };
  es.onerror = () => { $("offline").style.display = "block"; };
}
bootstrap(); connect(); setInterval(paint, 1000);
