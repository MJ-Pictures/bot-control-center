"use strict";
// 9.31.0 · Stream-Bingo: Raster mit Ereignissen (3x3 bis 5x5), Felder werden per Chat-Befehl (!1a, !2c …) oder im
// Control Center markiert, Overlay per SSE. Aufbau wie app/subathon.js (Zustand als Dokument, serialisierte Schreibvorgänge).
// 9.31.0: Markieren durch Broadcaster/Mods (optional VIPs).
// 9.31.1: Markier-Modi „Abstimmung“ (N verschiedene Zuschauer in X Sekunden) und „Vorschlag + Bestätigung“ (!ok1a / Klick),
//         Pause pro Zuschauer. Mods markieren in jedem Modus sofort.
// 9.31.2: optionale Belohnung in der Punktewährung des Chat-Spiels: Punkte für Zuschauer, die ein Feld per Abstimmung
//         oder Vorschlag grün gemacht haben, Bonus für alle Beteiligten einer vollen Reihe und des vollen Boards,
//         Obergrenze je Zuschauer und Bingo. Mods, die direkt markieren, bekommen nichts. Kein Rückbuchen beim Aufheben.
const fs = require("fs");
const crypto = require("crypto");
const { createSseLimiter, rejectTooMany } = require("../shared/sse-limits");

const SIZES = Object.freeze([3, 4, 5]);
const LETTERS = "abcde";
const MAX_TEXT = 60;
const MAX_TEMPLATES = 30;
const MARK_MODES = Object.freeze(["mods", "vote", "suggest"]);
const CHAT_REPLIES = Object.freeze(["off", "bingo", "all"]);

const DEFAULT_OVERLAY = Object.freeze({
  scale: 100, cellOpacity: 92, cellColor: "#1c1c1f", markColor: "#62d38f", textColor: "#ffffff", markTextColor: "#0f2a1a",
  showTitle: true, showCoords: true, showMarker: false, hideWhenIdle: true
});
const DEFAULT_REWARDS = Object.freeze({ enabled: false, fieldPoints: 10, linePoints: 50, blackoutPoints: 100, maxPerBoard: 300 });
const DEFAULT_CONFIG = Object.freeze({ markMode: "mods", allowVip: false, chatReplies: "bingo", bot: "", voteThreshold: 3, voteWindowSeconds: 60, suggestExpireSeconds: 120, userCooldownSeconds: 10, rewards: DEFAULT_REWARDS, overlay: DEFAULT_OVERLAY });

const coordOf = (i, size) => `${Math.floor(i / size) + 1}${LETTERS[i % size].toUpperCase()}`;
function indexOf(coord, size) {
  const m = /^([1-5])([a-e])$/i.exec(String(coord || "").trim());
  if (!m) return -1;
  const r = Number(m[1]) - 1, c = LETTERS.indexOf(m[2].toLowerCase());
  return r < size && c < size ? r * size + c : -1;
}
function linesOf(size) {
  const out = [];
  for (let r = 0; r < size; r++) out.push({ key: `r${r}`, label: `Reihe ${r + 1}`, cells: Array.from({ length: size }, (_, c) => r * size + c) });
  for (let c = 0; c < size; c++) out.push({ key: `c${c}`, label: `Spalte ${LETTERS[c].toUpperCase()}`, cells: Array.from({ length: size }, (_, r) => r * size + c) });
  out.push({ key: "d0", label: "Diagonale", cells: Array.from({ length: size }, (_, i) => i * size + i) });
  out.push({ key: "d1", label: "Diagonale", cells: Array.from({ length: size }, (_, i) => i * size + (size - 1 - i)) });
  return out;
}
const fieldCommands = (size) => { const out = []; for (let i = 0; i < size * size; i++) out.push(`!${coordOf(i, size).toLowerCase()}`); return out; };

function createBingo({ file, storage = null, storageKey = "bingo", audit = () => {}, sendChat = async () => ({ ok: false }), publicBaseUrl = "", channelId = () => "", isActive = () => true,
  reward = null, rewardAvailable = () => typeof reward === "function", pointsName = () => "Punkte" }) {
  const clients = new Set();
  const sseLimiter = createSseLimiter({ max: 20, perIp: 4 });
  let tx = Promise.resolve();

  const nowIso = () => new Date().toISOString();
  const newId = (p) => `${p}_${crypto.randomBytes(8).toString("hex")}`;
  const clampInt = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : def; };
  const color = (v, def) => (/^#[0-9a-f]{6}$/i.test(String(v || "")) ? String(v).toLowerCase() : def);
  const text = (v, max = MAX_TEXT) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  const atomicWrite = (p, obj) => { const tmp = `${p}.tmp-${process.pid}-${Date.now()}`; fs.writeFileSync(tmp, JSON.stringify(obj, null, 2)); fs.renameSync(tmp, p); };

  const emptyCells = (size) => Array.from({ length: size * size }, () => ({ text: "", joker: false, marked: false, markedBy: null, markedAt: null, contributors: [] }));
  const defaultBoard = () => ({ id: newId("bb"), title: "Stream-Bingo", size: 4, cells: emptyCells(4), status: "draft", startedAt: null, endedAt: null, lines: [], blackout: false, lastEvent: null, pending: {}, cooldowns: {}, rewards: {} });

  function normalizeOverlay(o) {
    const x = { ...DEFAULT_OVERLAY, ...(o && typeof o === "object" ? o : {}) };
    return {
      scale: clampInt(x.scale, 40, 250, 100), cellOpacity: clampInt(x.cellOpacity, 10, 100, 92),
      cellColor: color(x.cellColor, DEFAULT_OVERLAY.cellColor), markColor: color(x.markColor, DEFAULT_OVERLAY.markColor),
      textColor: color(x.textColor, DEFAULT_OVERLAY.textColor), markTextColor: color(x.markTextColor, DEFAULT_OVERLAY.markTextColor),
      showTitle: x.showTitle !== false, showCoords: x.showCoords !== false, showMarker: x.showMarker === true, hideWhenIdle: x.hideWhenIdle !== false
    };
  }
  function normalizeRewards(r) {
    const x = { ...DEFAULT_REWARDS, ...(r && typeof r === "object" ? r : {}) };
    return { enabled: x.enabled === true, fieldPoints: clampInt(x.fieldPoints, 0, 10000, 10), linePoints: clampInt(x.linePoints, 0, 10000, 50),
      blackoutPoints: clampInt(x.blackoutPoints, 0, 100000, 100), maxPerBoard: clampInt(x.maxPerBoard, 0, 1000000, 300) };
  }
  function normalizeConfig(c) {
    const x = { ...DEFAULT_CONFIG, ...(c && typeof c === "object" ? c : {}) };
    return {
      markMode: MARK_MODES.includes(x.markMode) ? x.markMode : "mods",
      allowVip: x.allowVip === true,
      chatReplies: CHAT_REPLIES.includes(x.chatReplies) ? x.chatReplies : "bingo",
      bot: text(x.bot, 64),
      voteThreshold: clampInt(x.voteThreshold, 2, 50, 3),
      voteWindowSeconds: clampInt(x.voteWindowSeconds, 10, 600, 60),
      suggestExpireSeconds: clampInt(x.suggestExpireSeconds, 15, 900, 120),
      userCooldownSeconds: clampInt(x.userCooldownSeconds, 0, 300, 10),
      rewards: normalizeRewards(x.rewards),
      overlay: normalizeOverlay(x.overlay)
    };
  }
  function normalizeCells(list, size) {
    const out = emptyCells(size);
    if (Array.isArray(list)) for (let i = 0; i < out.length; i++) {
      const c = list[i]; if (!c || typeof c !== "object") continue;
      out[i] = { text: text(c.text), joker: c.joker === true, marked: c.marked === true || c.joker === true, markedBy: c.markedBy ? text(c.markedBy, 40) : null, markedAt: c.markedAt || null,
        contributors: Array.isArray(c.contributors) ? c.contributors.filter(u => u && u.id).slice(0, 60).map(u => ({ id: String(u.id), login: text(u.login, 40), name: text(u.name, 40) })) : [] };
    }
    return out;
  }
  // 9.31.1: offene Stimmen/Vorschläge je Feld: { "<index>": { kind: "vote"|"suggest", users: [{id,name,at}], since, until } }
  function normalizePending(p, n) {
    const out = {};
    if (!p || typeof p !== "object" || Array.isArray(p)) return out;
    for (const [k, v] of Object.entries(p)) {
      const i = Number(k);
      if (!Number.isInteger(i) || i < 0 || i >= n || !v || typeof v !== "object" || !["vote", "suggest"].includes(v.kind)) continue;
      out[i] = { kind: v.kind, users: (Array.isArray(v.users) ? v.users : []).filter(u => u && u.id).slice(0, 60).map(u => ({ id: String(u.id), login: text(u.login, 40), name: text(u.name, 40), at: u.at || null })), since: v.since || null, until: v.until || null };
    }
    return out;
  }
  function normalizeBoard(b) {
    const d = defaultBoard();
    if (!b || typeof b !== "object") return d;
    const size = SIZES.includes(Number(b.size)) ? Number(b.size) : 4;
    return {
      id: typeof b.id === "string" ? b.id : d.id, title: text(b.title, 80) || "Stream-Bingo", size, cells: normalizeCells(b.cells, size),
      status: ["draft", "running", "ended"].includes(b.status) ? b.status : "draft",
      startedAt: b.startedAt || null, endedAt: b.endedAt || null,
      lines: Array.isArray(b.lines) ? b.lines.filter(k => typeof k === "string").slice(0, 20) : [],
      blackout: b.blackout === true, lastEvent: b.lastEvent && typeof b.lastEvent === "object" ? b.lastEvent : null,
      rewards: b.rewards && typeof b.rewards === "object" && !Array.isArray(b.rewards) ? b.rewards : {},
      pending: normalizePending(b.pending, size * size), cooldowns: b.cooldowns && typeof b.cooldowns === "object" && !Array.isArray(b.cooldowns) ? b.cooldowns : {}
    };
  }
  function normalizeTemplate(t) {
    if (!t || typeof t !== "object") return null;
    const size = SIZES.includes(Number(t.size)) ? Number(t.size) : 4;
    return { id: typeof t.id === "string" ? t.id : newId("bt"), name: text(t.name, 60) || "Vorlage", title: text(t.title, 80) || "Stream-Bingo", size,
      cells: normalizeCells(t.cells, size).map(c => ({ text: c.text, joker: c.joker })), savedAt: t.savedAt || nowIso() };
  }
  const defaults = () => ({ schema: 1, config: normalizeConfig({}), board: defaultBoard(), templates: [], log: [], seen: {} });
  function normalize(input) {
    const s = input && typeof input === "object" ? input : {};
    return {
      schema: 1, config: normalizeConfig(s.config), board: normalizeBoard(s.board),
      templates: (Array.isArray(s.templates) ? s.templates : []).map(normalizeTemplate).filter(Boolean).slice(0, MAX_TEMPLATES),
      log: Array.isArray(s.log) ? s.log.slice(-300) : [],
      seen: s.seen && typeof s.seen === "object" && !Array.isArray(s.seen) ? s.seen : {}
    };
  }
  const read = () => {
    try {
      if (storage?.enabled) return normalize(storage.getDocument(storageKey, defaults()));
      if (file && fs.existsSync(file)) return normalize(JSON.parse(fs.readFileSync(file, "utf8")));
    } catch (e) { if (storage?.enabled) throw e; }
    return defaults();
  };
  const write = (s) => {
    const keys = Object.keys(s.seen); if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete s.seen[k];
    s.log = s.log.slice(-300);
    if (storage?.enabled) storage.putDocument(storageKey, s); else if (file) atomicWrite(file, s);
    return s;
  };
  const logEntry = (s, entry) => { s.log.push({ at: nowIso(), ...entry }); };

  // ── Bingo-Erkennung ──
  function recompute(b) {
    const full = linesOf(b.size).filter(l => l.cells.every(i => b.cells[i].marked));
    const before = new Set(b.lines);
    b.lines = full.map(l => l.key);
    const added = full.filter(l => !before.has(l.key));
    const wasBlackout = b.blackout;
    b.blackout = b.cells.every(c => c.marked);
    return { added, blackoutNew: b.blackout && !wasBlackout };
  }
  const evt = (b, type, extra = {}) => { b.lastEvent = { id: newId("be"), type, at: nowIso(), ...extra }; return b.lastEvent; };

  // ── Offene Stimmen und Vorschläge (9.31.1) ──
  const ms = (iso) => new Date(iso || 0).getTime();
  function prunePending(s, at = Date.now()) {
    const b = s.board, win = s.config.voteWindowSeconds * 1000;
    for (const [k, p] of Object.entries(b.pending)) {
      if (b.cells[k]?.marked) { delete b.pending[k]; continue; }
      if (p.kind === "vote") {
        p.users = p.users.filter(u => ms(u.at) >= at - win);
        if (!p.users.length) { delete b.pending[k]; continue; }
        p.until = new Date(Math.min(...p.users.map(u => ms(u.at))) + win).toISOString();
      } else if (ms(p.until) <= at) delete b.pending[k];
    }
    const cd = s.config.userCooldownSeconds * 1000;
    for (const [id, t] of Object.entries(b.cooldowns)) if (ms(t) < at - Math.max(cd, 1000)) delete b.cooldowns[id];
  }
  function pendingView(s, i) {
    const p = s.board.pending[i]; if (!p || ms(p.until) <= Date.now()) return null;
    return p.kind === "vote" ? { kind: "vote", count: p.users.length, needed: s.config.voteThreshold, until: p.until } : { kind: "suggest", by: p.users[0]?.name || "", until: p.until };
  }

  // ── Öffentlicher Zustand (Overlay) ──
  function publicStateFrom(s) {
    const b = s.board, o = s.config.overlay;
    return {
      exists: true, status: b.status, title: b.title, size: b.size,
      cells: b.cells.map((c, i) => ({ coord: coordOf(i, b.size), text: c.text, marked: c.marked, joker: c.joker, pending: pendingView(s, i) })),
      lines: linesOf(b.size).filter(l => b.lines.includes(l.key)).map(l => ({ key: l.key, cells: l.cells })),
      blackout: b.blackout,
      lastEvent: b.lastEvent ? { ...b.lastEvent, by: o.showMarker ? b.lastEvent.by || null : null } : null,
      markMode: s.config.markMode, overlay: o, serverNow: nowIso()
    };
  }
  function broadcast(state = null) {
    if (!clients.size) return;
    const payload = JSON.stringify(publicStateFrom(state || read()));
    for (const res of [...clients]) { try { res.write(`event: state\ndata: ${payload}\n\n`); } catch { clients.delete(res); } }
  }
  function transact(fn) {
    const job = tx.then(async () => { const s = read(); const out = await fn(s); write(s); setImmediate(() => broadcast(s)); return out; });
    tx = job.catch(() => {});
    return job;
  }

  // ── Chat ──
  function chat(s, msg) { if (!msg || s.config.chatReplies === "off") return; Promise.resolve(sendChat(s.config.bot || "", msg, { priority: "normal", source: "bingo" })).catch(() => {}); }
  function bingoText(b, r) {
    if (r.blackout) return `🎉 VOLLES BOARD! Alle ${b.size * b.size} Felder von „${b.title}“ sind markiert!`;
    if (r.added.length) return `🎉 BINGO! ${r.added.map(l => l.label).join(", ")} ${r.added.length === 1 ? "ist" : "sind"} voll.`;
    return "";
  }
  function roleOf(ev, ch) {
    const badges = new Set((Array.isArray(ev?.badges) ? ev.badges : []).map(x => String(x?.set_id || "").toLowerCase()));
    ch = String(ch || "");
    const broadcaster = (!!ch && String(ev?.chatter_user_id || "") === ch) || badges.has("broadcaster");
    return { broadcaster, moderator: badges.has("moderator"), vip: badges.has("vip") };
  }
  const canMarkDirect = (s, role) => role.broadcaster || role.moderator || (s.config.allowVip && role.vip);
  const canManage = (role) => role.broadcaster || role.moderator;

  // Markieren/Entfernen (gemeinsam für Chat und Control Center). Rückgabe: { ok, changed, coord, ... }
  function applyMark(s, index, marked, actor, source, users = null) {
    const b = s.board;
    if (b.status !== "running") return { ok: false, error: "Das Bingo läuft nicht." };
    if (index < 0 || index >= b.cells.length) return { ok: false, error: "Unbekanntes Feld." };
    const cell = b.cells[index], coord = coordOf(index, b.size);
    if (cell.joker) return { ok: true, changed: false, coord, joker: true };
    if (cell.marked === marked) return { ok: true, changed: false, coord };
    cell.marked = marked; cell.markedBy = marked ? actor : null; cell.markedAt = marked ? nowIso() : null;
    cell.contributors = marked && Array.isArray(users) ? users.map(u => ({ id: String(u.id), login: u.login || "", name: u.name || "" })) : [];
    const r = recompute(b);
    const result = { ok: true, changed: true, coord, text: cell.text, added: r.added.map(l => l.label), blackout: r.blackoutNew };
    evt(b, r.blackoutNew ? "blackout" : r.added.length ? "bingo" : marked ? "mark" : "unmark", { coord, cell: index, by: actor, lines: r.added.map(l => l.key) });
    delete b.pending[index];
    logEntry(s, { action: marked ? "mark" : "unmark", coord, user: actor, source, users: users || undefined, bingo: result.added, blackout: result.blackout });
    result.chat = marked ? bingoText(b, { added: r.added, blackout: r.blackoutNew }) : "";
    if (marked) settleRewards(s, index, r, result);
    return result;
  }
  // ── Belohnung (9.31.2) ──
  function settleRewards(s, index, r, result) {
    const cfg = s.config.rewards, b = s.board;
    if (!cfg.enabled || !rewardAvailable()) return;
    const due = new Map(); // userId → { id, login, name, amount }
    const give = (u, n) => { if (!u?.id || n <= 0) return; const e = due.get(u.id) || { id: u.id, login: u.login, name: u.name, amount: 0 }; e.amount += n; due.set(u.id, e); };
    for (const u of b.cells[index].contributors) give(u, cfg.fieldPoints);
    const contributorsOf = (cells) => { const m = new Map(); for (const i of cells) for (const u of b.cells[i].contributors) m.set(u.id, u); return [...m.values()]; };
    for (const l of r.added) for (const u of contributorsOf(l.cells)) give(u, cfg.linePoints);
    if (r.blackoutNew) for (const u of contributorsOf(b.cells.map((_, i) => i))) give(u, cfg.blackoutPoints);
    const list = [];
    for (const e of due.values()) {
      const already = Number(b.rewards[e.id]?.amount || 0), room = cfg.maxPerBoard > 0 ? Math.max(0, cfg.maxPerBoard - already) : 0;
      const amount = Math.min(e.amount, room);
      if (amount > 0) { list.push({ ...e, amount }); b.rewards[e.id] = { amount: already + amount, name: e.name || e.login || e.id }; }
    }
    if (!list.length) return;
    try {
      Promise.resolve(reward(list, { note: `Stream-Bingo ${result.coord}${r.added.length ? ` · ${r.added.map(l => l.label).join(", ")}` : ""}${r.blackoutNew ? " · volles Board" : ""}` })).catch(e => console.warn("⚠️ Bingo-Belohnung:", e?.message || e));
    } catch (e) { console.warn("⚠️ Bingo-Belohnung:", e?.message || e); return; }
    result.rewards = list.map(x => ({ name: x.name, amount: x.amount }));
    s.log[s.log.length - 1].rewards = result.rewards;
    const fmt = list.map(x => `${x.name} +${x.amount}`).join(", ");
    const pn = (() => { try { return pointsName() || "Punkte"; } catch { return "Punkte"; } })();
    if (s.config.chatReplies !== "off" && (result.chat || s.config.chatReplies === "all")) result.chat = `${result.chat || `✅ Feld ${result.coord}: ${result.text || "—"}`} 🎁 ${pn}: ${fmt}`;
  }

  function resetMarks(s) {
    const b = s.board;
    for (const c of b.cells) { c.contributors = []; if (!c.joker) { c.marked = false; c.markedBy = null; c.markedAt = null; } else { c.marked = true; } }
    b.lines = []; b.blackout = false; b.pending = {}; b.cooldowns = {}; recompute(b);
  }

  // Befehle, die gerade gelten (nur solange ein Bingo läuft). Feste Befehle anderer Module haben Vorrang.
  function chatCommands() {
    try {
      if (!isActive()) return [];
      const s = read(); if (s.board.status !== "running") return [];
      const f = fieldCommands(s.board.size);
      // 5×5 im Vorschlagsmodus: 2 + 3 × 25 = 77 Befehle; der Bot übernimmt höchstens 100 aus allen Modulen.
      return ["!bingo", "!bingoreset", ...f, ...f.map(x => `!un${x.slice(1)}`), ...(s.config.markMode === "suggest" ? f.map(x => `!ok${x.slice(1)}`) : [])];
    } catch { return []; }
  }

  async function handleChat(ev, message) {
    const cmd = (String(message || "").trim().split(/\s+/)[0] || "").toLowerCase();
    if (!/^!(un|ok)?[1-5][a-e]$|^!bingo$|^!bingoreset$/.test(cmd)) return false;
    const msgId = String(ev?.message_id || "");
    const user = text(ev?.chatter_user_name || ev?.chatter_user_login || "Zuschauer", 40);
    const userId = String(ev?.chatter_user_id || ev?.chatter_user_login || user);
    const login = text(ev?.chatter_user_login || "", 40).toLowerCase();
    const ch = await Promise.resolve().then(() => channelId()).catch(() => "");
    const role = roleOf(ev, ch);
    return transact(async (s) => {
      if (msgId) { if (s.seen[msgId]) return true; s.seen[msgId] = nowIso(); }
      const b = s.board;
      if (b.status !== "running") return false;
      if (cmd === "!bingo") {
        const marked = b.cells.filter(c => c.marked).length;
        chat(s, `🎯 ${b.title}: ${marked}/${b.cells.length} Felder markiert${b.lines.length ? `, ${b.lines.length}× Bingo` : ""}. Felder: ${fieldCommands(b.size)[0]} bis ${fieldCommands(b.size).slice(-1)[0]}${s.config.markMode === "mods" ? " (nur Mods)" : s.config.markMode === "vote" ? ` (${s.config.voteThreshold} Stimmen in ${s.config.voteWindowSeconds} s)` : " (Vorschlag, Mods bestätigen)"}.`);
        return true;
      }
      if (cmd === "!bingoreset") {
        if (!canManage(role)) return true;
        resetMarks(s); evt(b, "reset", { by: user }); logEntry(s, { action: "reset", user, source: "chat" });
        audit(`twitch:${user}`, "bingo.reset", { section: "bingo", source: "chat" });
        if (s.config.chatReplies === "all") chat(s, "🔄 Bingo zurückgesetzt, alle Felder sind wieder offen.");
        return true;
      }
      const prefix = cmd.startsWith("!un") ? "un" : cmd.startsWith("!ok") ? "ok" : "";
      const idx = indexOf(cmd.slice(1 + prefix.length), b.size);
      if (idx < 0) return true;
      prunePending(s);
      const announce = (r, verb) => { if (!r.changed) return; if (r.chat) chat(s, r.chat); else if (s.config.chatReplies === "all") chat(s, verb === "un" ? `↩️ Feld ${r.coord} wieder offen.` : `✅ Feld ${r.coord} markiert: ${r.text || "—"}`); };
      if (prefix === "un" || prefix === "ok") {
        if (!canManage(role)) return true;
        const p = b.pending[idx];
        if (prefix === "un" && !b.cells[idx].marked && p) { // offene Stimmen/Vorschlag verwerfen
          delete b.pending[idx]; logEntry(s, { action: "reject", coord: coordOf(idx, b.size), user, source: "chat" });
          if (s.config.chatReplies !== "off" && p.kind === "suggest") chat(s, `❌ Vorschlag ${coordOf(idx, b.size)} abgelehnt.`);
          return true;
        }
        if (prefix === "ok") {
          if (!p || p.kind !== "suggest") return true;
          const r = applyMark(s, idx, true, user, "suggest", p.users.map(u => ({ id: u.id, login: u.login, name: u.name })));
          if (r.changed) { if (r.chat && (r.added?.length || r.blackout || r.rewards)) chat(s, r.chat); else if (s.config.chatReplies !== "off") chat(s, `✅ ${r.coord} bestätigt (Vorschlag von ${p.users[0]?.name || "?"}): ${r.text || "—"}`); }
          return true;
        }
        announce(applyMark(s, idx, false, user, "chat"), "un");
        return true;
      }
      if (canMarkDirect(s, role)) { announce(applyMark(s, idx, true, user, "chat"), ""); return true; }
      // Zuschauer: je nach Modus Stimme oder Vorschlag, sonst still ignorieren.
      const mode = s.config.markMode;
      if (mode === "mods" || b.cells[idx].marked) return true;
      const at = Date.now(), cd = s.config.userCooldownSeconds * 1000;
      if (cd && b.cooldowns[userId] && ms(b.cooldowns[userId]) > at - cd) return true;
      b.cooldowns[userId] = new Date(at).toISOString();
      const coord = coordOf(idx, b.size);
      if (mode === "vote") {
        const p = b.pending[idx] || (b.pending[idx] = { kind: "vote", users: [], since: nowIso(), until: null });
        if (p.users.some(u => u.id === userId)) return true;
        p.users.push({ id: userId, login, name: user, at: new Date(at).toISOString() });
        prunePending(s, at);
        if (p.users.length >= s.config.voteThreshold) {
          const names = p.users.map(u => u.name);
          const label = `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` +${names.length - 3}` : ""}`;
          announce(applyMark(s, idx, true, label, "vote", p.users.map(u => ({ id: u.id, login: u.login, name: u.name }))), "");
        } else {
          evt(b, "vote", { coord, cell: idx, by: user, count: p.users.length, needed: s.config.voteThreshold });
          if (s.config.chatReplies === "all") chat(s, `🗳️ ${coord}: ${p.users.length}/${s.config.voteThreshold} Stimmen`);
        }
        return true;
      }
      // mode === "suggest": der erste Vorschlag zählt, bis er bestätigt, abgelehnt oder abgelaufen ist.
      if (b.pending[idx]) return true;
      b.pending[idx] = { kind: "suggest", users: [{ id: userId, login, name: user, at: new Date(at).toISOString() }], since: nowIso(), until: new Date(at + s.config.suggestExpireSeconds * 1000).toISOString() };
      evt(b, "suggest", { coord, cell: idx, by: user });
      logEntry(s, { action: "suggest", coord, user, source: "chat" });
      if (s.config.chatReplies !== "off") chat(s, `💡 Vorschlag ${coord} („${b.cells[idx].text || "—"}“) von ${user}. Mods bestätigen mit !ok${coord.toLowerCase()} oder lehnen mit !un${coord.toLowerCase()} ab.`);
      return true;
    });
  }

  // ── Verwaltung ──
  function adminStateFrom(s) {
    const base = typeof publicBaseUrl === "function" ? publicBaseUrl() : publicBaseUrl;
    return {
      config: s.config, board: { ...s.board, cells: s.board.cells.map((c, i) => ({ ...c, coord: coordOf(i, s.board.size) })) },
      lineLabels: linesOf(s.board.size).filter(l => s.board.lines.includes(l.key)).map(l => l.label),
      templates: s.templates.map(t => ({ id: t.id, name: t.name, size: t.size, title: t.title, savedAt: t.savedAt })),
      log: s.log.slice(-100).reverse(),
      pending: Object.keys(s.board.pending).map(Number).sort((a, b) => a - b).map(i => ({ index: i, coord: coordOf(i, s.board.size), text: s.board.cells[i].text, ...pendingView(s, i), users: s.board.pending[i].users.map(u => u.name) })).filter(x => x.kind),
      commands: { fields: `${fieldCommands(s.board.size)[0]} … ${fieldCommands(s.board.size).slice(-1)[0]}`, undo: "!un1a …", confirm: "!ok1a …", reset: "!bingoreset", info: "!bingo" },
      overlayUrl: base ? `${base}/bingo/overlay` : "/bingo/overlay",
      rewardsAvailable: (() => { try { return !!rewardAvailable(); } catch { return false; } })(),
      pointsName: (() => { try { return pointsName() || "Punkte"; } catch { return "Punkte"; } })(),
      rewardTotals: Object.entries(s.board.rewards || {}).map(([id, r]) => ({ id, amount: Number(r?.amount || 0), name: r?.name || id })).sort((a, b) => b.amount - a.amount).slice(0, 50)
    };
  }
  const getAdminState = () => { const s = read(); prunePending(s); return adminStateFrom(s); };
  const getPublicState = () => publicStateFrom(read());
  const isRunning = () => { try { return read().board.status === "running"; } catch { return false; } };

  function saveBoard(body, actor) {
    return transact(async (s) => {
      const b = s.board, size = SIZES.includes(Number(body?.size)) ? Number(body.size) : b.size;
      if (b.status === "running" && size !== b.size) throw new Error("Die Größe lässt sich nur ändern, solange das Bingo nicht läuft.");
      const incoming = Array.isArray(body?.cells) ? body.cells : [];
      const cells = emptyCells(size);
      for (let i = 0; i < cells.length; i++) {
        const src = incoming[i] && typeof incoming[i] === "object" ? incoming[i] : {};
        const old = size === b.size ? b.cells[i] : null;
        const joker = src.joker === true;
        cells[i] = { text: text(src.text), joker, marked: joker || (b.status === "running" && !!old?.marked), markedBy: old?.marked && !joker ? old.markedBy : null, markedAt: old?.marked && !joker ? old.markedAt : null };
      }
      b.title = text(body?.title, 80) || "Stream-Bingo"; b.size = size; b.cells = cells;
      if (b.status !== "running") { b.lines = []; b.blackout = false; b.pending = {}; }
      else for (const k of Object.keys(b.pending)) if (cells[k]?.joker) delete b.pending[k];
      recompute(b);
      audit(actor, "bingo.board", { section: "bingo", size, status: b.status });
      return adminStateFrom(s);
    });
  }
  function updateConfig(body, actor) {
    return transact(async (s) => {
      const before = s.config.markMode;
      s.config = normalizeConfig({ ...s.config, ...(body || {}), overlay: { ...s.config.overlay, ...((body && body.overlay) || {}) }, rewards: { ...s.config.rewards, ...((body && body.rewards) || {}) } });
      if (s.config.markMode !== before) s.board.pending = {}; // offene Stimmen/Vorschläge gehören zum alten Modus
      audit(actor, "bingo.config", { section: "bingo", markMode: s.config.markMode, chatReplies: s.config.chatReplies });
      return adminStateFrom(s);
    });
  }
  function shuffleArray(a) { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  function action(name, body, actor) {
    return transact(async (s) => {
      const b = s.board;
      if (name === "start") {
        if (b.status === "running") throw new Error("Das Bingo läuft bereits.");
        if (b.cells.some(c => !c.joker && !c.text)) throw new Error("Bitte erst alle Felder beschriften (oder als Joker markieren).");
        b.status = "running"; b.startedAt = nowIso(); b.endedAt = null; resetMarks(s); b.rewards = {}; evt(b, "start");
        logEntry(s, { action: "start", user: actor, source: "web" });
      } else if (name === "end") {
        if (b.status !== "running") throw new Error("Das Bingo läuft nicht.");
        b.status = "ended"; b.endedAt = nowIso(); b.pending = {}; evt(b, "end"); logEntry(s, { action: "end", user: actor, source: "web" });
      } else if (name === "reopen") {
        if (b.status !== "ended") throw new Error("Nur ein beendetes Bingo kann fortgesetzt werden.");
        b.status = "running"; b.endedAt = null; evt(b, "start"); logEntry(s, { action: "reopen", user: actor, source: "web" });
      } else if (name === "draft") {
        if (b.status === "running") throw new Error("Bitte das Bingo zuerst beenden.");
        b.status = "draft"; b.startedAt = null; b.endedAt = null; resetMarks(s); b.lastEvent = null;
      } else if (name === "reset") {
        resetMarks(s); evt(b, "reset", { by: actor }); logEntry(s, { action: "reset", user: actor, source: "web" });
      } else if (name === "mark" || name === "unmark") {
        const idx = clampInt(body?.index, -1, 24, -1);
        const r = applyMark(s, idx, name === "mark", actor, "web");
        if (!r.ok) throw new Error(r.error);
        if (r.changed && r.chat) chat(s, r.chat);
      } else if (name === "confirm" || name === "reject") {
        prunePending(s);
        const idx = clampInt(body?.index, -1, 24, -1), p = b.pending[idx];
        if (!p) throw new Error("Für dieses Feld gibt es keinen offenen Vorschlag (mehr).");
        if (name === "reject") { delete b.pending[idx]; logEntry(s, { action: "reject", coord: coordOf(idx, b.size), user: actor, source: "web" }); }
        else { const r = applyMark(s, idx, true, actor, p.kind === "vote" ? "vote" : "suggest", p.users.map(u => ({ id: u.id, login: u.login, name: u.name }))); if (!r.ok) throw new Error(r.error); if (r.changed && r.chat) chat(s, r.chat); }
      } else if (name === "shuffle") {
        if (b.status === "running") throw new Error("Mischen geht nur, solange das Bingo nicht läuft.");
        const free = b.cells.map((c, i) => (c.joker ? -1 : i)).filter(i => i >= 0);
        const texts = shuffleArray(free.map(i => b.cells[i].text));
        free.forEach((i, k) => { b.cells[i].text = texts[k]; });
      } else if (name === "clear") {
        if (b.status === "running") throw new Error("Bitte das Bingo zuerst beenden.");
        s.board = defaultBoard(); s.board.size = b.size; s.board.cells = emptyCells(b.size);
      } else throw new Error("Unbekannte Aktion.");
      audit(actor, `bingo.${name}`, { section: "bingo", index: body?.index ?? null });
      return adminStateFrom(s);
    });
  }

  function saveTemplate(body, actor) {
    return transact(async (s) => {
      const name = text(body?.name, 60); if (!name) throw new Error("Bitte einen Namen für die Vorlage angeben.");
      const t = normalizeTemplate({ name, title: s.board.title, size: s.board.size, cells: s.board.cells, savedAt: nowIso() });
      const at = s.templates.findIndex(x => x.name.toLowerCase() === name.toLowerCase());
      if (at >= 0) { t.id = s.templates[at].id; s.templates[at] = t; }
      else { if (s.templates.length >= MAX_TEMPLATES) throw new Error(`Höchstens ${MAX_TEMPLATES} Vorlagen.`); s.templates.push(t); }
      audit(actor, "bingo.template.save", { section: "bingo", name });
      return adminStateFrom(s);
    });
  }
  function loadTemplate(id, actor) {
    return transact(async (s) => {
      if (s.board.status === "running") throw new Error("Bitte das Bingo zuerst beenden.");
      const t = s.templates.find(x => x.id === id); if (!t) throw new Error("Vorlage nicht gefunden.");
      s.board = { ...defaultBoard(), title: t.title, size: t.size, cells: normalizeCells(t.cells, t.size) };
      recompute(s.board);
      audit(actor, "bingo.template.load", { section: "bingo", name: t.name });
      return adminStateFrom(s);
    });
  }
  function deleteTemplate(id, actor) {
    return transact(async (s) => {
      const before = s.templates.length; s.templates = s.templates.filter(x => x.id !== id);
      if (s.templates.length === before) throw new Error("Vorlage nicht gefunden.");
      audit(actor, "bingo.template.delete", { section: "bingo" });
      return adminStateFrom(s);
    });
  }

  function addSseClient(res, ip) {
    const release = sseLimiter.tryAcquire(ip);
    if (!release) return rejectTooMany(res);
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write(`event: state\ndata: ${JSON.stringify(publicStateFrom(read()))}\n\n`); clients.add(res);
    const ping = setInterval(() => { try { res.write(": keepalive\n\n"); } catch {} }, 15000); ping.unref?.();
    res.on("close", () => { clearInterval(ping); clients.delete(res); release(); });
  }

  // Backup: Board, Vorlagen und Einstellungen; Protokoll und Doppelzähl-Schutz bleiben außen vor.
  function exportBackup() { const s = read(); return { schema: 1, config: s.config, board: s.board, templates: s.templates }; }
  function validateBackup(data) { if (!data || typeof data !== "object" || Array.isArray(data) || !data.board || !Array.isArray(data.templates)) throw new Error("Bingo-Daten im Backup sind ungültig."); }
  function restoreBackup(data) {
    validateBackup(data);
    return transact(async (s) => {
      const n = normalize({ ...data, log: s.log, seen: s.seen });
      s.config = n.config; s.board = n.board; s.templates = n.templates;
      logEntry(s, { action: "restore", user: "backup", source: "web" });
    });
  }

  return { handleChat, chatCommands, getAdminState, getPublicState, isRunning, saveBoard, updateConfig, action, saveTemplate, loadTemplate, deleteTemplate, addSseClient, broadcast, exportBackup, validateBackup, restoreBackup, readState: read };
}

module.exports = { createBingo, coordOf, indexOf, linesOf, fieldCommands, SIZES, DEFAULT_CONFIG };
