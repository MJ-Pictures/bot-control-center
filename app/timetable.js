"use strict";
// 9.33.0 · Programm (Timetable) für Events: Programmpunkte mit Startzeit (Europe/Berlin), optional Ende und Untertitel/Gast.
// Was läuft und was als Nächstes kommt, ergibt sich automatisch aus der Uhrzeit; per Knopf lässt es sich vor- oder
// zurückschalten (manuelle Steuerung), eine Verspätung verschiebt alle noch kommenden Punkte.
// 9.34.0: Live-Anpassung im laufenden Event (tauschen, ab hier verschieben, verlängern/kürzen, jetzt starten) mit Konfliktschutz.
// Anzeigen („Quellen“): beliebig viele, je Quelle eigene Einstellungen – „board“ (Timetable für den Pausenscreen) oder
// „corner“ (kleine Ecke in den Szenen: Als Nächstes / Jetzt / Countdown / Untertitel). OBS: /timetable/overlay?w=<id>.
const fs = require("fs");
const crypto = require("crypto");
const { createSseLimiter, rejectTooMany } = require("../shared/sse-limits");

const KINDS = Object.freeze(["board", "corner"]);
const POSITIONS = Object.freeze(["top-left", "top-right", "bottom-left", "bottom-right"]);
const DEFAULT_STYLE = Object.freeze({ textColor: "#ffffff", accentColor: "#fab70a", mutedColor: "#c8c8d0", boxColor: "#000000", boxOpacity: 55, fontScale: 100 });

function berlinLocalToUtc(local) {
  const m = String(local || "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const p = m.slice(1).map(Number), naive = Date.UTC(p[0], p[1] - 1, p[2], p[3], p[4], p[5] || 0);
  const offsetAt = (ms) => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", timeZoneName: "shortOffset", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
    const z = parts.find(x => x.type === "timeZoneName")?.value || "GMT";
    const zm = z.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/); if (!zm) return 0;
    return (zm[1] === "-" ? -1 : 1) * (Number(zm[2]) * 60 + Number(zm[3] || 0)) * 60000;
  };
  let utc = naive - offsetAt(naive); utc = naive - offsetAt(utc);
  return new Date(utc).toISOString();
}

// 9.34.0: UTC-Zeitpunkt → Berliner Ortszeit „YYYY-MM-DDTHH:MM“ (minutengenau) und Verschieben einer Ortszeit um Minuten.
function utcToBerlinLocal(ms) {
  const d = new Date(Math.floor(Number(ms) / 60000) * 60000);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d).replace(" ", "T");
}
function shiftLocal(local, minutes) {
  const utc = berlinLocalToUtc(local);
  return utc ? utcToBerlinLocal(Date.parse(utc) + Math.round(Number(minutes) || 0) * 60000) : null;
}

// Reine Berechnung (auch im Overlay nachgebaut): items sortiert, jeweils {startMs,endMs|null}.
function computeNowNext(items, nowMs, manualIndex = null) {
  if (!items.length) return { current: -1, next: -1 };
  if (Number.isInteger(manualIndex) && manualIndex >= 0 && manualIndex < items.length) return { current: manualIndex, next: manualIndex + 1 < items.length ? manualIndex + 1 : -1 };
  let current = -1;
  for (let i = 0; i < items.length; i++) if (items[i].startMs <= nowMs) current = i;
  if (current >= 0) {
    const it = items[current];
    if (it.endMs && it.endMs <= nowMs) current = -1; // Lücke zwischen Ende und nächstem Punkt: nichts läuft
  }
  const next = items.findIndex(x => x.startMs > nowMs);
  return { current, next };
}

function createTimetable({ file, storage = null, storageKey = "timetable", audit = () => {}, publicBaseUrl = "" }) {
  const clients = new Set();
  const sseLimiter = createSseLimiter({ max: 30, perIp: 8 });
  let tx = Promise.resolve();
  const nowIso = () => new Date().toISOString();
  const newId = (p) => `${p}_${crypto.randomBytes(5).toString("hex")}`;
  const clampInt = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : def; };
  const color = (v, def) => (/^#[0-9a-f]{6}$/i.test(String(v || "")) ? String(v).toLowerCase() : def);
  const text = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  const localRe = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

  function normalizeItem(x) {
    if (!x || typeof x !== "object") return null;
    const start = String(x.start || "").slice(0, 16), end = String(x.end || "").slice(0, 16);
    if (!localRe.test(start) || !text(x.title, 80)) return null;
    return { id: typeof x.id === "string" && x.id ? x.id.slice(0, 20) : newId("ti"), start, end: localRe.test(end) && end > start ? end : "", title: text(x.title, 80), subtitle: text(x.subtitle, 100), hidden: x.hidden === true };
  }
  function normalizeWidget(w) {
    w = w && typeof w === "object" ? w : {};
    const kind = KINDS.includes(w.kind) ? w.kind : "corner", st = { ...DEFAULT_STYLE, ...(w.style || {}) };
    const show = w.show && typeof w.show === "object" ? w.show : {};
    return {
      id: typeof w.id === "string" && /^[a-z0-9_]{3,24}$/i.test(w.id) ? w.id : newId("tw"), name: text(w.name, 40) || (kind === "board" ? "Timetable" : "Ecke"), kind,
      position: POSITIONS.includes(w.position) ? w.position : "top-right",
      title: text(w.title ?? (kind === "board" ? "PROGRAMM" : ""), 60),
      labelNext: text(w.labelNext ?? "UP NEXT", 30) , labelNow: text(w.labelNow ?? "JETZT", 30),
      show: kind === "corner"
        ? { next: show.next !== false, now: show.now === true, countdown: show.countdown !== false, time: show.time !== false, subtitle: show.subtitle === true }
        : { times: show.times !== false, subtitle: show.subtitle !== false, past: show.past === true, markers: show.markers !== false, eventTitle: show.eventTitle !== false },
      maxItems: clampInt(w.maxItems, 1, 30, 8), hideWhenEmpty: w.hideWhenEmpty !== false, emptyText: text(w.emptyText, 60),
      style: { textColor: color(st.textColor, DEFAULT_STYLE.textColor), accentColor: color(st.accentColor, DEFAULT_STYLE.accentColor), mutedColor: color(st.mutedColor, DEFAULT_STYLE.mutedColor),
        boxColor: color(st.boxColor, DEFAULT_STYLE.boxColor), boxOpacity: clampInt(st.boxOpacity, 0, 100, 55), fontScale: clampInt(st.fontScale, 40, 300, 100) }
    };
  }
  const defaultWidgets = () => [normalizeWidget({ id: "board", kind: "board", name: "Pausenscreen" }), normalizeWidget({ id: "next", kind: "corner", name: "Ecke oben rechts", position: "top-right" })];
  const defaults = () => ({ schema: 1, eventTitle: "", items: [], delayMinutes: 0, delayFrom: null, manualIndex: null, widgets: defaultWidgets(), programRev: 0, programBy: "", programAt: null, updatedAt: nowIso() });
  function normalize(s) {
    s = s && typeof s === "object" ? s : {};
    const items = (Array.isArray(s.items) ? s.items : []).map(normalizeItem).filter(Boolean).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 200);
    const widgets = (Array.isArray(s.widgets) && s.widgets.length ? s.widgets : defaultWidgets()).map(normalizeWidget).slice(0, 20);
    const ids = new Set(); for (const w of widgets) { while (ids.has(w.id)) w.id = newId("tw"); ids.add(w.id); }
    const mi = Number.isInteger(s.manualIndex) && s.manualIndex >= 0 && s.manualIndex < items.length ? s.manualIndex : null;
    return { schema: 1, eventTitle: text(s.eventTitle, 80), items, delayMinutes: clampInt(s.delayMinutes, -240, 600, 0), delayFrom: s.delayFrom && !Number.isNaN(Date.parse(s.delayFrom)) ? s.delayFrom : null, manualIndex: mi, widgets,
      programRev: clampInt(s.programRev, 0, Number.MAX_SAFE_INTEGER, 0), programBy: text(s.programBy, 60), programAt: s.programAt && !Number.isNaN(Date.parse(s.programAt)) ? s.programAt : null, updatedAt: s.updatedAt || nowIso() };
  }
  const read = () => {
    try {
      if (storage?.enabled) return normalize(storage.getDocument(storageKey, defaults()));
      if (file && fs.existsSync(file)) return normalize(JSON.parse(fs.readFileSync(file, "utf8")));
    } catch (e) { if (storage?.enabled) throw e; }
    return defaults();
  };
  const write = (s) => { s.updatedAt = nowIso(); if (storage?.enabled) storage.putDocument(storageKey, s); else if (file) { const tmp = `${file}.tmp-${process.pid}-${Date.now()}`; fs.writeFileSync(tmp, JSON.stringify(s, null, 2)); fs.renameSync(tmp, file); } return s; };

  // Verspätung: verschoben werden alle Punkte, die beim Setzen der Verspätung (delayFrom) noch nicht begonnen hatten.
  function timeline(s) {
    const shift = s.delayMinutes * 60000, from = Date.parse(s.delayFrom || 0) || 0;
    return s.items.filter(x => !x.hidden).map(x => {
      const startMs = Date.parse(berlinLocalToUtc(x.start)), endMs = x.end ? Date.parse(berlinLocalToUtc(x.end)) : null;
      const d = shift && startMs >= from ? shift : 0;
      return { id: x.id, title: x.title, subtitle: x.subtitle, startMs: startMs + d, endMs: endMs ? endMs + d : null };
    });
  }
  function publicStateFrom(s, widgetId = null) {
    const nowMs = Date.now(), tl = timeline(s);
    const vis = s.items.filter(x => !x.hidden), mi = s.manualIndex != null ? vis.findIndex(x => x.id === s.items[s.manualIndex]?.id) : null;
    const w = widgetId ? s.widgets.find(x => x.id === widgetId) : null;
    return { exists: true, eventTitle: s.eventTitle, delayMinutes: s.delayMinutes, manualIndex: mi != null && mi >= 0 ? mi : null,
      items: tl.map(x => ({ id: x.id, title: x.title, subtitle: x.subtitle, start: new Date(x.startMs).toISOString(), end: x.endMs ? new Date(x.endMs).toISOString() : null })),
      widget: w || null, widgetMissing: !!widgetId && !w, serverNow: new Date(nowMs).toISOString() };
  }
  function broadcast(s = null) {
    if (!clients.size) return; s = s || read();
    for (const c of [...clients]) { try { c.res.write(`event: state\ndata: ${JSON.stringify(publicStateFrom(s, c.widgetId))}\n\n`); } catch { clients.delete(c); } }
  }
  function transact(fn) { const job = tx.then(async () => { const s = read(); const out = await fn(s); write(s); setImmediate(() => broadcast(s)); return out; }); tx = job.catch(() => {}); return job; }

  function adminStateFrom(s) {
    const base = typeof publicBaseUrl === "function" ? publicBaseUrl() : publicBaseUrl, nowMs = Date.now(), tl = timeline(s);
    const vis = s.items.filter(x => !x.hidden), mi = s.manualIndex != null ? vis.findIndex(x => x.id === s.items[s.manualIndex]?.id) : null;
    const nn = computeNowNext(tl, nowMs, mi != null && mi >= 0 ? mi : null);
    return { ...s, now: nn.current >= 0 ? tl[nn.current].id : null, next: nn.next >= 0 ? tl[nn.next].id : null,
      effective: Object.fromEntries(tl.map(x => [x.id, new Date(x.startMs).toISOString()])),
      overlayBase: base ? `${base}/timetable/overlay` : "/timetable/overlay", serverNow: new Date(nowMs).toISOString() };
  }
  const getAdminState = () => adminStateFrom(read());
  const getPublicState = (widgetId) => publicStateFrom(read(), widgetId);

  // 9.34.0: Zwei Bearbeiter gleichzeitig – wer mit einem veralteten Stand speichert, bekommt einen Hinweis statt die Änderungen des anderen zu überschreiben.
  const bumpRev = (s, actor) => { s.programRev = (s.programRev || 0) + 1; s.programBy = text(actor, 60); s.programAt = nowIso(); };
  const conflictError = (s) => { const e = new Error(`Das Programm wurde inzwischen von ${s.programBy || "jemand anderem"} geändert. Bitte neu laden – deine ungespeicherten Änderungen gehen dabei verloren.`); e.conflict = true; e.status = 409; return e; };
  const saveProgram = (body, actor) => transact(async (s) => {
    if (body && body.baseRev != null && Number(body.baseRev) !== (s.programRev || 0)) throw conflictError(s);
    // 9.33.2: komplett leere Zeilen ignorieren; Fehler nennen Zeile und fehlendes Feld.
    const raw = (Array.isArray(body?.items) ? body.items : []).filter(x => x && (String(x.start || "").trim() || String(x.title || "").trim() || String(x.subtitle || "").trim()));
    const items = raw.map((x, i) => {
      const start = String(x.start || "").slice(0, 16), problems = [];
      const [date, time] = start.split("T");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) problems.push("Datum fehlt");
      if (!/^\d{2}:\d{2}$/.test(time || "")) problems.push("Uhrzeit fehlt");
      if (!text(x.title, 80)) problems.push("Thema fehlt");
      if (problems.length) throw new Error(`Punkt ${i + 1}${text(x.title, 80) ? ` („${text(x.title, 40)}“)` : ""}: ${problems.join(", ")}.`);
      return normalizeItem(x);
    });
    const keepManual = s.manualIndex != null ? s.items[s.manualIndex]?.id : null;
    s.items = items.sort((a, b) => a.start.localeCompare(b.start)).slice(0, 200);
    s.eventTitle = text(body?.eventTitle ?? s.eventTitle, 80);
    s.manualIndex = keepManual ? (i => (i >= 0 ? i : null))(s.items.findIndex(x => x.id === keepManual)) : null;
    bumpRev(s, actor);
    audit(actor, "timetable.program", { section: "timetable", items: s.items.length });
    return adminStateFrom(s);
  });
  const saveWidgets = (body, actor) => transact(async (s) => {
    const list = Array.isArray(body?.widgets) ? body.widgets : [];
    if (!list.length) throw new Error("Mindestens eine Anzeige muss bestehen bleiben.");
    s.widgets = normalize({ ...s, widgets: list }).widgets;
    audit(actor, "timetable.widgets", { section: "timetable", widgets: s.widgets.length });
    return adminStateFrom(s);
  });
  // 9.34.0: Programm im laufenden Event anpassen. Gerechnet wird in tatsächlichen Zeitpunkten (inklusive laufender Verspätung),
  // gespeichert wird wieder als Ortszeit. Nicht genannte Punkte bleiben unverändert.
  const LIVE_ACTIONS = ["swap", "shift", "extend", "startNow"];
  function liveEdit(s, name, body, nowMs) {
    const keepManual = s.manualIndex != null ? s.items[s.manualIndex]?.id : null;
    const sorted = s.items.slice().sort((a, b) => a.start.localeCompare(b.start));
    const idx = sorted.findIndex(x => x.id === String(body?.id || ""));
    if (idx < 0) throw new Error("Programmpunkt nicht gefunden. Bitte neu laden.");
    const shiftMs = s.delayMinutes * 60000, from = Date.parse(s.delayFrom || 0) || 0;
    const ms = (local) => Date.parse(berlinLocalToUtc(local));
    const eff = (x) => { const st = ms(x.start); return st + (shiftMs && st >= from ? shiftMs : 0); };
    const effEnd = (x) => (x.end ? ms(x.end) + (shiftMs && ms(x.start) >= from ? shiftMs : 0) : null);
    // Zielzeitpunkt (tatsächlich) → gespeicherte Ortszeit; Ende behält seine Dauer.
    const place = (x, targetMs) => {
      const dur = x.end ? ms(x.end) - ms(x.start) : null;
      let stored = targetMs - (shiftMs || 0);
      if (!shiftMs || stored < from) stored = targetMs;
      x.start = utcToBerlinLocal(stored);
      if (dur != null) x.end = utcToBerlinLocal(stored + dur);
    };
    const moveBy = (list, deltaMs) => { if (deltaMs) for (const x of list) place(x, eff(x) + deltaMs); };
    const minutes = Math.max(-600, Math.min(600, Math.round(Number(body?.minutes) || 0)));
    const item = sorted[idx], after = sorted.slice(idx + 1);
    if (name === "swap") {
      const up = body?.direction === "up", ai = up ? idx - 1 : idx, bi = ai + 1;
      if (ai < 0 || bi >= sorted.length) throw new Error(up ? "Der Punkt steht schon ganz oben." : "Der Punkt steht schon ganz unten.");
      const A = sorted[ai], B = sorted[bi], next = sorted[bi + 1];
      const aStart = eff(A), bStart = eff(B), aEnd = effEnd(A), bEnd = effEnd(B);
      const durA = aEnd != null ? aEnd - aStart : bStart - aStart;
      const durB = bEnd != null ? bEnd - bStart : next ? eff(next) - bStart : durA;
      const pause = aEnd != null ? Math.max(0, bStart - aEnd) : 0;
      place(B, aStart); place(A, aStart + durB + pause);
    } else if (name === "shift") {
      if (!minutes) throw new Error("Bitte eine Minutenzahl angeben.");
      moveBy([item, ...after], minutes * 60000);
    } else if (name === "extend") {
      if (!minutes) throw new Error("Bitte eine Minutenzahl angeben.");
      let delta = minutes * 60000;
      if (item.end) {
        const st = ms(item.start), en = ms(item.end), newEnd = Math.max(st + 60000, en + delta);
        delta = newEnd - en; item.end = utcToBerlinLocal(newEnd);
      }
      moveBy(after, delta);
    } else if (name === "startNow") {
      const target = Math.floor(nowMs / 60000) * 60000;
      moveBy([item, ...after], target - eff(item));
      s.manualIndex = null;
    }
    s.items = sorted.sort((a, b) => a.start.localeCompare(b.start));
    if (name !== "startNow") s.manualIndex = keepManual ? (i => (i >= 0 ? i : null))(s.items.findIndex(x => x.id === keepManual)) : null;
  }
  const action = (name, body, actor) => transact(async (s) => {
    const nowMs = Date.now(), vis = s.items.filter(x => !x.hidden);
    const curVisible = () => { const mi = s.manualIndex != null ? vis.findIndex(x => x.id === s.items[s.manualIndex]?.id) : null; return computeNowNext(timeline(s), nowMs, mi != null && mi >= 0 ? mi : null).current; };
    const setVisible = (i) => { s.manualIndex = i >= 0 && i < vis.length ? s.items.findIndex(x => x.id === vis[i].id) : null; };
    if (name === "next") { const c = curVisible(); if (c + 1 >= vis.length) throw new Error("Es gibt keinen weiteren Programmpunkt."); setVisible(c + 1); }
    else if (name === "prev") { const c = curVisible(); if (c <= 0) throw new Error("Es gibt keinen vorherigen Programmpunkt."); setVisible(c - 1); }
    else if (name === "set") { const i = vis.findIndex(x => x.id === String(body?.id || "")); if (i < 0) throw new Error("Programmpunkt nicht gefunden."); setVisible(i); }
    else if (name === "auto") s.manualIndex = null;
    else if (LIVE_ACTIONS.includes(name)) { liveEdit(s, name, body, nowMs); bumpRev(s, actor); }
    else if (name === "delay") { const had = !!s.delayMinutes; s.delayMinutes = clampInt(body?.minutes, -240, 600, 0); s.delayFrom = !s.delayMinutes ? null : had && s.delayFrom ? s.delayFrom : nowIso(); }
    else throw new Error("Unbekannte Aktion.");
    audit(actor, `timetable.${name}`, { section: "timetable", delay: s.delayMinutes, manual: s.manualIndex != null, ...(LIVE_ACTIONS.includes(name) ? { id: String(body?.id || "").slice(0, 20), minutes: Number(body?.minutes) || 0, direction: body?.direction === "up" ? "up" : body?.direction === "down" ? "down" : undefined } : {}) });
    return adminStateFrom(s);
  });

  function addSseClient(res, ip, widgetId) {
    const release = sseLimiter.tryAcquire(ip); if (!release) return rejectTooMany(res);
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    const c = { res, widgetId: widgetId ? String(widgetId).slice(0, 24) : null };
    res.write(`event: state\ndata: ${JSON.stringify(publicStateFrom(read(), c.widgetId))}\n\n`); clients.add(c);
    const ping = setInterval(() => { try { res.write(": keepalive\n\n"); } catch {} }, 15000); ping.unref?.();
    res.on("close", () => { clearInterval(ping); clients.delete(c); release(); });
  }

  function exportBackup() { const s = read(); return { schema: 1, eventTitle: s.eventTitle, items: s.items, widgets: s.widgets }; }
  function validateBackup(d) { if (!d || typeof d !== "object" || !Array.isArray(d.items) || !Array.isArray(d.widgets)) throw new Error("Programm-Daten im Backup sind ungültig."); }
  const restoreBackup = (d) => { validateBackup(d); return transact(async (s) => { const n = normalize({ ...d, delayMinutes: 0, delayFrom: null, manualIndex: null }); Object.assign(s, n); }); };

  return { getAdminState, getPublicState, saveProgram, saveWidgets, action, addSseClient, broadcast, exportBackup, validateBackup, restoreBackup, readState: read };
}

module.exports = { createTimetable, computeNowNext, berlinLocalToUtc, utcToBerlinLocal, shiftLocal, KINDS, POSITIONS };
