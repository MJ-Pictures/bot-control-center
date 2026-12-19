"use strict";
// 9.38.0: Kanalpunkte-Belohnungen verwalten. Der Bot legt Belohnungen über die Twitch-API selbst an, ändert sie,
// schaltet sie ein/aus und löscht sie. Twitch erlaubt Änderungen nur an Belohnungen, die dieselbe Twitch-Anwendung
// (Client-ID) angelegt hat; von Hand im Dashboard angelegte Belohnungen werden deshalb nur angezeigt.
// Die Logik ist von Twitch, Dateien und Uhr getrennt (die Anfrage kommt über request) und einzeln testbar.
// Die Zuschauereingabe einer Einlösung wird nirgends gespeichert oder weitergegeben.

const REWARD_CHANNEL_SCOPES = Object.freeze(["channel:manage:redemptions"]);
const LIMITS = Object.freeze({
  titleMax: 45, promptMax: 200, costMin: 1, costMax: 1000000000,
  perStreamMax: 1000000, perUserMax: 1000000, cooldownMin: 1, cooldownMax: 604800, maxRewards: 50
});
const DEFAULT_COLOR = "#9147FF";

const fail = (message, status = 400) => { const e = new Error(message); e.status = status; return e; };
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function intIn(v, min, max, label) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw fail(`${label}: ganze Zahl von ${min} bis ${max} nötig.`);
  return n;
}
function bool(v, label) {
  if (typeof v === "boolean") return v;
  if (v === "true" || v === 1) return true;
  if (v === "false" || v === 0) return false;
  throw fail(`${label}: Ja oder Nein nötig.`);
}
function color(v) {
  const s = String(v ?? "").trim().toUpperCase();
  if (!/^#[0-9A-F]{6}$/.test(s)) throw fail("Farbe: sechsstelliger Hex-Wert wie #9147FF nötig.");
  return s;
}

// Eingabe der Oberfläche → Felder für Twitch. partial=true (Ändern): nur gesetzte Felder; sonst (Anlegen): Titel und Kosten Pflicht.
// Gibt {body} (Twitch-Feldnamen) zurück; wirft bei ungültigen Werten einen Fehler mit status 400 und deutscher Meldung.
function normalizeRewardInput(input, { partial = false } = {}) {
  const src = input && typeof input === "object" ? input : {};
  const body = {};
  if (!partial || hasOwn(src, "title")) {
    const t = String(src.title ?? "").trim();
    if (!t) throw fail("Titel fehlt.");
    if (t.length > LIMITS.titleMax) throw fail(`Titel: höchstens ${LIMITS.titleMax} Zeichen.`);
    body.title = t;
  }
  if (!partial || hasOwn(src, "cost")) body.cost = intIn(src.cost, LIMITS.costMin, LIMITS.costMax, "Kosten");
  if (hasOwn(src, "prompt")) {
    const p = String(src.prompt ?? "").trim();
    if (p.length > LIMITS.promptMax) throw fail(`Beschreibung: höchstens ${LIMITS.promptMax} Zeichen.`);
    body.prompt = p;
  }
  if (hasOwn(src, "enabled")) body.is_enabled = bool(src.enabled, "Aktiv");
  if (hasOwn(src, "paused")) body.is_paused = bool(src.paused, "Pausiert");
  if (hasOwn(src, "color")) body.background_color = color(src.color);
  if (hasOwn(src, "userInput")) body.is_user_input_required = bool(src.userInput, "Eingabe verlangen");
  if (hasOwn(src, "skipQueue")) body.should_redemptions_skip_request_queue = bool(src.skipQueue, "Warteschlange überspringen");
  if (hasOwn(src, "maxPerStream")) {
    const n = Number(src.maxPerStream);
    if (!n) body.is_max_per_stream_enabled = false;
    else { body.is_max_per_stream_enabled = true; body.max_per_stream = intIn(n, 1, LIMITS.perStreamMax, "Grenze je Stream"); }
  }
  if (hasOwn(src, "maxPerUser")) {
    const n = Number(src.maxPerUser);
    if (!n) body.is_max_per_user_per_stream_enabled = false;
    else { body.is_max_per_user_per_stream_enabled = true; body.max_per_user_per_stream = intIn(n, 1, LIMITS.perUserMax, "Grenze je Zuschauer"); }
  }
  if (hasOwn(src, "cooldown")) {
    const n = Number(src.cooldown);
    if (!n) body.is_global_cooldown_enabled = false;
    else { body.is_global_cooldown_enabled = true; body.global_cooldown_seconds = intIn(n, LIMITS.cooldownMin, LIMITS.cooldownMax, "Abkühlzeit (Sekunden)"); }
  }
  if (partial && !Object.keys(body).length) throw fail("Keine Änderung angegeben.");
  return { body };
}

// Twitch-Eintrag → schlichte Form für die Oberfläche (ohne Roh-Felder von Twitch).
function mapReward(r, manageable) {
  return {
    id: String(r.id || ""), title: String(r.title || ""), cost: Number(r.cost || 0), prompt: String(r.prompt || ""),
    enabled: r.is_enabled === true, paused: r.is_paused === true, inStock: r.is_in_stock !== false,
    color: String(r.background_color || DEFAULT_COLOR).toUpperCase(),
    userInput: r.is_user_input_required === true, skipQueue: r.should_redemptions_skip_request_queue === true,
    maxPerStream: r.max_per_stream_setting?.is_enabled ? Number(r.max_per_stream_setting.max_per_stream || 0) : 0,
    maxPerUser: r.max_per_user_per_stream_setting?.is_enabled ? Number(r.max_per_user_per_stream_setting.max_per_user_per_stream || 0) : 0,
    cooldown: r.global_cooldown_setting?.is_enabled ? Number(r.global_cooldown_setting.global_cooldown_seconds || 0) : 0,
    redeemedThisStream: Number(r.redemptions_redeemed_current_stream || 0),
    manageable: manageable === true
  };
}

// Twitch-Fehler → verständlicher Text. Die technische Meldung von Twitch bleibt in err.detail (nur fürs Protokoll).
function explainTwitchError(status, raw) {
  const msg = String(raw?.message || raw?.error || raw || "").trim();
  const low = msg.toLowerCase();
  let text;
  if (status === 401) text = "Das Kanal-Konto hat das Recht „Kanalpunkte verwalten“ noch nicht. Bitte unter Administration → Twitch-Verbindungen das Kanal-Konto neu verbinden.";
  else if (status === 403) text = "Twitch erlaubt das nicht: Kanalpunkte-Belohnungen gibt es nur für Affiliates und Partner, und nur Belohnungen, die dieses Control Center angelegt hat, lassen sich ändern.";
  else if (status === 404) text = "Die Belohnung gibt es bei Twitch nicht (mehr) oder sie wurde nicht von diesem Control Center angelegt.";
  else if (status === 429) text = "Twitch bremst gerade (zu viele Anfragen). Bitte in einer Minute erneut versuchen.";
  else if (low.includes("duplicate")) text = "Es gibt schon eine Belohnung mit diesem Titel.";
  else if (low.includes("too_many") || low.includes("too many")) text = `Mehr als ${LIMITS.maxRewards} Belohnungen sind bei Twitch nicht möglich.`;
  else if (status === 400) text = `Twitch hat die Belohnung abgelehnt${msg ? `: ${msg.slice(0, 200)}` : "."}`;
  else text = `Twitch antwortet mit Fehler ${status || "?"}.`;
  const e = new Error(text); e.status = status >= 400 && status < 600 ? status : 502; e.detail = msg.slice(0, 300); return e;
}


// 9.38.1: Fehlertexte für das Erledigen/Ablehnen und Abfragen von Einlösungen (Twitch: nur UNFULFILLED, nur Belohnungen derselben Anwendung).
function explainRedemptionError(status, raw) {
  const msg = String(raw?.message || raw?.error || raw || "").trim();
  let text;
  if (status === 401) text = "Das Kanal-Konto hat das Recht „Kanalpunkte verwalten“ noch nicht. Bitte unter Administration → Twitch-Verbindungen das Kanal-Konto neu verbinden.";
  else if (status === 403) text = "Twitch erlaubt das nur für Belohnungen, die dieses Control Center angelegt hat (und nur für Affiliates und Partner).";
  else if (status === 404) text = "Die Einlösung ist bei Twitch nicht mehr offen (schon erledigt oder zurückgezahlt) oder die Belohnung gehört nicht zu diesem Control Center.";
  else if (status === 429) text = "Twitch bremst gerade (zu viele Anfragen). Bitte in einer Minute erneut versuchen.";
  else if (status === 400) text = `Twitch hat die Anfrage abgelehnt${msg ? `: ${msg.slice(0, 200)}` : "."}`;
  else text = `Twitch antwortet mit Fehler ${status || "?"}.`;
  const e = new Error(text); e.status = status >= 400 && status < 600 ? status : 502; e.detail = msg.slice(0, 300); return e;
}

const ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const REDEMPTION_STATUS = Object.freeze({ done: "FULFILLED", rejected: "CANCELED" });
// Eine Einlösung aus der Twitch-Antwort; die Zuschauereingabe (user_input) wird bewusst nicht übernommen.
function mapRedemption(x) {
  const r = x && typeof x === "object" ? x : {};
  return {
    id: String(r.id || ""),
    rewardId: String(r.reward?.id || ""),
    title: String(r.reward?.title || "").slice(0, LIMITS.titleMax),
    cost: Number.isFinite(Number(r.reward?.cost)) ? Number(r.reward.cost) : 0,
    user: String(r.user_name || r.user_login || "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 48),
    redeemedAt: String(r.redeemed_at || "")
  };
}

// request(method, path, query, body) → { status, json }; path ohne Host, z. B. "channel_points/custom_rewards".
function createRewardsApi({ request, audit = () => {} }) {
  if (typeof request !== "function") throw new Error("request fehlt.");
  async function call(method, query, body) {
    const r = await request(method, "channel_points/custom_rewards", query, body);
    if (r.status >= 200 && r.status < 300) return r.json;
    throw explainTwitchError(r.status, r.json);
  }
  return Object.freeze({
    // Alle Belohnungen des Kanals; manageable=true, wenn dieses Control Center sie angelegt hat (zweite Abfrage mit only_manageable_rewards).
    async list() {
      const all = await call("GET", { only_manageable_rewards: "false" });
      const mine = await call("GET", { only_manageable_rewards: "true" });
      const mineIds = new Set((mine?.data || []).map(x => x.id));
      const rewards = (all?.data || []).map(x => mapReward(x, mineIds.has(x.id)));
      rewards.sort((a, b) => a.cost - b.cost || a.title.localeCompare(b.title, "de"));
      return { rewards, limit: LIMITS.maxRewards };
    },
    async create(input, actor) {
      const { body } = normalizeRewardInput(input, { partial: false });
      if (!hasOwn(body, "is_enabled")) body.is_enabled = true;
      const j = await call("POST", {}, body);
      const created = j?.data?.[0];
      audit(actor, "rewards.created", { title: body.title, cost: body.cost, id: created?.id || null });
      return mapReward(created || {}, true);
    },
    async update(id, input, actor) {
      const rid = String(id || "").trim();
      if (!/^[A-Za-z0-9-]{8,64}$/.test(rid)) throw fail("Belohnung unbekannt.");
      const { body } = normalizeRewardInput(input, { partial: true });
      const j = await call("PATCH", { id: rid }, body);
      audit(actor, "rewards.updated", { id: rid, fields: Object.keys(body) });
      return mapReward(j?.data?.[0] || {}, true);
    },

    // 9.38.1: Offene Einlösungen (Status UNFULFILLED) einer Belohnung, älteste zuerst.
    async listOpenRedemptions(rewardId) {
      const rid = String(rewardId || "").trim();
      if (!ID_RE.test(rid)) throw fail("Belohnung unbekannt.");
      const r = await request("GET", "channel_points/custom_rewards/redemptions", { reward_id: rid, status: "UNFULFILLED", first: 50, sort: "OLDEST" });
      if (r.status < 200 || r.status >= 300) throw explainRedemptionError(r.status, r.json);
      return (r.json?.data || []).map(mapRedemption).filter(x => x.id);
    },
    // 9.38.1: Einlösung erledigen (FULFILLED) oder ablehnen (CANCELED, Twitch erstattet die Punkte zurück).
    async setRedemptionStatus(rewardId, redemptionId, outcome, actor) {
      const rid = String(rewardId || "").trim(), id = String(redemptionId || "").trim(), status = REDEMPTION_STATUS[outcome];
      if (!ID_RE.test(rid) || !ID_RE.test(id)) throw fail("Einlösung unbekannt.");
      if (!status) throw fail("Status muss „erledigt“ oder „abgelehnt“ sein.");
      const r = await request("PATCH", "channel_points/custom_rewards/redemptions", { id, reward_id: rid }, { status });
      if (r.status < 200 || r.status >= 300) throw explainRedemptionError(r.status, r.json);
      audit(actor, status === "FULFILLED" ? "rewards.redemption.fulfilled" : "rewards.redemption.canceled", { id, rewardId: rid });
      return { ok: true, status };
    },
    async remove(id, actor) {
      const rid = String(id || "").trim();
      if (!/^[A-Za-z0-9-]{8,64}$/.test(rid)) throw fail("Belohnung unbekannt.");
      await call("DELETE", { id: rid });
      audit(actor, "rewards.deleted", { id: rid });
      return { ok: true };
    }
  });
}

module.exports = { REWARD_CHANNEL_SCOPES, LIMITS, DEFAULT_COLOR, REDEMPTION_STATUS, normalizeRewardInput, mapReward, mapRedemption, explainTwitchError, explainRedemptionError, createRewardsApi };
