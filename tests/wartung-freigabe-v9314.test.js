"use strict";
// 9.31.4 · Freigabe-Meldung nach der Wartung geht nicht mehr verloren (Update 9.31.1 am 04.12.2026: „Update abgeschlossen“,
// aber keine „FREIGABE ERTEILT“-Meldung).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "..", "discord-app/discord-server.js"), "utf8");
const fnSrc = src.match(/async function sendPendingUnlockMessage\(kind="maintenance"\)\{[\s\S]*?\n\}/)[0];

function run(maintenance, failing = new Set()) {
  const sent = [];
  const ctx = {
    channelTimesState: { maintenance }, sent, lockState: () => maintenance,
    sendChannelMessage: async (id, text) => { if (failing.has(id)) throw new Error("Missing Access"); sent.push([id, text]); },
    channelById: id => ({ id, name: "kanal-" + id }), saveChannelTimesState: () => {}, warn: () => {}, recordMaintenanceEvent: () => {}
  };
  vm.createContext(ctx); vm.runInContext(fnSrc + "\nthis.f=sendPendingUnlockMessage;", ctx);
  return { ctx, sent };
}

test("Vorgemerkte Freigabe wird in jeden Kanal gesendet und danach gelöscht", async () => {
  const m = { active: false, unlockMessage: "alt", unlockPending: { message: "✅ FREIGABE", channelIds: ["1", "2"], attempts: 0 } };
  const { ctx, sent } = run(m);
  const r = await ctx.f();
  assert.equal(r.sent, 2); assert.deepEqual(sent.map(x => x[1]), ["✅ FREIGABE", "✅ FREIGABE"]);
  assert.equal(m.unlockPending, undefined);
});

test("Fehlgeschlagene Kanäle bleiben vorgemerkt, nach drei Versuchen wird aufgegeben", async () => {
  const m = { active: false, unlockPending: { message: "F", channelIds: ["1", "2"], attempts: 0 } };
  const { ctx, sent } = run(m, new Set(["2"]));
  await ctx.f();
  assert.deepEqual(sent.map(x => x[0]), ["1"]);
  assert.deepEqual([...m.unlockPending.channelIds], ["2"]); assert.match(m.lastError, /kanal-2: Missing Access\) – wird wiederholt/);
  await ctx.f(); await ctx.f();
  assert.equal(m.unlockPending, undefined, "kein Dauer-Wiederholen");
});

test("Während einer aktiven Wartung wird nichts gesendet", async () => {
  const m = { active: true, unlockPending: { message: "F", channelIds: ["1"], attempts: 0 } };
  const { ctx, sent } = run(m);
  await ctx.f();
  assert.equal(sent.length, 0);
});

test("Wartungsende: erst vormerken, dann melden, Kanalzeiten-Fehler brechen nicht ab; Wiederholung und Neustart senden nach", () => {
  const end = src.slice(src.indexOf("}else if(!active&&m.active){"), src.indexOf("async function updateChannelTimesConfig"));
  const iPending = end.indexOf("m.unlockPending={message:vacation?renderVacationMessage(unlockMessage,m):unlockMessage,channelIds:maintenanceTargets(kind).map(c=>c.id)");
  const iInactive = end.indexOf("m.active=false;m.activatedAt=null;");
  const iSend = end.indexOf("await sendPendingUnlockMessage(kind);");
  const iReconcile = end.indexOf('await reconcileChannelTimes({source:"maintenance-end",announce:false});');
  assert.ok(iPending > 0 && iPending < iInactive && iInactive < iSend && iSend < iReconcile, "Reihenfolge");
  assert.match(end, /\}catch\(e\)\{m\.lastError=`Kanalzeiten nach der Wartung: \$\{e\.message\}`;saveChannelTimesState\(\);(recordMaintenanceEvent\("maintenance_error",m\.lastError,kind\);)?\}/); // 9.33.1: zusätzlich im Protokoll
  assert.match(end, /if\(!active&&!m\.active&&m\.unlockPending\)await sendPendingUnlockMessage\(kind\);/);
  assert.doesNotMatch(end, /for\(const ch of maintenanceTargets\(\)\)await sendChannelMessage\(ch\.id,unlockMessage\)/);
  assert.match(src, /if\(channelTimesState\[kind\]\?\.unlockPending\)sendPendingUnlockMessage\(kind\)/);
});
