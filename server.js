// Mosaic Army — serveur sans dépendance externe (Node 18+).
// Lancement : node server.js   (configuration dans le fichier .env, voir .env.example)
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

/* ---------- configuration ---------- */
(function loadEnv() {
  const f = path.join(__dirname, ".env");
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith("#")) continue;
    let v = m[2]; if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
})();
const env = process.env;
const CFG = {
  port: +env.PORT || 3012,
  publicUrl: (env.PUBLIC_URL || "").replace(/\/+$/, ""),
  priceCents: Math.max(50, +env.PRICE_CENTS || 100),
  maxSeries: Math.min(24, Math.max(1, +env.MAX_SERIES || 12)),
  dataDir: path.resolve(__dirname, env.DATA_DIR || "data"),
  adminPassword: env.ADMIN_PASSWORD || "",
  trustProxy: env.TRUST_PROXY === "1",
  paymentMode: env.PAYMENT_MODE === "mock" ? "mock" : (env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET ? "stripe" : "off"),
  stripeKey: env.STRIPE_SECRET_KEY || "",
  stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET || "",
  turnstileSiteKey: env.TURNSTILE_SITE_KEY || "",
  turnstileSecret: env.TURNSTILE_SECRET_KEY || "",
  gtmId: /^GTM-[A-Z0-9]+$/.test(env.GTM_ID || "") ? env.GTM_ID : "",
  crossmint: {
    apiKey: env.CROSSMINT_API_KEY || "",
    env: env.CROSSMINT_ENV === "production" ? "production" : "staging",
    chain: env.CROSSMINT_CHAIN || (env.CROSSMINT_ENV === "production" ? "polygon" : "polygon-amoy"),
    collectionId: env.CROSSMINT_COLLECTION_ID || "default",
    baseUrl: env.CROSSMINT_BASE_URL || "",
  },
};
const RESV_MS = 20 * 60 * 1000;
const NFT_ON = !!CFG.crossmint.apiKey;

const S = require("./public/shared.js");
const { createStore } = require("./lib/store.js");
const { framePng } = require("./lib/png.js");
const stripe = require("./lib/stripe.js");
const { mintToEmail } = require("./lib/crossmint.js");

const store = createStore(CFG.dataDir);
const pngDir = path.join(CFG.dataDir, "png");
fs.mkdirSync(pngDir, { recursive: true });
const log = (...a) => console.log(new Date().toISOString(), ...a);

/* ---------- outils ---------- */
const rid = (n = 8) => crypto.randomBytes(n).toString("hex");
const isClientId = s => typeof s === "string" && /^[a-zA-Z0-9]{16,40}$/.test(s);
const hash = s => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 24);
const cleanName = s => String(s || "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 24);
const isEmail = s => typeof s === "string" && s.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

function ipOf(req) {
  if (CFG.trustProxy && req.headers["x-forwarded-for"]) return String(req.headers["x-forwarded-for"]).split(",")[0].trim();
  return req.socket.remoteAddress || "?";
}
const buckets = new Map();
function limited(key, max, windowMs) {
  const now = Date.now(); let b = buckets.get(key);
  if (!b || b.reset < now) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); }
  b.n++; return b.n > max;
}
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k); }, 60_000).unref();

function send(res, code, obj, headers = {}) {
  const body = typeof obj === "string" || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj);
  res.writeHead(code, Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, headers));
  res.end(body);
}
function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on("data", c => { size += c.length; if (size > limit) { reject(Object.assign(new Error("Trop volumineux"), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
async function readJson(req) {
  const raw = await readBody(req);
  try { return JSON.parse(raw.toString("utf8") || "{}"); } catch { throw Object.assign(new Error("JSON invalide"), { code: 400 }); }
}

/* ---------- marche : frames publiées ---------- */
let liveCache = { v: -1, list: [] };
function liveFrames() {
  const v = store.data.version;
  if (liveCache.v !== v) {
    liveCache = { v, list: store.data.frames.filter(f => f.status === "live").sort((a, b) => (a.slot - b.slot) || (a.t - b.t) || (a.s - b.s)) };
  }
  return liveCache.list;
}
const positionOf = id => liveFrames().findIndex(f => f.id === id) + 1;

/* ---------- réservations (en mémoire) ---------- */
const reservations = new Map(); // clientId -> { at, until, n, ip }
function activeResv() {
  const now = Date.now();
  for (const [k, r] of reservations) if (r.until <= now) reservations.delete(k);
  return [...reservations.entries()].sort((a, b) => (a[1].at - b[1].at) || (a[0] < b[0] ? -1 : 1));
}
function aheadOf(clientId) {
  let n = 0;
  for (const [k, r] of activeResv()) { if (k === clientId) break; n += r.n; }
  return n;
}
const slotFor = clientId => liveFrames().length + aheadOf(clientId) + 1;
function reserve(clientId, n, ip, minUntil = 0) {
  const now = Date.now(), cur = reservations.get(clientId);
  const until = Math.max(now + RESV_MS, minUntil, cur ? cur.until : 0);
  reservations.set(clientId, { at: cur && cur.until > now ? cur.at : now, until, n, ip });
}

/* ---------- Turnstile (anti-robots) ---------- */
async function turnstileOk(token, ip) {
  if (!CFG.turnstileSecret) return true;
  if (typeof token !== "string" || !token) return false;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret: CFG.turnstileSecret, response: token, remoteip: ip }),
    });
    return !!(await r.json()).success;
  } catch (e) { log("Turnstile injoignable", e.message); return false; }
}

/* ---------- paiement validé : les pas entrent dans la marche ---------- */
function finalize(subId, via) {
  let added = 0;
  store.mutate(d => {
    const sub = d.submissions[subId];
    if (!sub || sub.status === "paid") return;
    if (!Array.isArray(sub.frames)) { log(`Paiement ${subId} reçu mais dessins introuvables (statut ${sub.status}) : à rembourser depuis Stripe.`); sub.status = "paid_orphan"; return; }
    const now = Date.now();
    sub.frames.forEach((px, i) => {
      d.frames.push({
        id: rid(6), submissionId: subId, slot: sub.slot, s: i, t: now, name: sub.name, px, status: "live",
        nft: NFT_ON && sub.email ? { status: "pending", attempts: 0, next: 0 } : { status: "none" },
      });
      added++;
    });
    sub.status = "paid"; sub.paidAt = now; sub.via = via; delete sub.frames;
    reservations.delete(sub.clientId);
  });
  if (added) { log(`Paiement ${subId} validé (${via}) : ${added} pas ajoutés`); kickNft(); }
}

/* ---------- NFT : file d'attente avec relances ---------- */
const BACKOFF = [60e3, 5 * 60e3, 15 * 60e3, 60 * 60e3, 3 * 60 * 60e3, 12 * 60 * 60e3];
let nftBusy = false, nftWarned = false;
function kickNft() { setTimeout(runNft, 200); }
async function runNft() {
  if (!NFT_ON || nftBusy) return;
  if (!/^https:\/\//.test(CFG.publicUrl) && !CFG.crossmint.baseUrl) {
    if (!nftWarned) { log("NFT en attente : PUBLIC_URL doit être l'adresse https publique du site (ex. https://mosaic.army)."); nftWarned = true; }
    return;
  }
  nftBusy = true;
  try {
    const now = Date.now();
    const todo = store.data.frames.filter(f => f.nft && (f.nft.status === "pending" || f.nft.status === "retry") && f.nft.next <= now);
    for (const f of todo) {
      const sub = store.data.submissions[f.submissionId];
      if (f.status !== "live") { store.mutate(() => { f.nft = { status: "cancelled" }; }); continue; }
      if (!sub || !sub.email) { store.mutate(() => { f.nft = { status: "none", error: "e-mail introuvable" }; }); continue; }
      const pos = positionOf(f.id), name = f.name || "anonyme";
      const metadata = {
        name: `Mosaic Army — Pas n°${pos}`,
        image: `${CFG.publicUrl}/frames/${f.id}.png`,
        description: `Un pas de Mosaic Army, l'œuvre interactive qui ne sera jamais finie. Dessiné par ${name}. Chaque pas appartient à la personne qui l'a dessiné : pour posséder l'œuvre entière, il faudrait réunir tous ses pas.`,
        attributes: [
          { display_type: "number", trait_type: "Pas", value: pos },
          { trait_type: "Artiste", value: name },
          { trait_type: "Pose", value: `${(pos - 1) % 8 + 1}/8` },
          { trait_type: "Date", value: new Date(f.t).toISOString().slice(0, 10) },
        ],
      };
      try {
        const r = await mintToEmail(CFG.crossmint, { email: sub.email, metadata });
        store.mutate(() => { f.nft = { status: "minted", id: r.id || r.actionId || null, at: Date.now(), chain: CFG.crossmint.chain }; });
        log(`NFT créé pour le pas ${f.id} (n°${pos})`);
      } catch (e) {
        store.mutate(() => {
          const attempts = (f.nft.attempts || 0) + 1;
          f.nft = attempts >= BACKOFF.length
            ? { status: "failed", attempts, error: e.message.slice(0, 300) }
            : { status: "retry", attempts, next: Date.now() + BACKOFF[attempts - 1], error: e.message.slice(0, 300) };
        });
        log(`Échec NFT pour le pas ${f.id} : ${e.message}`);
      }
      // une fois tous les NFT d'un envoi terminés, on efface l'e-mail
      store.mutate(d => {
        const s = d.submissions[f.submissionId];
        if (s && s.email && d.frames.filter(x => x.submissionId === f.submissionId).every(x => !x.nft || ["minted", "none", "cancelled"].includes(x.nft.status))) delete s.email;
      });
    }
  } finally { nftBusy = false; }
}
setInterval(runNft, 20_000).unref();

/* ---------- ménage : envois jamais payés ---------- */
setInterval(() => {
  const old = Date.now() - 2 * 60 * 60e3;
  const stale = Object.values(store.data.submissions).filter(s => s.status === "awaiting_payment" && s.createdAt < old);
  if (stale.length) store.mutate(d => { for (const s of stale) { s.status = "expired"; delete s.frames; delete s.email; } });
}, 10 * 60e3).unref();

/* ---------- admin ---------- */
function adminCheck(req, res) {
  if (CFG.adminPassword.length < 12) { send(res, 503, { error: "Admin désactivé : définis ADMIN_PASSWORD (12 caractères minimum) dans .env." }); return false; }
  const key = "adminfail:" + ipOf(req), bkt = buckets.get(key);
  if (bkt && bkt.reset > Date.now() && bkt.n >= 10) { send(res, 429, { error: "Trop d'essais, réessaie dans 15 minutes." }); return false; }
  const got = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (got && crypto.timingSafeEqual(Buffer.from(hash(got)), Buffer.from(hash(CFG.adminPassword)))) return true;
  limited(key, 10, 15 * 60e3);
  send(res, 403, { error: "Mot de passe incorrect." }); return false;
}

/* ---------- routes ---------- */
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".webp": "image/webp", ".txt": "text/plain; charset=utf-8" };
const PUBLIC = path.join(__dirname, "public");

async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  const p = url.pathname, ip = ipOf(req);

  if (p === "/api/config" && req.method === "GET") {
    return send(res, 200, { priceCents: CFG.priceCents, currency: "eur", maxSeries: CFG.maxSeries, payment: CFG.paymentMode,
      turnstileSiteKey: CFG.turnstileSiteKey, gtmId: CFG.gtmId, nft: NFT_ON });
  }

  if (p === "/api/frames" && req.method === "GET") {
    const etag = `"v${store.data.version}"`;
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, { ETag: etag }); return res.end(); }
    const frames = liveFrames().map(f => ({ id: f.id, slot: f.slot, s: f.s, t: f.t, name: f.name, px: f.px, sub: hash(f.submissionId) }));
    return send(res, 200, { version: store.data.version, frames }, { ETag: etag, "Cache-Control": "no-cache" });
  }

  if (p === "/api/state" && req.method === "GET") {
    const clientId = url.searchParams.get("clientId");
    const act = activeResv(), me = isClientId(clientId) ? reservations.get(clientId) : null;
    const voter = isClientId(clientId) ? hash(clientId) : null;
    const votes = {}, myVotes = [];
    const live = new Set(liveFrames().map(f => f.id));
    for (const [fid, voters] of Object.entries(store.data.votes)) {
      if (!live.has(fid) || !voters.length) continue;
      votes[fid] = voters.length;
      if (voter && voters.includes(voter)) myVotes.push(fid);
    }
    return send(res, 200, {
      version: store.data.version, live: live.size,
      resv: { me: me ? { until: me.until, n: me.n, slot: slotFor(clientId), ahead: aheadOf(clientId) } : null,
        drawing: act.filter(([k]) => k !== clientId).length, nextSlot: isClientId(clientId) ? slotFor(clientId) : live.size + aheadOf(null) + 1 },
      votes, myVotes, now: Date.now(),
    });
  }

  if (p === "/api/reserve" && req.method === "POST") {
    const b = await readJson(req);
    if (!isClientId(b.clientId)) return send(res, 400, { error: "Identifiant invalide" });
    if (limited("resv:" + ip, 120, 60e3)) return send(res, 429, { error: "Trop de requêtes" });
    const mine = reservations.get(b.clientId);
    if (!mine && activeResv().filter(([, r]) => r.ip === ip).length >= 3) return send(res, 429, { error: "Trop de réservations depuis cette connexion." });
    reserve(b.clientId, Math.min(CFG.maxSeries, Math.max(1, b.n | 0 || 1)), ip);
    const r = reservations.get(b.clientId);
    return send(res, 200, { until: r.until, n: r.n, slot: slotFor(b.clientId), ahead: aheadOf(b.clientId) });
  }

  if (p === "/api/release" && req.method === "POST") {
    const b = await readJson(req);
    if (isClientId(b.clientId)) reservations.delete(b.clientId);
    return send(res, 200, { ok: true });
  }

  if (p === "/api/vote" && req.method === "POST") {
    const b = await readJson(req);
    if (!isClientId(b.clientId) || typeof b.frameId !== "string") return send(res, 400, { error: "Requête invalide" });
    if (limited("vote:" + ip, 60, 60e3)) return send(res, 429, { error: "Doucement avec les cœurs !" });
    if (!liveFrames().some(f => f.id === b.frameId)) return send(res, 404, { error: "Pas introuvable" });
    const voter = hash(b.clientId);
    const on = store.mutateSoon(d => {
      const list = d.votes[b.frameId] || (d.votes[b.frameId] = []);
      const i = list.indexOf(voter);
      if (i >= 0) { list.splice(i, 1); return false; } list.push(voter); return true;
    });
    return send(res, 200, { on, count: store.data.votes[b.frameId].length });
  }

  if (p === "/api/checkout" && req.method === "POST") {
    if (CFG.paymentMode === "off") return send(res, 503, { error: "Le paiement n'est pas encore configuré sur ce serveur." });
    if (limited("checkout:" + ip, 20, 60 * 60e3)) return send(res, 429, { error: "Trop de tentatives, réessaie plus tard." });
    const b = await readJson(req);
    if (!isClientId(b.clientId)) return send(res, 400, { error: "Identifiant invalide" });
    if (!Array.isArray(b.frames) || !b.frames.length || b.frames.length > CFG.maxSeries) return send(res, 400, { error: `Entre 1 et ${CFG.maxSeries} pas par envoi.` });
    const frames = [];
    for (const s of b.frames) { const px = S.dec(s); if (!px) return send(res, 400, { error: "Dessin illisible." }); if (S.isBlank(px)) return send(res, 400, { error: "Un des pas est vide." }); frames.push(S.enc(px)); }
    const email = typeof b.email === "string" ? b.email.trim() : "";
    if (email && !isEmail(email)) return send(res, 400, { error: "Cet e-mail ne semble pas valide." });
    if (NFT_ON && !email) return send(res, 400, { error: "Indique ton e-mail pour recevoir ton NFT." });
    if (!(await turnstileOk(b.turnstileToken, ip))) return send(res, 400, { error: "Vérification anti-robots échouée, réessaie." });

    const id = rid(12), slot = slotFor(b.clientId), now = Date.now();
    const expiresAt = now + 31 * 60e3;
    reserve(b.clientId, frames.length, ip, expiresAt + 2 * 60e3); // la place reste bloquée pendant le paiement
    store.mutate(d => { d.submissions[id] = { id, clientId: b.clientId, frames, name: cleanName(b.name), email: email || undefined, slot, createdAt: now, status: "awaiting_payment", amount: frames.length * CFG.priceCents }; });

    if (CFG.paymentMode === "mock") { finalize(id, "mock"); return send(res, 200, { ok: true, submissionId: id }); }
    try {
      const base = CFG.publicUrl || `http://localhost:${CFG.port}`;
      const session = await stripe.createCheckoutSession(CFG.stripeKey, {
        mode: "payment",
        line_items: [{ quantity: frames.length, price_data: { currency: "eur", unit_amount: CFG.priceCents, product_data: { name: "Mosaic Army — un pas de la marche" } } }],
        success_url: `${base}/?paid=${id}`, cancel_url: `${base}/?annule=1#dessiner`,
        customer_email: email || undefined, client_reference_id: id, metadata: { submissionId: id },
        expires_at: Math.floor(expiresAt / 1000), locale: "fr",
      });
      store.mutate(d => { d.submissions[id].stripeSession = session.id; });
      return send(res, 200, { url: session.url, submissionId: id });
    } catch (e) {
      log("Création du paiement impossible :", e.message);
      store.mutate(d => { d.submissions[id].status = "error"; delete d.submissions[id].frames; delete d.submissions[id].email; });
      return send(res, 502, { error: "Le paiement n'a pas pu démarrer, réessaie dans un instant." });
    }
  }

  if (p === "/api/stripe/webhook" && req.method === "POST") {
    if (CFG.paymentMode !== "stripe") return send(res, 404, { error: "Stripe non configuré" });
    const raw = await readBody(req);
    let ev;
    try { ev = stripe.verifyWebhook(raw, req.headers["stripe-signature"], CFG.stripeWebhookSecret); }
    catch (e) { log("Webhook refusé :", e.message); return send(res, 400, { error: e.message }); }
    const obj = ev.data && ev.data.object || {};
    const subId = (obj.metadata && obj.metadata.submissionId) || obj.client_reference_id;
    if ((ev.type === "checkout.session.completed" && obj.payment_status === "paid") || ev.type === "checkout.session.async_payment_succeeded") {
      if (subId) finalize(subId, "stripe");
    } else if (ev.type === "checkout.session.expired" || ev.type === "checkout.session.async_payment_failed") {
      store.mutate(d => { const s = d.submissions[subId]; if (s && s.status === "awaiting_payment") { s.status = "expired"; delete s.frames; delete s.email; reservations.delete(s.clientId); } });
    }
    return send(res, 200, { received: true });
  }

  let m;
  if ((m = p.match(/^\/api\/submission\/([a-f0-9]{24})$/)) && req.method === "GET") {
    const s = store.data.submissions[m[1]];
    return send(res, s ? 200 : 404, s ? { status: s.status } : { error: "Introuvable" });
  }

  if ((m = p.match(/^\/frames\/([a-f0-9]{12})\.png$/)) && req.method === "GET") {
    const f = store.data.frames.find(x => x.id === m[1] && x.status === "live");
    if (!f) return send(res, 404, { error: "Pas introuvable" });
    const file = path.join(pngDir, f.id + ".png");
    if (!fs.existsSync(file)) fs.writeFileSync(file, framePng(S.dec(f.px)));
    res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable" });
    return fs.createReadStream(file).pipe(res);
  }

  /* --- admin --- */
  if (p === "/api/admin/overview" && req.method === "GET") {
    if (!adminCheck(req, res)) return;
    const pos = new Map(liveFrames().map((f, i) => [f.id, i + 1]));
    const frames = store.data.frames.map(f => ({ id: f.id, position: pos.get(f.id) || null, name: f.name, t: f.t, status: f.status, px: f.px,
      votes: (store.data.votes[f.id] || []).length, nft: f.nft ? { status: f.nft.status, error: f.nft.error, attempts: f.nft.attempts } : null }))
      .sort((a, b) => b.t - a.t || (b.position || 0) - (a.position || 0));
    const subs = Object.values(store.data.submissions);
    const count = st => subs.filter(s => s.status === st).length;
    return send(res, 200, { frames, stats: { live: pos.size, paid: count("paid"), awaiting: count("awaiting_payment"), expired: count("expired"),
      revenueCents: subs.filter(s => s.status === "paid").reduce((a, s) => a + (s.amount || 0), 0), drawing: activeResv().length },
      config: { payment: CFG.paymentMode, nft: NFT_ON ? `${CFG.crossmint.env} · ${CFG.crossmint.chain}` : "désactivé", publicUrl: CFG.publicUrl || "(non défini)" } });
  }
  if ((m = p.match(/^\/api\/admin\/frames\/([a-f0-9]{12})\/(remove|restore|retry-nft)$/)) && req.method === "POST") {
    if (!adminCheck(req, res)) return;
    const f = store.data.frames.find(x => x.id === m[1]);
    if (!f) return send(res, 404, { error: "Pas introuvable" });
    store.mutate(() => {
      if (m[2] === "remove") { f.status = "removed"; try { fs.unlinkSync(path.join(pngDir, f.id + ".png")); } catch {} }
      if (m[2] === "restore") f.status = "live";
      if (m[2] === "retry-nft" && f.nft && ["failed", "retry", "cancelled"].includes(f.nft.status)) f.nft = { status: "pending", attempts: 0, next: 0 };
    });
    if (m[2] === "retry-nft") kickNft();
    log(`Admin : ${m[2]} sur le pas ${f.id}`);
    return send(res, 200, { ok: true });
  }

  if (p.startsWith("/api/")) return send(res, 404, { error: "Route inconnue" });

  /* --- fichiers statiques --- */
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "Méthode non autorisée" });
  let rel = decodeURIComponent(p);
  if (rel === "/") rel = "/index.html";
  if (rel === "/admin") rel = "/admin.html";
  const file = path.join(PUBLIC, path.normalize(rel));
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, "Page introuvable", { "Content-Type": "text/plain; charset=utf-8" });
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": rel.endsWith(".html") ? "no-cache" : "public, max-age=3600" });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  handle(req, res).catch(e => {
    if (e.code !== 400 && e.code !== 413) log("Erreur :", e.stack || e.message);
    if (!res.headersSent) send(res, e.code === 400 || e.code === 413 ? e.code : 500, { error: e.code ? e.message : "Erreur serveur" });
  });
});

if (require.main === module) {
  server.listen(CFG.port, () => {
    log(`Mosaic Army en ligne sur http://localhost:${CFG.port}`);
    log(`Paiement : ${CFG.paymentMode} · NFT : ${NFT_ON ? CFG.crossmint.env + " / " + CFG.crossmint.chain : "désactivé"} · Admin : ${CFG.adminPassword.length >= 12 ? "activé" : "désactivé"}`);
    if (CFG.paymentMode === "mock") log("⚠ PAYMENT_MODE=mock : les paiements sont simulés. Ne jamais utiliser en production.");
    kickNft();
  });
  const stop = () => { store.flush(); process.exit(0); };
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
}

module.exports = { server, CFG };
