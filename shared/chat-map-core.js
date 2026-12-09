"use strict";
// 9.35.0 · Chat-Karte: gemeinsame Bausteine ohne Abhängigkeiten (Twitch-Bot und Weboberfläche).
//  - findPostcode: erkennt Ländercode + Postleitzahl irgendwo in einer Chat-Nachricht („Moin aus DE50968“, „de45770“, „AT 1010“).
//  - parseGeonamesText / readZipEntry: Postleitzahlen-Daten von GeoNames (Text in einer ZIP-Datei) einlesen.
const zlib = require("zlib");

// Länder mit rein numerischen Postleitzahlen und deren Länge (Ziffern ohne Leer- und Bindestriche).
const COUNTRY_RULES = Object.freeze({
  DE: 5, AT: 4, CH: 4, LI: 4, LU: 4, BE: 4, NL: 4, DK: 4, NO: 4, PL: 5, CZ: 5, SK: 5,
  FR: 5, IT: 5, ES: 5, FI: 5, SE: 5, HU: 4, SI: 4, HR: 5, US: 5
});
const COUNTRY_NAMES = Object.freeze({
  DE: "Deutschland", AT: "Österreich", CH: "Schweiz", LI: "Liechtenstein", LU: "Luxemburg", BE: "Belgien", NL: "Niederlande",
  DK: "Dänemark", NO: "Norwegen", PL: "Polen", CZ: "Tschechien", SK: "Slowakei", FR: "Frankreich", IT: "Italien", ES: "Spanien",
  FI: "Finnland", SE: "Schweden", HU: "Ungarn", SI: "Slowenien", HR: "Kroatien", US: "USA"
});
const DEFAULT_COUNTRIES = Object.freeze(["DE", "AT", "CH", "NL", "BE", "LU", "DK", "PL"]);

// Großgeschriebener Ländercode darf mit Leer- oder Bindestrich abgesetzt sein („DE 50968“, „AT-1010“).
// Kleingeschrieben nur direkt angehängt („de45770“) oder als ganze Nachricht („de 45770“), damit „at 2025“ oder
// „no 1234“ in normalen Sätzen nicht zählen.
const PATTERN = /(^|[^A-Za-z0-9])([A-Za-z]{2})([ -]?)(\d{4,5})(?![0-9])/g;
function findPostcode(text, allowed = null) {
  const s = String(text || "").slice(0, 500);
  PATTERN.lastIndex = 0;
  let m;
  while ((m = PATTERN.exec(s))) {
    const raw = m[2], sep = m[3], digits = m[4];
    const cc = raw.toUpperCase();
    if (!COUNTRY_RULES[cc] || COUNTRY_RULES[cc] !== digits.length) continue;
    if (sep && raw !== cc && s.trim() !== m[0].trim()) continue; // „de 45770“ nur als ganze Nachricht
    if (raw !== cc && raw !== raw.toLowerCase()) continue; // „De50968“ (Satzanfang) nicht, „DE“ oder „de“ schon
    if (allowed && !allowed.includes(cc)) continue;
    return { cc, pc: digits };
  }
  return null;
}

// GeoNames „export/zip“: Land, PLZ, Ort, Bundesland, Code, Kreis, Code, Gemeinde, Code, Breite, Länge, Genauigkeit (Tab-getrennt).
// Mehrere Orte je PLZ werden gemittelt; der erste Ortsname bleibt.
function parseGeonamesText(text, cc) {
  const want = COUNTRY_RULES[cc];
  if (!want) throw new Error(`Land ${cc} wird nicht unterstützt.`);
  const acc = new Map();
  for (const line of String(text || "").split(/\r?\n/)) {
    if (!line) continue;
    const f = line.split("\t");
    if (f.length < 11 || f[0] !== cc) continue;
    const pc = String(f[1] || "").replace(/[^0-9]/g, "");
    const lat = Number(f[9]), lon = Number(f[10]);
    if (pc.length !== want || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) continue;
    const a = acc.get(pc);
    if (a) { a.lat += lat; a.lon += lon; a.n++; }
    else acc.set(pc, { lat, lon, n: 1, place: String(f[2] || "").slice(0, 60) });
  }
  const codes = {};
  for (const [pc, a] of acc) codes[pc] = [Math.round(a.lat / a.n * 1e4) / 1e4, Math.round(a.lon / a.n * 1e4) / 1e4, a.place];
  return codes;
}

// 9.36.0 · Mitglieder-Karte: nur Ort statt PLZ-Gebiet. Alle PLZ eines Ortes (Ortsname + Bundesland) bekommen denselben
// Punkt (Mittelpunkt aller PLZ-Gebiete des Ortes). Ergebnis im selben Format wie parseGeonamesText.
function parseGeonamesPlaces(text, cc) {
  const want = COUNTRY_RULES[cc];
  if (!want) throw new Error(`Land ${cc} wird nicht unterstützt.`);
  const places = new Map(), codeToPlace = new Map();
  for (const line of String(text || "").split(/\r?\n/)) {
    if (!line) continue;
    const f = line.split("\t");
    if (f.length < 11 || f[0] !== cc) continue;
    const pc = String(f[1] || "").replace(/[^0-9]/g, "");
    const lat = Number(f[9]), lon = Number(f[10]), name = String(f[2] || "").trim().slice(0, 60);
    if (pc.length !== want || !name || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) continue;
    const key = `${name}|${String(f[4] || f[3] || "").trim()}`;
    const p = places.get(key);
    if (p) { p.lat += lat; p.lon += lon; p.n++; } else places.set(key, { lat, lon, n: 1, name });
    if (!codeToPlace.has(pc)) codeToPlace.set(pc, key);
  }
  const codes = {};
  for (const [pc, key] of codeToPlace) { const p = places.get(key); codes[pc] = [Math.round(p.lat / p.n * 1e4) / 1e4, Math.round(p.lon / p.n * 1e4) / 1e4, p.name]; }
  return codes;
}

// Kleiner ZIP-Leser (nur gespeicherte oder „deflate“-gepackte Einträge, wie bei GeoNames).
function readZipEntry(buf, name, maxBytes = 200 * 1024 * 1024) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error("Keine gültige ZIP-Datei.");
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("Keine gültige ZIP-Datei.");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error("ZIP-Verzeichnis beschädigt.");
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const entry = buf.slice(p + 46, p + 46 + nlen).toString("utf8");
    p += 46 + nlen + elen + clen;
    if (entry !== name) continue;
    if (usize > maxBytes) throw new Error("ZIP-Eintrag zu groß.");
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error("ZIP-Eintrag beschädigt.");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.slice(start, start + csize);
    if (method === 0) return data;
    if (method === 8) return zlib.inflateRawSync(data, { maxOutputLength: maxBytes });
    throw new Error("ZIP-Packverfahren wird nicht unterstützt.");
  }
  throw new Error(`${name} fehlt in der ZIP-Datei.`);
}

const GEONAMES_ZIP_URL = cc => `https://download.geonames.org/export/zip/${cc}.zip`;
module.exports = { COUNTRY_RULES, COUNTRY_NAMES, DEFAULT_COUNTRIES, GEONAMES_ZIP_URL, findPostcode, parseGeonamesText, parseGeonamesPlaces, readZipEntry };
