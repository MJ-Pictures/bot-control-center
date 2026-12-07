"use strict";
// 9.34.1 · Kanalzeiten: Wechsel zur selben Zeit als Sammelmeldung im Log (Mario, 06.12.2026: „Wird sonst zu krass!“).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const rd = (f) => fs.readFileSync(path.join(root, f), "utf8");
const src = rd("discord-app/discord-server.js");

// Reine Gruppierungsfunktion aus dem Bot-Quelltext laden.
function loadGroup() {
  const start = src.indexOf("function groupChannelTimeLogs(batch){");
  const end = src.indexOf("async function flushChannelTimeLogs", start);
  assert.ok(start > 0 && end > start, "groupChannelTimeLogs fehlt");
  return new Function(`${src.slice(start, end)}; return groupChannelTimeLogs;`)();
}
const e = (kind, id, name, roles = "Member", source = "scheduler") => ({ kind, channel: name, channelMention: `<#${id}>`, roles, source });

test("Gleiche Zeit: eine Meldung, gleiche Rollen in einer Zeile, abweichende Rollen in eigener Zeile", () => {
  const group = loadGroup();
  const closed = group([e("closed", 1, "talk"), e("closed", 2, "memes"), e("closed", 3, "zählen", "Member, Moderator")]);
  assert.equal(closed.length, 1);
  assert.equal(closed[0].eventKey, "channel-times.closed");
  assert.deepEqual(closed[0].data, [
    { channel: "talk, memes", channelMention: "<#1>, <#2>", roles: "Member", source: "scheduler", count: 2 },
    { channel: "zählen", channelMention: "<#3>", roles: "Member, Moderator", source: "scheduler", count: 1 }
  ]);
  const opened = group([e("opened", 1, "talk"), e("opened", 2, "memes"), e("opened", 3, "zählen")]);
  assert.equal(opened.length, 1);
  assert.deepEqual(opened[0].data, [{ channel: "talk, memes, zählen", channelMention: "<#1>, <#2>, <#3>", source: "scheduler", count: 3 }]);
});

test("Öffnen und Schließen im selben Durchlauf bleiben getrennte Meldungen; ein einzelner Wechsel wie bisher", () => {
  const group = loadGroup();
  const both = group([e("closed", 1, "talk"), e("opened", 2, "memes")]);
  assert.deepEqual(both.map(x => x.eventKey), ["channel-times.closed", "channel-times.opened"]);
  assert.equal(both[0].data.length, 1);
  assert.match(src, /sendDiscordLogEvent\(m\.eventKey,m\.data\.length===1\?m\.data\[0\]:m\.data\)/);
});

test("Einbindung: Durchlauf sammelt, manuelle Aktionen melden sofort, Log-Versand kann mehrere Zeilen", () => {
  assert.match(src, /const results=\[\],logBatch=\[\];/);
  assert.match(src, /closeChannelTimeProfile\(profile,\{source,announce,logBatch\}\)/);
  assert.match(src, /openChannelTimeProfile\(profile,\{source,announce,logBatch\}\)/);
  assert.match(src, /\}finally\{channelTimesRunning=false;await flushChannelTimeLogs\(logBatch\);\}/);
  assert.match(src, /return closeChannelTimeProfile\(profile,\{source:"manual",announce:true\}\);/, "manuell ohne Sammlung");
  assert.match(src, /if\(Array\.isArray\(logBatch\)\)logBatch\.push\(\{kind:"closed",\.\.\.logData\}\);else await channelTimeLog\("channel-times\.closed",logData\);/);
  assert.match(src, /const rows=Array\.isArray\(data\)\?data:\[data\]/);
  assert.match(src, /const more=rows\.slice\(1\)\.map\(d=>renderDiscordLogTemplate\(event\.template,\{timestamp:now\(\),\.\.\.d\}\)\)/);
  assert.match(rd("VERSION"), /^9\.34\.1/);
  assert.ok(fs.existsSync(path.join(root, "UPDATE-9.34.1.md")));
});
