"use strict";
// 9.38.1: Kanalpunkte-Einlösungen im Control Center. Je Belohnung wählbar: Alert im OBS-Overlay und/oder Eintrag in der
// Aufgabenliste (Knöpfe „erledigt“ und „ablehnen“, die Twitch die Einlösung als FULFILLED oder CANCELED melden).
// Alles Twitch-Seitige kommt als Funktion hinein (setStatus, fetchOpen) und ist ohne Twitch testbar.
// Die Zuschauereingabe (user_input) einer Einlösung wird nirgends gespeichert oder weitergegeben.
const { createSseLimiter, rejectTooMany } = require("../shared/sse-limits");
const alertMedia = require("./alert-media");

const ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const DEFAULT_CONFIG = Object.freeze({ durationSeconds: 8 });
const DEFAULT_RULE = Object.freeze({ alert: true, task: false, text: "" });
const LIMITS = Object.freeze({ textMax: 80, nameMax: 48, titleMax: 45, openMax: 200, doneMax: 100, seenMax: 400, queueMax: 12 });
const OUTCOMES = Object.freeze({ done: "done", rejected: "rejected" });

const fail = (message, status = 400) => { const e = new Error(message); e.status = status; return e; };
const cleanText = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

function renderMessage(template, { user, title, cost }) {
  const t = cleanText(template, LIMITS.textMax);
  if (!t) return `${user} hat „${title}“ eingelöst`;
  return t.replaceAll("{user}", user).replaceAll("{reward}", title).replaceAll("{cost}", String(cost)).slice(0, 160);
}

function createRewardActions({ read, write, now = () => Date.now(), setStatus, fetchOpen, audit = () => {} }) {
  const raw = (() => { try { return read() || {}; } catch { return {}; } })();
  let config = { ...DEFAULT_CONFIG };
  if (Number.isInteger(raw.config?.durationSeconds) && raw.config.durationSeconds >= 5 && raw.config.durationSeconds <= 20) config.durationSeconds = raw.config.durationSeconds;
  const rules = {};
  for (const [id, r] of Object.entries(raw.rules && typeof raw.rules === "object" ? raw.rules : {})) {
    if (ID_RE.test(id)) rules[id] = { alert: r?.alert === true, task: r?.task === true, text: cleanText(r?.text, LIMITS.textMax) };
    const m = r?.media;   // 9.38.2: Datei für den Alert (Bild, Video, Ton)
    if (rules[id] && m && alertMedia.FILE_RE.test(String(m.file || ""))) rules[id].media = { file: m.file, kind: alertMedia.kindForFile(m.file), bytes: Math.max(0, Number(m.bytes) || 0), name: cleanText(m.name, 60) };
  }
  let tasks = Array.isArray(raw.tasks) ? raw.tasks.filter(t => t && ID_RE.test(String(t.id || ""))).map(t => ({
    id: String(t.id), rewardId: String(t.rewardId || ""), title: cleanText(t.title, LIMITS.titleMax), cost: Number(t.cost) || 0,
    user: cleanText(t.user, LIMITS.nameMax), at: String(t.at || ""), status: ["open", "done", "rejected"].includes(t.status) ? t.status : "open",
    doneAt: t.doneAt ? String(t.doneAt) : null, doneBy: t.doneBy ? cleanText(t.doneBy, 48) : null
  })) : [];
  let seen = Array.isArray(raw.seen) ? raw.seen.map(String).filter(x => ID_RE.test(x)).slice(-LIMITS.seenMax) : [];
  const busy = new Set();
  const clients = new Set();
  const sseLimiter = createSseLimiter({ max: 20, perIp: 4 });
  let nextId = 0;

  const iso = () => new Date(now()).toISOString();
  function persist() {
    const open = tasks.filter(t => t.status === "open").slice(-LIMITS.openMax);
    const finished = tasks.filter(t => t.status !== "open").slice(-LIMITS.doneMax);
    tasks = tasks.filter(t => open.includes(t) || finished.includes(t));
    seen = seen.slice(-LIMITS.seenMax);
    write({ config, rules, tasks, seen });
  }
  function broadcast(event, data) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) { try { if (res.writableLength > 65536) { clients.delete(res); res.end(); continue; } res.write(frame); } catch { clients.delete(res); } }
  }
  const getConfig = () => ({ ...config });
  const ruleFor = id => rules[id] || { ...DEFAULT_RULE };
  const mediaPayload = rule => (rule.media ? { url: `/rewards/media/${rule.media.file}`, kind: rule.media.kind } : null);
  const stillUsed = file => Object.values(rules).some(r => r.media?.file === file);
  function view() {
    const open = tasks.filter(t => t.status === "open").sort((a, b) => a.at.localeCompare(b.at));
    const finished = tasks.filter(t => t.status !== "open").sort((a, b) => String(b.doneAt || "").localeCompare(String(a.doneAt || ""))).slice(0, 15);
    return { config: getConfig(), rules: JSON.parse(JSON.stringify(rules)), defaultRule: { ...DEFAULT_RULE }, open, finished, openCount: open.length };
  }

  function configure(body) {
    const n = Number(body?.durationSeconds);
    if (!Number.isInteger(n) || n < 5 || n > 20) throw fail("Die Anzeigedauer muss zwischen 5 und 20 Sekunden liegen.");
    config = { ...config, durationSeconds: n };
    persist();
    broadcast("config", getConfig());
    return getConfig();
  }
  function setRule(rewardId, input) {
    const id = String(rewardId || "").trim();
    if (!ID_RE.test(id)) throw fail("Belohnung unbekannt.");
    if (typeof input?.alert !== "boolean" || typeof input?.task !== "boolean") throw fail("Alert und Aufgabe müssen explizit ein- oder ausgeschaltet sein.");
    rules[id] = { alert: input.alert, task: input.task, text: cleanText(input.text, LIMITS.textMax), ...(rules[id]?.media ? { media: rules[id].media } : {}) };
    persist();
    return { ...rules[id] };
  }
  // Liefert die Mediendatei, die danach von keiner Belohnung mehr gebraucht wird (zum Löschen vom Datenträger), sonst null.
  function removeRule(rewardId) {
    const id = String(rewardId || "").trim(), old = rules[id]?.media?.file || null;
    if (rules[id]) { delete rules[id]; persist(); }
    return old && !stillUsed(old) ? old : null;
  }
  // 9.38.2: Mediendatei einer Belohnung setzen (meta = Ergebnis von alertMedia.detect plus name) oder mit null entfernen.
  function setMedia(rewardId, meta) {
    const id = String(rewardId || "").trim();
    if (!ID_RE.test(id)) throw fail("Belohnung unbekannt.");
    if (!rules[id] && Object.keys(rules).length >= 100) throw fail("Es sind schon 100 Belohnungen eingerichtet.");
    const rule = rules[id] || (rules[id] = { ...DEFAULT_RULE });
    const old = rule.media?.file || null;
    if (meta) rule.media = { file: meta.file, kind: meta.kind, bytes: meta.bytes, name: cleanText(meta.name, 60) };
    else delete rule.media;
    persist();
    return { orphan: old && old !== rule.media?.file && !stillUsed(old) ? old : null, rule: { ...rule } };
  }

  // Eine Einlösung vom Twitch-Ereignis (channel.channel_points_custom_reward_redemption.add).
  function handleRedeem(payload) {
    const ev = payload?.event && typeof payload.event === "object" ? payload.event : {};
    const id = String(ev.id || "");
    const rewardId = String(ev.reward?.id || "");
    if (!ID_RE.test(id) || !ID_RE.test(rewardId)) return { alert: false, task: false, skipped: "ungültig" };
    if (seen.includes(id)) return { alert: false, task: false, skipped: "doppelt" };
    seen.push(id);
    const user = cleanText(ev.user_name || ev.user_login, LIMITS.nameMax) || "Jemand";
    const title = cleanText(ev.reward?.title, LIMITS.titleMax) || "Belohnung";
    const cost = Number.isFinite(Number(ev.reward?.cost)) ? Math.max(0, Math.trunc(Number(ev.reward.cost))) : 0;
    const rule = ruleFor(rewardId);
    let task = false, alert = false;
    // Aufgabe nur, solange Twitch die Einlösung offen führt; bei „sofort erledigt“ (fulfilled) kann nichts mehr gemeldet werden.
    if (rule.task && String(ev.status || "").toLowerCase() === "unfulfilled") {
      tasks.push({ id, rewardId, title, cost, user, at: iso(), status: "open", doneAt: null, doneBy: null });
      task = true;
    }
    if (rule.alert) {
      broadcast("alert", { id: ++nextId, user, title, cost, message: renderMessage(rule.text, { user, title, cost }), task, media: mediaPayload(rule) });
      alert = true;
    }
    persist();
    return { alert, task };
  }

  // „erledigt“ oder „ablehnen“: erst Twitch, dann die Liste. Bei Fehler bleibt die Aufgabe offen.
  async function resolve(taskId, outcome, actor) {
    const task = tasks.find(t => t.id === String(taskId || "") && t.status === "open");
    if (!task) throw fail("Diese Aufgabe gibt es nicht (mehr) oder sie ist schon erledigt.", 404);
    if (!OUTCOMES[outcome]) throw fail("Aktion unbekannt.");
    if (busy.has(task.id)) throw fail("Diese Aufgabe wird gerade bearbeitet.", 409);
    busy.add(task.id);
    try {
      await setStatus(task.rewardId, task.id, outcome, actor);
      task.status = OUTCOMES[outcome]; task.doneAt = iso(); task.doneBy = cleanText(actor, 48) || null;
      persist();
      audit(actor, outcome === "done" ? "rewards.task.done" : "rewards.task.rejected", { id: task.id, rewardId: task.rewardId });
      return view();
    } finally { busy.delete(task.id); }
  }
  // Ohne Twitch aus der Liste nehmen (z. B. wenn die Einlösung dort schon bearbeitet wurde).
  function dismiss(taskId, actor) {
    const task = tasks.find(t => t.id === String(taskId || "") && t.status === "open");
    if (!task) throw fail("Diese Aufgabe gibt es nicht (mehr).", 404);
    task.status = "done"; task.doneAt = iso(); task.doneBy = cleanText(actor, 48) || null;
    persist();
    audit(actor, "rewards.task.dismissed", { id: task.id, rewardId: task.rewardId });
    return view();
  }

  // Abgleich mit Twitch: verpasste offene Einlösungen nachtragen, bei Twitch schon bearbeitete schließen.
  async function syncOpen(actor) {
    const rewardIds = Object.entries(rules).filter(([, r]) => r.task).map(([id]) => id);
    let added = 0, closed = 0, failed = 0;
    for (const rid of rewardIds) {
      let list;
      try { list = await fetchOpen(rid); } catch { failed++; continue; }
      const openIds = new Set(list.map(x => x.id));
      for (const x of list) {
        if (tasks.some(t => t.id === x.id) || seen.includes(x.id)) continue;
        seen.push(x.id);
        tasks.push({ id: x.id, rewardId: rid, title: cleanText(x.title, LIMITS.titleMax) || "Belohnung", cost: Number(x.cost) || 0, user: cleanText(x.user, LIMITS.nameMax) || "Jemand", at: x.redeemedAt || iso(), status: "open", doneAt: null, doneBy: null });
        added++;
      }
      for (const t of tasks) if (t.status === "open" && t.rewardId === rid && !openIds.has(t.id)) { t.status = "done"; t.doneAt = iso(); t.doneBy = "Twitch"; closed++; }
    }
    persist();
    audit(actor, "rewards.task.sync", { added, closed, failed });
    return { ...view(), sync: { added, closed, failed } };
  }

  // Test-Alert; mit rewardId wie bei einer echten Einlösung dieser Belohnung (gespeicherter Text und gespeicherte Datei).
  function test(name, rewardId) {
    const user = cleanText(name, LIMITS.nameMax) || "Testperson";
    const rule = rewardId && rules[String(rewardId)] ? rules[String(rewardId)] : { ...DEFAULT_RULE };
    const title = "Beispiel-Belohnung", cost = 500;
    broadcast("alert", { id: ++nextId, user, title, cost, message: renderMessage(rule.text, { user, title, cost }), task: false, media: mediaPayload(rule) });
    return true;
  }
  function openCount() { return tasks.filter(t => t.status === "open").length; }
  function addSseClient(res, req, ip) {
    const release = sseLimiter.tryAcquire(ip);
    if (!release) return rejectTooMany(res);
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", "Connection": "keep-alive", "X-Accel-Buffering": "no" });
    res.write(`retry: 3000\nevent: config\ndata: ${JSON.stringify(getConfig())}\n\n`);
    clients.add(res);
    const timer = setInterval(() => { try { res.write(": ping\n\n"); } catch { cleanup(); } }, 25000);
    timer.unref?.();
    let done = false;
    function cleanup() { if (done) return; done = true; clearInterval(timer); clients.delete(res); release(); }
    req.on("close", cleanup);
    res.on("close", cleanup);
  }
  return { view, configure, getConfig, setRule, removeRule, setMedia, handleRedeem, resolve, dismiss, syncOpen, test, openCount, addSseClient };
}

module.exports = { createRewardActions, renderMessage, DEFAULT_RULE, LIMITS };
