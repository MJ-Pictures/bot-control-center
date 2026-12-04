"use strict";
// 9.32.0 · Abspann: Sammlung je Stream, Abschnitte, Overlay, Einbindung.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createCredits } = require("../app/credits");
const root = path.join(__dirname, "..");
const make = () => createCredits({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), "credits-")), "c.json") });
const names = (st, key) => (st.sections.find(s => s.key === key) || { names: [] }).names;
const notice = (type, extra, who = "anna") => ({ notice_type: type, chatter_user_login: who, chatter_user_name: who[0].toUpperCase() + who.slice(1), ...extra });

test("Follower, Raids und Bits werden je Person zusammengeführt, doppelte Zustellung zählt nicht", async () => {
  const c = make();
  await c.handle("follow", { user_login: "wolke7", user_name: "Wolke7" }, { message_id: "f1" });
  await c.handle("follow", { user_login: "wolke7", user_name: "Wolke7" }, { message_id: "f1" });
  await c.handle("follow", { user_login: "wolke7", user_name: "Wolke7" }, { message_id: "f2" });
  await c.handle("raid", { from_broadcaster_user_login: "herz", from_broadcaster_user_name: "Herz", viewers: 12 });
  await c.handle("bits", { chatter_user_login: "ben", chatter_user_name: "Ben", bits: 100 }, { message_id: "b1" });
  await c.handle("bits", { chatter_user_login: "ben", chatter_user_name: "Ben", bits: 250 }, { message_id: "b2" });
  const st = c.getPublicState();
  assert.deepEqual(names(st, "followers"), ["Wolke7"]);
  assert.deepEqual(names(st, "raids"), ["Herz · 12"]);
  assert.deepEqual(names(st, "bits"), ["Ben · 350"]);
});

test("Abos: neu, Verlängerung mit Monaten, Geschenk-Empfänger; Verschenker einzeln und als Community-Geschenk", async () => {
  const c = make();
  await c.handle("notice", notice("sub", { sub: { sub_tier: "1000" } }, "anna"));
  await c.handle("notice", notice("resub", { resub: { cumulative_months: 14 } }, "kaffee"));
  await c.handle("notice", notice("community_sub_gift", { community_sub_gift: { total: 3 } }, "rhein"));
  for (const r of ["p1", "p2", "p3"]) await c.handle("notice", notice("sub_gift", { sub_gift: { recipient_user_login: r, recipient_user_name: r.toUpperCase(), community_gift_id: "g1" } }, "rhein"));
  await c.handle("notice", notice("sub_gift", { sub_gift: { recipient_user_login: "solo", recipient_user_name: "Solo" } }, "rhein"));
  await c.handle("notice", { notice_type: "community_sub_gift", chatter_is_anonymous: true, community_sub_gift: { total: 1 } });
  const st = c.getPublicState();
  assert.deepEqual(names(st, "subs"), ["Anna", "Kaffee · 14 Monate", "P1", "P2", "P3", "Solo"]);
  assert.deepEqual(names(st, "gifters"), ["Rhein · 4×", "Anonym · 1×"], "3 Community + 1 einzeln, nach Anzahl sortiert");
});

test("Streamstart beginnt eine neue Sammlung; lange Pause ebenso; ausgeschlossene Namen fehlen", async () => {
  const c = make();
  await c.updateConfig({ excludeLogins: "BotKonto, @nochEiner" }, "o");
  await c.handle("follow", { user_login: "botkonto", user_name: "BotKonto" });
  await c.handle("follow", { user_login: "anna", user_name: "Anna" });
  assert.deepEqual(names(c.getPublicState(), "followers"), ["Anna"]);
  await c.handle("online", { id: "s1" }, { message_id: "on1" });
  assert.equal(c.getPublicState().sections.length, 0, "leere Abschnitte ausgeblendet");
  assert.equal(c.getAdminState().session.source, "stream-online");
  await c.handle("follow", { user_login: "ben", user_name: "Ben" });
  const s = c.readState(); s.session.lastEventAt = new Date(Date.now() - 17 * 3600000).toISOString();
  // Pause simulieren über den gespeicherten Zustand
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "credits2-")), "c.json");
  fs.writeFileSync(file, JSON.stringify(s));
  const c2 = createCredits({ file });
  await c2.handle("follow", { user_login: "neu", user_name: "Neu" });
  assert.deepEqual(names(c2.getPublicState(), "followers"), ["Neu"]);
  assert.equal(c2.getAdminState().session.source, "auto");
});

test("Abschnitte, Überschriften und Anzahlen einstellbar; Grenzen", async () => {
  const c = make();
  await c.handle("bits", { chatter_user_login: "ben", chatter_user_name: "Ben", bits: 50 });
  await c.handle("follow", { user_login: "anna", user_name: "Anna" });
  const cfg = (await c.updateConfig({ sections: { followers: false }, labels: { bits: "CHEERS" }, showCounts: false, speed: 9999, columns: 7, endBehavior: "irgendwas" }, "o")).config;
  assert.equal(cfg.speed, 400); assert.equal(cfg.columns, 3); assert.equal(cfg.endBehavior, "stop");
  const st = c.getPublicState();
  assert.deepEqual(st.sections.map(x => [x.label, x.names]), [["CHEERS", ["Ben"]]]);
  await c.updateConfig({ hideEmptySections: false, sections: { followers: true } }, "o");
  assert.equal(c.getPublicState().sections.length, 5);
});

test("Von Hand hinzufügen und entfernen; Neue Sammlung; Vorschau ändert nichts", async () => {
  const c = make();
  await c.action("add", { section: "gifters", name: "Rhein", amount: 5 }, "o");
  assert.deepEqual(names(c.getPublicState(), "gifters"), ["Rhein · 5×"]);
  await c.action("remove", { section: "gifters", index: 0 }, "o");
  assert.equal(c.getAdminState().counts.gifters, 0);
  const demo = c.getPublicState({ test: true });
  assert.ok(names(demo, "followers").length > 3);
  assert.equal(c.getAdminState().counts.followers, 0);
  await c.action("add", { section: "followers", name: "X" }, "o");
  await c.action("reset", {}, "o");
  assert.equal(c.getAdminState().counts.followers, 0); assert.equal(c.getAdminState().session.source, "manual");
  await assert.rejects(c.action("add", { section: "quatsch", name: "X" }, "o"), /Unbekannter Abschnitt/);
});

test("Backup enthält nur Einstellungen", async () => {
  const c = make();
  await c.updateConfig({ title: "TSCHÜSS" }, "o");
  await c.handle("follow", { user_login: "anna", user_name: "Anna" });
  const b = JSON.parse(JSON.stringify(c.exportBackup()));
  assert.equal(b.config.title, "TSCHÜSS"); assert.equal(b.entries, undefined);
  const c2 = make(); await c2.restoreBackup(b);
  assert.equal(c2.getAdminState().config.title, "TSCHÜSS");
  assert.throws(() => c2.validateBackup({}), /ungültig/);
});

test("Overlay: transparent, rollt beim Einblenden in OBS neu, Vorschau- und Schleifen-Parameter", () => {
  const html = fs.readFileSync(path.join(root, "public/credits-overlay.html"), "utf8"), js = fs.readFileSync(path.join(root, "public/credits-overlay.js"), "utf8");
  assert.match(html, /background:transparent/);
  assert.match(js, /addEventListener\("obsSourceActiveChanged"/);
  assert.match(js, /params\.get\("test"\) === "1"/); assert.match(js, /params\.get\("loop"\) === "1"/);
  assert.doesNotMatch(html + js, /color-mix/);
});

test("Einbindung: Modul, Bot-Laufzeit, Server, CSP, Backup, Oberfläche", () => {
  const { getModule } = require("../shared/modules");
  const m = getModule("credits"); assert.ok(m && m.defaultEnabled === false && m.overlayPages.includes("/credits/overlay"));
  const rt = fs.readFileSync(path.join(root, "shared/twitch-runtime.js"), "utf8"), web = fs.readFileSync(path.join(root, "app/server.js"), "utf8"), app = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
  assert.match(rt, /\(isModuleEnabled\(settings, "chatOverlay"\) \|\| isModuleEnabled\(settings, "credits"\)\) && \["sub", "resub", "sub_gift", "community_sub_gift"\]/);
  assert.match(rt, /if \(isModuleEnabled\(settings, "chatOverlay"\) \|\| isModuleEnabled\(settings, "credits"\)\) \{\n    try \{\n      const bits/);
  assert.match(rt, /twitchEvents\.emit\("stream-online"/);
  for (const t of ["follow", "raid", "chat-notice", "chat-bits", "stream-online"]) assert.ok(web.includes(`twitchEvents.on("${t}","Abspann"`), t);
  assert.match(web, /"\/api\/credits\/public\/state",/);
  assert.match(web, /credits: \{ \/\/ 9\.32\.0\n    label:"Abspann"/);
  assert.match(fs.readFileSync(path.join(root, "shared/csp.js"), "utf8"), /"\/credits\/overlay"/);
  assert.match(app, /\{tab:"credits",label:"Abspann",capability:"twitch\.followathon\.view",module:"credits"\}/);
  assert.match(app, /value="credits" checked/);
});
