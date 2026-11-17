// Appels Stripe via l'API REST (pas de SDK) : session Checkout + vérification des webhooks.
const crypto = require("crypto");

function form(obj, prefix, out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v, key, out);
    else out.push(encodeURIComponent(key) + "=" + encodeURIComponent(String(v)));
  }
  return out.join("&");
}

async function createCheckoutSession(secretKey, params) {
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form(params),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Stripe ${res.status} : ${(body.error && body.error.message) || "erreur inconnue"}`);
  return body;
}

/** Vérifie l'en-tête Stripe-Signature (HMAC SHA-256). Renvoie l'événement, ou lève une erreur. */
function verifyWebhook(rawBody, header, secret, toleranceSec = 300) {
  if (!header) throw new Error("Signature absente");
  let t = null; const v1 = [];
  for (const kv of String(header).split(",")) {
    const [k, v] = kv.split("=");
    if (k === "t") t = v; else if (k === "v1") v1.push(v);
  }
  if (!t || !v1.length) throw new Error("Signature mal formée");
  if (Math.abs(Date.now() / 1000 - Number(t)) > toleranceSec) throw new Error("Signature trop ancienne");
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${rawBody.toString("utf8")}`).digest("hex");
  const ok = v1.some(sig => sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)));
  if (!ok) throw new Error("Signature invalide");
  return JSON.parse(rawBody.toString("utf8"));
}

/** Pour les tests : fabrique un en-tête Stripe-Signature valide. */
function signForTest(rawBody, secret) {
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return `t=${t},v1=${sig}`;
}

module.exports = { createCheckoutSession, verifyWebhook, signForTest };
