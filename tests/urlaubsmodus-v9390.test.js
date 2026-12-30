"use strict";
// 9.39.0 · Urlaubsmodus: die echten Funktionen aus dem Discord-Dienst gegen einen nachgebildeten Server.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "..", "discord-app/discord-server.js"), "utf8");
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return src.slice(a, b); };
const code = [
  cut("function normalizeMaintenanceScope(", "let channelTimesStateRevision"),
  cut("let maintenanceRunning=false;", "async function updateChannelTimesConfig(")
].join("\n");

function setup(clock = "2027-01-02T10:00:00Z") {
  const sent = [], overwrites = new Map([["100001:7", { allow: "1024", deny: "0" }]]);
  const lock = () => ({ active: false, scope: "custom", channelIds: ["100001"], roles: { member: true, administrator: false }, lockMessage: "zu bis {datum}", unlockMessage: "offen seit {datum}", snapshots: {} });
  let time = Date.parse(clock);
  class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [time])); } static now() { return time; } }
  const ctx = {
    Date: FakeDate, Intl, BigInt, Set, JSON, Object, String, Number, Math, Promise, setTimeout,
    IDS: { roles: { member: "7", administrator: "8" } }, DEFAULT_MAINTENANCE: lock(),
    roleFlag: (r, k) => r[k] === true,
    channelTimesState: { maintenance: lock(), vacation: { ...lock(), returnDate: "", returnTime: "08:00", autoUnlock: false }, events: [], active: {} },
    channelTimesConfig: { timezone: "Europe/Berlin", profiles: [] }, emergencyState: { active: false }, channelTimesRunning: false,
    channelById: id => ({ id, type: 0, name: "talk" }), verifyGuildConfiguration: async () => {},
    snapshotOverwrite: (c, r) => ({ ...(overwrites.get(`${c.id}:${r}`) || { allow: "0", deny: "0" }) }),
    putRoleOverwrite: async (c, r, allow, deny) => overwrites.set(`${c}:${r}`, { allow: String(allow), deny: String(deny) }),
    restoreRoleOverwrite: async (c, r, s) => overwrites.set(`${c}:${r}`, s),
    CHANNEL_TIME_LOCK_FLAGS_BASE: [2048n], CHANNEL_TIME_LOCK_FLAGS_THREADS: [],
    sendChannelMessage: async (id, text) => sent.push(text), reconcileChannelTimes: async () => ({}),
    saveChannelTimesState: () => {}, channelTimesView: () => ({ vacation: ctx.channelTimesState.vacation }),
    now: () => new FakeDate().toISOString(), warn: () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(code + "\nthis.api={setVacation,setMaintenance,runVacation,localStamp,normalizeVacationSchedule};", ctx);
  return { ctx, sent, overwrites, api: ctx.api, at: iso => { time = Date.parse(iso); } };
}

test("Aktivieren sperrt und meldet mit Datum; Beenden stellt die Rechte wieder her", async () => {
  const { ctx, sent, overwrites, api } = setup();
  await api.setVacation({ active: true, returnDate: "2027-01-10", returnTime: "09:30" });
  assert.equal(overwrites.get("100001:7").deny, "2048");
  assert.equal(sent[0], "zu bis 10.01.2027");
  assert.equal(ctx.channelTimesState.maintenance.active, false);
  await api.setVacation({ active: false });
  assert.deepEqual(overwrites.get("100001:7"), { allow: "1024", deny: "0" });
  assert.equal(sent[1], "offen seit 10.01.2027");
});

test("Automatische Freigabe erst zum Termin (Ortszeit), auch nach längerem Ausschalten", async () => {
  const { ctx, sent, api, at } = setup();
  await api.setVacation({ active: true, returnDate: "2027-01-10", returnTime: "09:30", autoUnlock: true });
  at("2027-01-10T08:29:00Z"); await api.runVacation();
  assert.equal(ctx.channelTimesState.vacation.active, true);
  at("2027-01-12T17:00:00Z"); await api.runVacation();
  assert.equal(ctx.channelTimesState.vacation.active, false);
  assert.equal(sent.at(-1), "offen seit 10.01.2027");
  assert.equal(ctx.channelTimesState.events.at(-1).source, "automatic");
});

test("Ohne Automatik bleibt die Sperre auch nach dem Termin", async () => {
  const { ctx, api, at } = setup();
  await api.setVacation({ active: true, returnDate: "2027-01-10" });
  at("2027-03-01T12:00:00Z"); await api.runVacation();
  assert.equal(ctx.channelTimesState.vacation.active, true);
});

test("Pflichtangaben und gegenseitiger Ausschluss mit dem Wartungsmodus", async () => {
  const { api } = setup();
  await assert.rejects(api.setVacation({ active: true, autoUnlock: true }), /Rückkehrdatum/);
  await assert.rejects(api.setVacation({ active: true }), /\{datum\}/);
  await assert.rejects(api.setVacation({ active: true, returnDate: "2027-02-31" }), /ungültig/);
  await assert.rejects(api.setVacation({ active: true, returnDate: "2027-01-01", autoUnlock: true }), /Vergangenheit/);
  await api.setVacation({ active: true, returnDate: "2027-01-10" });
  await assert.rejects(api.setMaintenance({ active: true }), /Urlaubsmodus/);
});

test("Speicherung, Route, Update-Dienst und Oberfläche sind verdrahtet", () => {
  const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  assert.match(read("shared/pg-sync-store.js"), /warning_state\?\.vacation/);
  assert.match(read("app/server.js"), /\/api\/discord\/channel-times\/vacation[\s\S]{0,200}discord\.channel-times\.edit/);
  assert.match(read("shared/update-service.js"), /vacation\?\.active===true/);
  assert.match(read("public/app.js"), /id="vacationToggle"/);
});
