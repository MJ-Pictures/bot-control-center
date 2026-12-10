"use strict";
// 9.35.0 · Chat-Karte: Zuschauer schreiben Ländercode + Postleitzahl in den Twitch-Chat („Moin aus DE50968“) und erscheinen
// mit ihrem Profilbild auf einer Karte (OBS-Browserquelle). Der Twitch-Bot erkennt die Angabe und meldet nur Treffer.
//  - Jeder Stream beginnt von vorn (stream.online, Knopf). Einträge werden spätestens nach 16 Stunden gelöscht (Mario, 09.12.2026).
//  - Postleitzahlen → Koordinaten offline aus GeoNames (CC BY 4.0), je Land einmal geladen und unter /data/chat-map gespeichert.
//  - Kartenkacheln holt der Server einmal und hält sie vor (OpenStreetMap-Nutzungsregeln); die OBS-Quelle lädt nur vom eigenen Server.
//  - Öffentlich (Overlay) sind nur Koordinaten des PLZ-Gebiets, Profilbild und Anfangsbuchstabe – keine PLZ, kein Name.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { createSseLimiter, rejectTooMany } = require("../shared/sse-limits");
const { COUNTRY_RULES, COUNTRY_NAMES, DEFAULT_COUNTRIES, parseGeonamesText, readZipEntry } = require("../shared/chat-map-core");

const MAX_RETENTION_HOURS = 16;
const POSITIONS = Object.freeze(["top-left", "top-right", "bottom-left", "bottom-right"]);
const DEFAULT_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const DEFAULT_TICKER = "Trag dich auf der Karte ein: Ländercode und Postleitzahl in den Chat, z. B. DE50968. Freiwillig – gezeigt wird nur dein Profilbild und dein Postleitzahl-Gebiet, nach spätestens 16 Stunden ist alles gelöscht.";
const DEFAULT_CONFIG = Object.freeze({
  countries: DEFAULT_COUNTRIES, retentionHours: MAX_RETENTION_HOURS,
  centerLat: 51.2, centerLon: 10.4, zoom: 6,
  markerSize: 44, clusterRadius: 48, borderColor: "#d32f2f", clusterColor: "#5fae3e", mapDim: 0,
  showStats: true, statsTitle: "STATISTIK", totalLabel: "Gesamt", showCountries: true, statsPosition: "top-right",
  tileUrl: DEFAULT_TILE_URL, attribution: "© OpenStreetMap-Mitwirkende", excludeLogins: [],
  // Kamerafahrt (Mario, 09.12.2026): Einträge außerhalb des Ausschnitts immer anfliegen, im Ausschnitt jeden n-ten;
  // danach zurück zur Gesamtansicht. Höchstens eine Fahrt je Pause, damit die Karte bei vielen Einträgen ruhig bleibt.
  flyEnabled: true, flyEveryN: 5, flyHoldSeconds: 6, flyCloseZoom: 9, flyCooldownSeconds: 15,
  // 9.36.1: Laufleiste unten im Overlay mit Anleitung und Datenschutz-Hinweis (Mario, 10.12.2026).
  tickerEnabled: true, tickerText: DEFAULT_TICKER, tickerSpeed: 120, tickerColor: "#ffffff", tickerBackground: "#1f2a1a"
});
// Zoombereich, den das Overlay (und damit der Kachel-Zwischenspeicher) nutzen darf.
function zoomRange(c) {
  const far = Math.max(2, Math.min(c.zoom, 5)), lo = Math.max(2, Math.min(c.zoom - 1, far - 1));
  const hi = Math.min(12, Math.max(c.zoom + 1, c.flyEnabled ? c.flyCloseZoom : 0));
  return { min: lo, max: hi, far };
}
const POSTCODE_URL = cc => `https://download.geonames.org/export/zip/${cc}.zip`;

function createChatMap({ file, dataDir, storage = null, storageKey = "chatMap", audit = () => {}, publicBaseUrl = "", lookupUser = async () => null,
  fetchImpl = (...a) => fetch(...a), userAgent = "BotControlCenter", now = () => Date.now(), log = console, timers = true }) {
  const clients = new Set();
  const sseLimiter = createSseLimiter({ max: 30, perIp: 8 });
  const mapDir = path.join(dataDir, "chat-map"), tileDir = path.join(mapDir, "tiles");
  let tx = Promise.resolve();
  const nowIso = () => new Date(now()).toISOString();
  const clampInt = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : def; };
  const clampNum = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def; };
  const color = (v, def) => (/^#[0-9a-f]{6}$/i.test(String(v || "")) ? String(v).toLowerCase() : def);
  const text = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  const login = (v) => String(v || "").trim().toLowerCase().replace(/^@/, "").replace(/[^a-z0-9_]/g, "").slice(0, 40);
  const newSession = (source) => ({ id: `cm_${crypto.randomBytes(6).toString("hex")}`, startedAt: nowIso(), source });

  // Nur https-Adressen mit {z}/{x}/{y}, ohne Zugangsdaten und ohne IP-Adresse oder lokalen Namen als Ziel.
  function tileUrlOk(v) {
    const s = String(v || "").trim();
    if (s.length > 300 || !/\{z\}/.test(s) || !/\{x\}/.test(s) || !/\{y\}/.test(s)) return false;
    try {
      const u = new URL(s.replace(/\{[xyz]\}/g, "0"));
      if (u.protocol !== "https:" || u.username || u.password) return false;
      const h = u.hostname.toLowerCase();
      if (!h.includes(".") || /^[0-9.]+$/.test(h) || h.includes(":") || h.endsWith(".local") || h.endsWith(".internal") || h === "localhost") return false;
      return true;
    } catch { return false; }
  }
  function normalizeConfig(c) {
    const x = { ...DEFAULT_CONFIG, ...(c && typeof c === "object" ? c : {}) };
    const list = Array.isArray(x.countries) ? x.countries : String(x.countries || "").split(/[\s,;]+/);
    const countries = [...new Set(list.map(v => String(v || "").trim().toUpperCase()).filter(v => COUNTRY_RULES[v]))].slice(0, 30);
    return {
      countries: countries.length ? countries : [...DEFAULT_COUNTRIES],
      retentionHours: clampInt(x.retentionHours, 1, MAX_RETENTION_HOURS, MAX_RETENTION_HOURS),
      centerLat: clampNum(x.centerLat, -80, 80, DEFAULT_CONFIG.centerLat), centerLon: clampNum(x.centerLon, -180, 180, DEFAULT_CONFIG.centerLon),
      zoom: clampInt(x.zoom, 2, 10, DEFAULT_CONFIG.zoom),
      markerSize: clampInt(x.markerSize, 20, 120, DEFAULT_CONFIG.markerSize), clusterRadius: clampInt(x.clusterRadius, 0, 200, DEFAULT_CONFIG.clusterRadius),
      borderColor: color(x.borderColor, DEFAULT_CONFIG.borderColor), clusterColor: color(x.clusterColor, DEFAULT_CONFIG.clusterColor),
      mapDim: clampInt(x.mapDim, 0, 80, 0),
      showStats: x.showStats !== false, statsTitle: text(x.statsTitle, 40), totalLabel: text(x.totalLabel, 30) || "Gesamt", showCountries: x.showCountries !== false,
      statsPosition: POSITIONS.includes(x.statsPosition) ? x.statsPosition : "top-right",
      tileUrl: tileUrlOk(x.tileUrl) ? String(x.tileUrl).trim() : DEFAULT_TILE_URL,
      attribution: text(x.attribution, 120) || DEFAULT_CONFIG.attribution,
      excludeLogins: [...new Set((Array.isArray(x.excludeLogins) ? x.excludeLogins : String(x.excludeLogins || "").split(/[\s,;]+/)).map(login).filter(Boolean))].slice(0, 100),
      flyEnabled: x.flyEnabled !== false, flyEveryN: clampInt(x.flyEveryN, 1, 50, 5), flyHoldSeconds: clampInt(x.flyHoldSeconds, 2, 30, 6),
      flyCloseZoom: clampInt(x.flyCloseZoom, 6, 12, 9), flyCooldownSeconds: clampInt(x.flyCooldownSeconds, 5, 300, 15),
      tickerEnabled: x.tickerEnabled !== false, tickerText: text(x.tickerText, 400), tickerSpeed: clampInt(x.tickerSpeed, 30, 400, 120),
      tickerColor: color(x.tickerColor, DEFAULT_CONFIG.tickerColor), tickerBackground: color(x.tickerBackground, DEFAULT_CONFIG.tickerBackground)
    };
  }
  const defaults = () => ({ schema: 1, config: normalizeConfig({}), session: newSession("install"), entries: [], seen: {} });
  function normalize(s) {
    s = s && typeof s === "object" ? s : {};
    return { schema: 1, config: normalizeConfig(s.config), session: s.session && s.session.id ? s.session : newSession("install"),
      entries: Array.isArray(s.entries) ? s.entries.filter(e => e && e.uid && Number.isFinite(e.lat) && Number.isFinite(e.lon)).slice(0, 5000) : [],
      seen: s.seen && typeof s.seen === "object" && !Array.isArray(s.seen) ? s.seen : {} };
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
  function transact(fn) { const job = tx.then(async () => { const s = read(); const out = await fn(s); write(s); setImmediate(() => broadcast(s)); return out; }); tx = job.catch(() => {}); return job; }

  // Datenschutz: Einträge, die älter als die Aufbewahrungszeit (höchstens 16 Std.) sind, werden entfernt.
  function expire(s) {
    const limit = now() - s.config.retentionHours * 3600000, before = s.entries.length;
    s.entries = s.entries.filter(e => Date.parse(e.at) > limit);
    for (const [k, t] of Object.entries(s.seen)) if (Date.parse(t) <= limit) delete s.seen[k];
    return before - s.entries.length;
  }
  function resetSession(s, source) { s.session = newSession(source); s.entries = []; s.seen = {}; }

  // ---- Postleitzahlen (GeoNames) ----
  const postcodes = new Map();    // cc -> {codes, count, loadedAt}
  const loading = new Map();      // cc -> Promise
  const loadErrors = new Map();   // cc -> {error, at}
  const pending = new Map();      // cc -> [{payload, metadata}] wartet auf das Laden
  const pcFile = cc => path.join(mapDir, `postcodes-${cc}.json`);
  function datasetFor(cc) {
    if (postcodes.has(cc)) return postcodes.get(cc);
    try {
      const f = pcFile(cc);
      if (!fs.existsSync(f)) return null;
      const d = JSON.parse(fs.readFileSync(f, "utf8"));
      if (!d || d.cc !== cc || !d.codes || typeof d.codes !== "object") return null;
      const ds = { codes: d.codes, count: Object.keys(d.codes).length, loadedAt: d.loadedAt || null };
      postcodes.set(cc, ds); return ds;
    } catch { return null; }
  }
  function loadCountry(cc, { force = false } = {}) {
    if (!COUNTRY_RULES[cc]) return Promise.reject(new Error(`Land ${cc} wird nicht unterstützt.`));
    if (!force && datasetFor(cc)) return Promise.resolve(datasetFor(cc));
    if (loading.has(cc)) return loading.get(cc);
    const err = loadErrors.get(cc);
    if (!force && err && now() - err.at < 15 * 60000) return Promise.reject(new Error(err.error)); // nicht im Sekundentakt erneut versuchen
    const job = (async () => {
      const r = await fetchImpl(POSTCODE_URL(cc), { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(90000) });
      if (!r.ok) throw new Error(`GeoNames antwortet mit HTTP ${r.status}.`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 60 * 1024 * 1024) throw new Error("Datei zu groß.");
      const codes = parseGeonamesText(readZipEntry(buf, `${cc}.txt`).toString("utf8"), cc);
      const count = Object.keys(codes).length;
      if (!count) throw new Error("Keine Postleitzahlen gefunden.");
      fs.mkdirSync(mapDir, { recursive: true });
      const loadedAt = nowIso(), tmp = `${pcFile(cc)}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify({ cc, source: "GeoNames (CC BY 4.0)", loadedAt, codes })); fs.renameSync(tmp, pcFile(cc));
      const ds = { codes, count, loadedAt }; postcodes.set(cc, ds); loadErrors.delete(cc);
      return ds;
    })();
    loading.set(cc, job);
    job.then(() => {
      const waiting = pending.get(cc) || []; pending.delete(cc);
      for (const w of waiting) handle("entry", w.payload, w.metadata).catch(() => {});
    }, (e) => { loadErrors.set(cc, { error: String(e?.message || e).slice(0, 200), at: now() }); pending.delete(cc); try { log.warn(`⚠️ Chat-Karte: Postleitzahlen ${cc} nicht geladen: ${e?.message || e}`); } catch {} })
      .finally(() => loading.delete(cc));
    return job;
  }
  function lookup(cc, pc) { const ds = datasetFor(cc); if (!ds) return undefined; const v = ds.codes[pc]; return v ? { lat: v[0], lon: v[1], place: v[2] || "" } : null; }

  // ---- Profilbilder (Twitch), kurz zwischengespeichert ----
  const avatarCache = new Map();
  async function avatarFor(uid) {
    const c = avatarCache.get(uid);
    if (c && now() - c.at < 6 * 3600000) return c.url;
    let url = null;
    try { const u = await lookupUser(uid); url = /^https:\/\/static-cdn\.jtvnw\.net\/[^\s"'<>]+$/.test(String(u?.avatar || "")) ? String(u.avatar) : null; } catch {}
    if (avatarCache.size > 2000) avatarCache.clear();
    avatarCache.set(uid, { url, at: now() });
    return url;
  }

  // kind: entry | online
  async function handle(kind, payload, metadata = {}) {
    if (kind === "online") return transact(async (s) => { resetSession(s, "stream-online"); audit("system", "chat-map.session", { section: "chatMap", source: "stream-online" }); return { decision: "new-session" }; });
    if (kind !== "entry") return { decision: "ignored" };
    const ev = payload || {};
    const uid = String(ev.user_id || "").replace(/[^0-9]/g, "").slice(0, 20), cc = String(ev.country || "").toUpperCase(), pc = String(ev.postcode || "").replace(/[^0-9]/g, "");
    if (!uid || !COUNTRY_RULES[cc] || pc.length !== COUNTRY_RULES[cc]) return { decision: "invalid" };
    const cfg = read().config;
    if (!cfg.countries.includes(cc)) return { decision: "country-off" };
    if (cfg.excludeLogins.includes(login(ev.user_login))) return { decision: "excluded" };
    let place = lookup(cc, pc);
    if (place === undefined) {   // Land noch nicht geladen: kurz warten lassen und laden
      const list = pending.get(cc) || []; if (list.length < 200) list.push({ payload, metadata }); pending.set(cc, list);
      loadCountry(cc).catch(() => {});
      return { decision: "loading" };
    }
    if (!place) return { decision: "unknown-postcode" };
    const avatar = await avatarFor(uid);
    return transact(async (s) => {
      const id = String(metadata?.message_id || "");
      if (id) { if (s.seen[id]) return { decision: "duplicate" }; s.seen[id] = nowIso(); }
      expire(s);
      const name = text(ev.user_name || ev.user_login, 40) || "?";
      const entry = { uid, login: login(ev.user_login) || null, name, cc, pc, place: place.place, lat: place.lat, lon: place.lon, avatar, at: nowIso() };
      const i = s.entries.findIndex(e => e.uid === uid);
      if (i >= 0) s.entries.splice(i, 1);   // neue Angabe ersetzt die alte
      s.entries.push(entry);
      return { decision: i >= 0 ? "updated" : "added" };
    });
  }

  // ---- Öffentlicher Zustand (Overlay) ----
  const pubKey = (sessionId, uid) => crypto.createHash("sha256").update(`${sessionId}:${uid}`).digest("hex").slice(0, 12);
  function publicStateFrom(s, entries = null) {
    const c = s.config, limit = now() - c.retentionHours * 3600000;
    const list = (entries || s.entries.filter(e => Date.parse(e.at) > limit)).map(e => ({ k: e.k || pubKey(s.session.id, e.uid), la: e.lat, lo: e.lon, a: e.avatar || null, i: (String(e.name || "?").match(/[A-Za-z0-9ÄÖÜäöü]/)?.[0] || "?").toUpperCase(), c: e.cc }));
    const byCountry = {}; for (const e of list) byCountry[e.c] = (byCountry[e.c] || 0) + 1;
    return {
      exists: true, sessionId: s.session.id, entries: list,
      stats: { total: list.length, countries: Object.entries(byCountry).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) },
      view: { lat: c.centerLat, lon: c.centerLon, zoom: c.zoom, minZoom: zoomRange(c).min, maxZoom: zoomRange(c).max, farZoom: zoomRange(c).far },
      ticker: { enabled: c.tickerEnabled && !!c.tickerText, text: c.tickerText, speed: c.tickerSpeed, color: c.tickerColor, background: c.tickerBackground },
      fly: { enabled: c.flyEnabled, everyN: c.flyEveryN, holdSeconds: c.flyHoldSeconds, closeZoom: Math.min(zoomRange(c).max, c.flyCloseZoom), cooldownSeconds: c.flyCooldownSeconds },
      style: { markerSize: c.markerSize, clusterRadius: c.clusterRadius, borderColor: c.borderColor, clusterColor: c.clusterColor, mapDim: c.mapDim,
        showStats: c.showStats, statsTitle: c.statsTitle, totalLabel: c.totalLabel, showCountries: c.showCountries, statsPosition: c.statsPosition },
      tiles: "/chat-map/tiles/{z}/{x}/{y}.png", attribution: `${c.attribution} · PLZ: GeoNames`
    };
  }
  function demoEntries(s) {
    const pts = [[53.55, 9.99, "H"], [52.52, 13.4, "B"], [50.94, 6.96, "K"], [50.94, 6.95, "J"], [50.93, 6.97, "M"], [48.14, 11.58, "M"], [50.11, 8.68, "F"], [51.34, 12.37, "L"],
      [48.78, 9.18, "S"], [53.08, 8.8, "B"], [51.51, 7.47, "D"], [54.32, 10.13, "K"], [48.21, 16.37, "W"], [47.37, 8.54, "Z"], [52.37, 4.9, "A"], [55.68, 12.57, "C"], [40.71, -74.0, "N"]];
    const cc = ["DE", "DE", "DE", "DE", "DE", "DE", "DE", "DE", "DE", "DE", "DE", "DE", "AT", "CH", "NL", "DK", "US"];
    return pts.map((p, n) => ({ k: `demo${n}`, lat: p[0], lon: p[1], name: p[2], cc: cc[n], avatar: null }));
  }
  function getPublicState({ test = false } = {}) { const s = read(); return publicStateFrom(s, test ? demoEntries(s) : null); }
  function broadcast(s = null) {
    if (!clients.size) return; s = s || read();
    const data = JSON.stringify(publicStateFrom(s));
    for (const c of [...clients]) { if (c.test) continue; try { c.res.write(`event: state\ndata: ${data}\n\n`); } catch { clients.delete(c); } }
  }
  function addSseClient(res, ip, { test = false } = {}) {
    const release = sseLimiter.tryAcquire(ip); if (!release) return rejectTooMany(res);
    res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    const c = { res, test };
    res.write(`event: state\ndata: ${JSON.stringify(getPublicState({ test }))}\n\n`); clients.add(c);
    const ping = setInterval(() => { try { res.write(": keepalive\n\n"); } catch {} }, 15000); ping.unref?.();
    res.on("close", () => { clearInterval(ping); clients.delete(c); release(); });
  }

  // ---- Kartenkacheln: einmal holen, 30 Tage vorhalten; nur der Zoombereich der Karte (Gesamtansicht ± 1, Kamerafahrt) ----
  const TILE_MAX_AGE = 30 * 24 * 3600000;
  let tileActive = 0; const tileWaiters = []; const tileWindow = { start: 0, n: 0 }; const tileStats = { served: 0, fetched: 0, failed: 0 };
  // Höchstens 2 Abrufe gleichzeitig beim Kachelanbieter; weitere warten kurz (bis 15 s) statt sofort zu scheitern.
  const tileSlot = () => new Promise((resolve, reject) => {
    if (tileActive < 2) { tileActive++; return resolve(); }
    if (tileWaiters.length >= 200) return reject(new Error("busy"));
    const w = { resolve, timer: setTimeout(() => { const i = tileWaiters.indexOf(w); if (i >= 0) tileWaiters.splice(i, 1); reject(new Error("busy")); }, 15000) };
    tileWaiters.push(w);
  });
  const tileRelease = () => { const w = tileWaiters.shift(); if (w) { clearTimeout(w.timer); w.resolve(); } else tileActive--; };
  const tileJobs = new Map();
  // range: eigener Zoombereich für andere Karten (9.36.0 Mitglieder-Karte); Kachel-Adresse und Zwischenspeicher sind gemeinsam.
  async function getTile(z, x, y, { range: own = null } = {}) {
    z = Number(z); x = Number(x); y = Number(y);
    const cfg = read().config;
    const range = own || zoomRange(cfg);
    if (![z, x, y].every(Number.isInteger) || z < range.min || z > range.max || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) return { status: 404 };
    const src = crypto.createHash("sha256").update(cfg.tileUrl).digest("hex").slice(0, 10);
    const f = path.join(tileDir, src, String(z), String(x), `${y}.png`);
    let st = null; try { st = fs.statSync(f); } catch {}
    if (st && now() - st.mtimeMs < TILE_MAX_AGE) { tileStats.served++; return { status: 200, body: fs.readFileSync(f), type: "image/png" }; }
    const key = `${src}/${z}/${x}/${y}`;
    if (!tileJobs.has(key)) {
      tileJobs.set(key, (async () => {
        if (now() - tileWindow.start > 3600000) { tileWindow.start = now(); tileWindow.n = 0; }
        if (tileWindow.n >= 2000) throw new Error("busy");
        await tileSlot(); tileWindow.n++;
        try {
          const url = cfg.tileUrl.replace("{z}", z).replace("{x}", x).replace("{y}", y);
          const r = await fetchImpl(url, { headers: { "User-Agent": userAgent }, redirect: "error", signal: AbortSignal.timeout(10000) });
          if (!r.ok || !/^image\//.test(r.headers.get("content-type") || "")) throw new Error(`HTTP ${r.status}`);
          const buf = Buffer.from(await r.arrayBuffer());
          if (!buf.length || buf.length > 1024 * 1024) throw new Error("Größe");
          fs.mkdirSync(path.dirname(f), { recursive: true });
          const tmp = `${f}.tmp-${process.pid}`; fs.writeFileSync(tmp, buf); fs.renameSync(tmp, f);
          tileStats.fetched++;
          return buf;
        } finally { tileRelease(); }
      })().finally(() => tileJobs.delete(key)));
    }
    try { const body = await tileJobs.get(key); tileStats.served++; return { status: 200, body, type: "image/png" }; }
    catch {
      tileStats.failed++;
      if (st) { tileStats.served++; return { status: 200, body: fs.readFileSync(f), type: "image/png" }; } // veraltete Kachel ist besser als keine
      return { status: 503 };
    }
  }

  // ---- Verwaltung ----
  function datasets(cfg) {
    const all = [...new Set([...cfg.countries, ...Object.keys(COUNTRY_RULES).filter(cc => datasetFor(cc))])];
    return all.map(cc => { const ds = datasetFor(cc), e = loadErrors.get(cc); return { cc, name: COUNTRY_NAMES[cc] || cc, active: cfg.countries.includes(cc), count: ds?.count || 0, loadedAt: ds?.loadedAt || null, loading: loading.has(cc), error: e?.error || null }; });
  }
  function adminStateFrom(s) {
    const base = typeof publicBaseUrl === "function" ? publicBaseUrl() : publicBaseUrl;
    const limit = now() - s.config.retentionHours * 3600000;
    return { config: s.config, session: s.session, entries: s.entries.filter(e => Date.parse(e.at) > limit).map(e => ({ uid: e.uid, name: e.name, login: e.login, cc: e.cc, pc: e.pc, place: e.place, at: e.at, avatar: e.avatar })),
      datasets: datasets(s.config), countries: Object.keys(COUNTRY_RULES).map(cc => ({ cc, name: COUNTRY_NAMES[cc] || cc, digits: COUNTRY_RULES[cc] })),
      maxRetentionHours: MAX_RETENTION_HOURS, tiles: { ...tileStats }, defaultTileUrl: DEFAULT_TILE_URL,
      overlayUrl: base ? `${base}/chat-map/overlay` : "/chat-map/overlay" };
  }
  const getAdminState = () => adminStateFrom(read());
  const updateConfig = (body, actor) => transact(async (s) => {
    s.config = normalizeConfig({ ...s.config, ...(body || {}) });
    expire(s);
    audit(actor, "chat-map.config", { section: "chatMap" });
    for (const cc of s.config.countries) if (!datasetFor(cc)) loadCountry(cc).catch(() => {});
    return adminStateFrom(s);
  });
  const action = async (name, body, actor) => {
    if (name === "load-postcodes") {
      const cfg = read().config, list = body?.country ? [String(body.country).toUpperCase()] : cfg.countries;
      const results = await Promise.allSettled(list.map(cc => loadCountry(cc, { force: true })));
      audit(actor, "chat-map.postcodes", { section: "chatMap", countries: list.join(",") });
      const failed = results.map((r, i) => r.status === "rejected" ? `${list[i]}: ${r.reason?.message || r.reason}` : null).filter(Boolean);
      const st = getAdminState(); if (failed.length) st.warning = `Nicht geladen: ${failed.join("; ")}`;
      return st;
    }
    return transact(async (s) => {
      if (name === "reset") { resetSession(s, "manual"); audit(actor, "chat-map.reset", { section: "chatMap" }); }
      else if (name === "remove") {
        const uid = String(body?.uid || ""); const i = s.entries.findIndex(e => e.uid === uid);
        if (i < 0) throw new Error("Eintrag nicht gefunden."); s.entries.splice(i, 1); audit(actor, "chat-map.remove", { section: "chatMap" });
      } else throw new Error("Unbekannte Aktion.");
      return adminStateFrom(s);
    });
  };

  // Regelmäßig abgelaufene Einträge löschen, auch wenn niemand mehr schreibt.
  function purge() {
    const s = read(); const limit = now() - s.config.retentionHours * 3600000;
    if (!s.entries.some(e => Date.parse(e.at) <= limit)) return Promise.resolve(0);
    return transact(async (x) => expire(x));
  }
  if (timers) { const t = setInterval(() => { purge().catch(e => { try { log.warn(`⚠️ Chat-Karte: Aufräumen fehlgeschlagen: ${e?.message || e}`); } catch {} }); }, 5 * 60000); t.unref?.(); }

  function exportBackup() { const s = read(); return { schema: 1, config: s.config }; }
  function validateBackup(d) { if (!d || typeof d !== "object" || !d.config || typeof d.config !== "object") throw new Error("Chat-Karte-Daten im Backup sind ungültig."); }
  const restoreBackup = (d) => { validateBackup(d); return transact(async (s) => { s.config = normalizeConfig(d.config); }); };

  return { handle, getPublicState, getAdminState, updateConfig, action, addSseClient, getTile, purge, loadCountry, exportBackup, validateBackup, restoreBackup, readState: read, tileUrlOk };
}

module.exports = { createChatMap, DEFAULT_CONFIG, MAX_RETENTION_HOURS, DEFAULT_TILE_URL, DEFAULT_TICKER, zoomRange };
