"use strict";
// 9.31.2 · Stream-Bingo (Teil 3): optionale Belohnung in der Punktewährung des Chat-Spiels.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createBingo } = require("../app/bingo");
const { createStubenkontrolle } = require("../app/stubenkontrolle");

function make({ available = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bingo3-"));
  const sent = [], credits = [];
  const bingo = createBingo({
    file: path.join(dir, "b.json"), sendChat: async (b, m) => { sent.push(m); return { ok: true }; }, channelId: async () => "999",
    reward: (list, meta) => { credits.push({ list: list.map(x => [x.name, x.amount]), note: meta.note }); return list; },
    rewardAvailable: () => available, pointsName: () => "Spielpunkte"
  });
  return { bingo, sent, credits };
}
const mod = (n) => ({ chatter_user_id: "m" + n, chatter_user_login: n, chatter_user_name: n, badges: [{ set_id: "moderator" }] });
const viewer = (n) => ({ chatter_user_id: "v" + n, chatter_user_login: n, chatter_user_name: n, badges: [] });
const cells = (n) => Array.from({ length: n * n }, (_, i) => ({ text: `Feld ${i}` }));
async function start(b, config, size = 3) { await b.saveBoard({ title: "T", size, cells: cells(size) }, "o"); await b.updateConfig(config, "o"); await b.action("start", {}, "o"); }
const R = (o = {}) => ({ enabled: true, fieldPoints: 10, linePoints: 50, blackoutPoints: 100, maxPerBoard: 1000, ...o });

test("Standard: Belohnung ist aus", async () => {
  const { bingo, credits } = make();
  assert.equal(bingo.getAdminState().config.rewards.enabled, false);
  await start(bingo, { markMode: "suggest", userCooldownSeconds: 0 });
  await bingo.handleChat(viewer("a"), "!1a"); await bingo.handleChat(mod("m"), "!ok1a");
  assert.equal(credits.length, 0);
});

test("Abstimmung: alle Abstimmenden bekommen die Feldpunkte", async () => {
  const { bingo, credits } = make();
  await start(bingo, { markMode: "vote", voteThreshold: 2, userCooldownSeconds: 0, rewards: R() });
  await bingo.handleChat(viewer("a"), "!1a"); await bingo.handleChat(viewer("b"), "!1a");
  assert.deepEqual(credits[0].list, [["a", 10], ["b", 10]]);
  assert.match(credits[0].note, /Stream-Bingo 1A/);
});

test("Reihenbonus für alle Beteiligten der Reihe, Mods bringen keine Punkte, Chat nennt die Gutschrift", async () => {
  const { bingo, credits, sent } = make();
  await start(bingo, { markMode: "suggest", userCooldownSeconds: 0, rewards: R() });
  await bingo.handleChat(viewer("anna"), "!1a"); await bingo.handleChat(mod("m"), "!ok1a");
  await bingo.handleChat(mod("m"), "!1b"); // direkt durch Mod: keine Beteiligten
  await bingo.handleChat(viewer("ben"), "!1c"); await bingo.handleChat(mod("m"), "!ok1c");
  const last = credits.at(-1).list;
  assert.deepEqual(last, [["ben", 60], ["anna", 50]], "ben: Feld + Reihe, anna: Reihe");
  assert.match(sent.at(-1), /BINGO! Reihe 1.*🎁 Spielpunkte: ben \+60, anna \+50/);
  assert.equal(bingo.getAdminState().log[0].rewards.length, 2);
});

test("Volles Board: Bonus für alle Beteiligten; Obergrenze je Zuschauer und Bingo", async () => {
  const { bingo, credits } = make();
  await start(bingo, { markMode: "suggest", userCooldownSeconds: 0, rewards: R({ maxPerBoard: 120 }) }, 3);
  const coords = ["1a", "1b", "1c", "2a", "2b", "2c", "3a", "3b", "3c"];
  for (const c of coords) { await bingo.handleChat(viewer("a"), "!" + c); await bingo.handleChat(mod("m"), "!ok" + c); }
  const total = credits.flatMap(c => c.list).filter(x => x[0] === "a").reduce((n, x) => n + x[1], 0);
  assert.equal(total, 120);
  assert.deepEqual(bingo.getAdminState().rewardTotals.map(x => [x.name, x.amount]), [["a", 120]]);
});

test("Aufheben und neu markieren lohnt sich nicht über die Obergrenze; neuer Start setzt sie zurück", async () => {
  const { bingo, credits } = make();
  await start(bingo, { markMode: "suggest", userCooldownSeconds: 0, rewards: R({ maxPerBoard: 20 }) });
  for (let i = 0; i < 4; i++) { await bingo.handleChat(viewer("a"), "!2b"); await bingo.handleChat(mod("m"), "!ok2b"); await bingo.handleChat(mod("m"), "!un2b"); }
  assert.equal(credits.flatMap(c => c.list).reduce((n, x) => n + x[1], 0), 20);
  await bingo.action("end", {}, "o"); await bingo.action("draft", {}, "o"); await bingo.action("start", {}, "o");
  await bingo.handleChat(viewer("a"), "!2b"); await bingo.handleChat(mod("m"), "!ok2b");
  assert.equal(credits.at(-1).list[0][1], 10);
});

test("Chat-Spiel aus: keine Gutschrift", async () => {
  const { bingo, credits } = make({ available: false });
  await start(bingo, { markMode: "vote", voteThreshold: 2, userCooldownSeconds: 0, rewards: R() });
  await bingo.handleChat(viewer("a"), "!1a"); await bingo.handleChat(viewer("b"), "!1a");
  assert.equal(credits.length, 0);
  assert.equal(bingo.getAdminState().rewardsAvailable, false);
});

test("Teil-Update der Belohnung behält die übrigen Werte; Grenzen", async () => {
  const { bingo } = make();
  await bingo.updateConfig({ rewards: { fieldPoints: 25 } }, "o");
  let r = (await bingo.updateConfig({ rewards: { enabled: true } }, "o")).config.rewards;
  assert.equal(r.fieldPoints, 25); assert.equal(r.enabled, true);
  r = (await bingo.updateConfig({ rewards: { fieldPoints: -5, maxPerBoard: 9e9 } }, "o")).config.rewards;
  assert.equal(r.fieldPoints, 0); assert.equal(r.maxPerBoard, 1000000);
});

test("Chat-Spiel: creditUsers bucht je Nutzer einmal, ohne Startguthaben", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stube-"));
  const sk = createStubenkontrolle({ file: path.join(dir, "s.json"), dataDir: dir, sendChat: async () => ({}), audit: () => {}, resolveUser: async () => null });
  sk.ensureFile();
  const out = sk.creditUsers([{ id: "v1", login: "anna", name: "Anna", amount: 60 }, { id: "v2", amount: 0 }, { amount: 5 }], { type: "bingo_reward", note: "Stream-Bingo 1A", actor: "stream-bingo" });
  assert.deepEqual(out, [{ userId: "v1", name: "Anna", amount: 60 }]);
  const acc = sk.listAccounts({ search: "anna" })[0];
  assert.equal(acc.balance, 60);
  assert.equal(sk.transactions(5)[0].type, "bingo_reward");
});

test("Einbindung: Server übergibt Gutschrift, Oberfläche zeigt Belohnung", () => {
  const root = path.join(__dirname, "..");
  const server = fs.readFileSync(path.join(root, "app/server.js"), "utf8"), app = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
  assert.match(server, /reward: \(list,\{note\}\)=>stubenkontrolle\.creditUsers\(list,\{type:"bingo_reward"/);
  assert.match(server, /rewardAvailable: \(\)=>moduleOn\("stubenkontrolle"\)/);
  for (const k of ['id="bgRwOn"', 'id="bgRwField"', 'id="bgRwLine"', 'id="bgRwFull"', 'id="bgRwMax"', 'bingo_reward:"Stream-Bingo"']) assert.ok(app.includes(k), k);
});
