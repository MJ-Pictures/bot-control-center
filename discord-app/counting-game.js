"use strict";
// 9.30.0: Zählspiel für Discord (Modul „discordCounting“).
// Mitglieder zählen in einem festen Kanal reihum hoch (1, 2, 3 …). Diese Datei enthält nur die reine Logik
// ohne Discord-Zugriff, damit sie testbar ist. Der Discord-Bot (discord-server.js) liest/speichert Zustand und
// Einstellungen, setzt Reaktionen und schreibt die Meldungen.
//
// Entscheidungen (Mario, 02.12.2026):
//  - Nachrichten, die keine Zahl sind, bekommen nur ein ❌ (kein Löschen).
//  - Bei einem Fehler zwei Möglichkeiten: „reset“ (zurück auf 1) oder „continue“ (Fehler wird markiert, die
//    erwartete Zahl bleibt stehen).
//  - Keine XP-Anbindung.
//  - Während der Kanal durch Kanalzeiten (Nachtruhe), Wartungs- oder Notfallmodus gesperrt ist, wird nichts
//    gewertet (die Pause entscheidet der Discord-Bot, siehe isCountingPaused dort).

const MAX_COUNT = 999_999_999;
const MAX_TEXT = 500;
const MAX_EVENTS = 50;

const DEFAULT_COUNTING_CONFIG = Object.freeze({
  enabled: false,
  channelId: null,
  onError: "reset",              // "reset" | "continue"
  allowSameUserTwice: false,
  textCountsAsError: true,       // Text statt Zahl: ❌ und zählt als Fehler (sonst nur ❌, Reihe läuft weiter)
  successEmoji: "✅",
  errorEmoji: "❌",
  announceErrors: true,
  announceRemoved: true,
  resetMessage: "❌ {user} hat sich bei **{expected}** verzählt. Es geht wieder bei **1** los. Rekord: **{record}**.",
  resetSameUserMessage: "❌ {user}, bitte nicht zweimal hintereinander zählen. Es geht wieder bei **1** los. Rekord: **{record}**.",
  continueMessage: "❌ {user}, das war nicht richtig. Die nächste Zahl bleibt **{expected}**.",
  continueSameUserMessage: "❌ {user}, bitte nicht zweimal hintereinander zählen. Die nächste Zahl bleibt **{expected}**.",
  removedMessage: "⚠️ {user} hat die Zahl **{count}** gelöscht oder bearbeitet. Die nächste Zahl ist **{expected}**."
});

const DEFAULT_COUNTING_STATE = Object.freeze({
  current: 0,            // zuletzt richtig gezählte Zahl
  lastUserId: null,
  lastMessageId: null,
  record: 0,
  recordAt: null,
  totalCorrect: 0,
  totalErrors: 0,
  lastError: null,       // {at,userId,expected,got,reason}
  events: []             // letzte Ereignisse (neueste zuerst)
});

const cleanId = v => { const s = String(v ?? "").trim(); return /^\d{15,22}$/.test(s) ? s : null; };
const cleanText = (v, fallback) => {
  const s = String(v ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim().slice(0, MAX_TEXT);
  return s || fallback;
};
const cleanEmoji = (v, fallback) => {
  const s = String(v ?? "").trim();
  // Unicode-Emoji (kurz) oder eigenes Emoji im Format name:id
  if (/^[A-Za-z0-9_]{2,32}:\d{15,22}$/.test(s)) return s;
  if (s && s.length <= 16 && !/[\s<>@#:/\\]/.test(s)) return s;
  return fallback;
};
const cleanCount = v => { const n = Number(v); return Number.isSafeInteger(n) && n >= 0 && n <= MAX_COUNT ? n : 0; };

function normalizeCountingConfig(raw = {}) {
  const r = raw && typeof raw === "object" ? raw : {};
  const d = DEFAULT_COUNTING_CONFIG;
  return {
    enabled: r.enabled === true,
    channelId: cleanId(r.channelId),
    onError: r.onError === "continue" ? "continue" : "reset",
    allowSameUserTwice: r.allowSameUserTwice === true,
    textCountsAsError: r.textCountsAsError !== false,
    successEmoji: cleanEmoji(r.successEmoji, d.successEmoji),
    errorEmoji: cleanEmoji(r.errorEmoji, d.errorEmoji),
    announceErrors: r.announceErrors !== false,
    announceRemoved: r.announceRemoved !== false,
    resetMessage: cleanText(r.resetMessage, d.resetMessage),
    resetSameUserMessage: cleanText(r.resetSameUserMessage, d.resetSameUserMessage),
    continueMessage: cleanText(r.continueMessage, d.continueMessage),
    continueSameUserMessage: cleanText(r.continueSameUserMessage, d.continueSameUserMessage),
    removedMessage: cleanText(r.removedMessage, d.removedMessage)
  };
}

function normalizeCountingState(raw = {}) {
  const r = raw && typeof raw === "object" ? raw : {};
  const current = cleanCount(r.current);
  return {
    current,
    lastUserId: cleanId(r.lastUserId),
    lastMessageId: cleanId(r.lastMessageId),
    record: Math.max(cleanCount(r.record), current),
    recordAt: typeof r.recordAt === "string" ? r.recordAt : null,
    totalCorrect: cleanCount(r.totalCorrect),
    totalErrors: cleanCount(r.totalErrors),
    lastError: r.lastError && typeof r.lastError === "object" ? {
      at: String(r.lastError.at || ""), userId: cleanId(r.lastError.userId),
      expected: cleanCount(r.lastError.expected), got: r.lastError.got == null ? null : String(r.lastError.got).slice(0, 40),
      reason: ["wrong_number", "same_user", "text"].includes(r.lastError.reason) ? r.lastError.reason : "wrong_number"
    } : null,
    events: Array.isArray(r.events) ? r.events.filter(e => e && typeof e === "object").slice(0, MAX_EVENTS) : []
  };
}

// Reine Zahl? Erlaubt nur Ziffern (Leerzeichen außen werden ignoriert). Gibt die Zahl oder null zurück.
function parseCount(content) {
  const s = String(content ?? "").trim();
  if (!/^\d{1,9}$/.test(s)) return null;
  return Number(s);
}

function renderTemplate(tpl, vars) {
  return String(tpl || "").replace(/\{(user|expected|count|next|record|got)\}/g, (_, k) => vars[k] == null ? "" : String(vars[k]));
}

function pushEvent(state, event) {
  state.events = [event, ...(state.events || [])].slice(0, MAX_EVENTS);
}

// Wertet eine Nachricht im Zählkanal aus. Ändert den Zustand nicht in-place, sondern gibt einen neuen zurück.
// msg: {userId, messageId, content, at}
// Ergebnis: {state, result:{type:"ok"|"error"|"ignore", reaction, reason?, message?, newRecord?}}
function evaluateCount(stateIn, configIn, msg) {
  const config = normalizeCountingConfig(configIn);
  const state = normalizeCountingState(stateIn);
  const userId = cleanId(msg?.userId), messageId = cleanId(msg?.messageId), at = String(msg?.at || new Date().toISOString());
  if (!config.enabled || !config.channelId || !userId) return {state, result: {type: "ignore"}};

  const expected = state.current + 1;
  const got = parseCount(msg?.content);
  let reason = null;
  if (got === null) reason = "text";
  else if (!config.allowSameUserTwice && state.lastUserId && state.lastUserId === userId) reason = "same_user";
  else if (got !== expected) reason = "wrong_number";

  if (!reason) {
    state.current = expected;
    state.lastUserId = userId;
    state.lastMessageId = messageId;
    state.totalCorrect += 1;
    let newRecord = false;
    if (expected > state.record) { state.record = expected; state.recordAt = at; newRecord = true; }
    return {state, result: {type: "ok", reaction: config.successEmoji, count: expected, newRecord}};
  }

  // Text, der nicht als Fehler zählt: nur ❌, Reihe bleibt unverändert, keine Meldung.
  if (reason === "text" && !config.textCountsAsError) {
    return {state, result: {type: "error", reason, reaction: config.errorEmoji, counted: false}};
  }

  state.totalErrors += 1;
  state.lastError = {at, userId, expected, got: got === null ? String(msg?.content ?? "").trim().slice(0, 40) : String(got), reason};
  const recordBefore = state.record;
  if (config.onError === "reset") {
    pushEvent(state, {at, type: "reset", userId, expected, reachedCount: state.current, reason});
    state.current = 0;
    state.lastUserId = null;
    state.lastMessageId = null;
  } else {
    pushEvent(state, {at, type: "error", userId, expected, reason});
  }
  const tpl = config.onError === "reset"
    ? (reason === "same_user" ? config.resetSameUserMessage : config.resetMessage)
    : (reason === "same_user" ? config.continueSameUserMessage : config.continueMessage);
  const message = config.announceErrors ? renderTemplate(tpl, {
    user: `<@${userId}>`, expected, count: expected - 1, next: state.current + 1, record: recordBefore, got: got === null ? "" : got
  }) : null;
  return {state, result: {type: "error", reason, reaction: config.errorEmoji, counted: true, message}};
}

// Die zuletzt richtig gezählte Nachricht wurde gelöscht (kind "delete") oder ihr Inhalt geändert (kind "edit").
// Der Zählstand bleibt; nur ein Hinweis, damit niemand durcheinanderkommt.
function evaluateRemoval(stateIn, configIn, {messageId, kind, content, at} = {}) {
  const config = normalizeCountingConfig(configIn);
  const state = normalizeCountingState(stateIn);
  const id = cleanId(messageId);
  if (!config.enabled || !id || id !== state.lastMessageId) return {state, notice: null};
  if (kind === "edit") {
    if (content === undefined || content === null) return {state, notice: null}; // keine Inhaltsänderung
    if (parseCount(content) === state.current) return {state, notice: null};
  }
  const userId = state.lastUserId;
  state.lastMessageId = null; // nur einmal melden
  pushEvent(state, {at: String(at || new Date().toISOString()), type: kind === "edit" ? "edited" : "deleted", userId, count: state.current});
  const message = config.announceRemoved && userId ? renderTemplate(config.removedMessage, {
    user: `<@${userId}>`, count: state.current, expected: state.current + 1, next: state.current + 1, record: state.record, got: ""
  }) : null;
  return {state, notice: message};
}

// Manuelle Korrektur aus dem Control Center: Zählstand setzen (z. B. nach einer Panne) oder Rekord zurücksetzen.
function setCurrent(stateIn, value, {at, actor} = {}) {
  const state = normalizeCountingState(stateIn);
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0 || n > MAX_COUNT) throw new Error("Ungültiger Zählstand.");
  state.current = n;
  state.lastUserId = null;
  state.lastMessageId = null;
  if (n > state.record) { state.record = n; state.recordAt = String(at || new Date().toISOString()); }
  pushEvent(state, {at: String(at || new Date().toISOString()), type: "set", count: n, actor: String(actor || "").slice(0, 60)});
  return state;
}

// 9.30.1: Wiederherstellen aus dem Backup (Variante A, Mario 02.12.2026): Rekord, Summen und Verlauf aus dem Backup;
// den Zählstand nur, wenn er höher ist als der laufende – ein altes Backup wirft eine laufende Reihe nicht zurück.
// Letzte Person und letzte Nachricht werden immer geleert (gehören zu Nachrichten nach dem Backup).
function mergeRestoredState(currentIn, backupIn, {at} = {}) {
  const cur = normalizeCountingState(currentIn), bak = normalizeCountingState(backupIn);
  const current = Math.max(cur.current, bak.current);
  const out = normalizeCountingState({
    ...bak,
    current,
    lastUserId: null,
    lastMessageId: null,
    record: Math.max(bak.record, current)
  });
  if (out.record > bak.record) out.recordAt = cur.recordAt || bak.recordAt;
  pushEvent(out, {at: String(at || new Date().toISOString()), type: "restore", count: current, keptRunning: cur.current > bak.current});
  return out;
}

module.exports = {
  mergeRestoredState,
  DEFAULT_COUNTING_CONFIG, DEFAULT_COUNTING_STATE, MAX_COUNT,
  normalizeCountingConfig, normalizeCountingState, parseCount, renderTemplate, evaluateCount, evaluateRemoval, setCurrent
};
