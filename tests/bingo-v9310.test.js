"use strict";
// 9.31.0 · Stream-Bingo (Teil 1): Board, Mod-Markierung per Chat, Bingo-Erkennung, Vorlagen, Backup, Einbindung.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createBingo, coordOf, indexOf, linesOf, fieldCommands } = require("../app/bingo");

function make(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bingo-"));
  const sent = [], audits = [];
  const bingo = createBingo({ file: path.join(dir, "bingo.json"), audit: (a, k, d) => audits.push([a, k, d]), sendChat: async (bot, msg) => { sent.push(msg); return { ok: true }; }, channelId: async () => "999", ...extra });
  return { bingo, sent, audits };
}
const mod = (login, id = "m" + login) => ({ chatter_user_id: id, chatter_user_login: login, chatter_user_name: login, badges: [{ set_id: "moderator" }] });
const viewer = (login) => ({ chatter_user_id: "v" + login, chatter_user_login: login, chatter_user_name: login, badges: [] });
const vip = (login) => ({ chatter_user_id: "p" + login, chatter_user_login: login, chatter_user_name: login, badges: [{ set_id: "vip" }] });
const cells = (n, joker = []) => Array.from({ length: n * n }, (_, i) => ({ text: `Feld ${i}`, joker: joker.includes(i) }));
async function running(b, size = 4, joker = []) { await b.saveBoard({ title: "Test", size, cells: cells(size, joker) }, "owner"); await b.action("start", {}, "owner"); }

test("Koordinaten: Reihe = Zahl, Spalte = Buchstabe", () => {
  assert.equal(coordOf(0, 4), "1A"); assert.equal(coordOf(5, 4), "2B"); assert.equal(coordOf(15, 4), "4D");
  assert.equal(indexOf("4b", 4), 13); assert.equal(indexOf("2C", 4), 6); assert.equal(indexOf("5a", 4), -1); assert.equal(indexOf("1e", 4), -1); assert.equal(indexOf("5e", 5), 24);
  assert.equal(linesOf(4).length, 10); assert.equal(fieldCommands(3).length, 9);
});

test("Befehle gelten nur, solange ein Bingo läuft und das Modul an ist", async () => {
  let on = true; const { bingo } = make({ isActive: () => on });
  assert.deepEqual(bingo.chatCommands(), []);
  await running(bingo, 4);
  const cmds = bingo.chatCommands();
  assert.ok(cmds.includes("!1a") && cmds.includes("!4d") && cmds.includes("!un4d") && cmds.includes("!bingoreset") && cmds.includes("!bingo"));
  assert.ok(!cmds.includes("!5a") && !cmds.includes("!1e"));
  on = false; assert.deepEqual(bingo.chatCommands(), []);
});

test("Mod markiert per Chat (Groß/Klein egal), Zuschauer werden ignoriert", async () => {
  const { bingo } = make();
  await running(bingo, 4);
  assert.equal(await bingo.handleChat(viewer("anna"), "!1a"), true);
  assert.equal(bingo.getPublicState().cells[0].marked, false);
  await bingo.handleChat(mod("burn"), "!4B");
  const st = bingo.getPublicState();
  assert.equal(st.cells[13].marked, true); assert.equal(st.lastEvent.coord, "4B");
  assert.equal(st.lastEvent.by, null, "Name im Overlay nur, wenn eingeschaltet");
  await bingo.handleChat(viewer("anna"), "!un4b");
  assert.equal(bingo.getPublicState().cells[13].marked, true, "Zuschauer können nicht aufheben");
  await bingo.handleChat(mod("burn"), "!un4b");
  assert.equal(bingo.getPublicState().cells[13].marked, false);
});

test("VIPs nur mit Freigabe; Broadcaster über die Kanal-ID", async () => {
  const { bingo } = make();
  await running(bingo, 3);
  await bingo.handleChat(vip("v"), "!1a");
  assert.equal(bingo.getPublicState().cells[0].marked, false);
  await bingo.updateConfig({ allowVip: true }, "owner");
  await bingo.handleChat(vip("v"), "!1a");
  assert.equal(bingo.getPublicState().cells[0].marked, true);
  await bingo.handleChat({ chatter_user_id: "999", chatter_user_login: "kanal", badges: [] }, "!1b");
  assert.equal(bingo.getPublicState().cells[1].marked, true);
});

test("Bingo-Erkennung: Reihe, Spalte, Diagonale, volles Board; Chatmeldung nur bei Bingo", async () => {
  const { bingo, sent } = make();
  await running(bingo, 3);
  for (const c of ["!1a", "!1b"]) await bingo.handleChat(mod("m"), c);
  assert.equal(sent.length, 0);
  await bingo.handleChat(mod("m"), "!1c");
  assert.deepEqual(bingo.getAdminState().lineLabels, ["Reihe 1"]);
  assert.equal(bingo.getPublicState().lastEvent.type, "bingo");
  assert.match(sent.at(-1), /BINGO! Reihe 1/);
  for (const c of ["!2b", "!3c"]) await bingo.handleChat(mod("m"), c);
  assert.match(sent.at(-1), /Diagonale/);
  for (const c of ["!2a", "!2c", "!3a", "!3b"]) await bingo.handleChat(mod("m"), c);
  const st = bingo.getPublicState();
  assert.equal(st.blackout, true); assert.equal(st.lastEvent.type, "blackout"); assert.match(sent.at(-1), /VOLLES BOARD/);
  await bingo.handleChat(mod("m"), "!un2b");
  assert.equal(bingo.getPublicState().blackout, false);
  assert.ok(!bingo.getAdminState().lineLabels.includes("Diagonale") || bingo.getAdminState().lineLabels.filter(x => x === "Diagonale").length < 2);
});

test("Joker sind beim Start markiert und lassen sich nicht aufheben; Reset lässt Joker stehen", async () => {
  const { bingo } = make();
  await running(bingo, 4, [7]);
  assert.equal(bingo.getPublicState().cells[7].marked, true);
  await bingo.handleChat(mod("m"), "!un2d");
  assert.equal(bingo.getPublicState().cells[7].marked, true);
  await bingo.handleChat(mod("m"), "!1a");
  await bingo.handleChat(mod("m"), "!bingoreset");
  const st = bingo.getPublicState();
  assert.equal(st.cells[0].marked, false); assert.equal(st.cells[7].marked, true);
});

test("Doppelte Twitch-Zustellung (gleiche message_id) zählt nur einmal", async () => {
  const { bingo } = make();
  await running(bingo, 3);
  await bingo.handleChat({ ...mod("m"), message_id: "x1" }, "!1a");
  await bingo.handleChat(mod("m"), "!un1a");
  await bingo.handleChat({ ...mod("m"), message_id: "x1" }, "!1a");
  assert.equal(bingo.getPublicState().cells[0].marked, false);
});

test("Start verlangt beschriftete Felder; Größe nur außerhalb eines laufenden Bingos änderbar", async () => {
  const { bingo } = make();
  await bingo.saveBoard({ title: "Leer", size: 3, cells: [] }, "owner");
  await assert.rejects(bingo.action("start", {}, "owner"), /beschriften/);
  await running(bingo, 3);
  await assert.rejects(bingo.saveBoard({ size: 4, cells: cells(4) }, "owner"), /Größe/);
  // Texte dürfen während des Bingos korrigiert werden, Markierungen bleiben.
  await bingo.handleChat(mod("m"), "!1a");
  const c = cells(3); c[0].text = "Korrigiert";
  await bingo.saveBoard({ title: "Test", size: 3, cells: c }, "owner");
  const st = bingo.getPublicState();
  assert.equal(st.cells[0].text, "Korrigiert"); assert.equal(st.cells[0].marked, true);
  await assert.rejects(bingo.action("shuffle", {}, "owner"), /Mischen/);
});

test("Markieren im Control Center, Ende sperrt die Befehle, Fortsetzen", async () => {
  const { bingo } = make();
  await running(bingo, 3);
  await bingo.action("mark", { index: 4 }, "owner");
  assert.equal(bingo.getPublicState().cells[4].marked, true);
  await bingo.action("end", {}, "owner");
  assert.deepEqual(bingo.chatCommands(), []);
  assert.equal(await bingo.handleChat(mod("m"), "!1a"), false);
  await assert.rejects(bingo.action("mark", { index: 0 }, "owner"), /läuft nicht/);
  await bingo.action("reopen", {}, "owner");
  assert.equal(bingo.getPublicState().cells[4].marked, true, "Stand bleibt beim Fortsetzen");
});

test("Vorlagen speichern, laden, überschreiben und löschen", async () => {
  const { bingo } = make();
  await bingo.saveBoard({ title: "Manhunt", size: 4, cells: cells(4, [7]) }, "owner");
  let st = await bingo.saveTemplate({ name: "Manhunt" }, "owner");
  assert.equal(st.templates.length, 1);
  st = await bingo.saveTemplate({ name: "manhunt" }, "owner");
  assert.equal(st.templates.length, 1, "gleicher Name überschreibt");
  await bingo.action("clear", {}, "owner");
  st = await bingo.loadTemplate(st.templates[0].id, "owner");
  assert.equal(st.board.title, "Manhunt"); assert.equal(st.board.cells[7].joker, true); assert.equal(st.board.cells[3].text, "Feld 3");
  st = await bingo.deleteTemplate(st.templates[0].id, "owner");
  assert.equal(st.templates.length, 0);
});

test("Backup: Export und Wiederherstellung ohne Protokoll", async () => {
  const a = make();
  await running(a.bingo, 3);
  await a.bingo.saveTemplate({ name: "T" }, "owner");
  const data = JSON.parse(JSON.stringify(a.bingo.exportBackup()));
  assert.equal(data.log, undefined);
  const b = make();
  assert.throws(() => b.bingo.validateBackup({}), /ungültig/);
  await b.bingo.restoreBackup(data);
  const st = b.bingo.getAdminState();
  assert.equal(st.board.status, "running"); assert.equal(st.templates.length, 1);
});

test("Eingaben werden begrenzt und bereinigt", async () => {
  const { bingo } = make();
  const st = await bingo.saveBoard({ title: "x".repeat(200), size: 9, cells: [{ text: "a\u0000b" + "y".repeat(100) }] }, "owner");
  assert.equal(st.board.size, 4); assert.equal(st.board.title.length, 80);
  assert.equal(st.board.cells[0].text.length, 60); assert.ok(!st.board.cells[0].text.includes("\u0000"));
  const cfg = await bingo.updateConfig({ markMode: "alle", chatReplies: "laut", overlay: { scale: 9999, markColor: "red" } }, "owner");
  assert.equal(cfg.config.markMode, "mods"); assert.equal(cfg.config.chatReplies, "bingo");
  assert.equal(cfg.config.overlay.scale, 250); assert.equal(cfg.config.overlay.markColor, "#62d38f");
});

test("Einbindung: Modul, Rechte, Routen, Overlay, CSP, Backup, Oberfläche", () => {
  const root = path.join(__dirname, "..");
  const server = fs.readFileSync(path.join(root, "app/server.js"), "utf8");
  const app = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
  const { getModule } = require("../shared/modules");
  const m = getModule("bingo");
  assert.ok(m && m.defaultEnabled === false && m.overlayPages.includes("/bingo/overlay"));
  assert.match(server, /twitchEvents\.registerDynamicChatCommands\(\(\)=>bingo\.chatCommands\(\),"Stream-Bingo"/);
  assert.match(server, /view:"twitch\.bingo\.view",edit:"twitch\.bingo\.edit"/);
  assert.match(server, /"\/api\/bingo\/public\/state",/);
  assert.match(server, /bingo:\s*\{ \/\/ 9\.31\.0\s*label:"Stream-Bingo"/);
  assert.match(server, /await bingo\.restoreBackup\(data\.bingo\)/);
  assert.match(fs.readFileSync(path.join(root, "shared/csp.js"), "utf8"), /"\/bingo\/overlay"/);
  assert.match(app, /\{tab:"bingo",label:"Stream-Bingo",capability:"twitch\.bingo\.view",module:"bingo"\}/);
  assert.match(app, /value="bingo" checked/);
  assert.ok(fs.existsSync(path.join(root, "public/bingo-overlay.html")) && fs.existsSync(path.join(root, "public/bingo-overlay.js")));
  assert.ok(!/color-mix/.test(fs.readFileSync(path.join(root, "public/bingo-overlay.html"), "utf8")), "kein color-mix (ältere OBS-/Moblin-Engines)");
});
