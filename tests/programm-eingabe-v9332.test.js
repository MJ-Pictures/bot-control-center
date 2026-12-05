"use strict";
// 9.33.2 · Programm anlegen: „Jeder Programmpunkt braucht eine Startzeit und einen Titel.“ (Mario, 05.12.2026).
// Leere Zeilen werden ignoriert, Fehler nennen Zeile und Feld, Datum und Uhrzeit sind getrennte Felder.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createTimetable } = require("../app/timetable");
const make = () => createTimetable({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tt2-")), "t.json") });

test("Komplett leere Zeilen werden ignoriert", async () => {
  const t = make();
  const st = await t.saveProgram({ items: [{ start: "", title: "", subtitle: "" }, { start: "2026-12-06T14:00", title: "Q&A" }, { id: "", start: "", title: "  " }] }, "o");
  assert.deepEqual(st.items.map(x => x.title), ["Q&A"]);
});

test("Fehler nennen Zeile und fehlendes Feld", async () => {
  const t = make();
  await assert.rejects(t.saveProgram({ items: [{ start: "2026-12-06T14:00", title: "A" }, { start: "2026-12-06T", title: "Talk" }] }, "o"), /Punkt 2 \(„Talk“\): Uhrzeit fehlt\./);
  await assert.rejects(t.saveProgram({ items: [{ start: "T14:00", title: "" }] }, "o"), /Punkt 1: Datum fehlt, Thema fehlt\./);
});

test("Ende am Folgetag (über Mitternacht) wird angenommen", async () => {
  const t = make();
  const st = await t.saveProgram({ items: [{ start: "2026-12-06T23:30", end: "2026-12-07T00:30", title: "Nachtschicht" }] }, "o");
  assert.equal(st.items[0].end, "2026-12-07T00:30");
});

test("Oberfläche: getrennte Datum-/Uhrzeit-Felder, Folgetag-Logik, Datum aus vorheriger Zeile", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "public/app.js"), "utf8");
  assert.match(app, /<input type="date" data-tt="date"/); assert.match(app, /class="tt-time" data-tt="time"/); assert.match(app, /data-tt="endtime"/); // 9.33.3: Textfeld statt type=time
  assert.doesNotMatch(app, /type="datetime-local" data-tt="start"/);
  assert.match(app, /end=date&&time&&et\?`\$\{et<=time\?nextDay\(date\):date\}T\$\{et\}`:""/);
  assert.match(app, /const date=g\("date"\)\|\|todayBerlin\(\)/); // 9.33.3: Datum der letzten Zeile
  assert.match(app, /blank:!g\("title"\)\.value\.trim\(\)&&!g\("subtitle"\)\.value\.trim\(\)/);
});
