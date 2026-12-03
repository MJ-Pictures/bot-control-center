// 9.31.0 · Bingo-Overlay (OBS-Browserquelle). Zustand kommt per SSE von /api/bingo/public/stream.
let state = null, lastEventId = null, byTimer = null, offset = 0;
const $ = id => document.getElementById(id);
const root = document.documentElement.style;
// Ältere Browser-Engines (OBS, Moblin) kennen color-mix() nicht, daher wird die Deckkraft hier eingerechnet.
const rgba = (hex, a) => { const m = /^#([0-9a-f]{6})$/i.exec(hex || ""); const n = m ? parseInt(m[1], 16) : 0; return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };

function paint(s, animate) {
  const wrap = $("wrap");
  if (!s || s.enabled === false || !s.exists) { wrap.classList.add("hidden"); return; }
  const o = s.overlay || {};
  const idle = s.status !== "running" && s.status !== "ended";
  wrap.classList.toggle("hidden", idle && o.hideWhenIdle !== false);
  root.setProperty("--cell", o.cellColor || "#1c1c1f"); root.setProperty("--mark", o.markColor || "#62d38f");
  root.setProperty("--text", o.textColor || "#ffffff"); root.setProperty("--mtext", o.markTextColor || "#0f2a1a");
  const op = (o.cellOpacity ?? 92) / 100; root.setProperty("--cellbg", rgba(o.cellColor || "#1c1c1f", op)); root.setProperty("--markbg", rgba(o.markColor || "#62d38f", op)); root.setProperty("--scale", String((o.scale ?? 100) / 100));
  root.setProperty("--size", String(s.size || 4));
  const t = $("title"); t.textContent = s.title || ""; t.hidden = o.showTitle === false || !s.title;
  const inLine = new Set((s.lines || []).flatMap(l => l.cells));
  const grid = $("grid");
  if (grid.children.length !== s.cells.length) { grid.innerHTML = ""; for (let i = 0; i < s.cells.length; i++) { const d = document.createElement("div"); d.className = "cell"; d.innerHTML = '<span class="co"></span><span class="pd"></span><span class="tx"></span>'; grid.appendChild(d); } }
  s.cells.forEach((c, i) => {
    const d = grid.children[i];
    d.classList.toggle("on", !!c.marked); d.classList.toggle("line", inLine.has(i));
    // 9.31.1: offene Stimmen (2/3) und Vorschläge (?) bis zum Ablauf anzeigen
    const p = c.pending && !c.marked && new Date(c.pending.until).getTime() > Date.now() + offset ? c.pending : null;
    d.classList.toggle("vote", p?.kind === "vote"); d.classList.toggle("sugg", p?.kind === "suggest");
    d.querySelector(".pd").textContent = p ? (p.kind === "vote" ? `${p.count}/${p.needed}` : "?") : "";
    d.querySelector(".co").textContent = o.showCoords === false ? "" : c.coord;
    d.querySelector(".tx").textContent = (c.joker && !c.text ? "Joker" : c.text).replace(/\//g, "/\u200b"); // Umbruch nach „/“ statt mitten im Wort
  });
  const ev = s.lastEvent;
  if (animate && ev && ev.id !== lastEventId) {
    if (Number.isInteger(ev.cell) && grid.children[ev.cell] && ev.type !== "unmark") { const d = grid.children[ev.cell]; d.classList.remove("pop"); void d.offsetWidth; d.classList.add("pop"); }
    if (ev.type === "bingo" || ev.type === "blackout") {
      const lines = (s.lines || []).filter(l => (ev.lines || []).includes(l.key));
      for (const l of lines) for (const i of l.cells) { const d = grid.children[i]; if (d) { d.classList.remove("flash"); void d.offsetWidth; d.classList.add("flash"); } }
      const b = $("banner"); b.textContent = ev.type === "blackout" ? "VOLLES BOARD!" : "BINGO!"; b.classList.remove("show"); void b.offsetWidth; b.classList.add("show");
    }
    if (ev.by && (ev.type === "mark" || ev.type === "bingo" || ev.type === "blackout")) {
      $("by").textContent = `${ev.coord} · ${ev.by}`; clearTimeout(byTimer); byTimer = setTimeout(() => { $("by").textContent = ""; }, 4000);
    }
  }
  if (ev) lastEventId = ev.id;
}
function update(s, animate = true) { state = s; offset = new Date(s.serverNow || Date.now()).getTime() - Date.now(); paint(s, animate); }
async function bootstrap() { try { const r = await fetch("/api/bingo/public/state", { cache: "no-store" }); update(await r.json(), false); } catch {} }
function connect() {
  const es = new EventSource("/api/bingo/public/stream");
  let first = true;
  es.addEventListener("state", ev => { try { update(JSON.parse(ev.data), !first); first = false; $("offline").style.display = "none"; } catch {} });
  es.onopen = () => { $("offline").style.display = "none"; };
  es.onerror = () => { $("offline").style.display = "block"; first = true; };
}
bootstrap(); connect();
setInterval(() => { if (state) paint(state, false); }, 1000); // abgelaufene Stimmen/Vorschläge ausblenden
