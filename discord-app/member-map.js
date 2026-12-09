"use strict";
// 9.36.0 · Mitglieder-Karte (Modul „discordMemberMap“): Discord-Mitglieder tragen sich freiwillig mit /karte und einer
// deutschen Postleitzahl ein und erscheinen mit Discord-Name und Profilbild auf einer Karte – nur auf ihren Ort genau
// (alle PLZ eines Ortes liegen auf demselben Punkt). Ansehen über einen persönlichen Link, der nach einstellbarer Zeit
// (Standard 24 Std.) abläuft. Einträge bleiben, bis man sich austrägt oder den Server verlässt (Mario, 10.12.2026).
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { GEONAMES_ZIP_URL, parseGeonamesPlaces, readZipEntry } = require("../shared/chat-map-core");

const DEFAULT_BANNER = "Freiwillige Karte: Hier stehen nur Mitglieder, die sich selbst mit /karte eingetragen haben. Niemand muss teilnehmen – austragen geht jederzeit mit /karte aktion: Austragen.";
const DEFAULT_MEMBER_MAP = Object.freeze({ schema: 1, config: { bannerText: DEFAULT_BANNER, bannerScroll: true, linkHours: 24 }, key: null, entries: {} });

const clampInt = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : def; };
const text = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const b64 = s => Buffer.from(s).toString("base64url");

function normalizeConfig(c) {
  const x = c && typeof c === "object" ? c : {};
  return { bannerText: text(x.bannerText ?? DEFAULT_BANNER, 300), bannerScroll: x.bannerScroll !== false, linkHours: clampInt(x.linkHours, 1, 72, 24) };
}
function normalizeEntry(e) {
  if (!e || !/^\d{15,22}$/.test(String(e.uid || "")) || !Number.isFinite(e.lat) || !Number.isFinite(e.lon)) return null;
  return { uid: String(e.uid), name: text(e.name, 40) || "?", avatar: /^https:\/\/cdn\.discordapp\.com\/[^\s"'<>]+$/.test(String(e.avatar || "")) ? String(e.avatar) : null,
    pc: String(e.pc || "").replace(/[^0-9]/g, "").slice(0, 5), place: text(e.place, 60), lat: e.lat, lon: e.lon, at: e.at || null, updatedAt: e.updatedAt || e.at || null };
}
function normalizeMemberMap(s) {
  s = s && typeof s === "object" ? s : {};
  const entries = {};
  for (const e of Object.values(s.entries && typeof s.entries === "object" ? s.entries : {})) { const n = normalizeEntry(e); if (n) entries[n.uid] = n; }
  return { schema: 1, config: normalizeConfig(s.config), key: /^[0-9a-f]{64}$/.test(String(s.key || "")) ? s.key : null, entries };
}

// Name und Profilbild wie in Discord: Server-Spitzname bzw. Server-Profilbild vor dem Konto.
function memberIdentity(member, guildId) {
  const u = member?.user || {};
  const uid = String(u.id || "");
  const name = text(member?.nick || u.global_name || u.username, 40) || "?";
  let avatar = null;
  if (member?.avatar && guildId) avatar = `https://cdn.discordapp.com/guilds/${guildId}/users/${uid}/avatars/${member.avatar}.png?size=64`;
  else if (u.avatar) avatar = `https://cdn.discordapp.com/avatars/${uid}/${u.avatar}.png?size=64`;
  else if (/^\d{15,22}$/.test(uid)) { let n = 0; try { n = Number((BigInt(uid) >> 22n) % 6n); } catch {} avatar = `https://cdn.discordapp.com/embed/avatars/${n}.png`; }
  if (avatar && !/^https:\/\/cdn\.discordapp\.com\/[A-Za-z0-9_\-./?=]+$/.test(avatar)) avatar = null;
  return { uid, name, avatar };
}

function createMemberMap({ read, write, dataDir, guildId = () => null, fetchImpl = (...a) => fetch(...a), userAgent = "BotControlCenter", now = () => Date.now(), log = console }) {
  const placesFile = path.join(dataDir, "member-map", "places-DE.json");
  let places = null, loading = null, lastError = null;
  const get = () => { const s = normalizeMemberMap(read()); if (!s.key) { s.key = crypto.randomBytes(32).toString("hex"); write(s); } return s; };
  const iso = () => new Date(now()).toISOString();

  // Postleitzahlen → Ort (GeoNames DE, CC BY 4.0), einmal geladen und gespeichert.
  async function loadPlaces({ force = false } = {}) {
    if (places && !force) return places;
    if (!force) { try { const d = JSON.parse(fs.readFileSync(placesFile, "utf8")); if (d?.codes && Object.keys(d.codes).length) { places = d; return places; } } catch {} }
    if (loading) return loading;
    loading = (async () => {
      const r = await fetchImpl(GEONAMES_ZIP_URL("DE"), { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(90000) });
      if (!r.ok) throw new Error(`GeoNames antwortet mit HTTP ${r.status}.`);
      const codes = parseGeonamesPlaces(readZipEntry(Buffer.from(await r.arrayBuffer()), "DE.txt").toString("utf8"), "DE");
      if (!Object.keys(codes).length) throw new Error("Keine Postleitzahlen gefunden.");
      const d = { cc: "DE", source: "GeoNames (CC BY 4.0)", loadedAt: iso(), codes };
      fs.mkdirSync(path.dirname(placesFile), { recursive: true });
      const tmp = `${placesFile}.tmp-${process.pid}`; fs.writeFileSync(tmp, JSON.stringify(d)); fs.renameSync(tmp, placesFile);
      places = d; lastError = null; return d;
    })().catch(e => { lastError = String(e?.message || e).slice(0, 200); throw e; }).finally(() => { loading = null; });
    return loading;
  }

  // Eintragen bzw. Ort ändern. Nur deutsche Postleitzahlen (5 Ziffern, „DE“ davor erlaubt).
  async function enter(member, raw) {
    const who = memberIdentity(member, guildId());
    if (!/^\d{15,22}$/.test(who.uid)) return { ok: false, error: "Discord-Identität konnte nicht bestätigt werden." };
    const m = /^\s*(?:de[\s-]?|d[\s-])?(\d{5})\s*$/i.exec(String(raw || ""));
    if (!m) return { ok: false, error: "Bitte eine deutsche Postleitzahl mit 5 Ziffern angeben, z. B. 50968." };
    let d;
    try { d = await loadPlaces(); } catch { return { ok: false, error: "Die Ortsdaten sind gerade nicht erreichbar. Bitte später erneut versuchen." }; }
    const hit = d.codes[m[1]];
    if (!hit) return { ok: false, error: `Die Postleitzahl ${m[1]} ist unbekannt.` };
    const s = get(), prev = s.entries[who.uid];
    s.entries[who.uid] = { uid: who.uid, name: who.name, avatar: who.avatar, pc: m[1], place: hit[2], lat: hit[0], lon: hit[1], at: prev?.at || iso(), updatedAt: iso() };
    write(s);
    return { ok: true, updated: !!prev, place: hit[2] };
  }
  function remove(uid) { const s = get(); if (!s.entries[String(uid)]) return false; delete s.entries[String(uid)]; write(s); return true; }
  function has(uid) { return !!get().entries[String(uid)]; }
  // Spitzname oder Profilbild geändert → Eintrag (falls vorhanden) mitziehen.
  function updateMember(member) {
    const who = memberIdentity(member, guildId()), s = get(), e = s.entries[who.uid];
    if (!e || (e.name === who.name && e.avatar === who.avatar)) return false;
    e.name = who.name; e.avatar = who.avatar; write(s); return true;
  }

  // Persönlicher Link: <uid>.<Ablauf>.<Signatur>. Neuer Schlüssel macht alle Links ungültig.
  function sign(key, payload) { return crypto.createHmac("sha256", key).update(payload).digest("base64url").slice(0, 32); }
  function issueLink(uid) {
    const s = get(), exp = Math.floor(now() / 1000) + s.config.linkHours * 3600, payload = `${uid}.${exp}`;
    return { token: `${b64(payload)}.${sign(s.key, payload)}`, expiresAt: new Date(exp * 1000).toISOString() };
  }
  function verify(token) {
    const [p, sig] = String(token || "").slice(0, 200).split(".");
    if (!p || !sig) return null;
    const s = get(); let payload;
    try { payload = Buffer.from(p, "base64url").toString("utf8"); } catch { return null; }
    const want = sign(s.key, payload);
    if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
    const [uid, exp] = payload.split(".");
    if (!/^\d{15,22}$/.test(uid) || !(Number(exp) * 1000 > now())) return null;
    return { uid, expiresAt: new Date(Number(exp) * 1000).toISOString() };
  }

  // Für die Kartenseite: Name, Profilbild, Ort – keine Postleitzahl, keine Discord-ID.
  function view(token) {
    const v = verify(token);
    if (!v) return { ok: false, status: 403, error: "Der Link ist abgelaufen oder ungültig. Bitte in Discord mit /karte einen neuen anfordern." };
    const s = get(), list = Object.values(s.entries);
    const byPlace = {};
    for (const e of list) byPlace[e.place] = (byPlace[e.place] || 0) + 1;
    const key = uid => crypto.createHash("sha256").update(`${s.key}:${uid}`).digest("hex").slice(0, 12);
    return { ok: true, expiresAt: v.expiresAt, banner: { text: s.config.bannerText, scroll: s.config.bannerScroll },
      self: key(v.uid), entries: list.map(e => ({ k: key(e.uid), n: e.name, a: e.avatar, p: e.place, la: e.lat, lo: e.lon })),
      stats: { total: list.length, places: Object.keys(byPlace).length },
      attribution: "PLZ: GeoNames" };
  }

  function adminView() {
    const s = get();
    return { ok: true, config: s.config, entries: Object.values(s.entries).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).map(e => ({ uid: e.uid, name: e.name, avatar: e.avatar, pc: e.pc, place: e.place, at: e.at, updatedAt: e.updatedAt })),
      places: { loaded: !!places || fs.existsSync(placesFile), count: places ? Object.keys(places.codes).length : null, loadedAt: places?.loadedAt || null, loading: !!loading, error: lastError } };
  }
  function configure(body) { const s = get(); s.config = normalizeConfig({ ...s.config, ...(body || {}) }); write(s); return adminView(); }
  async function action(name, body) {
    if (name === "remove") { if (!remove(String(body?.uid || ""))) throw new Error("Eintrag nicht gefunden."); return adminView(); }
    if (name === "rotate") { const s = get(); s.key = crypto.randomBytes(32).toString("hex"); write(s); return adminView(); }
    if (name === "load-places") { await loadPlaces({ force: true }); return adminView(); }
    throw new Error("Unbekannte Aktion.");
  }

  return { enter, remove, has, updateMember, issueLink, verify, view, adminView, configure, action, loadPlaces, state: get };
}

module.exports = { createMemberMap, normalizeMemberMap, memberIdentity, DEFAULT_MEMBER_MAP, DEFAULT_BANNER };
