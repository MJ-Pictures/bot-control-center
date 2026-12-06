"use strict";
// 9.34.0 · Programm im laufenden Event anpassen: tauschen, ab hier verschieben, verlängern/kürzen, jetzt starten,
// Konfliktschutz bei zwei Bearbeitern, eigenes Recht (Twitch-Mods automatisch).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createTimetable, berlinLocalToUtc, utcToBerlinLocal, shiftLocal } = require("../app/timetable");
const root = path.join(__dirname, "..");
const rd = (f) => fs.readFileSync(path.join(root, f), "utf8");
const make = () => createTimetable({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tt34-")), "t.json") });
const local = (min) => utcToBerlinLocal(Date.now() + min * 60000);
const minsBetween = (a, b) => (Date.parse(berlinLocalToUtc(b)) - Date.parse(berlinLocalToUtc(a))) / 60000;

async function sample(t) {
  const base = local(60);
  return t.saveProgram({ items: [
    { start: base, end: shiftLocal(base, 30), title: "A" },
    { start: shiftLocal(base, 40), end: shiftLocal(base, 60), title: "B" },
    { start: shiftLocal(base, 60), title: "C" },
    { start: shiftLocal(base, 90), title: "D" }
  ] }, "mario");
}

test("Ortszeit-Hilfen: UTC → Berlin und Verschieben über Mitternacht und Zeitumstellung", () => {
  assert.equal(utcToBerlinLocal(Date.parse("2026-12-04T13:30:00Z")), "2026-12-04T14:30");
  assert.equal(utcToBerlinLocal(Date.parse("2026-07-04T12:30:00Z")), "2026-07-04T14:30");
  assert.equal(shiftLocal("2026-12-04T23:50", 15), "2026-12-05T00:05");
  assert.equal(shiftLocal("2026-03-29T01:50", 20), "2026-03-29T03:10", "Sommerzeit-Sprung");
});

test("Tauschen: Zeitfenster wandern mit, Pause bleibt, Rest unverändert", async () => {
  const t = make(); const st = await sample(t);
  const [A, B, C, D] = st.items;
  const out = await t.action("swap", { id: B.id, direction: "up" }, "mod");
  const by = Object.fromEntries(out.items.map(x => [x.title, x]));
  assert.deepEqual(out.items.map(x => x.title), ["B", "A", "C", "D"]);
  assert.equal(by.B.start, A.start); assert.equal(minsBetween(by.B.start, by.B.end), 20);
  assert.equal(minsBetween(by.B.end, by.A.start), 10, "Pause von 10 Min. bleibt");
  assert.equal(minsBetween(by.A.start, by.A.end), 30);
  assert.equal(by.C.start, C.start); assert.equal(by.D.start, D.start);
  await assert.rejects(t.action("swap", { id: out.items[0].id, direction: "up" }, "mod"), /ganz oben/);
  assert.equal(out.programBy, "mod"); assert.equal(out.programRev, st.programRev + 1);
});

test("Ab hier verschieben: Punkt und alle folgenden, davor bleibt", async () => {
  const t = make(); const st = await sample(t);
  const out = await t.action("shift", { id: st.items[1].id, minutes: 5 }, "mod");
  assert.equal(out.items[0].start, st.items[0].start);
  for (let i = 1; i < 4; i++) assert.equal(minsBetween(st.items[i].start, out.items[i].start), 5);
  assert.equal(minsBetween(st.items[1].end, out.items[1].end), 5, "Ende wandert mit");
});

test("Verlängern/Kürzen: folgende rücken nach, ohne Ende nur die folgenden, mindestens 1 Min.", async () => {
  const t = make(); const st = await sample(t);
  let out = await t.action("extend", { id: st.items[0].id, minutes: 5 }, "mod");
  assert.equal(out.items[0].start, st.items[0].start); assert.equal(minsBetween(st.items[0].end, out.items[0].end), 5);
  assert.equal(minsBetween(st.items[1].start, out.items[1].start), 5); assert.equal(minsBetween(st.items[3].start, out.items[3].start), 5);
  out = await t.action("extend", { id: out.items[2].id, minutes: -5 }, "mod"); // C ohne Ende
  assert.equal(minsBetween(st.items[2].start, out.items[2].start), 5, "C selbst bleibt");
  assert.equal(minsBetween(st.items[3].start, out.items[3].start), 0, "D rückt 5 Min. vor");
  out = await t.action("extend", { id: out.items[1].id, minutes: -600 }, "mod"); // B: 20 Min. → 1 Min.
  assert.equal(minsBetween(out.items[1].start, out.items[1].end), 1);
});

test("Jetzt starten: Beginn = jetzt (mit laufender Verspätung), folgende um dasselbe Delta, manuell aus", async () => {
  const t = make(); const st = await sample(t);
  await t.action("delay", { minutes: 10 }, "mod");
  await t.action("set", { id: st.items[0].id }, "mod");
  const out = await t.action("startNow", { id: st.items[1].id }, "mod");
  assert.equal(out.manualIndex, null);
  const nowLocal = utcToBerlinLocal(Date.now());
  assert.ok(Math.abs(minsBetween(nowLocal, utcToBerlinLocal(Date.parse(out.effective[st.items[1].id])))) <= 1, "tatsächlicher Beginn ist jetzt");
  assert.equal(out.now, st.items[1].id);
  const eff = (id) => Date.parse(out.effective[id]);
  assert.equal((eff(st.items[2].id) - eff(st.items[1].id)) / 60000, minsBetween(st.items[1].start, st.items[2].start), "tatsächlicher Abstand bleibt");
  assert.equal(out.items.find(x => x.id === st.items[0].id).start, st.items[0].start, "nicht betroffene Punkte bleiben");
});

test("Konfliktschutz: Speichern mit veraltetem Stand wird abgelehnt", async () => {
  const t = make(); const st = await sample(t);
  await t.action("shift", { id: st.items[0].id, minutes: 5 }, "kollege");
  await assert.rejects(t.saveProgram({ baseRev: st.programRev, items: st.items }, "mario"), e => e.conflict === true && e.status === 409 && /von kollege geändert/.test(e.message));
  const fresh = t.getAdminState();
  const ok = await t.saveProgram({ baseRev: fresh.programRev, items: fresh.items }, "mario");
  assert.equal(ok.programBy, "mario");
  await t.saveProgram({ items: fresh.items }, "alt"); // ohne baseRev (ältere Oberfläche) weiterhin möglich
});

test("Einbindung: eigenes Recht, Mods automatisch, 409 bei Konflikt, Live-Zeile in der Oberfläche", () => {
  const srv = rd("app/server.js"), app = rd("public/app.js");
  assert.match(srv, /key:"timetable",label:"Programm \(Timetable\)",view:"twitch\.timetable\.view",edit:"twitch\.timetable\.edit"/);
  assert.match(srv, /"twitch\.timetable":\["twitch\.timetable\.view","twitch\.timetable\.edit"\]/);
  assert.match(srv, /const TWITCH_MOD_DEFAULT=\["twitch\.dashboard\.view","twitch\.timetable\.view","twitch\.timetable\.edit"\];/);
  assert.match(srv, /startsWith\("\/api\/timetable"\)\)return p\.includes\("\/public\/"\)\?null:\(write\?"twitch\.timetable\.edit":"twitch\.timetable\.view"\)/);
  assert.match(srv, /e\.conflict\?json\(res,409,\{error:e\.message,conflict:true\}\)/);
  assert.match(app, /data-tt-live="startNow"/); assert.match(app, /Nur als „Jetzt“ markieren/);
  assert.match(app, /baseRev:d\.programRev\|\|0/); assert.match(app, /if\(ttDirty\)return;/); assert.match(app, /,15000\);/);
  assert.match(app, /#ttRows tr\.tt-item/);
});
