"use strict";
// 9.33.1 · Wartungsmodus beim Update: „Kanalrechte werden gerade verarbeitet“ (Freigeben und Installieren, 04.12.2026)
// und fehlende Freigabe-Meldung. Ursachen: Abbruch statt kurz zu warten, 5-s-Grenze der Weboberfläche für den
// Discord-Dienst, keine Zeitbegrenzung für Discord-Anfragen.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "discord-app/discord-server.js"), "utf8");

test("Wartungsmodus wartet auf laufende Kanalzeiten-Runde statt sofort abzubrechen", async () => {
  const fn = src.match(/async function waitForChannelPermissionsIdle\(maxMs=45000\)\{[\s\S]*?\n\}/)[0];
  const ctx = { maintenanceRunning: false, channelTimesRunning: true, maintenanceChanging: false, setTimeout, Date };
  vm.createContext(ctx); vm.runInContext(fn + "\nthis.wait=waitForChannelPermissionsIdle;", ctx);
  const started = Date.now();
  setTimeout(() => { ctx.channelTimesRunning = false; }, 600);
  await ctx.wait(5000);
  assert.ok(Date.now() - started >= 500, "hat gewartet");
  ctx.maintenanceRunning = true;
  await assert.rejects(ctx.wait(400), /seit über 0 s|Kanalrechte werden gerade verarbeitet/);
});

test("setMaintenance: wartet, sperrt den Zeitplan während des Umschaltens, protokolliert Fehler", () => {
  assert.doesNotMatch(src, /async function setMaintenance\(body\)\{\n  if\(maintenanceRunning\|\|channelTimesRunning\)throw/);
  assert.match(src, /async function setMaintenance\(body\)\{\n  await waitForChannelPermissionsIdle\(\);\n  maintenanceChanging=true;/);
  assert.match(src, /finally\{maintenanceChanging=false;\}/);
  assert.match(src, /if\(maintenanceChanging&&source!=="maintenance-end"\)return \{ok:true,status:"maintenance_changing"\};/);
  assert.match(src, /recordMaintenanceEvent\("maintenance_error"/);
  assert.match(src, /recordMaintenanceEvent\(errors\.length\?"unlock_message_error":"unlock_message"/);
});

test("Discord-Anfragen haben eine Zeitbegrenzung", () => {
  assert.match(src, /const DISCORD_FETCH_TIMEOUT_MS=20000;/);
  assert.match(src, /signal: options\.signal \|\| AbortSignal\.timeout\(DISCORD_FETCH_TIMEOUT_MS\)/);
  assert.match(src, /Discord antwortet nicht \(Zeitüberschreitung/);
});

test("Weboberfläche gibt dem Wartungsmodus bis zu 120 s; Standard bleibt 5 s", async () => {
  assert.match(fs.readFileSync(path.join(root, "shared/update-service.js"), "utf8"), /JSON\.stringify\(\{active\}\),timeoutMs:120000\}/);
  assert.match(fs.readFileSync(path.join(root, "app/server.js"), "utf8"), /"\/channel-times\/maintenance",\{method:"PUT",body:JSON\.stringify\(body\|\|\{\}\),timeoutMs:120000\}/);
  // Echte Anfrage gegen einen langsamen Testserver
  const srv = http.createServer((req, res) => setTimeout(() => res.end(JSON.stringify({ ok: true })), 1500));
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  const prev = process.env.DISCORD_SERVICE_URL;
  process.env.DISCORD_SERVICE_URL = `http://127.0.0.1:${port}`;
  delete require.cache[require.resolve("../shared/bcc-core")];
  let core;
  try { core = require("../shared/bcc-core"); } catch { core = null; }
  try {
    if (core && typeof core.discordServiceRequest === "function") {
      await assert.rejects(core.discordServiceRequest("/x", { timeoutMs: 1000 }), /innerhalb von 1 Sekunden/);
      const ok = await core.discordServiceRequest("/x", { timeoutMs: 5000 });
      assert.equal(ok.body.ok, true);
    } else {
      assert.match(fs.readFileSync(path.join(root, "shared/bcc-core.js"), "utf8"), /const \{ timeoutMs: rawTimeout, \.\.\.fetchOptions \} = options;/);
    }
  } finally {
    srv.close(); if (prev === undefined) delete process.env.DISCORD_SERVICE_URL; else process.env.DISCORD_SERVICE_URL = prev;
  }
});

test("Ereignisprotokoll zeigt Wartungs-Einträge lesbar (kein „#null“) mit Fehlertext", () => {
  const app = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
  assert.match(app, /maintenance_error:"Fehler Wartungsmodus",unlock_message:"Freigabe-Meldung gesendet"/);
  assert.match(app, /\$\{e\.channelId\|\|e\.channelName\?`#\$\{esc\(e\.channelName\|\|e\.channelId\)\}`:e\.source==="vacation"\|\|\/\^vacation\/\.test\(e\.type\)\?"Urlaubsmodus":"Wartungsmodus"\}/);
});
