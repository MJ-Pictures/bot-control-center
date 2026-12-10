"use strict";
// 9.35.0 · Chat-Karte: PLZ-Erkennung im Chat, GeoNames-Daten, Einträge je Stream, Löschung nach höchstens 16 Std.,
// öffentlicher Zustand ohne Name/PLZ, Kachel-Zwischenspeicher, Einbindung.
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), zlib = require("node:zlib");
const { findPostcode, parseGeonamesText, readZipEntry, COUNTRY_RULES } = require("../shared/chat-map-core");
const { createChatMap, MAX_RETENTION_HOURS, zoomRange } = require("../app/chat-map");
const root = path.join(__dirname, "..");
const rd = f => fs.readFileSync(path.join(root, f), "utf8");

// Kleine ZIP-Datei mit einem „deflate“-Eintrag (wie bei GeoNames).
function zip(name, content) {
  const data = Buffer.from(content, "utf8"), comp = zlib.deflateRawSync(data), nm = Buffer.from(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nm.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nm.length, 28); cen.writeUInt32LE(0, 42);
  const body = Buffer.concat([local, nm, comp]), dir = Buffer.concat([cen, nm]);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(body.length, 16);
  return Buffer.concat([body, dir, end]);
}
const row = (cc, pc, place, lat, lon) => [cc, pc, place, "Land", "01", "", "", "", "", lat, lon, "4"].join("\t");
const DE = [row("DE", "50968", "Köln", 50.9, 6.96), row("DE", "50968", "Köln-Bayenthal", 50.92, 6.98), row("DE", "44879", "Bochum", 51.45, 7.18), row("DE", "1234", "kaputt", 1, 1)].join("\n");
const AT = row("AT", "1010", "Wien", 48.21, 16.37);
const PNG = Buffer.from("89504e470d0a1a0a", "hex");

function make({ hours = 0, fetchLog = [], tileFails = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chatmap-"));
  let t = Date.parse("2026-12-09T18:00:00Z") + hours * 3600000;
  const fetchImpl = async (url) => {
    fetchLog.push(url);
    if (/geonames\.org\/export\/zip\/DE\.zip$/.test(url)) return { ok: true, status: 200, headers: { get: () => "application/zip" }, arrayBuffer: async () => zip("DE.txt", DE) };
    if (/geonames\.org\/export\/zip\/AT\.zip$/.test(url)) return { ok: true, status: 200, headers: { get: () => "application/zip" }, arrayBuffer: async () => zip("AT.txt", AT) };
    if (/tile\.openstreetmap\.org/.test(url)) return tileFails ? { ok: false, status: 500, headers: { get: () => "text/plain" }, arrayBuffer: async () => new ArrayBuffer(0) } : { ok: true, status: 200, headers: { get: () => "image/png" }, arrayBuffer: async () => PNG };
    return { ok: false, status: 404, headers: { get: () => "" }, arrayBuffer: async () => new ArrayBuffer(0) };
  };
  const audits = [];
  const map = createChatMap({ file: path.join(dir, "chat-map.json"), dataDir: dir, fetchImpl, timers: false, now: () => t, log: { warn() {} },
    audit: (...a) => audits.push(a), lookupUser: async uid => ({ avatar: `https://static-cdn.jtvnw.net/jtv_user_pictures/${uid}-profile_image-300x300.png` }) });
  return { map, dir, audits, fetchLog, advance: h => { t += h * 3600000; } };
}
const entry = (uid, cc, pc, extra = {}) => ({ user_id: uid, user_login: `user${uid}`, user_name: `User${uid}`, country: cc, postcode: pc, ...extra });
const settle = () => new Promise(r => setTimeout(r, 20));

test("Erkennung: Ländercode + PLZ irgendwo im Satz, groß/klein, mit Leerzeichen nur großgeschrieben oder als ganze Nachricht", () => {
  assert.deepEqual(findPostcode("DE50968"), { cc: "DE", pc: "50968" });
  assert.deepEqual(findPostcode("Moin aus DE44879"), { cc: "DE", pc: "44879" });
  assert.deepEqual(findPostcode("de45770"), { cc: "DE", pc: "45770" });
  assert.deepEqual(findPostcode("DE 41472"), { cc: "DE", pc: "41472" });
  assert.deepEqual(findPostcode("de 45770"), { cc: "DE", pc: "45770" }, "kleingeschrieben mit Leerzeichen als ganze Nachricht");
  assert.deepEqual(findPostcode("Moin zusammen aus CH8512"), { cc: "CH", pc: "8512" });
  assert.deepEqual(findPostcode("AT-1010 grüßt"), { cc: "AT", pc: "1010" });
  assert.deepEqual(findPostcode("NO6904"), { cc: "NO", pc: "6904" });
  assert.equal(findPostcode("wir sehen uns at 2025"), null, "„at 2025“ im Satz zählt nicht");
  assert.equal(findPostcode("Moin aus 56414"), null, "ohne Ländercode nicht");
  assert.equal(findPostcode("DE5096"), null, "falsche Länge");
  assert.equal(findPostcode("AT10100"), null, "falsche Länge");
  assert.equal(findPostcode("XX12345"), null, "unbekanntes Land");
  assert.equal(findPostcode("ABDE50968"), null, "mitten im Wort nicht");
  assert.equal(findPostcode("De50968"), null);
  assert.equal(findPostcode("DE509681"), null, "mehr Ziffern");
  assert.deepEqual(findPostcode("AT 1010", ["DE"]), null, "nur erlaubte Länder");
  for (const n of Object.values(COUNTRY_RULES)) assert.ok(n === 4 || n === 5);
});

test("GeoNames: ZIP lesen, PLZ mitteln, ungültige Zeilen verwerfen", () => {
  const codes = parseGeonamesText(readZipEntry(zip("DE.txt", DE), "DE.txt").toString("utf8"), "DE");
  assert.deepEqual(Object.keys(codes).sort(), ["44879", "50968"]);
  assert.deepEqual(codes["50968"], [50.91, 6.97, "Köln"]);
  assert.throws(() => readZipEntry(zip("DE.txt", DE), "AT.txt"), /fehlt/);
  assert.throws(() => readZipEntry(Buffer.from("kein zip"), "DE.txt"), /ZIP/);
  const pl = parseGeonamesText(row("PL", "00-950", "Warszawa", 52.2, 21.0), "PL");
  assert.ok(pl["00950"], "Bindestrich wird entfernt");
});

test("Eintrag: Land wird beim ersten Treffer geladen, danach erscheint der Eintrag mit Profilbild; erneute Angabe verschiebt", async () => {
  const { map, fetchLog } = make();
  assert.equal((await map.handle("entry", entry("11", "DE", "50968"), { message_id: "map-1" })).decision, "loading");
  await settle();
  let st = map.getAdminState();
  assert.equal(st.entries.length, 1);
  assert.equal(st.entries[0].place, "Köln");
  assert.match(st.entries[0].avatar, /^https:\/\/static-cdn\.jtvnw\.net\//);
  assert.equal(fetchLog.filter(u => /DE\.zip/.test(u)).length, 1);
  assert.equal((await map.handle("entry", entry("11", "DE", "44879"), { message_id: "map-2" })).decision, "updated");
  st = map.getAdminState(); assert.equal(st.entries.length, 1); assert.equal(st.entries[0].pc, "44879");
  assert.equal((await map.handle("entry", entry("11", "DE", "44879"), { message_id: "map-2" })).decision, "duplicate");
  assert.equal((await map.handle("entry", entry("12", "DE", "99999"), {})).decision, "unknown-postcode");
  assert.equal((await map.handle("entry", entry("13", "US", "90210"), {})).decision, "country-off");
  await map.updateConfig({ excludeLogins: "user14" }, "mario");
  assert.equal((await map.handle("entry", entry("14", "DE", "50968"), {})).decision, "excluded");
  assert.equal((await map.handle("entry", entry("", "DE", "50968"), {})).decision, "invalid");
});

test("Öffentlicher Zustand: keine PLZ, kein Name, kein Login; Statistik nach Ländern; Vorschau mit Beispielpunkten", async () => {
  const { map } = make();
  await map.loadCountry("DE"); await map.loadCountry("AT");
  await map.handle("entry", entry("21", "DE", "50968"), {}); await map.handle("entry", entry("22", "DE", "44879"), {}); await map.handle("entry", entry("23", "AT", "1010"), {});
  const p = map.getPublicState();
  assert.equal(p.stats.total, 3);
  assert.deepEqual(p.stats.countries, [["DE", 2], ["AT", 1]]);
  const raw = JSON.stringify({ ...p, ticker: null }); // 9.36.1: der Beispieltext der Laufleiste nennt „DE50968“ – das ist keine Eintragung
  for (const bad of ["50968", "44879", "User21", "user21", "Köln", "\"21\""]) assert.ok(!raw.includes(bad), bad);
  assert.equal(p.entries[0].i, "U");
  assert.equal(p.tiles, "/chat-map/tiles/{z}/{x}/{y}.png");
  assert.match(p.attribution, /OpenStreetMap/); assert.match(p.attribution, /GeoNames/);
  const demo = map.getPublicState({ test: true });
  assert.ok(demo.entries.length > 10); assert.equal(map.getPublicState().stats.total, 3, "Vorschau ändert nichts");
});

test("Datenschutz: Streamstart leert die Karte, Einträge verschwinden spätestens nach 16 Stunden, mehr als 16 ist nicht einstellbar", async () => {
  const { map, advance } = make();
  await map.loadCountry("DE");
  await map.handle("entry", entry("31", "DE", "50968"), {});
  await map.handle("online", {}, {});
  assert.equal(map.getAdminState().entries.length, 0);
  assert.equal(map.getAdminState().session.source, "stream-online");
  await map.handle("entry", entry("32", "DE", "50968"), {});
  advance(15.9); assert.equal(map.getPublicState().stats.total, 1);
  advance(0.2); assert.equal(map.getPublicState().stats.total, 0, "öffentlich sofort weg");
  assert.equal(map.getAdminState().entries.length, 0);
  assert.equal(await map.purge(), 1, "gespeicherter Eintrag wird gelöscht");
  assert.equal(map.readState().entries.length, 0);
  const st = await map.updateConfig({ retentionHours: 72 }, "mario");
  assert.equal(st.config.retentionHours, MAX_RETENTION_HOURS);
  assert.equal(MAX_RETENTION_HOURS, 16);
  assert.equal((await map.updateConfig({ retentionHours: 2 }, "mario")).config.retentionHours, 2);
  await map.handle("entry", entry("33", "DE", "50968"), {}); advance(2.1); await map.purge();
  assert.equal(map.readState().entries.length, 0);
});

test("Verwaltung: Eintrag entfernen, Karte leeren, Backup nur mit Einstellungen", async () => {
  const { map, audits } = make();
  await map.loadCountry("DE");
  await map.handle("entry", entry("41", "DE", "50968"), {}); await map.handle("entry", entry("42", "DE", "44879"), {});
  assert.equal((await map.action("remove", { uid: "41" }, "mario")).entries.length, 1);
  await assert.rejects(map.action("remove", { uid: "nix" }, "mario"), /nicht gefunden/);
  assert.equal((await map.action("reset", {}, "mario")).entries.length, 0);
  assert.ok(audits.some(a => a[1] === "chat-map.reset"));
  const b = map.exportBackup(); assert.deepEqual(Object.keys(b).sort(), ["config", "schema"]);
  assert.throws(() => map.validateBackup({}), /ungültig/);
});

test("Kacheln: nur der Zoombereich der Karte (Gesamtansicht ± 1, Kamerafahrt), einmal holen und vorhalten, nur https ohne IP", async () => {
  const log = [];
  const { map } = make({ fetchLog: log });
  assert.equal((await map.getTile(6, 33, 21)).status, 200);
  assert.equal((await map.getTile(6, 33, 21)).status, 200);
  assert.equal(log.filter(u => /tile\.openstreetmap/.test(u)).length, 1, "zweites Mal aus dem Zwischenspeicher");
  assert.equal((await map.getTile(9, 268, 172)).status, 200, "Nahansicht der Kamerafahrt (Standard 9)");
  assert.equal((await map.getTile(10, 1, 1)).status, 404, "anderer Zoom");
  assert.equal((await map.getTile(3, 1, 1)).status, 404, "zu weit draußen");
  await map.updateConfig({ flyEnabled: false }, "mario");
  assert.equal((await map.getTile(9, 268, 172)).status, 404, "ohne Kamerafahrt nur Gesamtansicht ± 1");
  assert.equal((await map.getTile(6, 64, 1)).status, 404, "außerhalb");
  assert.equal((await map.getTile(5, 16, 10)).status, 200);
  assert.ok(map.tileUrlOk("https://tile.openstreetmap.org/{z}/{x}/{y}.png"));
  for (const bad of ["http://tile.openstreetmap.org/{z}/{x}/{y}.png", "https://127.0.0.1/{z}/{x}/{y}.png", "https://localhost/{z}/{x}/{y}.png", "https://a:b@tile.example.org/{z}/{x}/{y}.png", "https://tile.example.org/{z}/{x}.png", "https://nas.local/{z}/{x}/{y}.png"])
    assert.ok(!map.tileUrlOk(bad), bad);
  const fail = make({ tileFails: true });
  assert.equal((await fail.map.getTile(6, 33, 21)).status, 503);
});

test("Einbindung: Modul, Twitch-Bot, Weboberfläche, CSP, Oberfläche, Backup", () => {
  const { getModule } = require("../shared/modules");
  const m = getModule("chatMap");
  assert.ok(m && m.defaultEnabled === false && m.overlayPages.includes("/chat-map/overlay") && m.publicStreams.includes("/api/chat-map/public/stream") && m.apiPrefixes.includes("/chat-map/tiles"));
  const rt = rd("shared/twitch-runtime.js"), web = rd("app/server.js"), app = rd("public/app.js");
  assert.match(rt, /if \(isModuleEnabled\(settings, "chatMap"\) && ev\.chatter_user_id\) \{/);
  assert.match(rt, /twitchEvents\.emit\("chat-map", \{event: \{user_id:/);
  assert.ok(rt.indexOf('isModuleEnabled(settings, "chatMap")') < rt.indexOf("await processGreetings(ev, settings);"), "vor Begrüßungen und Commands");
  assert.ok(rt.indexOf('isModuleEnabled(settings, "chatMap")') > rt.indexOf('if (isModuleEnabled(settings, "chatOverlay")) {'), "nach allen Filtern");
  assert.match(web, /twitchEvents\.on\("chat-map","Chat-Karte",/);
  assert.match(web, /twitchEvents\.on\("stream-online","Chat-Karte",/);
  for (const r of ['"/api/chat-map/public/state",', '"/api/chat-map/public/stream",']) assert.ok(web.includes(r), r);
  assert.match(web, /if\(p\.startsWith\("\/api\/chat-map"\)\)return p\.includes\("\/public\/"\)\?null:/);
  assert.match(web, /chatMap: \{ \/\/ 9\.35\.0\n    label:"Chat-Karte"/);
  assert.match(web, /helix\/users\?id=/);
  const csp = require("../shared/csp");
  assert.equal(csp.kindForPath("/chat-map/overlay"), "chat-map");
  const h = csp.cspHeaders("/chat-map/overlay")["Content-Security-Policy"];
  assert.match(h, /img-src 'self' data: https:\/\/static-cdn\.jtvnw\.net;/); assert.match(h, /connect-src 'self';/); assert.doesNotMatch(h, /openstreetmap/);
  assert.match(app, /\{tab:"chatMap",label:"Chat-Karte",capability:"twitch\.followathon\.view",module:"chatMap"\}/);
  assert.match(app, /value="chatMap" checked/);
  assert.ok(rd("public/index.html").includes('<section id="chatMap" class="pane hidden"></section>'));
  const html = rd("public/chat-map-overlay.html"), js = rd("public/chat-map-overlay.js");
  assert.doesNotMatch(html, /<script>|\son[a-z]+="/, "keine Inline-Skripte");
  assert.match(html, /<script src="\/chat-map-overlay\.js"><\/script>/);
  assert.doesNotMatch(js, /https?:\/\//, "Overlay lädt nichts von fremden Adressen");
  assert.match(rd("VERSION"), /^9\.3[5-9]\./); // 9.36.0: gelockert
});

test("Kamerafahrt: Einstellungen, Zoombereich und Angaben im öffentlichen Zustand", async () => {
  const { map } = make();
  let p = map.getPublicState();
  assert.deepEqual(p.fly, { enabled: true, everyN: 5, holdSeconds: 6, closeZoom: 9, cooldownSeconds: 15 });
  assert.deepEqual([p.view.minZoom, p.view.maxZoom, p.view.farZoom], [4, 9, 5]);
  const st = await map.updateConfig({ flyEveryN: 0, flyHoldSeconds: 99, flyCloseZoom: 20, flyCooldownSeconds: 1 }, "mario");
  assert.deepEqual([st.config.flyEveryN, st.config.flyHoldSeconds, st.config.flyCloseZoom, st.config.flyCooldownSeconds], [1, 30, 12, 5]);
  assert.deepEqual(zoomRange({ zoom: 3, flyEnabled: true, flyCloseZoom: 9 }), { min: 2, max: 9, far: 3 });
  assert.deepEqual(zoomRange({ zoom: 6, flyEnabled: false, flyCloseZoom: 9 }), { min: 4, max: 7, far: 5 });
  assert.ok(map.getPublicState({ test: true }).entries.some(e => e.c === "US"), "Vorschau enthält einen Punkt außerhalb (New York)");
  const js = rd("public/chat-map-overlay.js");
  assert.match(js, /if \(!insideHome\(e\)\) queued = \{ k: e\.k, kind: "far" \};/, "außerhalb: immer anfliegen");
  assert.match(js, /\+\+nearCount % \(state\.fly\.everyN \|\| 5\) === 0/, "im Ausschnitt: jeder n-te");
  assert.match(js, /Date\.now\(\) - lastFlightAt < \(state\.fly\.cooldownSeconds \|\| 15\) \* 1000/, "Mindestpause");
  assert.match(js, /await animate\(home\(\), FLY_MS\)/, "zurück zur Gesamtansicht");
});

test("9.36.1 Laufleiste: Standardtext mit Anleitung und Datenschutz, einstellbar, im Overlay nahtlos", async () => {
  const { map } = make();
  const { DEFAULT_TICKER } = require("../app/chat-map");
  let t = map.getPublicState().ticker;
  assert.equal(t.enabled, true); assert.equal(t.text, DEFAULT_TICKER);
  assert.match(DEFAULT_TICKER, /DE50968/); assert.match(DEFAULT_TICKER, /Freiwillig/); assert.match(DEFAULT_TICKER, /16 Stunden/);
  const st = await map.updateConfig({ tickerSpeed: 9999, tickerColor: "rot", tickerText: "  Hallo   Welt ", tickerBackground: "#000000" }, "mario");
  assert.deepEqual([st.config.tickerSpeed, st.config.tickerColor, st.config.tickerText, st.config.tickerBackground], [400, "#ffffff", "Hallo Welt", "#000000"]);
  await map.updateConfig({ tickerText: "" }, "mario");
  assert.equal(map.getPublicState().ticker.enabled, false, "leer = aus");
  await map.updateConfig({ tickerText: "x", tickerEnabled: false }, "mario");
  assert.equal(map.getPublicState().ticker.enabled, false);
  const html = rd("public/chat-map-overlay.html"), js = rd("public/chat-map-overlay.js");
  assert.match(html, /<div id="ticker" class="hidden"><div class="track"><span><\/span><span><\/span><\/div><\/div>/);
  assert.match(html, /@keyframes tick\{from\{transform:translateX\(0\)\}to\{transform:translateX\(-50%\)\}\}/);
  assert.match(js, /paint\(\);\n  paintTicker\(\);/, "erst Karte zeigen, dann Breite messen");
  assert.match(rd("public/app.js"), /tickerEnabled:\$\("cmTicker"\)\.checked,tickerText:\$\("cmTickerText"\)\.value/);
});
