"use strict";
// 9.31.3 · Discord-Zugriffsrechte: Änderung je Recht (deutsch/englisch), wählbare Ziele, fehlende Ziele sperren nicht mehr,
// Übersicht aller Kanäle mit wirksamen Rechten.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "discord-app/discord-server.js"), "utf8");
const app = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
const web = fs.readFileSync(path.join(root, "app/server.js"), "utf8");

// Ausgewählte reine Funktionen aus dem Discord-Dienst in einer Sandbox auswerten.
function grab(re) { const m = src.match(re); assert.ok(m, String(re)); return m[0]; }
const code = [
  grab(/const PERM = \{[\s\S]*?\n\};/),
  grab(/const PERM_LABELS = \[[\s\S]*?\]\.map\(\(\[bit,de,en\]\)=>\(\{flag:1n<<bit,de,en\}\)\);/),
  grab(/const permLabel=.*\n/), grab(/function overwriteLabels\(o\)\{[\s\S]*?\n\}/),
  grab(/function overwriteBitDiff\(previous,allowFlags,denyFlags\)\{[\s\S]*?\n\}/),
  grab(/function sameOverwrites\(a,b\)\{[\s\S]*?\n\}/),
  grab(/function cleanId\(value, fallback=null\) \{[\s\S]*?\n\}/),
  grab(/const ACCESS_TARGET_KEYS=.*\n/), grab(/function normalizeAccessTargets\(raw\)\{[\s\S]*?\n\}/),
  grab(/function roleBasePermissions\(member, roles\) \{[\s\S]*?\n\}/), grab(/function effectiveChannelPermissions\(member, channel, roles\) \{[\s\S]*?\n\}/),
  grab(/function hasPerm\(bits, flag\) \{.*\}/),
  "this.api={PERM,permLabel,overwriteLabels,overwriteBitDiff,sameOverwrites,normalizeAccessTargets,effectiveChannelPermissions,hasPerm};"
].join("\n");
const ctx = { IDS: { guild: "100" } }; vm.createContext(ctx); vm.runInContext(code, ctx);
const A = ctx.api, P = A.PERM;

test("Änderung je Recht: jetzt → soll, deutsch mit englischem Namen", () => {
  // Regelkanal: @everyone soll sehen/Verlauf/Reaktionen dürfen, nicht schreiben/Threads. Jetzt: Reaktionen verboten, Senden nicht gesetzt.
  const prev = { allow: (P.VIEW_CHANNEL | P.READ_MESSAGE_HISTORY).toString(), deny: (P.ADD_REACTIONS | P.CREATE_PUBLIC_THREADS | P.CREATE_PRIVATE_THREADS | P.SEND_MESSAGES_IN_THREADS).toString() };
  const diff = A.overwriteBitDiff(prev, [P.VIEW_CHANNEL, P.READ_MESSAGE_HISTORY, P.ADD_REACTIONS], [P.SEND_MESSAGES, P.CREATE_PUBLIC_THREADS, P.CREATE_PRIVATE_THREADS, P.SEND_MESSAGES_IN_THREADS]);
  assert.deepEqual(JSON.parse(JSON.stringify(diff)), [
    { de: "Reaktionen hinzufügen", en: "Add Reactions", from: "deny", to: "allow" },
    { de: "Nachrichten senden", en: "Send Messages", from: "neutral", to: "deny" }
  ]);
  assert.equal(A.overwriteBitDiff(null, [P.VIEW_CHANNEL], []).length, 1, "ohne Eintrag ist alles „nicht gesetzt“");
  assert.equal(A.overwriteBitDiff({ allow: P.VIEW_CHANNEL.toString(), deny: "0" }, [P.VIEW_CHANNEL], []).length, 0);
});

test("Overwrites werden in deutsche Rechte mit englischem Namen übersetzt", () => {
  const l = A.overwriteLabels({ allow: (P.VIEW_CHANNEL | P.CONNECT).toString(), deny: (P.SPEAK | P.STREAM).toString() });
  assert.deepEqual([...l.allow.map(x => x.de)], ["Kanal ansehen", "Verbinden"]);
  assert.deepEqual([...l.deny.map(x => `${x.de}/${x.en}`)], ["Sprechen/Speak", "Video/Video"]);
});

test("Synchron-Erkennung vergleicht Overwrites unabhängig von der Reihenfolge", () => {
  const a = [{ id: "1", type: 0, allow: "1024", deny: "0" }, { id: "2", type: 0, allow: "0", deny: "1024" }];
  assert.equal(A.sameOverwrites(a, [...a].reverse()), true);
  assert.equal(A.sameOverwrites(a, [a[0]]), false);
  assert.equal(A.sameOverwrites([], undefined), true);
});

test("Wirksame Rechte: @everyone-Overwrite und Rollen-Overwrite", () => {
  const roles = [{ id: "100", permissions: (P.VIEW_CHANNEL | P.SEND_MESSAGES | P.ADD_REACTIONS).toString() }, { id: "200", permissions: "0" }];
  const ch = { permission_overwrites: [{ id: "100", type: 0, allow: "0", deny: P.VIEW_CHANNEL.toString() }, { id: "200", type: 0, allow: P.VIEW_CHANNEL.toString(), deny: P.SEND_MESSAGES.toString() }] };
  const ev = A.effectiveChannelPermissions({ roles: [], user: { id: "0" } }, ch, roles);
  const mem = A.effectiveChannelPermissions({ roles: ["200"], user: { id: "0" } }, ch, roles);
  assert.equal(A.hasPerm(ev, P.VIEW_CHANNEL), false);
  assert.equal(A.hasPerm(mem, P.VIEW_CHANNEL), true); assert.equal(A.hasPerm(mem, P.SEND_MESSAGES), false); assert.equal(A.hasPerm(mem, P.ADD_REACTIONS), true);
});

test("Zuordnung der Ziele: nur bekannte Schlüssel, gültige IDs oder „none“", () => {
  const t = A.normalizeAccessTargets({ waiting: "123456789012345678", bwtalk: "none", intern: "abc", fremd: "123456789012345678" });
  assert.deepEqual(JSON.parse(JSON.stringify(t)), { waiting: "123456789012345678", bwtalk: "none" });
});

test("Dienst: fehlende Ziele sperren die Vorlage nicht mehr; Ziele aus Zuordnung oder Umgebung; neue Schnittstellen", () => {
  assert.match(src, /return \{ok:canManage,canManageChannels:canManage,missingTargets,targets,changes,/);
  assert.doesNotMatch(src, /throw new Error\(`Ziele nicht gefunden:/);
  assert.match(src, /function accessTargetId\(key\)\{const v=onboardingConfig\.accessTargets\?\.\[key\];if\(v==="none"\)return null;return v\|\|ACCESS_TARGET_DEFS\[key\]\.envId\(\)\|\|null;\}/);
  assert.match(src, /waiting:get\(accessTargetId\("waiting"\)\)/);
  assert.match(src, /accessTargets: normalizeAccessTargets\(raw\.accessTargets\) \/\/ 9\.31\.3/);
  assert.match(src, /req\.url==="\/access\/channels"&&req\.method==="GET"/);
  assert.match(src, /req\.url==="\/access\/targets"&&req\.method==="PUT"/);
  assert.match(src, /muss ein Sprachkanal sein/);
  assert.match(src, /@everyone sieht diesen Kanal/);
});

test("Weboberfläche: Routen, Rechte, Anzeige", () => {
  assert.match(web, /if\(p==="\/api\/discord\/access\/channels"\)return"discord\.access\.view";/);
  assert.match(web, /u\.pathname === "\/api\/discord\/access\/targets" && req\.method === "PUT"\) \{\n\s+const me=requireGlobalAdmin/);
  for (const k of ["Ziele der Vorlage", "data-access-target", "discordAccessTargetsSave", "Alle Kanäle", "Mit Kategorie synchronisieren", "access-diff", "bereit mit Lücken"]) assert.ok(app.includes(k), k);
});
