"use strict";
// 9.38.2: Medien für Kanalpunkte-Alerts (Bild, GIF, Video, Ton). Erkannt wird nur am Dateiinhalt (Anfangsbytes), nie am Namen oder
// Browser-Typ. SVG, HTML und Skripte sind nicht erlaubt. Der Dateiname im Datenordner ist der Inhalts-Hash (kein Nutzereingabe-Name).
const crypto = require("node:crypto");

const MB = 1024 * 1024;
const MAX_BYTES = Object.freeze({ image: 5 * MB, audio: 5 * MB, video: 10 * MB });
const ABSOLUTE_MAX = 10 * MB;
const TYPES = Object.freeze({
  png: { mime: "image/png", kind: "image" }, jpg: { mime: "image/jpeg", kind: "image" }, gif: { mime: "image/gif", kind: "image" }, webp: { mime: "image/webp", kind: "image" },
  webm: { mime: "video/webm", kind: "video" }, mp4: { mime: "video/mp4", kind: "video" },
  mp3: { mime: "audio/mpeg", kind: "audio" }, ogg: { mime: "audio/ogg", kind: "audio" }, wav: { mime: "audio/wav", kind: "audio" }
});
const FILE_RE = /^[0-9a-f]{24}\.(png|jpg|gif|webp|webm|mp4|mp3|ogg|wav)$/;
const KIND_LABEL = Object.freeze({ image: "Bild", video: "Video", audio: "Ton" });
const MP4_BRANDS = new Set(["isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "dash", "M4V "]);

function sniffExt(buf) {
  const at = (i, s) => buf.length >= i + s.length && buf.toString("latin1", i, i + s.length) === s;
  if (buf.length >= 8 && buf[0] === 0x89 && at(1, "PNG\r\n") && buf[6] === 0x1a && buf[7] === 0x0a) return "png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (at(0, "GIF87a") || at(0, "GIF89a")) return "gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "webp";
  if (at(0, "RIFF") && at(8, "WAVE")) return "wav";
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return buf.subarray(0, 64).includes("webm") ? "webm" : null;
  if (at(4, "ftyp") && MP4_BRANDS.has(buf.toString("latin1", 8, 12))) return "mp4";
  if (at(0, "OggS")) return "ogg";
  if (at(0, "ID3") || (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return "mp3";
  return null;
}

// → { ok:true, kind, mime, ext, bytes, file } oder { ok:false, error }
function detect(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) return { ok: false, error: "Es wurde keine Datei übertragen." };
  if (buf.length > ABSOLUTE_MAX) return { ok: false, error: "Die Datei ist größer als 10 MB." };
  const head = buf.subarray(0, 512).toString("latin1").toLowerCase();
  if (head.includes("<svg") || head.includes("<?xml") || head.includes("<html") || head.includes("<script")) return { ok: false, error: "SVG-, HTML- und Skript-Dateien sind nicht erlaubt." };
  const ext = sniffExt(buf);
  if (!ext) return { ok: false, error: "Das Dateiformat wird nicht unterstützt. Erlaubt sind PNG, JPG, GIF, WebP, WebM, MP4 (H.264), MP3, OGG und WAV." };
  const { mime, kind } = TYPES[ext];
  if (buf.length > MAX_BYTES[kind]) return { ok: false, error: `${KIND_LABEL[kind]}-Dateien dürfen höchstens ${MAX_BYTES[kind] / MB} MB groß sein.` };
  const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 24);
  return { ok: true, kind, mime, ext, bytes: buf.length, file: `${hash}.${ext}` };
}
const mimeForFile = file => (FILE_RE.test(String(file || "")) ? TYPES[file.split(".")[1]].mime : null);
const kindForFile = file => (FILE_RE.test(String(file || "")) ? TYPES[file.split(".")[1]].kind : null);

module.exports = { detect, FILE_RE, MAX_BYTES, TYPES, KIND_LABEL, mimeForFile, kindForFile };
