"use strict";
// 9.37.0: Ziehungsregeln für Gewinnspiele.
// - Frühere Gewinner nachrangig (optional, Standard aus): Wer in den letzten N beendeten Gewinnspielen
//   gewonnen hat, wird erst gezogen, wenn alle anderen im Lostopf schon gezogen wurden. Nicht für ewig:
//   Nach N weiteren Gewinnspielen ohne Gewinn zählt die Person wieder normal.
// - Teilnehmende per X entfernen (optional, Standard aus, Schalter in Administration → Module).
// Gezogen wird weiterhin gleichverteilt mit crypto.randomInt; jede Person zählt genau einmal (kein VIP-Bonus).

const crypto = require("crypto");

const DEFAULT_GIVEAWAY_OPTIONS = Object.freeze({
  allowRemoveEntries: false,
  recentWinners: Object.freeze({ enabled: false, lastGiveaways: 3 })
});
const RECENT_MIN = 1, RECENT_MAX = 20;

function clampInt(v, min, max, fallback) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function normalizeGiveawayOptions(input) {
  const src = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const rw = src.recentWinners && typeof src.recentWinners === "object" ? src.recentWinners : {};
  return {
    allowRemoveEntries: src.allowRemoveEntries === true,
    recentWinners: {
      enabled: rw.enabled === true,
      lastGiveaways: clampInt(rw.lastGiveaways, RECENT_MIN, RECENT_MAX, DEFAULT_GIVEAWAY_OPTIONS.recentWinners.lastGiveaways)
    }
  };
}

function winnersOf(g) {
  return Array.isArray(g?.winners) ? g.winners : (g?.winner ? [g.winner] : []);
}

// Twitch-IDs aller Gewinner der letzten N beendeten Gewinnspiele (ohne das laufende).
function recentWinnerIds(history, lastGiveaways, currentId = null) {
  const n = clampInt(lastGiveaways, RECENT_MIN, RECENT_MAX, DEFAULT_GIVEAWAY_OPTIONS.recentWinners.lastGiveaways);
  const ended = (Array.isArray(history) ? history : [])
    .filter(g => g && g.endedAt && String(g.id || "") !== String(currentId || ""))
    .sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt)))
    .slice(0, n);
  const ids = new Set();
  for (const g of ended) for (const w of winnersOf(g)) { const id = String(w?.userId || ""); if (id) ids.add(id); }
  return ids;
}

// Wählt aus den noch nicht gezogenen Teilnehmenden. Mit aktiver Regel zuerst aus denen ohne
// kürzlichen Gewinn; erst wenn dort niemand mehr ist, aus den früheren Gewinnern.
function pickGiveawayWinner(eligible, { recentIds = null, randomInt = crypto.randomInt } = {}) {
  const list = Array.isArray(eligible) ? eligible : [];
  if (!list.length) return null;
  const recent = recentIds instanceof Set ? recentIds : new Set();
  const fresh = recent.size ? list.filter(x => !recent.has(String(x?.userId || ""))) : list;
  const pool = fresh.length ? fresh : list;
  const winner = pool[randomInt(pool.length)];
  return { winner, pool: fresh.length && recent.size ? "fresh" : (recent.size ? "recent" : "all"), poolSize: pool.length, deprioritized: list.length - fresh.length };
}

module.exports = { DEFAULT_GIVEAWAY_OPTIONS, normalizeGiveawayOptions, recentWinnerIds, pickGiveawayWinner, winnersOf };
