"use strict";
// 9.31.1 · Stream-Bingo (Teil 2): Markier-Modi Abstimmung und Vorschlag + Bestätigung, Pause pro Zuschauer.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createBingo } = require("../app/bingo");

function make() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bingo2-"));
  const sent = [];
  const bingo = createBingo({ file: path.join(dir, "b.json"), sendChat: async (b, m) => { sent.push(m); return { ok: true }; }, channelId: async () => "999" });
  return { bingo, sent };
}
const mod = (n) => ({ chatter_user_id: "m" + n, chatter_user_name: n, badges: [{ set_id: "moderator" }] });
const viewer = (n) => ({ chatter_user_id: "v" + n, chatter_user_name: n, badges: [] });
const cells = (n) => Array.from({ length: n * n }, (_, i) => ({ text: `Feld ${i}` }));
async function start(b, config, size = 3) { await b.saveBoard({ title: "T", size, cells: cells(size) }, "o"); await b.updateConfig(config, "o"); await b.action("start", {}, "o"); }
const cell = (b, i) => b.getPublicState().cells[i];

test("Abstimmung: Feld wird erst bei N verschiedenen Zuschauern grün; doppelte Stimme zählt nicht", async () => {
  const { bingo } = make();
  await start(bingo, { markMode: "vote", voteThreshold: 3, voteWindowSeconds: 60, userCooldownSeconds: 0 });
  await bingo.handleChat(viewer("a"), "!1a");
  await bingo.handleChat(viewer("a"), "!1a");
  assert.deepEqual({ k: cell(bingo, 0).pending.kind, c: cell(bingo, 0).pending.count, n: cell(bingo, 0).pending.needed }, { k: "vote", c: 1, n: 3 });
  await bingo.handleChat(viewer("b"), "!1A");
  assert.equal(cell(bingo, 0).marked, false);
  await bingo.handleChat(viewer("c"), "!1a");
  assert.equal(cell(bingo, 0).marked, true); assert.equal(cell(bingo, 0).pending, null);
  const log = bingo.getAdminState().log[0];
  assert.equal(log.source, "vote"); assert.deepEqual(log.users.map(u => u.name), ["a", "b", "c"], "Beteiligte stehen im Protokoll (für die Belohnung in 9.31.2)");
});

test("Abstimmung: Stimmen außerhalb des Zeitfensters verfallen", async () => {
  const { bingo } = make();
  await start(bingo, { markMode: "vote", voteThreshold: 2, voteWindowSeconds: 10, userCooldownSeconds: 0 });
  await bingo.handleChat(viewer("a"), "!2b");
  // Stimme künstlich altern lassen
  const s = bingo.readState(); s.board.pending[4].users[0].at = new Date(Date.now() - 11000).toISOString();
  await bingo.restoreBackup({ ...bingo.exportBackup(), board: s.board });
  await bingo.handleChat(viewer("b"), "!2b");
  assert.equal(cell(bingo, 4).marked, false, "die alte Stimme zählt nicht mehr");
  assert.equal(cell(bingo, 4).pending.count, 1);
});

test("Mods markieren in jedem Modus sofort; Zuschauer im Mod-Modus werden ignoriert", async () => {
  const { bingo } = make();
  await start(bingo, { markMode: "vote", voteThreshold: 5 });
  await bingo.handleChat(mod("m"), "!3c");
  assert.equal(cell(bingo, 8).marked, true);
  await bingo.updateConfig({ markMode: "mods" }, "o");
  await bingo.handleChat(viewer("x"), "!1a");
  assert.equal(cell(bingo, 0).pending, null);
});

test("Pause pro Zuschauer: zweites Feld innerhalb der Pause wird ignoriert", async () => {
  const { bingo } = make();
  await start(bingo, { markMode: "vote", voteThreshold: 2, userCooldownSeconds: 30 });
  await bingo.handleChat(viewer("a"), "!1a");
  await bingo.handleChat(viewer("a"), "!1b");
  assert.equal(cell(bingo, 1).pending, null);
});

test("Vorschlag: erster Vorschlag blinkt, Mod bestätigt mit !ok, Bot meldet den Vorschlag", async () => {
  const { bingo, sent } = make();
  await start(bingo, { markMode: "suggest", suggestExpireSeconds: 60, userCooldownSeconds: 0 });
  assert.ok(bingo.chatCommands().includes("!ok3c"));
  await bingo.handleChat(viewer("anna"), "!2a");
  await bingo.handleChat(viewer("ben"), "!2a");
  const p = cell(bingo, 3).pending;
  assert.equal(p.kind, "suggest"); assert.equal(p.by, "anna");
  assert.match(sent.at(-1), /Vorschlag 2A .* von anna/);
  await bingo.handleChat(viewer("ben"), "!ok2a");
  assert.equal(cell(bingo, 3).marked, false, "Zuschauer können nicht bestätigen");
  await bingo.handleChat(mod("m"), "!ok2a");
  assert.equal(cell(bingo, 3).marked, true);
  const log = bingo.getAdminState().log[0];
  assert.equal(log.source, "suggest"); assert.deepEqual(log.users.map(u => u.name), ["anna"]);
});

test("Vorschlag: Mod lehnt mit !un ab; Ablehnen und Bestätigen auch im Control Center", async () => {
  const { bingo } = make();
  await start(bingo, { markMode: "suggest", userCooldownSeconds: 0 });
  await bingo.handleChat(viewer("a"), "!1c");
  await bingo.handleChat(mod("m"), "!un1c");
  assert.equal(cell(bingo, 2).pending, null); assert.equal(cell(bingo, 2).marked, false);
  assert.equal(bingo.getAdminState().log[0].action, "reject");
  await bingo.handleChat(viewer("b"), "!1c");
  assert.equal(bingo.getAdminState().pending.length, 1);
  await bingo.action("confirm", { index: 2 }, "owner");
  assert.equal(cell(bingo, 2).marked, true);
  await bingo.handleChat(viewer("c"), "!3a");
  await bingo.action("reject", { index: 6 }, "owner");
  assert.equal(cell(bingo, 6).pending, null);
  await assert.rejects(bingo.action("confirm", { index: 6 }, "owner"), /keinen offenen Vorschlag/);
});

test("Vorschlag verfällt; abgelaufene Vorschläge erscheinen nicht mehr", async () => {
  const { bingo } = make();
  await start(bingo, { markMode: "suggest", suggestExpireSeconds: 15, userCooldownSeconds: 0 });
  await bingo.handleChat(viewer("a"), "!1a");
  const s = bingo.readState(); s.board.pending[0].until = new Date(Date.now() - 1000).toISOString();
  await bingo.restoreBackup({ ...bingo.exportBackup(), board: s.board });
  assert.equal(cell(bingo, 0).pending, null);
  assert.equal(bingo.getAdminState().pending.length, 0);
  await bingo.handleChat(viewer("b"), "!1a");
  assert.equal(cell(bingo, 0).pending.by, "b", "nach Ablauf darf jemand neu vorschlagen");
});

test("Befehlsliste: !ok nur im Vorschlagsmodus, 5×5 bleibt unter der Grenze des Bots", async () => {
  const { bingo } = make();
  await start(bingo, { markMode: "vote" }, 5);
  assert.ok(!bingo.chatCommands().some(c => c.startsWith("!ok")));
  await bingo.updateConfig({ markMode: "suggest" }, "o");
  assert.equal(bingo.chatCommands().length, 77);
});

test("Reset und Ende verwerfen offene Stimmen; Einstellungen werden begrenzt", async () => {
  const { bingo } = make();
  await start(bingo, { markMode: "vote", voteThreshold: 3, userCooldownSeconds: 0 });
  await bingo.handleChat(viewer("a"), "!1a");
  await bingo.action("reset", {}, "o");
  assert.equal(cell(bingo, 0).pending, null);
  const c = (await bingo.updateConfig({ voteThreshold: 1, voteWindowSeconds: 9999, suggestExpireSeconds: 1, userCooldownSeconds: -5 }, "o")).config;
  assert.deepEqual([c.voteThreshold, c.voteWindowSeconds, c.suggestExpireSeconds, c.userCooldownSeconds], [2, 600, 15, 0]);
});

test("Moduswechsel verwirft offene Stimmen", async () => {
  const { bingo } = make();
  await start(bingo, { markMode: "vote", voteThreshold: 3, userCooldownSeconds: 0 });
  await bingo.handleChat(viewer("a"), "!1a");
  await bingo.updateConfig({ markMode: "suggest" }, "o");
  assert.equal(cell(bingo, 0).pending, null);
});

test("Overlay und Oberfläche kennen die neuen Modi", () => {
  const root = path.join(__dirname, "..");
  const ov = fs.readFileSync(path.join(root, "public/bingo-overlay.js"), "utf8");
  const app = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
  assert.match(ov, /p\.kind === "vote" \? `\$\{p\.count\}\/\$\{p\.needed\}`/);
  assert.match(fs.readFileSync(path.join(root, "public/bingo-overlay.html"), "utf8"), /\.cell\.sugg\{animation:sugg/);
  for (const k of ['["vote","Abstimmung durch die Zuschauer"]', '["suggest","Vorschlag aus dem Chat, Mods bestätigen"]', 'id="bgVoteN"', 'id="bgCooldown"', "data-bingo-confirm", "data-bingo-reject"]) assert.ok(app.includes(k), k);
});
