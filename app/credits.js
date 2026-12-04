"use strict";
// 9.32.0 · Abspann („Danke fürs Zuschauen“): sammelt während eines Streams neue Abos/Verlängerungen (inkl. Geschenk-Empfänger),
// Abo-Verschenker, Follower, Raids und Bits und zeigt sie als rollenden Text ohne Hintergrund (OBS-Browserquelle).
// Eine neue Sammlung beginnt mit dem Streamstart (stream.online), per Knopf oder automatisch nach einer längeren Pause.
const fs = require("fs");
const crypto = require("crypto");

const SECTIONS = Object.freeze(["subs", "gifters", "followers", "raids", "bits"]);
const DEFAULT_CONFIG = Object.freeze({
  title: "DANKE FÜRS ZUSCHAUEN", subtitle: "💜 💜 💜", supportTitle: "✨ DANKE FÜR EUREN SUPPORT ✨", footer: "!socials",
  sections: Object.freeze({ subs: true, gifters: true, followers: true, raids: true, bits: true }),
  labels: Object.freeze({ subs: "SUBS", gifters: "SUB-GESCHENKE", followers: "FOLLOWER", raids: "RAIDS", bits: "BITS" }),
  showCounts: true, emptyText: "", hideEmptySections: true,
  speed: 60, columns: 2, fontScale: 100, textColor: "#ffffff", accentColor: "#e8c98a", nameColor: "#d8d8e0",
  endBehavior: "stop", startDelaySeconds: 1, autoResetHours: 16, excludeLogins: []
});

function createCredits({ file, storage = null, storageKey = "credits", audit = () => {}, publicBaseUrl = "" }) {
  let tx = Promise.resolve();
  const nowIso = () => new Date().toISOString();
  const clampInt = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : def; };
  const color = (v, def) => (/^#[0-9a-f]{6}$/i.test(String(v || "")) ? String(v).toLowerCase() : def);
  const text = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  const login = (v) => String(v || "").trim().toLowerCase().replace(/^@/, "").replace(/[^a-z0-9_]/g, "").slice(0, 40);
  const newSession = (source) => ({ id: `cr_${crypto.randomBytes(6).toString("hex")}`, startedAt: nowIso(), source, lastEventAt: null });
  const emptyEntries = () => ({ subs: [], gifters: [], followers: [], raids: [], bits: [] });

  function normalizeConfig(c) {
    const x = { ...DEFAULT_CONFIG, ...(c && typeof c === "object" ? c : {}) };
    const sec = { ...DEFAULT_CONFIG.sections, ...(x.sections || {}) }, lab = { ...DEFAULT_CONFIG.labels, ...(x.labels || {}) };
    return {
      title: text(x.title, 80), subtitle: text(x.subtitle, 80), supportTitle: text(x.supportTitle, 80), footer: text(x.footer, 120),
      sections: Object.fromEntries(SECTIONS.map(k => [k, sec[k] !== false])),
      labels: Object.fromEntries(SECTIONS.map(k => [k, text(lab[k], 40) || DEFAULT_CONFIG.labels[k]])),
      showCounts: x.showCounts !== false, emptyText: text(x.emptyText, 80), hideEmptySections: x.hideEmptySections !== false,
      speed: clampInt(x.speed, 10, 400, 60), columns: clampInt(x.columns, 1, 3, 2), fontScale: clampInt(x.fontScale, 50, 250, 100),
      textColor: color(x.textColor, DEFAULT_CONFIG.textColor), accentColor: color(x.accentColor, DEFAULT_CONFIG.accentColor), nameColor: color(x.nameColor, DEFAULT_CONFIG.nameColor),
      endBehavior: ["stop", "out", "loop"].includes(x.endBehavior) ? x.endBehavior : "stop",
      startDelaySeconds: clampInt(x.startDelaySeconds, 0, 60, 1), autoResetHours: clampInt(x.autoResetHours, 0, 72, 16),
      excludeLogins: [...new Set((Array.isArray(x.excludeLogins) ? x.excludeLogins : String(x.excludeLogins || "").split(/[\s,;]+/)).map(login).filter(Boolean))].slice(0, 100)
    };
  }
  const defaults = () => ({ schema: 1, config: normalizeConfig({}), session: newSession("install"), entries: emptyEntries(), seen: {} });
  function normalize(s) {
    s = s && typeof s === "object" ? s : {};
    const e = s.entries && typeof s.entries === "object" ? s.entries : {};
    return {
      schema: 1, config: normalizeConfig(s.config), session: s.session && s.session.id ? s.session : newSession("install"),
      entries: Object.fromEntries(SECTIONS.map(k => [k, Array.isArray(e[k]) ? e[k].filter(x => x && x.name).slice(0, 500) : []])),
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
    const keys = Object.keys(s.seen); if (keys.length > 2000) for (const k of keys.slice(0, keys.length - 2000)) delete s.seen[k];
    if (storage?.enabled) storage.putDocument(storageKey, s);
    else if (file) { const tmp = `${file}.tmp-${process.pid}-${Date.now()}`; fs.writeFileSync(tmp, JSON.stringify(s, null, 2)); fs.renameSync(tmp, file); }
    return s;
  };
  function transact(fn) { const job = tx.then(async () => { const s = read(); const out = await fn(s); write(s); return out; }); tx = job.catch(() => {}); return job; }

  function resetSession(s, source) { s.session = newSession(source); s.entries = emptyEntries(); s.seen = {}; }
  // Ohne Streamstart-Ereignis: lange Pause seit dem letzten Eintrag = neuer Stream.
  function maybeAutoReset(s) {
    const h = s.config.autoResetHours; if (!h) return;
    const last = Date.parse(s.session.lastEventAt || s.session.startedAt || 0);
    if (Number.isFinite(last) && Date.now() - last > h * 3600000) resetSession(s, "auto");
  }
  // Einträge: je Abschnitt eine Zeile pro Person; Mengen (Geschenke, Bits, Raid-Zuschauer, Monate) werden zusammengeführt.
  function upsert(s, section, who, patch = {}, add = {}) {
    const l = login(who.login || who.name), name = text(who.name || who.login, 40);
    if (!name) return false;
    if (l && s.config.excludeLogins.includes(l)) return false;
    const list = s.entries[section];
    let e = list.find(x => (l && x.login === l) || (!l && x.name === name));
    if (!e) { e = { login: l || null, name, at: nowIso() }; list.push(e); }
    Object.assign(e, patch);
    for (const [k, v] of Object.entries(add)) e[k] = Number(e[k] || 0) + Number(v || 0);
    return true;
  }

  // kind: follow | raid | notice | bits | online
  function handle(kind, ev, metadata = {}) {
    return transact(async (s) => {
      const id = String(metadata?.message_id || "");
      if (id) { if (s.seen[id]) return { decision: "duplicate" }; s.seen[id] = nowIso(); }
      if (kind === "online") { resetSession(s, "stream-online"); audit("system", "credits.session", { source: "stream-online" }); return { decision: "new-session" }; }
      maybeAutoReset(s);
      let changed = false;
      if (kind === "follow") changed = upsert(s, "followers", { login: ev?.user_login, name: ev?.user_name || ev?.user_login });
      else if (kind === "raid") changed = upsert(s, "raids", { login: ev?.from_broadcaster_user_login, name: ev?.from_broadcaster_user_name || ev?.from_broadcaster_user_login }, {}, { viewers: clampInt(ev?.viewers, 0, 1e7, 0) });
      else if (kind === "bits") changed = upsert(s, "bits", { login: ev?.chatter_user_login, name: ev?.chatter_user_name || ev?.chatter_user_login }, {}, { bits: clampInt(ev?.bits, 0, 1e7, 0) });
      else if (kind === "notice") {
        const t = ev?.notice_type, anon = ev?.chatter_is_anonymous === true;
        const chatter = anon ? { name: "Anonym" } : { login: ev?.chatter_user_login, name: ev?.chatter_user_name || ev?.chatter_user_login };
        if (t === "sub") changed = upsert(s, "subs", chatter, { months: 1, tier: ev?.sub?.sub_tier || null });
        else if (t === "resub") changed = upsert(s, "subs", chatter, { months: clampInt(ev?.resub?.cumulative_months, 1, 1000, 1), tier: ev?.resub?.sub_tier || null });
        else if (t === "sub_gift") {
          const g = ev?.sub_gift || {};
          changed = upsert(s, "subs", { login: g.recipient_user_login, name: g.recipient_user_name || g.recipient_user_login }, { months: 1, gift: true, tier: g.sub_tier || null });
          // Einzelnes Geschenk (nicht Teil eines Community-Geschenks) zählt beim Verschenker.
          if (!g.community_gift_id) changed = upsert(s, "gifters", chatter, {}, { gifts: 1 }) || changed;
        } else if (t === "community_sub_gift") changed = upsert(s, "gifters", chatter, {}, { gifts: clampInt(ev?.community_sub_gift?.total, 1, 1000, 1) });
      }
      if (changed) s.session.lastEventAt = nowIso();
      return { decision: changed ? "added" : "ignored" };
    });
  }

  function publicStateFrom(s) {
    const c = s.config;
    const fmt = { subs: e => (c.showCounts && e.months > 1 ? `${e.name} · ${e.months} Monate` : e.name), gifters: e => (c.showCounts ? `${e.name} · ${e.gifts}×` : e.name),
      followers: e => e.name, raids: e => (c.showCounts && e.viewers ? `${e.name} · ${e.viewers}` : e.name), bits: e => (c.showCounts ? `${e.name} · ${e.bits}` : e.name) };
    const sort = { gifters: (a, b) => b.gifts - a.gifts, bits: (a, b) => b.bits - a.bits, raids: (a, b) => (b.viewers || 0) - (a.viewers || 0) };
    const sections = SECTIONS.filter(k => c.sections[k]).map(k => ({ key: k, label: c.labels[k], names: [...s.entries[k]].sort(sort[k] || (() => 0)).map(fmt[k]) }))
      .filter(x => x.names.length || !c.hideEmptySections);
    return { exists: true, sessionId: s.session.id, startedAt: s.session.startedAt, title: c.title, subtitle: c.subtitle, supportTitle: c.supportTitle, footer: c.footer, emptyText: c.emptyText,
      sections, style: { speed: c.speed, columns: c.columns, fontScale: c.fontScale, textColor: c.textColor, accentColor: c.accentColor, nameColor: c.nameColor, endBehavior: c.endBehavior, startDelaySeconds: c.startDelaySeconds } };
  }
  function getPublicState({ test = false } = {}) {
    const s = read();
    if (!test) return publicStateFrom(s);
    // Vorschau mit Beispielnamen; der echte Zustand bleibt unverändert.
    const demo = { ...s, entries: {
      subs: [{ name: "Nachtfuchs89", months: 1 }, { name: "KaffeeHeld", months: 14 }, { name: "PixelPionier", months: 1, gift: true }],
      gifters: [{ name: "Rheinblick", gifts: 5 }], followers: ["Wolke7", "NordlichtTim", "Leuchtspur", "Kanalblick", "Frühstarter", "EchoWerk", "NovaKai"].map(name => ({ name })),
      raids: [{ name: "Herzsignal", viewers: 42 }], bits: [{ name: "Frühstarter", bits: 500 }] } };
    return publicStateFrom(demo);
  }
  function getAdminState() {
    const s = read(), base = typeof publicBaseUrl === "function" ? publicBaseUrl() : publicBaseUrl;
    return { config: s.config, session: s.session, entries: s.entries, counts: Object.fromEntries(SECTIONS.map(k => [k, s.entries[k].length])),
      overlayUrl: base ? `${base}/credits/overlay` : "/credits/overlay" };
  }
  const updateConfig = (body, actor) => transact(async (s) => {
    s.config = normalizeConfig({ ...s.config, ...(body || {}), sections: { ...s.config.sections, ...((body && body.sections) || {}) }, labels: { ...s.config.labels, ...((body && body.labels) || {}) } });
    audit(actor, "credits.config", { section: "credits" });
    return getAdminStateFrom(s);
  });
  function getAdminStateFrom(s) { const base = typeof publicBaseUrl === "function" ? publicBaseUrl() : publicBaseUrl; return { config: s.config, session: s.session, entries: s.entries, counts: Object.fromEntries(SECTIONS.map(k => [k, s.entries[k].length])), overlayUrl: base ? `${base}/credits/overlay` : "/credits/overlay" }; }
  const action = (name, body, actor) => transact(async (s) => {
    if (name === "reset") { resetSession(s, "manual"); audit(actor, "credits.reset", { section: "credits" }); }
    else if (name === "remove") {
      const sec = String(body?.section || ""); if (!SECTIONS.includes(sec)) throw new Error("Unbekannter Abschnitt.");
      const i = clampInt(body?.index, -1, 9999, -1); if (i < 0 || i >= s.entries[sec].length) throw new Error("Eintrag nicht gefunden.");
      s.entries[sec].splice(i, 1); audit(actor, "credits.remove", { section: "credits", list: sec });
    } else if (name === "add") {
      const sec = String(body?.section || ""); if (!SECTIONS.includes(sec)) throw new Error("Unbekannter Abschnitt.");
      const name2 = text(body?.name, 40); if (!name2) throw new Error("Bitte einen Namen angeben.");
      upsert(s, sec, { name: name2, login: body?.login || name2 }, {}, sec === "gifters" ? { gifts: clampInt(body?.amount, 1, 1000, 1) } : sec === "bits" ? { bits: clampInt(body?.amount, 1, 1e7, 100) } : sec === "raids" ? { viewers: clampInt(body?.amount, 0, 1e7, 0) } : {});
      audit(actor, "credits.add", { section: "credits", list: sec });
    } else throw new Error("Unbekannte Aktion.");
    return getAdminStateFrom(s);
  });

  function exportBackup() { const s = read(); return { schema: 1, config: s.config }; }
  function validateBackup(d) { if (!d || typeof d !== "object" || !d.config || typeof d.config !== "object") throw new Error("Abspann-Daten im Backup sind ungültig."); }
  const restoreBackup = (d) => { validateBackup(d); return transact(async (s) => { s.config = normalizeConfig(d.config); }); };

  return { handle, getPublicState, getAdminState, updateConfig, action, exportBackup, validateBackup, restoreBackup, readState: read };
}

module.exports = { createCredits, SECTIONS, DEFAULT_CONFIG };
