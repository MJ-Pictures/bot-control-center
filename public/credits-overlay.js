// 9.32.0 · Abspann (OBS-Browserquelle, ohne Hintergrund). Rollt beim Laden und jedes Mal, wenn die Quelle in OBS sichtbar wird
// (Ereignis obsSourceActiveChanged), mit frisch geladenen Namen von unten nach oben.
// URL-Parameter: ?test=1 (Beispielnamen), ?loop=1 (Endlosschleife erzwingen).
const params = new URLSearchParams(location.search);
const roll = document.getElementById("roll");
const root = document.documentElement.style;
let anim = null, timer = null, runId = 0;

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function render(s) {
  const st = s.style || {};
  root.setProperty("--text", st.textColor || "#ffffff"); root.setProperty("--accent", st.accentColor || "#e8c98a"); root.setProperty("--name", st.nameColor || "#d8d8e0");
  root.setProperty("--fs", String((st.fontScale || 100) / 100)); root.setProperty("--cols", String(st.columns || 2));
  const secs = (s.sections || []).map(x => `<div class="sec"><h2>${esc(x.label)}</h2><div class="names${x.names.length === 1 ? " one" : ""}${Number(st.columns || 2) === 2 ? " two" : ""}">${x.names.map(n => `<div>${esc(n)}</div>`).join("")}</div></div>`).join("");
  roll.innerHTML = `${s.title ? `<div class="title">${esc(s.title)}</div>` : ""}${s.subtitle ? `<div class="subtitle">${esc(s.subtitle)}</div>` : ""}<div class="rule"></div>
    ${secs ? `${s.supportTitle ? `<div class="support">${esc(s.supportTitle)}</div>` : ""}${secs}` : (s.emptyText ? `<div class="empty">${esc(s.emptyText)}</div>` : "")}
    <div class="rule"></div>${s.footer ? `<div class="footer">${esc(s.footer)}</div>` : ""}<div style="height:24px"></div>`;
}
function start(s) {
  const id = ++runId;
  if (anim) { anim.cancel(); anim = null; } clearTimeout(timer);
  if (!s || s.enabled === false || !s.exists) { roll.style.visibility = "hidden"; return; }
  render(s);
  const st = s.style || {}, vh = window.innerHeight, h = roll.offsetHeight, speed = Math.max(10, st.speed || 60);
  const mode = params.get("loop") === "1" ? "loop" : st.endBehavior || "stop";
  // „stop“: am Ende bleibt der Schluss sichtbar (passt alles aufs Bild: mittig stehen bleiben)
  const endY = mode === "stop" ? (h <= vh ? Math.round((vh - h) / 2) : vh - h - 20) : -h;
  const distance = vh - endY;
  roll.style.transform = `translateY(${vh}px)`; roll.style.visibility = "visible";
  timer = setTimeout(() => {
    if (id !== runId) return;
    anim = roll.animate([{ transform: `translateY(${vh}px)` }, { transform: `translateY(${endY}px)` }], { duration: Math.max(1000, distance / speed * 1000), easing: "linear", fill: "forwards" });
    anim.onfinish = () => { if (id === runId && mode === "loop") timer = setTimeout(() => load(), 1500); };
  }, Math.max(0, (st.startDelaySeconds ?? 1) * 1000));
}
async function load() {
  try { const r = await fetch(`/api/credits/public/state${params.get("test") === "1" ? "?test=1" : ""}`, { cache: "no-store" }); start(await r.json()); }
  catch { timer = setTimeout(load, 5000); }
}
// OBS: beim Einblenden neu starten, beim Ausblenden anhalten.
window.addEventListener("obsSourceActiveChanged", ev => { if (ev?.detail?.active) load(); else { runId++; if (anim) anim.cancel(); clearTimeout(timer); roll.style.visibility = "hidden"; } });
load();
