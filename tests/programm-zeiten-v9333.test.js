"use strict";
// 9.33.3 · Programm: Uhrzeit als Textfeld mit Formatierung, neuer Punkt beginnt mit dem Ende des vorherigen
// (Mario, 05.12.2026: Safari-Uhrzeitfelder zeigten graue Scheinwerte → „Punkt 2: Uhrzeit fehlt.“).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const app = fs.readFileSync(path.join(__dirname, "..", "public/app.js"), "utf8");

test("Uhrzeit-Eingaben werden zu hh:mm, Ungültiges erkannt", () => {
  const src = app.match(/const normTime=v=>\{[\s\S]*?return `\$\{String\(h\)\.padStart\(2,"0"\)\}:\$\{String\(m\)\.padStart\(2,"0"\)\}`;\};/)[0];
  const ctx = {}; vm.createContext(ctx); vm.runInContext(src + "\nthis.f=normTime;", ctx);
  const cases = { "1235": "12:35", "12.35": "12:35", "12:35": "12:35", "9": "09:00", "930": "09:30", "9:5": "09:05", "0": "00:00", "": "", "  ": "", "12h30": "12:30" };
  for (const [i, o] of Object.entries(cases)) assert.equal(ctx.f(i), o, i);
  for (const bad of ["2460", "25", "12:60", "abc", "12345"]) assert.equal(ctx.f(bad), null, bad);
});

test("Neuer Punkt: Datum und Beginn aus dem vorherigen (Ende, sonst Beginn); Textfelder statt type=time", () => {
  assert.match(app, /const date=g\("date"\)\|\|todayBerlin\(\),time=normTime\(g\("endtime"\)\)\|\|normTime\(g\("time"\)\)\|\|"";/);
  assert.doesNotMatch(app, /<input type="time" data-tt=/);
  assert.match(app, /Punkt \$\{bad\+1\}: Uhrzeit bitte als hh:mm eingeben/);
});
