/* mosaic.army — interface (commune au prototype et au site en ligne).
   Les données passent par window.MosaicBackend (voir backend-*.js). */
(() => {
  const { W, H, N, PAL, RGB, enc, dec, GUIDE } = window.Mosaic;
  const B = window.MosaicBackend;
  const t = window.I18N.t;
  const FPS = 8, IDLE_MS = 5 * 60 * 1000;
  const HEADER_FPS = 6;   // la marche du haut, un peu plus lente pour bien voir chaque pas
  let CONF = { priceCents: 200, priceNextCents: 100, maxSeries: 12, payment: "off", turnstileSiteKey: "", gtmId: "", nft: false, window: 8 };

  const $ = id => document.getElementById(id);
  const toast = (m, ms=3600) => { const t=$("toast"); t.textContent=m; t.classList.add("show"); clearTimeout(toast.t); toast.t=setTimeout(()=>t.classList.remove("show"),ms); };
  // prix d'une série de n pas : le premier pas au prix plein, les suivants au prix réduit (un seul paiement pour tout)
  const seriesCents = n => n < 1 ? 0 : CONF.priceCents + (n - 1) * (CONF.priceNextCents ?? CONF.priceCents);
  const money = cents => { const v = cents / 100; return new Intl.NumberFormat(I18N.locale(), { style: "currency", currency: "EUR", minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v); };
  const nextPrice = () => money(CONF.priceNextCents ?? CONF.priceCents);
  const euros = n => { const v = seriesCents(n) / 100; return new Intl.NumberFormat(I18N.locale(), { style: "currency", currency: "EUR", minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v); };
  const fmtDate = ms => { try { return new Date(ms).toLocaleDateString(I18N.locale(),{day:"numeric",month:"short",year:"numeric"}); } catch(e){ return ""; } };
  const nf = n => (n || 0).toLocaleString(I18N.locale());
  const anon = () => t("anonyme");
  const plural = n => I18N.lang === "en" ? n !== 1 : n > 1;   // 0 artist(s) : singulier en français, pluriel en anglais
  const poseOf = slot => (slot - 1) % 8;
  // pays : drapeau + nom dans la langue de la page
  const flag = c => /^[A-Z]{2}$/.test(c || "") ? String.fromCodePoint(...[...c].map(ch => 127397 + ch.charCodeAt(0))) : "";
  const cnames = {};
  const cname = c => { if (!c) return ""; const l = I18N.locale();
    try { cnames[l] = cnames[l] || new Intl.DisplayNames([l], { type: "region" }); return cnames[l].of(c) || c; } catch(e){ return c; } };
  const fromC = c => c ? ` · ${flag(c)} ${cname(c)}` : "";
  const store = { get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } }, set(k,v){ try { localStorage.setItem(k,v); } catch(e){} }, del(k){ try { localStorage.removeItem(k); } catch(e){} } };
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props || {}); kids.forEach(k => e.append(k)); return e; };

  /* ---------- images ---------- */
  function pxImage(p){ const d=new ImageData(W,H);
    for (let i=0;i<N;i++){ const c=RGB[p[i]]; d.data[i*4]=c[0]; d.data[i*4+1]=c[1]; d.data[i*4+2]=c[2]; d.data[i*4+3]=255; }
    return d; }
  function robotImage(pose){ const g = GUIDE[pose], d = new ImageData(W,H);
    for (let i=0;i<N;i++){ const v = g[i]===1 ? 150 : g[i]===2 ? 228 : 255; d.data[i*4]=v; d.data[i*4+1]=v; d.data[i*4+2]=v; d.data[i*4+3]=255; }
    return d; }
  const robotImgs = GUIDE.map((_, k) => robotImage(k));
  const canvasOf = (img, cls) => { const c = el("canvas", { width: W, height: H }); if (cls) c.className = cls; c.getContext("2d").putImageData(img, 0, 0); return c; };

  /* ---------- LA MARCHE EN FLUX ----------
     On ne charge jamais toute la marche : seulement des tranches de 64 pas (une planche d'images + leurs infos),
     gardées dans un petit cache. Un million de pas ne pèse donc pas plus lourd que quelques centaines. */
  const { CHUNK, SHEET_COLS, MOSAIC_COLS } = window.Mosaic;
  const chunkOf = slot => Math.floor((slot - 1) / CHUNK);
  const CACHE_MAX = 32;
  const cache = new Map(), loadingK = new Map(), failedAt = new Map();   // k -> { k, rev, gen, frames: Map(slot -> pas), img }
  let gen = 0;                                                          // révision globale de la marche (change à chaque ajout / retrait)
  const peek = k => { const c = cache.get(k); if (c){ cache.delete(k); cache.set(k, c); } return c || null; };
  function loadChunk(k){
    if (loadingK.has(k)) return loadingK.get(k);
    const old = cache.get(k), g = gen;
    const p = B.getChunk(k, old ? { rev: old.rev, img: old.img } : null).then(r => {
      const e = { k, rev: r.rev, gen: g, frames: new Map(r.frames.map(f => [f.slot, f])), img: r.img };
      cache.delete(k); cache.set(k, e); failedAt.delete(k);
      while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
      scheduleRedraw();
      return e;
    }, e => { failedAt.set(k, Date.now()); throw e; }).finally(() => loadingK.delete(k));
    loadingK.set(k, p);
    return p;
  }
  // demande une tranche sans attendre (déjà là et à jour : rien ; périmée : on la recharge en arrière-plan)
  function want(k){
    if (k < 0 || !maxSlot || k > chunkOf(maxSlot)) return;
    const c = cache.get(k);
    if (c && c.gen === gen) return;
    if (Date.now() - (failedAt.get(k) || 0) < 4000) return;
    loadChunk(k).catch(() => {});
  }
  // attend que les pas a..b soient chargés et à jour
  async function ensureRange(a, b){
    a = Math.max(1, a); b = Math.min(b, maxSlot); const ks = [];
    for (let k = chunkOf(a); a <= b && k <= chunkOf(b); k++){ const c = cache.get(k); if (!c || c.gen !== gen) ks.push(loadChunk(k).catch(() => null)); }
    await Promise.all(ks);
  }
  // undefined = tranche pas encore chargée · null = case vide (le robot) · sinon le pas
  function frameAt(slot){ const c = peek(chunkOf(slot)), f = c ? (c.frames.get(slot) || null) : undefined;
    if (f) { justPaid.delete(slot); return f; }
    return justPaid.has(slot) ? justPaid.get(slot).meta : f; }
  const scratch = el("canvas", { width: W, height: H }), sctx = scratch.getContext("2d", { willReadFrequently: true });
  const imgLRU = new Map();
  // mes pas tout juste payés : affichés aussitôt, sans attendre que la tranche de la marche soit rechargée
  const justPaid = new Map();
  function slotImage(slot){
    const c = peek(chunkOf(slot));
    if ((!c || !c.frames.has(slot)) && justPaid.has(slot)) return justPaid.get(slot).img;
    if (!c || !c.img || !c.frames.has(slot)) return robotImgs[poseOf(slot)];
    const key = slot + ":" + c.rev, hit = imgLRU.get(key);
    if (hit){ imgLRU.delete(key); imgLRU.set(key, hit); return hit; }
    const i = (slot - 1) % CHUNK;
    sctx.fillStyle = "#fff"; sctx.fillRect(0, 0, W, H);
    sctx.drawImage(c.img, (i % SHEET_COLS) * W, Math.floor(i / SHEET_COLS) * H, W, H, 0, 0, W, H);
    const d = sctx.getImageData(0, 0, W, H);
    imgLRU.set(key, d); if (imgLRU.size > 200) imgLRU.delete(imgLRU.keys().next().value);
    return d;
  }
  let redrawQueued = false;
  function scheduleRedraw(){
    if (redrawQueued) return; redrawQueued = true;
    requestAnimationFrame(() => { redrawQueued = false; drawLoop(); refreshEditor(); if ($("ficheModal").classList.contains("open")) renderFiche(); drawMosaic(); });
  }

  /* ---------- données ---------- */
  let maxSlot = 0, liveCount = 0;
  let state = { me: { status: "none" }, drawing: 0, queueLen: 0, artists: 0 };
  let myVotes = new Set();
  let started = false, online = false, routed = false;

  function onState(s){
    const before = maxSlot;
    state = Object.assign(state, s);
    online = true;
    if (typeof s.maxSlot === "number") maxSlot = s.maxSlot;
    if (typeof s.live === "number") liveCount = s.live;
    if (s.rev !== undefined && s.rev !== gen){
      const first = gen === 0; gen = s.rev;
      if (!first) onRevChange();
    }
    if (!started && maxSlot){ idx = Math.max(0, maxSlot - 64); started = true; }
    if (before === 0 && maxSlot) idx = Math.max(0, maxSlot - 64);
    $("empty").style.display = maxSlot ? "none" : "flex";
    $("scrub").max = Math.max(1, maxSlot);
    renderCounters(); renderResv(); refreshEditor(); drawLoop();
    if (!routed && maxSlot){ routed = true; handleRoute(); }
  }
  // la marche a changé : on rafraîchit ce qui est affiché (les autres tranches le seront à la demande)
  let lastListsRefresh = 0, listsTimer = null;
  function refreshLists(){ listsTimer = null; lastListsRefresh = Date.now(); loadTop(); loadCountries(); if (!credits.q && !credits.next) loadCredits(true); }
  function onRevChange(){
    imgLRU.clear();
    scheduleRedraw();
    // coups de cœur et crédits : au plus une mise à jour toutes les 15 s, mais jamais oubliée
    if (!listsTimer) listsTimer = setTimeout(refreshLists, Math.max(300, 15000 - (Date.now() - lastListsRefresh)));
    renderAdmin(); refreshMosaicImage();
  }
  async function loadMyVotes(){ try { myVotes = new Set(await B.myVotes()); drawLoop(); } catch(e){} }

  /* ---------- compteurs ---------- */
  function renderCounters(){
    const c = $("counters"); c.textContent = "";
    if (!online && !liveCount){ c.append(t("une œuvre interactive qui ne sera jamais finie · un pas = {p}, les suivants {q}", { p: euros(1), q: nextPrice() })); return; }
    // le nombre en gras, le reste du texte traduit autour
    const part = (key, n) => { const [before, after] = t(key, { n: "\u0000" }).split("\u0000"); return [before, el("b", { textContent: nf(n) }), after]; };
    const a = state.artists || 0, d = state.drawing || 0;
    c.append(...part("{n} pas · ", liveCount), ...part(plural(a) ? "{n} artistes · " : "{n} artiste · ", a), ...part(plural(d) ? "{n} dessinent en ce moment" : "{n} dessine en ce moment", d));
  }

  /* ---------- LECTEUR ---------- */
  const loop = $("loop"), lctx = loop.getContext("2d");
  let playing = true, idx = 0, acc = 0, last = performance.now();
  // la boucle tourne toujours sur des cycles complets de 8 pas : les pas qui manquent encore sont joués par le robot
  const loopLen = () => Math.max(8, Math.ceil(maxSlot / 8) * 8);
  function drawLoop(){
    if (!maxSlot){ lctx.putImageData(robotImgs[idx % 8], 0, 0); $("status").textContent = online ? t("Aucun pas pour l'instant.") : t("Chargement de la marche…"); return; }
    const L = loopLen(); idx = ((idx % L) + L) % L;
    if (idx + 1 > maxSlot){   // au-delà du dernier pas dessiné : le robot finit le cycle en attendant les prochains
      lctx.putImageData(robotImgs[poseOf(idx + 1)], 0, 0);
      $("status").textContent = t("le robot attend les prochains pas · dessine le tien !");
      $("heartN").textContent = 0; $("heart").classList.remove("on"); $("heart").firstChild.textContent = "♡ ";
      $("heart").disabled = true; $("flagBtn").disabled = true; return;
    }
    const slot = idx + 1, k = chunkOf(slot), f = frameAt(slot);
    want(k);
    if (idx % CHUNK >= 40) want(slot + CHUNK > maxSlot ? 0 : k + 1);      // on prépare la tranche suivante
    const st = $("status"); $("scrub").value = slot;
    if (f === undefined){ st.textContent = t("pas {s} / {m} · chargement…", { s: slot, m: maxSlot }); $("heart").disabled = true; $("flagBtn").disabled = true; return; }
    lctx.putImageData(slotImage(slot), 0, 0);
    st.textContent = f ? t("pas {s} / {m} · par {name}", { s: slot, m: maxSlot, name: f.name || anon() }) + (f.c ? " " + flag(f.c) : "") : t("pas {s} / {m} · en attente d'un dessin", { s: slot, m: maxSlot });
    $("heartN").textContent = f ? (f.v || 0) : 0;
    const mine = f && myVotes.has(f.id);
    $("heart").classList.toggle("on", !!mine); $("heart").firstChild.textContent = mine ? "♥ " : "♡ ";
    $("heart").disabled = !f || !f.id; $("flagBtn").disabled = !f || !f.id;
  }
  function tick(t){
    const dt = t - last; last = t;
    if (playing){ acc += dt; const step = 1000/HEADER_FPS;
      if (acc >= step){ acc %= step;
        const nx = (idx + 1) % (maxSlot ? loopLen() : 8);
        // la tranche suivante n'est pas encore arrivée : on attend sur place plutôt que d'afficher un trou
        if (maxSlot && nx + 1 <= maxSlot && frameAt(nx + 1) === undefined){ want(chunkOf(nx + 1)); }
        else { idx = nx; drawLoop(); } } }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  const setPlaying = v => { playing=v; $("playBtn").textContent = playing ? t("❚❚ pause") : t("▶ lecture"); };
  $("playBtn").onclick = () => setPlaying(!playing);
  $("prevF").onclick = () => { setPlaying(false); idx--; drawLoop(); };
  $("nextF").onclick = () => { setPlaying(false); idx++; drawLoop(); };
  $("scrub").oninput = e => { setPlaying(false); idx = (+e.target.value) - 1; drawLoop(); };
  $("toStart").onclick = () => { idx = 0; drawLoop(); };
  $("toRecent").onclick = () => { idx = Math.max(0, maxSlot - 64); setPlaying(true); drawLoop(); };
  $("status").onclick = () => { if (maxSlot) openFiche(idx + 1); };

  /* ---------- RÉSERVATION / FILE D'ATTENTE ---------- */
  let lastActivity = 0, resvBusy = false;
  const me = () => state.me || { status: "none" };
  const reserved = () => { const m = me(); return m.status === "reserved" && m.until > B.now() ? m : null; };
  // case où l'on dessine maintenant (première case réservée + pas déjà mis de côté)
  function currentSlot(){
    const m = reserved();
    if (m) return m.start + (editIdx ?? batch.length);
    return null;
  }
  const guessSlot = () => state.nextSlot || maxSlot + 1;   // estimation quand on n'a pas encore de case : premier trou
  async function reserve(n, why, relocate){
    if (!online || resvBusy) return null;
    resvBusy = true;
    try {
      const r = await B.reserve(n, relocate);
      state.me = r; renderResv(); refreshEditor();
      return r;
    } catch(e){ if (why === "user") toast(e.message); return null; }
    finally { resvBusy = false; }
  }
  function touchActivity(){
    if (fixMode) return;
    lastActivity = Date.now();
    const m = me();
    if (m.status === "none" || (m.status === "reserved" && m.until <= B.now())) reserve(batch.length + 1);
  }
  // battement : prolonge la réservation tant qu'on dessine, se met en veille après 5 min sans dessiner
  setInterval(() => {
    const m = me();
    if (document.hidden) return;
    if (m.status === "queued") reserve(batch.length + 1);
    else if (m.status === "reserved" && Date.now() - lastActivity < IDLE_MS && m.until - B.now() < 4 * 60 * 1000) reserve(Math.max(m.n, batch.length + 1));
  }, 15000);
  function renderResv(){
    const box = $("resv"), m = me();
    box.textContent = ""; box.className = "resv";
    if (!online){ box.textContent = t("Connexion à la marche…"); return; }
    if (m.status === "reserved" && m.until > B.now()){
      const left = Math.max(0, m.until - B.now()), mm = Math.floor(left/60000), ss = String(Math.floor(left/1000)%60).padStart(2,"0");
      const a = m.start, z = m.start + Math.max(m.n, batch.length + 1) - 1;
      box.className = "resv ok";
      box.append(z > a ? t("Tes {n} places sont réservées dans la marche", { n: z - a + 1 }) : t("Ta place est réservée dans la marche"));
      box.append(el("span",{className:"px",textContent:`${mm}:${ss}`}));
      box.append(left > 6 * 60 * 1000 ? t("Ta place est gardée pendant le paiement.") : t("Elle reste à toi tant que tu dessines (pause de 5 min max)."));
    } else if (m.status === "queued"){
      box.className = "resv queue";
      box.append(t("La marche est pleine pour l'instant :"));
      box.append(el("span",{className:"px",textContent: m.position === 1 ? t("tu es le prochain") : t("tu es {n}e", { n: m.position })}));
      box.append(t("dans la file. Tu peux t'entraîner en attendant : ton dessin est gardé."));
    } else if (m.status === "reserved"){
      box.append(t("Ta réservation a expiré. Reprends ton dessin pour obtenir une nouvelle case."));
    } else {
      box.append(t("Commence à dessiner : une case t'est réservée aussitôt."));
      if (state.drawing) box.append(el("div",{textContent: t(plural(state.drawing) ? "{n} personnes dessinent en ce moment." : "{n} personne dessine en ce moment.", { n: state.drawing }),style:"margin-top:6px"}));
    }
  }
  setInterval(() => { renderResv(); checkKeep(); }, 1000);

  /* ---------- « TU GARDES TON DESSIN ? » ----------
     Quand ta case va expirer faute d'activité, quand elle a expiré, ou quand tu reviens avec un dessin commencé,
     une fenêtre te demande clairement si tu continues ou si tu libères la case. */
  let keepAsked = "", keepMode = "";
  const hasDrawing = () => batch.length > 0 || !isEmpty(px);
  function askKeep(mode){
    keepMode = mode;
    const m = me(), n = myFrames().length, a = m.start, z = a + Math.max(1, n) - 1;
    const left = m.until ? Math.max(0, m.until - B.now()) : 0, mmss = `${Math.floor(left/60000)}:${String(Math.floor(left/1000)%60).padStart(2,"0")}`;
    const txt = $("kText"); txt.textContent = "";
    if (mode === "soon"){
      $("kTitle").textContent = t("Tu es toujours là ?");
      txt.append(z > a ? t("Tes {n} places sont gardées encore ", { n: z - a + 1 }) : t("Ta place est gardée encore "), el("b",{id:"kLeft",textContent:mmss}), t(". Tu continues ton dessin, ou tu libères la case pour quelqu'un d'autre ?"));
    } else if (mode === "expired"){
      $("kTitle").textContent = t("Ta case a expiré");
      txt.append(t("Tu n'as pas dessiné depuis un moment, ta case a été libérée. Ton dessin est gardé : si tu continues, une nouvelle case t'est réservée."));
    } else {
      $("kTitle").textContent = t("Tu reprends ton dessin ?");
      txt.append(n > 1 ? t("Tu as une série de {n} pas en cours.", { n }) : t("Tu as un dessin en cours."), " ", t("Tu le reprends, ou tu recommences à zéro ?"));
    }
    $("kKeep").textContent = mode === "resume" ? t("Je le reprends") : t("Je continue");
    $("kDrop").textContent = mode === "resume" ? t("Je recommence") : t("Je laisse tomber");
    $("kCanvas").getContext("2d").putImageData(pxImage(!isEmpty(px) ? px : batch[batch.length - 1]), 0, 0);
    $("keepModal").classList.add("open"); $("kKeep").focus();
  }
  function closeKeep(){ $("keepModal").classList.remove("open"); keepMode = ""; }
  function checkKeep(){
    if (!online || document.hidden || !hasDrawing() || $("modal").classList.contains("open") || store.get("mosaic-pending")) return;
    const m = me();
    if (keepMode === "soon"){   // compte à rebours dans la fenêtre ; si le temps est écoulé, on passe à « expiré »
      if (m.status === "reserved" && m.until > B.now()){ const left = m.until - B.now(), k = $("kLeft"); if (k) k.textContent = `${Math.floor(left/60000)}:${String(Math.floor(left/1000)%60).padStart(2,"0")}`; }
      else { keepAsked = "expired:" + (m.until || 0); askKeep("expired"); }
      return;
    }
    if (keepMode) return;
    if (m.status === "reserved" && m.until > B.now() && Date.now() - lastActivity > 60000 && m.until - B.now() < 75000){
      const key = "soon:" + m.until; if (keepAsked !== key){ keepAsked = key; askKeep("soon"); }
    } else if (m.status === "reserved" && m.until <= B.now()){
      const key = "expired:" + m.until; if (keepAsked !== key){ keepAsked = key; askKeep("expired"); }
    }
  }
  $("kKeep").onclick = () => { closeKeep(); touchActivity(); const m = me(); if (m.status === "reserved" && m.until > B.now()) reserve(Math.max(m.n, batch.length + 1)); };
  $("kDrop").onclick = async () => {
    closeKeep();
    resetSeries(); renderBatch(); renderEd();
    if (me().status !== "none"){ await B.release(); state.me = { status: "none" }; }
    renderResv(); refreshEditor();
    toast(t("C'est noté : ta case est libérée. Tu peux recommencer quand tu veux."));
  };
  $("keepModal").addEventListener("click", e => { if (e.target.id === "keepModal") $("kKeep").click(); });

  /* ---------- ÉDITEUR ---------- */
  const ed = $("ed"), ectx = ed.getContext("2d");
  const off = el("canvas",{width:W,height:H}), octx = off.getContext("2d");
  let px = new Uint8Array(N);
  let tool = "pen", color = 1, size = 1, onion = 2, showGrid = true, showGuide = true;
  const undoS = [], redoS = [];
  // série : `batch` = tes pas déjà mis de côté ; tu peux revenir modifier l'un d'eux (editIdx), le pas en cours attend alors dans tailPx
  let editIdx = null, tailPx = null;
  let batch = [];
  // bêta : correction d'un pas déjà publié — l'éditeur sert alors à ce seul dessin (rien n'est réservé ni payé)
  let fixMode = null;

  { const d = dec(store.get("mosaic-draft")); if (d) px = d; }
  // la signature se demande au moment du paiement ; on la garde pour la prochaine fois
  let sigName = store.get("mosaic-sig") || "";
  try { const b = JSON.parse(store.get("mosaic-batch")||"[]"); if (Array.isArray(b)) batch = b.map(dec).filter(Boolean).slice(0,23); } catch(e){}
  /* ---------- timelapse : chaque dessin garde son historique, étape par étape ---------- */
  // une étape = les pixels qui ont changé, en plages « début.longueur.couleur » (base 36) ; étapes séparées par « ; »
  const HIST_MAX = 120000;
  function hDiff(a, b){ const o = [];
    for (let i = 0; i < N; ){ if (a[i] === b[i]){ i++; continue; } const c = b[i]; let j = i + 1; while (j < N && a[j] !== b[j] && b[j] === c) j++;
      o.push(i.toString(36) + "." + (j - i).toString(36) + "." + c.toString(36)); i = j; }
    return o.join(","); }
  function hApply(p, step){ for (const r of step.split(",")){ if (!r) continue; const [i, n, c] = r.split(".").map(x => parseInt(x, 36));
      if (n > 0 && i >= 0 && i + n <= N && c >= 0 && c < PAL.length) p.fill(c, i, i + n); } return p; }
  function hStates(h, base){ const out = [], p = base ? base.slice() : new Uint8Array(N);
    for (const st of (h ? h.split(";") : [])) if (st){ hApply(p, st); out.push(p.slice()); } return out; }
  function hEnd(h, base){ const p = base ? base.slice() : new Uint8Array(N); for (const st of (h ? h.split(";") : [])) if (st) hApply(p, st); return p; }
  // trop long : on garde une étape sur deux (la dernière toujours), jusqu'à tenir dans la limite
  function hCompact(h, base, max){
    let st = hStates(h, base);
    for (;;){
      let prev = base ? base.slice() : new Uint8Array(N);
      const out = st.map(p => { const d = hDiff(prev, p); prev = p; return d; }).filter(Boolean).join(";");
      if (out.length <= max || st.length <= 1) return out.length <= max ? out : "";
      st = st.filter((_, i) => i % 2 === 1 || i === st.length - 1);
    }
  }
  let hist = { tail: "", batch: [] };
  try { const h = JSON.parse(store.get("mosaic-hist") || "null"); if (h && typeof h.tail === "string" && Array.isArray(h.batch)) hist = { tail: h.tail, batch: h.batch.map(x => typeof x === "string" ? x : "") }; } catch(e){}
  while (hist.batch.length < batch.length) hist.batch.push(""); hist.batch.length = batch.length;
  const hGet = () => fixMode ? fixMode.hist : editIdx === null ? hist.tail : (hist.batch[editIdx] || "");
  const hSet = v => { if (fixMode) fixMode.hist = v; else if (editIdx === null) hist.tail = v; else hist.batch[editIdx] = v; };
  const hBase = () => fixMode ? fixMode.base : null;
  const hSave = () => { if (!fixMode) store.set("mosaic-hist", JSON.stringify(hist)); };
  let hLast = null, hTimer = null;   // dernier état noté du dessin en cours
  function hFlush(){
    clearTimeout(hTimer); hTimer = null;
    let h = hGet(); if (!hLast) hLast = hEnd(h, hBase());
    const d = hDiff(hLast, px); if (!d) return;
    h = h ? h + ";" + d : d; hLast = px.slice();
    if (h.length > HIST_MAX) h = hCompact(h, hBase(), Math.floor(HIST_MAX * 0.6));
    hSet(h); hSave();
  }
  const hTick = () => { if (!hTimer) hTimer = setTimeout(hFlush, 160); };
  const hReset = () => { clearTimeout(hTimer); hTimer = null; hLast = null; };

  let saveT; const saveDraft = () => { if (fixMode) return; clearTimeout(saveT); saveT = setTimeout(()=>{
    if (editIdx !== null){ batch[editIdx] = px.slice(); saveBatch(); store.set("mosaic-draft", enc(tailPx)); } else store.set("mosaic-draft", enc(px));
    renderBatch(); }, 300); };
  const saveBatch = () => store.set("mosaic-batch", JSON.stringify(batch.map(enc)));

  const editSlot = () => fixMode ? fixMode.slot : (currentSlot() || (guessSlot() + (editIdx ?? batch.length)));
  // pas précédents : d'abord mes propres pas mis de côté, puis la marche, puis le robot
  // calque : uniquement tes propres pas déjà dessinés dans la série (les pas des autres peuvent encore changer)
  function prevPx(k){ if (fixMode) return null; const i = (editIdx ?? batch.length) - k; return i >= 0 ? batch[i] : null; }
  let hideMine = false;   // masquer un instant son dessin pour bien voir la pose du robot
  function renderEd(){
    const d = pxImage(hideMine ? new Uint8Array(N) : px);
    const tint = [[234,50,60,.32],[234,50,60,.18],[234,50,60,.1]];
    for (let k = Math.min(onion,3); k >= 1; k--){
      const g = prevPx(k); if (!g) continue;
      const [r,gg,b,a] = tint[k-1];
      if (typeof g === "string"){ const rob = GUIDE[+g.split(":")[1]];
        for (let i=0;i<N;i++) if (px[i]===0 && rob[i]===1){ d.data[i*4]=Math.round(d.data[i*4]*(1-a)+r*a); d.data[i*4+1]=Math.round(d.data[i*4+1]*(1-a)+gg*a); d.data[i*4+2]=Math.round(d.data[i*4+2]*(1-a)+b*a); }
        continue; }
      const img = g.data;   // un pas de la marche (image) ou un de mes pas (indices de couleur)
      for (let i=0;i<N;i++){
        if (px[i]!==0) continue;
        let c;
        if (img){ const o=i*4; if (img[o]===255 && img[o+1]===255 && img[o+2]===255) continue; c=[img[o],img[o+1],img[o+2]]; }
        else { if (g[i]===0) continue; c=RGB[g[i]]; }
        d.data[i*4]   = Math.round(d.data[i*4]*(1-a)   + (c[0]*.4+r*.6)*a);
        d.data[i*4+1] = Math.round(d.data[i*4+1]*(1-a) + (c[1]*.4+gg*.6)*a);
        d.data[i*4+2] = Math.round(d.data[i*4+2]*(1-a) + (c[2]*.4+b*.6)*a); }
    }
    if (typeof syncActs === "function") syncActs();
    if (showGuide || hideMine){
      const g = GUIDE[poseOf(editSlot())], b = [0,152,220];
      for (let i=0;i<N;i++) if (g[i] && (hideMine || px[i]===0)){ const a = g[i]===1 ? .5 : .14;
        for (let c=0;c<3;c++) d.data[i*4+c] = Math.round(d.data[i*4+c]*(1-a) + b[c]*a); }
    }
    octx.putImageData(d,0,0);
    ectx.imageSmoothingEnabled = false;
    ectx.drawImage(off,0,0,ed.width,ed.height);
    if (showGrid){
      const s = ed.width / W;
      ectx.beginPath();
      for (let x=1;x<W;x++){ ectx.moveTo(x*s+.5,0); ectx.lineTo(x*s+.5,ed.height); }
      for (let y=1;y<H;y++){ ectx.moveTo(0,y*s+.5); ectx.lineTo(ed.width,y*s+.5); }
      ectx.strokeStyle="rgba(20,17,26,.07)"; ectx.lineWidth=1; ectx.stroke();
      ectx.beginPath();
      for (let x=9;x<W;x+=9){ ectx.moveTo(x*s+.5,0); ectx.lineTo(x*s+.5,ed.height); }
      for (let y=8;y<H;y+=8){ ectx.moveTo(0,y*s+.5); ectx.lineTo(ed.width,y*s+.5); }
      ectx.strokeStyle="rgba(20,17,26,.15)"; ectx.stroke();
    }
    hTick();
  }
  function refreshEditor(){
    const s = editSlot(), approx = !currentSlot();
    $("nextNum").textContent = (approx ? "~" : "") + s;
    $("poseNum").textContent = poseOf(s) + 1;
    renderEd();
  }

  const snapshot = () => { undoS.push(px.slice()); if (undoS.length>60) undoS.shift(); redoS.length=0; };
  const undo = () => { if (!undoS.length) return; redoS.push(px.slice()); px = undoS.pop(); renderEd(); saveDraft(); };
  const redo = () => { if (!redoS.length) return; undoS.push(px.slice()); px = redoS.pop(); renderEd(); saveDraft(); };
  function stamp(x,y,c){
    const o = Math.floor((size-1)/2);
    for (let dy=0;dy<size;dy++) for (let dx=0;dx<size;dx++){ const X=x-o+dx, Y=y-o+dy; if (X>=0&&Y>=0&&X<W&&Y<H) px[Y*W+X]=c; }
  }
  function line(x0,y0,x1,y1,c){
    const dx=Math.abs(x1-x0), sx=x0<x1?1:-1, dy=-Math.abs(y1-y0), sy=y0<y1?1:-1; let e=dx+dy;
    for(;;){ stamp(x0,y0,c); if (x0===x1&&y0===y1) break; const e2=2*e; if (e2>=dy){ e+=dy; x0+=sx; } if (e2<=dx){ e+=dx; y0+=sy; } }
  }
  function rect(x0,y0,x1,y1,c){ line(x0,y0,x1,y0,c); line(x1,y0,x1,y1,c); line(x1,y1,x0,y1,c); line(x0,y1,x0,y0,c); }
  // cercle / ellipse inscrit dans le rectangle (x0,y0)-(x1,y1), tracé pixel par pixel (algorithme de Bresenham pour l'ellipse)
  function ellipse(x0,y0,x1,y1,c){
    let a = Math.abs(x1-x0), b = Math.abs(y1-y0), b1 = b & 1;
    let dx = 4*(1-a)*b*b, dy = 4*(b1+1)*a*a, err = dx + dy + b1*a*a, e2;
    if (x0 > x1){ x0 = x1; x1 += a; } if (y0 > y1) y0 = y1;
    y0 += (b+1) >> 1; y1 = y0 - b1;
    const A8 = 8*a*a, B8 = 8*b*b;
    do {
      stamp(x1,y0,c); stamp(x0,y0,c); stamp(x0,y1,c); stamp(x1,y1,c);
      e2 = 2*err;
      if (e2 <= dy){ y0++; y1--; err += dy += A8; }
      if (e2 >= dx || 2*err > dy){ x0++; x1--; err += dx += B8; }
    } while (x0 <= x1);
    while (y0 - y1 <= b){ stamp(x0-1,y0,c); stamp(x1+1,y0++,c); stamp(x0-1,y1,c); stamp(x1+1,y1--,c); }
  }
  // avec Maj : cercle parfait (la boîte devient carrée)
  function shapeEnd(x, y, e){
    if (!e || !e.shiftKey) return [x, y];
    const d = Math.max(Math.abs(x - sx0), Math.abs(y - sy0));
    return [sx0 + (x < sx0 ? -d : d), sy0 + (y < sy0 ? -d : d)];
  }
  function flood(x,y,c){
    const t = px[y*W+x]; if (t===c) return; const st=[y*W+x];
    while (st.length){ const i=st.pop(); if (px[i]!==t) continue; px[i]=c; const X=i%W, Y=(i/W)|0;
      if (X>0) st.push(i-1); if (X<W-1) st.push(i+1); if (Y>0) st.push(i-W); if (Y<H-1) st.push(i+W); }
  }
  function shift(dx,dy){ snapshot(); const n = new Uint8Array(N);
    for (let y=0;y<H;y++) for (let x=0;x<W;x++){ const X=x+dx, Y=y+dy; if (X>=0&&Y>=0&&X<W&&Y<H) n[Y*W+X]=px[y*W+x]; }
    px = n; renderEd(); saveDraft(); touchActivity(); }
  function mirror(){ snapshot(); const n = new Uint8Array(N);
    for (let y=0;y<H;y++) for (let x=0;x<W;x++) n[y*W+(W-1-x)] = px[y*W+x];
    px = n; renderEd(); saveDraft(); touchActivity(); }
  const cell = e => { const r=ed.getBoundingClientRect();
    return [Math.min(W-1,Math.max(0,Math.floor((e.clientX-r.left)/r.width*W))), Math.min(H-1,Math.max(0,Math.floor((e.clientY-r.top)/r.height*H)))]; };

  /* dessin + zoom à deux doigts */
  const wrap = $("canvasWrap"), zoomer = $("zoomer");
  let zoom = { s: 1, x: 0, y: 0 };
  const touches = new Map();
  let drawing = false, lx = 0, ly = 0, sx0 = 0, sy0 = 0, base = null, pinch = null, lastPt = null, penLine = false;
  // Maj : trait droit (horizontal, vertical ou à 45°) depuis le point de départ
  function snap(x, y){
    const dx = x - sx0, dy = y - sy0, ax = Math.abs(dx), ay = Math.abs(dy);
    if (ax > 2 * ay) return [x, sy0];
    if (ay > 2 * ax) return [sx0, y];
    const d = Math.max(ax, ay); return [sx0 + Math.sign(dx || 1) * d, sy0 + Math.sign(dy || 1) * d];
  }
  function applyZoom(){
    const r = wrap.getBoundingClientRect(), w = r.width, h = r.height;
    zoom.s = Math.min(6, Math.max(1, zoom.s));
    zoom.x = Math.min(0, Math.max(w - w*zoom.s, zoom.x)); zoom.y = Math.min(0, Math.max(h - h*zoom.s, zoom.y));
    zoomer.style.transform = `translate(${zoom.x}px,${zoom.y}px) scale(${zoom.s})`;
    $("zoomReset").classList.toggle("hidden", zoom.s <= 1.01);
  }
  $("zoomReset").onclick = () => { zoom = { s:1, x:0, y:0 }; applyZoom(); };
  wrap.addEventListener("pointerdown", e => {
    if (e.target.id === "zoomReset" || e.target.id === "guideChip" || e.target.id === "mineChip" || e.target.closest("#editTag")) return;
    e.preventDefault();
    if (hideMine){ setHideMine(false); return; }   // on ne dessine pas à l'aveugle : un toucher fait réapparaître le dessin
    // tout premier dessin : on explique d'abord le robot (une seule fois)
    if (!fixMode && !store.get("mosaic-howto")){ openHow(); return; }
    if (e.pointerType === "touch"){
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2){
        if (drawing && base){ px = base; renderEd(); undoS.pop(); }   // le 2e doigt annule le trait commencé
        drawing = false;
        const [a, b] = [...touches.values()], r = wrap.getBoundingClientRect();
        pinch = { d: Math.hypot(a.x-b.x, a.y-b.y), s: zoom.s, x: zoom.x, y: zoom.y, mx: (a.x+b.x)/2 - r.left, my: (a.y+b.y)/2 - r.top };
        return;
      }
      if (touches.size > 2) return;
    }
    const [x,y] = cell(e);
    if (tool==="pick"){ setColor(px[y*W+x]); setTool("pen"); return; }
    touchActivity(); snapshot(); base = px.slice();
    if (tool==="fill"){ flood(x,y,color); renderEd(); saveDraft(); return; }
    drawing = true; wrap.setPointerCapture(e.pointerId); lx=sx0=x; ly=sy0=y; penLine = false;
    if ((tool==="pen"||tool==="eraser") && e.shiftKey && lastPt){
      // Maj + clic : trait droit depuis la fin du trait précédent (comme dans les logiciels de dessin)
      sx0 = lastPt[0]; sy0 = lastPt[1]; penLine = true;
      line(sx0, sy0, x, y, tool==="eraser"?0:color); lx = x; ly = y;
    }
    else if (tool==="pen"||tool==="eraser") stamp(x,y, tool==="eraser"?0:color);
    else if (tool==="line") line(x,y,x,y,color);
    else if (tool==="rect") rect(x,y,x,y,color);
    else if (tool==="ellipse") ellipse(x,y,x,y,color);
    renderEd();
  });
  // curseur : le carré de pixels que le pinceau va toucher (taille 1 = 1 pixel, 2 = 2 × 2, 3 = 3 × 3)
  const brushCur = $("brushCur");
  function moveBrushCur(e){
    if (e.pointerType === "touch" || (e.target && e.target.closest && e.target.closest("#editTag, #zoomReset, #guideChip, #mineChip"))){ brushCur.classList.add("hidden"); return; }
    const [x, y] = cell(e), s = (tool === "fill" || tool === "pick") ? 1 : size, o = Math.floor((s - 1) / 2);
    const x0 = Math.max(0, x - o), y0 = Math.max(0, y - o), x1 = Math.min(W, x - o + s), y1 = Math.min(H, y - o + s);
    Object.assign(brushCur.style, { left: x0 / W * 100 + "%", top: y0 / H * 100 + "%", width: (x1 - x0) / W * 100 + "%", height: (y1 - y0) / H * 100 + "%" });
    brushCur.classList.remove("hidden");
  }
  wrap.addEventListener("pointerleave", () => brushCur.classList.add("hidden"));
  wrap.addEventListener("pointermove", e => {
    moveBrushCur(e);
    if (e.pointerType === "touch" && touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size === 2){
      const [a, b] = [...touches.values()], r = wrap.getBoundingClientRect();
      const s = Math.min(6, Math.max(1, pinch.s * Math.hypot(a.x-b.x, a.y-b.y) / pinch.d));
      const mx = (a.x+b.x)/2 - r.left, my = (a.y+b.y)/2 - r.top;
      zoom.s = s; zoom.x = mx - (pinch.mx - pinch.x) * s / pinch.s; zoom.y = my - (pinch.my - pinch.y) * s / pinch.s;
      applyZoom(); return;
    }
    if (!drawing) return;
    const [x,y]=cell(e);
    if ((tool==="pen"||tool==="eraser") && (e.shiftKey || penLine)){
      // Maj enfoncée pendant le tracé : le trait reste droit
      const [ex, ey] = e.shiftKey ? snap(x, y) : [x, y]; px = base.slice(); line(sx0, sy0, ex, ey, tool==="eraser"?0:color); lx = ex; ly = ey; penLine = true; renderEd();
    }
    else if (tool==="pen"||tool==="eraser"){ if (x!==lx||y!==ly){ line(lx,ly,x,y, tool==="eraser"?0:color); lx=x; ly=y; renderEd(); } }
    else if (tool==="line"){ px = base.slice(); const [ex, ey] = e.shiftKey ? snap(x, y) : [x, y]; line(sx0,sy0,ex,ey,color); renderEd(); }
    else if (tool==="rect"){ px = base.slice(); const [ex, ey] = shapeEnd(x, y, e); rect(sx0,sy0,ex,ey,color); renderEd(); }
    else if (tool==="ellipse"){ px = base.slice(); const [ex, ey] = shapeEnd(x, y, e); ellipse(sx0,sy0,ex,ey,color); renderEd(); }
  });
  const end = e => {
    if (e && e.pointerType === "touch"){ touches.delete(e.pointerId); if (touches.size < 2) pinch = null; }
    if (drawing){ drawing=false; base=null; if (tool==="pen"||tool==="eraser") lastPt = [lx, ly]; saveDraft(); }
  };
  wrap.addEventListener("pointerup", end); wrap.addEventListener("pointercancel", end);
  wrap.addEventListener("contextmenu", e=>e.preventDefault());
  // Safari (iPad / iPhone) : un pincement sur le dessin zoome le dessin, jamais toute la page
  ["gesturestart", "gesturechange", "gestureend"].forEach(t => wrap.addEventListener(t, e => e.preventDefault(), { passive: false }));
  wrap.addEventListener("dblclick", e => e.preventDefault());
  window.addEventListener("resize", applyZoom);

  function setTool(t){ tool=t; document.querySelectorAll("[data-tool]").forEach(b=>b.classList.toggle("on", b.dataset.tool===t)); }
  document.querySelectorAll("[data-tool]").forEach(b => b.onclick = () => setTool(b.dataset.tool));
  document.querySelectorAll("[data-shift]").forEach(b => b.onclick = () => { const [dx,dy] = b.dataset.shift.split(",").map(Number); shift(dx,dy); });
  $("mirror").onclick = mirror;
  $("undo").onclick = undo; $("redo").onclick = redo;
  let clearArmed=false;
  $("clear").onclick = () => {
    if (!clearArmed){ clearArmed=true; toast(t("Clique encore sur « vider » pour tout effacer.")); setTimeout(()=>clearArmed=false,2500); return; }
    clearArmed=false; snapshot(); px.fill(0); renderEd(); saveDraft();
  };
  const palEl = $("pal");
  PAL.forEach((h,i) => { const b=el("button",{className:"sw",title: i===0 ? "blanc (fond)" : h}); b.style.background=h;
    b.setAttribute("aria-label", i===0 ? "blanc, couleur du fond" : "couleur "+h); b.dataset.hex = h;
    b.onclick=()=>{ setColor(i); if(tool==="eraser"||tool==="pick") setTool("pen"); }; palEl.appendChild(b); });
  function setColor(i){ color=i; [...palEl.children].forEach((b,j)=>b.classList.toggle("on", j===i));
    $("curSw").style.background=PAL[i]; $("curName").textContent = i===0 ? (I18N.lang === "en" ? "white (background)" : "blanc (fond)") : PAL[i]; }
  setColor(1);
  document.querySelectorAll("#sizes button").forEach(b => b.onclick = () => { size=+b.dataset.s; document.querySelectorAll("#sizes button").forEach(x=>x.classList.toggle("on", x===b)); });
  const setOnion = v => { onion = v; document.querySelectorAll("#onionSel button").forEach(x=>x.classList.toggle("on", +x.dataset.o===v)); renderEd(); };
  document.querySelectorAll("#onionSel button").forEach(b => b.onclick = () => setOnion(+b.dataset.o));
  $("grid").onchange = e => { showGrid=e.target.checked; renderEd(); };
  // bouton sur le dessin : le robot n'est qu'un guide, on peut le masquer d'un geste
  function syncGuideChip(){ const c = $("guideChip"); c.textContent = "👁 " + t(showGuide ? "robot guide · masquer" : "afficher le robot guide"); c.classList.toggle("off", !showGuide); }
  $("guide").onchange = e => { showGuide=e.target.checked; renderEd(); syncGuideChip(); };
  $("guideChip").onclick = e => { e.stopPropagation(); $("guide").click(); };
  syncGuideChip();
  function setHideMine(v){ hideMine = v; syncMineChip(); renderEd(); }
  function syncMineChip(){ const c = $("mineChip"); c.textContent = hideMine ? "✎ " + t("afficher mon dessin") : "◌ " + t("masquer mon dessin"); c.classList.toggle("off", hideMine); }
  $("mineChip").onclick = e => { e.stopPropagation(); setHideMine(!hideMine); };
  syncMineChip();

  document.addEventListener("keydown", e => {
    if (e.target.tagName==="INPUT") return;
    const k=e.key.toLowerCase();
    if ((e.ctrlKey||e.metaKey) && k==="z"){ e.preventDefault(); e.shiftKey?redo():undo(); return; }
    if ((e.ctrlKey||e.metaKey) && k==="y"){ e.preventDefault(); redo(); return; }
    if ($("shareModal").classList.contains("open")){ if (k==="escape") closeShare(); return; }
    if ($("pvFull").classList.contains("open")){ if (k==="escape") closeFullPv(); else if (k===" "){ e.preventDefault(); playFull(!fullTimer); } else if (k==="arrowleft") $("fullPrev").click(); else if (k==="arrowright") $("fullNext").click(); return; }
    if (document.querySelector(".modal.open")){ if (k==="escape"){ if ($("stripeModal").classList.contains("open")){ closeStripe(false); return; } if (keepMode) $("kKeep").click(); closePay(); closeFiche(); } return; }
    if (lgPage){ if (k==="escape") closeLegal(); return; }
    if (gOpen){ if (k==="arrowleft"){ e.preventDefault(); gStep(-1); } else if (k==="arrowright"){ e.preventDefault(); gStep(1); } else if (k==="escape") closeGallery(); return; }
    if (e.shiftKey && k.startsWith("arrow")){ e.preventDefault(); shift(k==="arrowleft"?-1:k==="arrowright"?1:0, k==="arrowup"?-1:k==="arrowdown"?1:0); return; }
    if (k==="b") setTool("pen"); else if (k==="e") setTool("eraser"); else if (k==="g") setTool("fill"); else if (k==="i") setTool("pick");
    else if (k==="l") setTool("line"); else if (k==="r") setTool("rect"); else if (k==="c" && !e.ctrlKey && !e.metaKey) setTool("ellipse"); else if (k==="x") mirror();
    else if (k==="o") setOnion((onion+1)%4);
    else if (k==="m") $("guide").click();
    else if (k==="#") $("grid").click();
  });

  /* ---------- APERÇU DU MOUVEMENT ---------- */
  const isEmpty = p => !p.some(v=>v!==0);
  const tailOf = () => editIdx === null ? px : tailPx;
  const seriesFrames = () => { const b = batch.slice(); if (editIdx !== null) b[editIdx] = px.slice(); return b; };
  const myFrames = () => { const b = seriesFrames(), tl = tailOf(); return isEmpty(tl) ? b : [...b, tl.slice()]; };
  // passer d'un pas de la série à un autre (null = le pas en cours, à la fin)
  function editFrame(i){
    if (i === editIdx) return;
    hFlush(); hReset();
    if (editIdx === null) tailPx = px.slice(); else batch[editIdx] = px.slice();
    if (i === null){ px = tailPx || new Uint8Array(N); tailPx = null; } else px = batch[i].slice();
    editIdx = i; undoS.length = 0; redoS.length = 0;
    saveBatch(); store.set("mosaic-draft", enc(tailOf()));
    renderBatch(); refreshEditor(); touchActivity();
  }
  function resetSeries(){ snapshot(); editIdx = null; tailPx = null; px.fill(0); batch = []; saveBatch(); store.set("mosaic-draft", enc(px)); hReset(); hist = { tail: "", batch: [] }; hSave(); }
  async function contextSeq(firstSlot, count, extra){ // images : `count` cases avant firstSlot, puis `extra`
    await ensureRange(firstSlot - count, firstSlot - 1);
    const seq = [];
    for (let s = Math.max(1, firstSlot - count); s < firstSlot; s++) seq.push(slotImage(s));
    for (const p of extra) seq.push(pxImage(p));
    return seq;
  }
  let pvTimer = null;
  $("pvBtn").onclick = async () => {
    const pctx = $("pvCanvas").getContext("2d");
    if (pvTimer){ clearInterval(pvTimer); pvTimer = null; $("pvBtn").textContent = t("▶ jouer"); renderPvStill(); return; }
    const seq = myFrames().map(pxImage); if (seq.length < 2) return; let k = 0;   // seulement tes propres pas : eux sont sûrs
    pctx.putImageData(seq[0],0,0);
    pvTimer = setInterval(() => { k=(k+1)%seq.length; pctx.putImageData(seq[k],0,0); }, 1000/FPS);
    $("pvBtn").textContent = t("■ arrêter");
  };
  function renderPvStill(){ $("pvCanvas").getContext("2d").putImageData(pxImage(px),0,0); }

  /* ---------- APERÇU EN PLEIN ÉCRAN ---------- */
  let fullTimer = null, fullK = 0, fullSeq = [];
  function openFullPv(){
    fullSeq = myFrames().map(pxImage); if (!fullSeq.length) return;
    fullK = 0; $("pvFull").classList.add("open"); playFull(true);
  }
  function playFull(on){
    clearInterval(fullTimer); fullTimer = null;
    const c = $("fullCanvas").getContext("2d"), draw = () => { c.putImageData(fullSeq[fullK % fullSeq.length], 0, 0); $("fullNum").textContent = t("pas {a} / {z}", { a: fullK % fullSeq.length + 1, z: fullSeq.length }); };
    draw();
    if (on && fullSeq.length > 1) fullTimer = setInterval(() => { fullK++; draw(); }, 1000 / FPS);
    $("fullPlay").textContent = fullTimer ? t("❚❚ pause") : t("▶ lecture");
  }
  function closeFullPv(){ clearInterval(fullTimer); fullTimer = null; $("pvFull").classList.remove("open"); }
  $("pvFullBtn").onclick = openFullPv;
  $("fullPlay").onclick = () => playFull(!fullTimer);
  $("fullPrev").onclick = () => { fullK = (fullK - 1 + fullSeq.length) % fullSeq.length; playFull(false); };
  $("fullNext").onclick = () => { fullK++; playFull(false); };
  $("fullClose").onclick = closeFullPv;
  $("pvFull").addEventListener("click", e => { if (e.target.id === "pvFull") closeFullPv(); });

  /* ---------- SÉRIE + MODE LIBRE ---------- */
  function renderBatch(){
    const box = $("batch"); box.innerHTML = "";
    seriesFrames().forEach((b,i) => {
      const x = el("button",{textContent:"×",title:t("Retirer le pas {n}", { n: i+1 })}); x.setAttribute("aria-label",t("Retirer le pas {n}", { n: i+1 }));
      x.onclick = e => { e.stopPropagation(); if (editIdx !== null) editFrame(null); batch.splice(i,1); hist.batch.splice(i,1); hSave(); saveBatch(); renderBatch(); refreshEditor(); };
      const th = el("div",{className:"thumb" + (i === editIdx ? " on" : ""), title:t("Modifier le pas {n}", { n: i+1 })}, canvasOf(pxImage(b)), el("span",{textContent:i+1}), x);
      th.onclick = () => editFrame(i);
      box.appendChild(th);
    });
    if (editIdx !== null){   // vignette du pas en cours, pour y revenir
      const tl = el("div",{className:"thumb tail", title:t("Revenir au pas en cours")}, canvasOf(pxImage(tailPx || new Uint8Array(N))), el("span",{textContent:batch.length+1}));
      tl.onclick = () => editFrame(null); box.appendChild(tl);
    }
    box.style.display = batch.length ? "grid" : "none";
    $("editTag").classList.toggle("hidden", editIdx === null);
    if (editIdx !== null) $("editTagTxt").textContent = t("Tu modifies le pas {n} de ta série", { n: editIdx + 1 });
    $("nextBtn").textContent = editIdx !== null ? t("← revenir au pas en cours") : t("ou dessiner un pas de plus à la suite ({p})", { p: "+" + nextPrice() });
    $("batchCount").textContent = batch.length ? (batch.length === 1 ? t("· 1 pas en attente") : t("· {n} pas en attente", { n: batch.length })) : "";
    $("nextBtn").disabled = editIdx === null && batch.length >= CONF.maxSeries-1;
    const free = batch.length + 1 >= 3;
    $("freeNote").classList.toggle("hidden", !free);
    if (free) $("freeNote").textContent = t("✦ Mode libre débloqué. Tes pas du milieu peuvent danser, sauter, tomber… Seule règle : ton dernier pas reprend la pose du robot, pour que la marche continue après toi.");
    $("seriesNote").classList.toggle("hidden", free);
    const n = Math.max(1, myFrames().length);
    $("payBtn").textContent = n > 1 ? t("Publier {n} pas · {p}", { n, p: euros(n) }) : t("Publier mon pas · {p}", { p: euros(1) });
    syncActs();
    // l'aperçu du mouvement n'apparaît qu'à partir de 2 pas
    const showPv = myFrames().length >= 2;
    // le calque n'a de sens qu'à partir du 2e pas de ta série
    $("onionRow").classList.toggle("hidden", !batch.length); $("legOnion").classList.toggle("hidden", !batch.length);
    $("pvBox").classList.toggle("hidden", !showPv);
    // partager son dessin (image, ou vidéo dès 2 pas) reste possible sans payer
    const nm = myFrames().length;
    $("shareMine").classList.toggle("hidden", !nm);
    $("shareMine").textContent = nm > 1 ? t("⤴ partager ma série") : t("⤴ partager mon dessin");
    if (!showPv && pvTimer){ clearInterval(pvTimer); pvTimer = null; $("pvBtn").textContent = t("▶ jouer"); }
    if (!pvTimer) renderPvStill();
  }
  // une seule action principale : publier. Dessiner un pas de plus est une option, grisée tant que le pas en cours est vide
  function syncActs(){
    const emptyNow = isEmpty(px), none = !myFrames().length;
    $("payBtn").classList.toggle("soft", none);
    $("nextBtn").classList.toggle("soft", editIdx === null && emptyNow);
    $("actHint").textContent = none ? t("Dessine ton pas pour pouvoir le publier.")
      : editIdx === null && emptyNow ? t("Dessine ce nouveau pas, ou publie déjà ceux que tu as faits.")
      : batch.length ? t("Une série = plusieurs pas à la suite, payés en une fois.") : "";
  }
  $("editTagBack").onclick = () => editFrame(null);
  $("nextBtn").onclick = async () => {
    if (editIdx !== null){ editFrame(null); return; }
    if (isEmpty(px)){ toast(t("Dessine d'abord ce pas avant de passer au suivant.")); return; }
    if (batch.length >= CONF.maxSeries-1){ toast(t("{n} pas maximum par série.", { n: CONF.maxSeries })); return; }
    let told = false;
    if (online){
      const r = await reserve(batch.length + 2, "user", true);
      if (r && (r.moved || r.extendFailed)) told = true;
      else if (r && r.extendFailed) toast(t("Pas de place à la suite pour l'instant : continue ta série, une place lui sera trouvée au moment de payer."), 6500);
      if (r && r.status === "queued"){ toast(t("Tu es dans la file d'attente : tu pourras continuer ta série dès qu'une place se libère."), 5000); }
    }
    hFlush(); hReset(); hist.batch.push(hist.tail); hist.tail = ""; hSave();
    batch.push(px.slice()); saveBatch(); snapshot(); px.fill(0); saveDraft();
    renderBatch(); refreshEditor();
    if (!told) toast(batch.length+1 === 3 ? t("Mode libre débloqué ! Le calque montre maintenant tes propres pas.") : t("Pas {n} mis de côté. Le calque montre maintenant ton propre pas.", { n: batch.length }));
  };

  /* ---------- PLACE DE MARCHÉ : acheter sur Tensor, ou dire à l'auteur qu'on aimerait acheter ---------- */
  const wished = new Set(JSON.parse(store.get("mosaic-interest") || "[]"));
  function marketBtn(f, small){
    if (!f || !f.id || !CONF.nft) return null;
    if (f.cl && B.interest){   // NFT pas encore réclamé : on prévient l'auteur
      const on = wished.has(f.id), n = f.i || 0;
      const b = el("button",{className:"chip mkt wish" + (on ? " on" : ""), title:t("Son NFT n'est pas encore réclamé : on prévient son auteur que tu aimerais l'acheter.")});
      b.textContent = on ? t("✓ auteur prévenu") + (n ? ` · ${nf(n)}` : "") : (small ? t("ça m'intéresse") : t("☆ j'aimerais l'acheter")) + (n ? ` · ${nf(n)}` : "");
      b.onclick = async () => {
        if (wished.has(f.id)){ toast(t("C'est noté : son auteur a été prévenu. Dès qu'il aura récupéré son NFT et l'aura mis en vente, tu pourras l'acheter ici.")); return; }
        b.disabled = true;
        try { const r = await B.interest(f.id); f.i = r.count; wished.add(f.id); store.set("mosaic-interest", JSON.stringify([...wished].slice(-500)));
          toast(t("C'est noté : on a prévenu son auteur. Dès qu'il aura récupéré son NFT et l'aura mis en vente, tu pourras l'acheter ici."), 6000);
          if (gOpen) paintGallery(); if ($("ficheModal").classList.contains("open")) renderFiche(); }
        catch(e){ toast(e.message); }
        b.disabled = false;
      };
      return b;
    }
    if (f.m && CONF.market === "tensor"){
      const a = el("a",{className:"chip mkt", href:"https://www.tensor.trade/item/" + f.m, target:"_blank", rel:"noopener", textContent: small ? t("acheter ↗") : t("acheter ou faire une offre ↗"), title:t("Sur Tensor : acheter ce pas s'il est en vente, ou faire une offre à son propriétaire")});
      a.onclick = () => track("select_item", { item_id: "pas-" + f.id, item_list_name: "tensor" });
      return a;
    }
    return null;
  }

  /* ---------- VOTES + SIGNALEMENTS ---------- */
  async function vote(f){
    const was = myVotes.has(f.id);
    if (was) myVotes.delete(f.id); else myVotes.add(f.id);
    f.v = Math.max(0, (f.v||0) + (was ? -1 : 1));
    drawLoop();
    try { const r = await B.vote(f.id); f.v = r.count; if (r.on) myVotes.add(f.id); else myVotes.delete(f.id); }
    catch(e){ toast(e.message); if (was) myVotes.add(f.id); else myVotes.delete(f.id); f.v = Math.max(0, (f.v||0) + (was ? 1 : -1)); }
    drawLoop(); if ($("ficheModal").classList.contains("open")) renderFiche(); if (gOpen) paintGallery();
    clearTimeout(vote.t); vote.t = setTimeout(loadTop, 1500);
  }
  $("heart").onclick = () => { setPlaying(false); const f = frameAt(idx+1); if (f) vote(f); };
  const flagged = new Set(JSON.parse(store.get("mosaic-flags") || "[]"));
  async function report(f){
    if (flagged.has(f.id)){ toast(t("Tu as déjà signalé ce pas, merci.")); return; }
    try {
      const r = await B.report(f.id);
      flagged.add(f.id); store.set("mosaic-flags", JSON.stringify([...flagged]));
      toast(r.hidden ? t("Merci. Ce pas est masqué en attendant la modération.") : t("Merci, ce pas est signalé à la modération."));
    } catch(e){ toast(e.message); }
  }
  let flagArmed = false;
  $("flagBtn").onclick = () => {
    setPlaying(false);
    const f = frameAt(idx+1); if (!f) return;
    if (!flagArmed){ flagArmed = true; toast(t("Signaler ce pas comme choquant ? Clique encore sur ⚑ pour confirmer.")); setTimeout(()=>flagArmed=false, 3000); return; }
    flagArmed = false; report(f);
  };
  // petite vignette d'un pas, dessinée dès que sa tranche est chargée
  function slotThumb(slot){
    const c = canvasOf(robotImgs[poseOf(slot)]);
    const paint = () => c.getContext("2d").putImageData(slotImage(slot), 0, 0);
    if (frameAt(slot) !== undefined) paint(); else ensureRange(slot, slot).then(paint);
    return c;
  }

  /* ---------- COUPS DE CŒUR (calculés par le serveur) ---------- */
  let topList = [];
  async function loadTop(){ try { topList = await B.top(); renderTop(); } catch(e){} }
  function renderTop(){
    const box = $("top"); box.innerHTML = "";
    if (!topList.length){ box.append(el("p",{className:"note",textContent:t("Pas encore de coup de cœur. Mets la marche en pause et clique sur ♡ sous l'animation.")})); return; }
    topList.forEach((x,r) => {
      const info = el("div",{}, el("span",{className:"rk",textContent:`#${r+1} `}), t("pas {s} · ♥ {v}", { s: x.slot, v: x.v }), el("br"), el("b",{textContent:x.name||anon()}));
      const b = el("button",{className:"card-f"}, slotThumb(x.slot), info);
      b.onclick = () => openFiche(x.slot);
      box.appendChild(b);
    });
  }

  /* ---------- CRÉDITS (par pages, avec recherche) ---------- */
  const credits = { items: [], next: null, q: "", busy: false };
  async function loadCredits(reset){
    if (credits.busy) return; credits.busy = true;
    try {
      const r = await B.credits({ after: reset ? 0 : (credits.next || 0), q: credits.q });
      credits.items = reset ? r.items : credits.items.concat(r.items); credits.next = r.next;
      renderCredits();
    } catch(e){ toast(e.message); }
    finally { credits.busy = false; }
  }
  function renderCredits(){
    const box = $("creditList"); box.innerHTML = "";
    const list = credits.items;
    $("credMore").classList.toggle("hidden", !credits.next);
    $("credClear").classList.toggle("hidden", !credits.q);
    if (!list.length){ box.append(el("li",{textContent: credits.q ? t("Aucun résultat.") : t("Personne pour l'instant.")})); return; }
    let i = 0;
    while (i < list.length){
      const f = list[i]; let j = i;
      while (j+1 < list.length && list[j+1].sub===f.sub && list[j+1].slot===list[j].slot+1) j++;
      const num = el("a",{href: B.routeFor ? B.routeFor(f.slot) : "#pas-"+f.slot, textContent: i===j ? t("n°{a}", { a: f.slot }) : t("n°{a}–{z}", { a: f.slot, z: list[j].slot })});
      num.onclick = (s => e => { e.preventDefault(); openFiche(s); })(f.slot);
      box.appendChild(el("li",{}, num, " · ", el("b",{textContent:f.name||anon()}), (f.c ? " " + flag(f.c) : "") + ` · ${fmtDate(f.t)}`));
      i = j+1;
    }
  }
  $("credMore").onclick = () => loadCredits(false);
  $("credFind").onsubmit = e => { e.preventDefault(); credits.q = $("credQ").value.trim().slice(0, 24); credits.next = null; loadCredits(true); };
  $("credClear").onclick = () => { credits.q = ""; $("credQ").value = ""; credits.next = null; loadCredits(true); };

  /* ---------- ADMIN (prototype : la propriétaire, directement dans la page) ---------- */
  async function renderAdmin(){
    const A = B.admin;
    $("admin").classList.toggle("hidden", !(A && A.isOwner));
    if (!(A && A.isOwner)) return;
    let all = [];
    try { all = await A.list(); } catch(e){ return; }
    const box = $("adminList"); box.innerHTML = "";
    if (!all.length){ box.append(el("p",{className:"note",textContent:"Aucun pas pour l'instant."})); return; }
    for (const f of all){
      const info = el("div",{className:"note"}, el("b",{textContent:`Pas n°${f.slot}`,style:"color:var(--paper);font-weight:500"}));
      if (f.hidden) info.append(el("span",{className:"tagr",textContent:"masqué"}));
      else if (f.reports) info.append(el("span",{className:"tagr",textContent:`⚑ ${f.reports}`}));
      info.append(el("br"), `${f.name||"anonyme"} · ${fmtDate(f.t)} · ♥ ${f.v||0}`);
      const acts = el("div",{style:"display:flex;flex-direction:column;gap:6px"});
      if (f.reports || f.hidden){ const ok = el("button",{className:"ghostbtn",textContent:"Garder"}); ok.onclick = async () => { ok.disabled = true; try { await A.restore(f.id); toast("Pas rétabli, signalements effacés."); } catch(e){ toast(e.message); ok.disabled=false; } }; acts.append(ok); }
      const del = el("button",{className:"del",textContent:"Retirer"}); let armed = false;
      del.onclick = async () => {
        if (!armed){ armed=true; del.classList.add("armed"); del.textContent="Confirmer"; setTimeout(()=>{armed=false;del.classList.remove("armed");del.textContent="Retirer";},3000); return; }
        del.disabled = true; try { await A.remove(f.id); toast(`Pas n°${f.slot} retiré : le robot reprend sa case.`); } catch(e){ toast(e.message); del.disabled=false; }
      };
      acts.append(del);
      box.appendChild(el("div",{className:"admin-row"}, canvasOf(pxImage(dec(f.rle) || new Uint8Array(N))), info, acts));
    }
  }

  /* ---------- FICHE D'UN PAS ---------- */
  let ficheSlot = 0, ficheTimer = null;
  function renderFiche(){
    const slot = ficheSlot, f = frameAt(slot);
    want(chunkOf(slot));
    if (!ficheTimer) $("fCanvas").getContext("2d").putImageData(slotImage(slot),0,0);
    const meta = $("fMeta"); meta.textContent = "";
    if (f === undefined) meta.append(t("Chargement…"));
    else if (f){
      meta.append(t("dessiné par "), el("b",{textContent:f.name||anon()}), fromC(f.c), t(" · {d} · pose {p}/8 · ♥ {v}", { d: fmtDate(f.t), p: poseOf(slot)+1, v: f.v||0 }), el("br"),
        CONF.nft ? (f.cl ? t("Son NFT n'a pas encore été réclamé par son auteur.") : t("Ce pas est un NFT qui appartient à son auteur.")) : "");
    } else meta.append(t("Cette case attend encore son dessin (pose {p}/8) : c'est le robot qui marche à sa place.", { p: poseOf(slot)+1 }));
    $("fFlag").classList.toggle("hidden", !f);
    $("fTime").classList.toggle("hidden", !(f && f.h && B.hist));
    { const box = $("fMarket"); box.innerHTML = ""; const m = marketBtn(f, false); if (m){ m.classList.remove("chip"); m.classList.add("ghostbtn"); box.append(m); } }
    checkFix(f);
  }
  /* ---------- bêta : l'auteur corrige son pas pendant 7 jours ---------- */
  const fixTokens = {};   // lien de correction ouvert depuis l'admin : ?corriger=<pas>.<jeton>
  { const q = new URLSearchParams(location.search).get("corriger"); const m = q && q.match(/^([a-f0-9]{12})\.([a-f0-9]{24})$/); if (m) fixTokens[m[1]] = m[2]; }
  const fixCache = new Map();
  // lien de correction envoyé par l'éditeur : on ouvre directement l'éditeur sur ce pas
  setTimeout(async () => {
    const fid = Object.keys(fixTokens)[0]; if (!fid || !B.fixInfo) return;
    try { const info = await B.fixInfo(fid, fixTokens[fid]); fixCache.set(fid, info);
      if (info.ok) startFix({ id: fid }, info); else toast(info.reason || t("Ce lien de correction n'est plus valable."), 8000);
    } catch(e){}
  }, 900);
  async function checkFix(f){
    $("fFix").classList.add("hidden");
    if (!f || !f.id || !B.fixInfo) return;
    let info = fixCache.get(f.id);
    if (!info){ try { info = await B.fixInfo(f.id, fixTokens[f.id]); } catch(e){ return; } fixCache.set(f.id, info); }
    if (ficheSlot !== info.slot && info.ok) return;
    if (info.ok){ $("fFix").textContent = t("✎ corriger mon pas"); $("fFix").classList.remove("hidden"); $("fFix").onclick = () => startFix(f, info); }
    else if (info.mine && info.ask){   // l'auteur demande une modification à l'éditeur, qui lui envoie un lien de correction
      const subj = t("Modification du pas n°{s}", { s: info.slot || ficheSlot }), body = t("Bonjour,\n\nJe voudrais modifier mon pas n°{s}.\nCe que je voudrais changer : \n\nMerci !", { s: info.slot || ficheSlot });
      $("fFix").textContent = t("✎ demander une modification"); $("fFix").classList.remove("hidden");
      $("fFix").onclick = () => { location.href = "mailto:" + info.ask + "?subject=" + encodeURIComponent(subj) + "&body=" + encodeURIComponent(body); };
    }
  }
  function startFix(f, info){
    const d = dec(info.px); if (!d) return;
    if (!fixMode){ hFlush(); } hReset();
    fixMode = { id: f.id, slot: info.slot, token: fixTokens[f.id] || "", hist: "", base: d.slice(),
      stash: { px, batch, editIdx, tailPx, undo: undoS.splice(0), redo: redoS.splice(0) } };
    batch = []; editIdx = null; tailPx = null; px = d;
    document.body.classList.add("fixing");
    const until = new Date(info.until).toLocaleDateString(I18N.lang === "en" ? "en-GB" : "fr-FR");
    $("fixText").textContent = info.hidden
      ? t("Ton pas n°{s} a été mis de côté car il ne respecte pas les règles du site. Corrige-le d'ici le {d} : il sera vérifié avant de revenir dans la marche.", { s: nf(info.slot), d: until })
      : t("Tu corriges ton pas n°{s}. Modifie-le, puis enregistre : la marche et ton NFT seront mis à jour. Possible jusqu'au {d}.", { s: nf(info.slot), d: until });
    $("fixBar").classList.remove("hidden");
    closeFiche(); refreshEditor(); renderBatch();
    $("dessiner").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function endFix(){
    if (!fixMode) return;
    const st = fixMode.stash; hReset(); fixMode = null;
    px = st.px; batch = st.batch; editIdx = st.editIdx; tailPx = st.tailPx;
    undoS.splice(0, undoS.length, ...st.undo); redoS.splice(0, redoS.length, ...st.redo);
    document.body.classList.remove("fixing"); $("fixBar").classList.add("hidden");
    refreshEditor(); renderBatch();
  }
  $("fixCancel").onclick = endFix;

  /* ---------- explication du robot : les 8 poses en boucle ---------- */
  let howTimer = null;
  function openHow(){
    const c = $("hCanvas").getContext("2d");
    let k = 0;
    const draw = () => {
      const d = c.createImageData(W, H), g = GUIDE[k], col = [0,152,220];
      for (let i = 0; i < N; i++){ const a = g[i] === 1 ? 1 : g[i] ? .35 : 0;
        for (let j = 0; j < 3; j++) d.data[i*4+j] = Math.round(255*(1-a) + col[j]*a); d.data[i*4+3] = 255; }
      c.putImageData(d, 0, 0);
      $("hPose").textContent = t("pose {p}/8", { p: k + 1 });
      k = (k + 1) % 8;
    };
    draw(); clearInterval(howTimer); howTimer = setInterval(draw, 1000/FPS * 2);
    $("hYou").textContent = t("Dans l'éditeur, le robot prend la pose de ta case : il suffit de suivre ses bras et ses jambes.");
    $("howModal").classList.add("open");
  }
  function closeHow(){ store.set("mosaic-howto", "1"); clearInterval(howTimer); howTimer = null; $("howModal").classList.remove("open"); }
  $("hGo").onclick = closeHow;
  $("howBtn").onclick = openHow;
  $("howModal").addEventListener("click", e => { if (e.target.id === "howModal") closeHow(); });
  $("fixSave").onclick = async () => {
    if (!fixMode) return;
    const { id, slot, token } = fixMode, b = $("fixSave");
    b.disabled = true;
    try {
      hFlush();
      const r = await B.fixSave(id, enc(px), token, fixMode.hist);
      fixCache.delete(id); imgLRU.clear(); justPaid.delete(slot);
      endFix();
      try { if (new URLSearchParams(location.search).has("corriger")) history.replaceState(null, "", location.pathname); } catch(e){}
      if (r && r.review){ toast(t("Merci ! Ta correction est enregistrée : elle sera vérifiée avant que ton pas revienne dans la marche."), 9000); return; }
      toast(t("Ton pas n°{s} est corrigé. L'image de ton NFT sera mise à jour d'ici quelques minutes.", { s: nf(slot) }), 8000);
      if (B.refresh) B.refresh();
      setTimeout(() => openFiche(slot), 1200);
    } catch(e){ toast(e.message || t("La correction n'a pas pu être enregistrée.")); }
    b.disabled = false;
  };
  function openFiche(slot){
    ficheSlot = slot; setPlaying(false); clearInterval(ficheTimer); ficheTimer = null;
    $("fTitle").textContent = t("Pas n°{s}", { s: slot });
    renderFiche();
    $("fVideo").disabled = false;
    $("fNote").classList.add("hidden"); $("vidProg").classList.add("hidden");
    $("fLoop").textContent = t("▶ voir le mouvement"); $("fFlag").textContent = t("⚑ signaler"); $("fVideo").textContent = t("⤴ partager (image ou vidéo)"); $("fTime").textContent = t("⤓ timelapse du dessin (10 s)");
    $("ficheModal").classList.add("open");
    try { if (location.hash !== "#pas-"+slot) history.replaceState(null, "", B.routeFor ? B.routeFor(slot) : "#pas-"+slot); } catch(e){}
  }
  function closeFiche(){
    $("ficheModal").classList.remove("open"); clearInterval(ficheTimer); ficheTimer = null;
    try { history.replaceState(null, "", gOpen ? gRoute() : B.routeFor ? B.routeFor(0) : location.pathname + location.search); } catch(e){}
  }
  $("fClose").onclick = closeFiche;
  $("ficheModal").addEventListener("click", e => { if (e.target.id==="ficheModal") closeFiche(); });
  $("fGo").onclick = () => { idx = ficheSlot - 1; drawLoop(); closeFiche(); if (gOpen) closeGallery(); window.scrollTo({top:0,behavior:"smooth"}); };
  $("fLoop").onclick = async () => {
    const c = $("fCanvas").getContext("2d");
    if (ficheTimer){ clearInterval(ficheTimer); ficheTimer = null; c.putImageData(slotImage(ficheSlot),0,0); $("fLoop").textContent = t("▶ voir le mouvement"); return; }
    const a = Math.max(1, ficheSlot-4), z = Math.min(Math.max(maxSlot, ficheSlot), ficheSlot+3);
    $("fLoop").disabled = true; await ensureRange(a, z); $("fLoop").disabled = false;
    if (ficheTimer) return;
    const seq = []; for (let s = a; s <= z; s++) seq.push(slotImage(s));
    let k = 0; ficheTimer = setInterval(() => { k=(k+1)%seq.length; c.putImageData(seq[k],0,0); }, 1000/FPS);
    $("fLoop").textContent = t("■ arrêter");
  };
  $("fCopy").onclick = async () => {
    const url = B.permalink(ficheSlot);
    try { await navigator.clipboard.writeText(url); toast(t("Lien copié : {u}", { u: url })); }
    catch(e){ $("fNote").textContent = url; $("fNote").classList.remove("hidden"); }
  };
  let ficheFlagArmed = false;
  $("fFlag").onclick = () => {
    const f = frameAt(ficheSlot); if (!f) return;
    if (!ficheFlagArmed){ ficheFlagArmed = true; $("fFlag").textContent = t("⚑ confirmer le signalement"); setTimeout(()=>{ ficheFlagArmed=false; $("fFlag").textContent=t("⚑ signaler"); }, 3000); return; }
    ficheFlagArmed = false; $("fFlag").textContent = t("⚑ signaler"); report(f);
  };
  function handleRoute(){
    const lg = location.hash.match(/^#(mentions-legales|cgv|confidentialite)$/) || location.pathname.match(/\/(mentions-legales|cgv|confidentialite)\/?$/);
    if (lg){ openLegal({ "mentions-legales": "mentions", cgv: "cgv", confidentialite: "privacy" }[lg[1]]); return; }
    const g = location.hash.match(/^#galerie(?:-(\d+))?$/) || location.pathname.match(/\/galerie(?:\/(\d+))?\/?$/);
    if (g){ if (!gOpen) openGallery(g[1] ? +g[1] - 1 : null); return; }
    const m = (location.hash.match(/^#pas-(\d+)$/) || location.pathname.match(/\/pas\/(\d+)\/?$/));
    if (!m) return;
    const s = +m[1];
    if (s >= 1 && (s <= maxSlot) && !$("ficheModal").classList.contains("open")) openFiche(s);
  }
  window.addEventListener("hashchange", handleRoute);

  /* ---------- VIDÉO VERTICALE 1080 × 1920 (stories Instagram) ---------- */
  // enregistre une suite d'images en vidéo verticale 1080 × 1920, avec un bandeau « mosaic.army » + une ligne de légende
  async function recordVideo(seq, caption, onProgress, loopsWanted, fpsWanted){
    const fps = fpsWanted || FPS;
    const loops = loopsWanted || Math.max(2, Math.ceil(40 / seq.length));
    const W2 = 1080, H2 = 1920, cv = el("canvas",{width:W2,height:H2}), c = cv.getContext("2d");
    const small = el("canvas",{width:W,height:H}), sc = small.getContext("2d");
    try { await document.fonts.load("40px Silkscreen"); } catch(e){}
    const draw = img => {
      sc.putImageData(img,0,0); c.imageSmoothingEnabled = false;
      c.drawImage(small, 0, 0, W2, H2);
      exportBand(c, W2, H2, caption);
    };
    draw(seq[0]);
    const types = ["video/mp4;codecs=avc1.42E01E","video/mp4","video/webm;codecs=vp9","video/webm"];
    const type = types.find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
    // une image envoyée à la vidéo à chaque dessin (requestFrame), à intervalles exacts : pas d'image sautée ni doublée, la boucle reste parfaite
    let stream = cv.captureStream(0), track = stream.getVideoTracks()[0];
    if (!track || typeof track.requestFrame !== "function"){ stream = cv.captureStream(fps); track = null; }
    const rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 6e6 } : undefined);
    const chunks = []; rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise(r => rec.onstop = r);
    rec.start();
    const total = seq.length * loops, t0 = performance.now();
    for (let i = 0; i < total; i++){
      draw(seq[i % seq.length]); if (track) track.requestFrame();
      onProgress((i + 1) / total);
      await new Promise(r => setTimeout(r, Math.max(0, t0 + (i + 1) * 1000 / fps - performance.now())));
    }
    rec.stop(); await done;
    const mime = rec.mimeType || type || "video/webm", ext = mime.includes("mp4") ? "mp4" : "webm";
    return { blob: new Blob(chunks, { type: mime.split(";")[0] }), ext };
  }
  const noVideo = () => typeof MediaRecorder === "undefined" && (toast(t("Ton navigateur ne sait pas créer de vidéo. Essaie avec Chrome, Safari ou Firefox récents.")), true);
  const webmNote = t2 => t2 === "webm" ? t("Vidéo au format WebM : pour Instagram, ouvre-la depuis ton téléphone ou convertis-la en MP4.") : "";

  /* ---------- PARTAGER : une image ou une vidéo, de ta série ou de n'importe quel moment de la marche ---------- */
  const W2 = 1080, H2 = 1920;
  // bandeau mosaic.army des exports : il commence sur la ligne de sol du robot (ligne 88) : les personnages marchent dessus
  function exportBand(c, W2, H2, caption){
    const top = Math.round(88 * H2 / H), h = H2 - top;
    c.fillStyle = "rgba(20,17,26,.92)"; c.fillRect(0, top, W2, h);
    c.textBaseline = "middle"; c.fillStyle = "#f4efe6"; c.font = "48px Silkscreen, monospace";
    if (caption){ c.fillText("mosaic.army", 60, top + h * 0.36); c.fillStyle = "#ffc825"; c.font = "30px Silkscreen, monospace"; c.fillText(caption.slice(0, 44), 60, top + h * 0.74); }
    else c.fillText("mosaic.army", 60, top + h / 2);
  }
  function bigFrame(img, caption){   // une image 1080 × 1920 avec le bandeau mosaic.army
    const cv = el("canvas",{width:W2,height:H2}), c = cv.getContext("2d"), small = el("canvas",{width:W,height:H});
    small.getContext("2d").putImageData(img,0,0); c.imageSmoothingEnabled = false; c.drawImage(small, 0, 0, W2, H2);
    exportBand(c, W2, H2, caption);
    return cv;
  }
  const siteUrl = () => B.siteUrl ? B.siteUrl() : location.origin;
  let sh = null;   // { kind: "walk" | "mine", slot, choice, blob, name }
  function shChoices(){
    if (sh.kind === "time") return [["vid", t("vidéo 10 s")]];
    return sh.kind === "walk"
      ? [["img", t("image")], ["10", t("vidéo 10 s")], ["20", t("vidéo 20 s")], ["30", t("vidéo 30 s")]]
      : myFrames().length > 1 ? [["img", t("image")], ["vid", t("vidéo")]] : [["img", t("image")]];
  }
  function openShare(kind, slot, choice, back){
    setPlaying(false); closeFullPv();
    if (kind === "mine" && !myFrames().length){ toast(t("Dessine d'abord ton pas.")); return; }
    sh = { kind, slot, back, choice: choice || (kind === "walk" ? "10" : kind === "time" ? "vid" : (myFrames().length > 1 ? "vid" : "img")), blob: null };
    $("shClose").textContent = back ? t("← revenir à la fiche") : t("Fermer");
    $("shTitle").textContent = kind === "time" ? t("Timelapse du pas n°{s}", { s: nf(slot) }) : kind === "walk" ? t("Partager ce moment de la marche") : (myFrames().length > 1 ? t("Partager ma série") : t("Partager mon dessin"));
    $("shSub").textContent = kind === "time" ? t("La création de ce dessin, pixel après pixel, en 10 secondes.") : kind === "walk" ? t("À partir du pas n°{s}. Une image de ce pas, ou une vidéo de la marche telle qu'elle défile.", { s: nf(slot) })
                                           : t("Ton dessin, même sans l'avoir publié : la marche est aussi un bac à sable.");
    renderShare(); $("shareModal").classList.add("open");
  }
  function renderShare(){
    const box = $("shChoices"); box.innerHTML = "";
    const choices = shChoices(); box.classList.toggle("hidden", choices.length < 2);
    for (const [k, label] of choices){
      const b = el("button",{textContent:label, className: k === sh.choice ? "on" : ""});
      b.onclick = () => { if (sh.busy) return; sh.choice = k; sh.blob = null; renderShare(); };
      box.append(b);
    }
    const img = sh.kind !== "mine" ? slotImage(sh.slot) : pxImage(!isEmpty(px) ? px : myFrames().slice(-1)[0]);
    $("shCanvas").getContext("2d").putImageData(img, 0, 0);
    const secs = sh.choice === "img" ? 0 : sh.kind === "time" ? 10 : sh.kind === "walk" ? +sh.choice : Math.max(2, Math.ceil(myFrames().length / FPS * 3));
    if (!sh.busy) $("shMake").textContent = sh.choice === "img" ? t("⤓ Enregistrer l'image") : t("⤓ Enregistrer la vidéo");
    // sur téléphone, la feuille de partage demande un nouveau geste une fois le fichier prêt
    $("shMake").classList.toggle("hidden", !!sh.blob); $("shGo").classList.toggle("hidden", !sh.blob);
    $("shGo").textContent = sh.choice === "img" ? t("⤓ Enregistrer l'image") : t("⤓ Enregistrer la vidéo");
    $("shHint").textContent = sh.blob ? t("Dans la liste qui s'ouvre, choisis « Enregistrer » pour la garder dans tes photos, ou directement Instagram, TikTok…")
      : sh.choice === "img" ? t("Une image verticale 1080 × 1920, au format story.")
      : t("Une vidéo verticale 1080 × 1920, au format story. Sa préparation prend environ {s} secondes.", { s: secs });
  }
  // feuille de partage : seulement sur téléphone / tablette ; sur ordinateur, on télécharge directement
  const canShareFiles = () => { try { return !!(window.matchMedia && matchMedia("(hover: none) and (pointer: coarse)").matches && navigator.canShare && navigator.canShare({ files: [new File([""], "a.mp4", { type: "video/mp4" })] })); } catch(e){ return false; } };
  async function makeShare(){
    const S = sh; if (!S) return;
    const btn = $("shMake"), prog = $("shProg");
    if (S.busy) return; S.busy = true;
    btn.disabled = true; prog.classList.remove("hidden"); prog.firstChild.style.width = "0";
    if (S.choice !== "img") btn.textContent = t("Préparation de la vidéo…");
    try {
      try { await document.fonts.load("40px Silkscreen"); } catch(e){}
      if (S.kind === "time"){
        const f = frameAt(S.slot); if (!f || !f.id) throw new Error(t("pas introuvable"));
        btn.textContent = t("Chargement du dessin…");
        const r = await B.hist(f.id), fin = dec(r.px); if (!fin) throw new Error(t("pas introuvable"));
        // 10 s à 24 images/s : 7,5 s de construction, puis le dessin fini pendant 2,5 s
        const st = [new Uint8Array(N), ...hStates(r.hist, null)], BUILD = 180, HOLD = 60, seq = [];
        for (let k = 0; k < BUILD; k++) seq.push(st[Math.min(st.length - 1, Math.floor(k * st.length / BUILD))]);
        for (let k = 0; k < HOLD; k++) seq.push(fin);
        btn.textContent = t("Création de la vidéo…");
        const imgs = seq.map((p, k) => k && p === seq[k - 1] ? null : pxImage(p));
        for (let k = 1; k < imgs.length; k++) if (!imgs[k]) imgs[k] = imgs[k - 1];
        const { blob, ext } = await recordVideo(imgs, t("pas n°{s} · par {name}", { s: S.slot, name: f.name || anon() }), r => prog.firstChild.style.width = Math.round(100 * r) + "%", 1, 24);
        S.blob = blob; S.name = `mosaic.army-pas-${S.slot}-timelapse.${ext}`;
      } else if (S.kind === "walk"){
        const s0 = S.slot;
        if (S.choice === "img"){
          await ensureRange(s0, s0);
          const f = frameAt(s0), cap = f ? t("pas n°{s} · par {name}", { s: s0, name: f.name || anon() }) : t("pas n°{s}", { s: s0 });
          S.blob = await new Promise(r => bigFrame(slotImage(s0), cap).toBlob(r, "image/png")); S.name = `mosaic.army-pas-${s0}.png`;
        } else {
          const count = (+S.choice) * FPS, slots = [];
          // la marche boucle comme sur le site : jusqu'au bout du dernier cycle de 8 (le robot marche dans les cases vides), puis le pas n°1
          const L = loopLen();
          for (let k = 0; k < count; k++) slots.push(((s0 - 1 + k) % L) + 1);
          btn.textContent = t("Chargement des pas…");
          await ensureRange(s0, Math.min(maxSlot, s0 + count - 1));
          const wrapN = count - (L - s0 + 1); if (wrapN > 0) await ensureRange(1, Math.min(maxSlot, wrapN));
          btn.textContent = t("Création de la vidéo…");
          const last = slots[slots.length - 1];
          const { blob, ext } = await recordVideo(slots.map(slotImage), t("pas {a} à {b}", { a: nf(s0), b: nf(last) }), r => prog.firstChild.style.width = Math.round(100 * r) + "%", 1);
          S.blob = blob; S.name = `mosaic.army-${s0}-${last}.${ext}`;
        }
      } else {
        const frames = myFrames();
        if (S.choice === "img"){
          S.blob = await new Promise(r => bigFrame(pxImage(!isEmpty(px) ? px : frames.slice(-1)[0]), "").toBlob(r, "image/png"));
          S.name = "mosaic.army-mon-pas.png";
        } else {
          btn.textContent = t("Création de la vidéo…");
          const { blob, ext } = await recordVideo(frames.map(pxImage), "", r => prog.firstChild.style.width = Math.round(100 * r) + "%");
          S.blob = blob; S.name = `mosaic.army-ma-serie.${ext}`;
        }
      }
    } catch(e){ toast(t("La vidéo n'a pas pu être créée : {e}", { e: e.message || e })); }
    finally { S.busy = false; btn.disabled = false; prog.classList.add("hidden"); }
    if (sh !== S || !$("shareModal").classList.contains("open")) return;
    // ordinateur : le fichier part tout de suite dans les téléchargements ; téléphone : un bouton ouvre la feuille de partage
    if (S.blob && !canShareFiles()){ await sendShare(); toast(t("C'est enregistré dans tes téléchargements."), 4000); S.blob = null; }
    renderShare();
  }
  async function sendShare(){
    if (!sh || !sh.blob) return;
    track("share", { method: "enregistrement", content_type: sh.choice === "img" ? "image" : "video", item_id: sh.kind === "time" ? "timelapse-" + sh.slot : sh.kind === "walk" ? "pas-" + sh.slot : "mon-dessin" });
    const text = t("mosaic.army — une marche infinie dessinée pas à pas par des inconnus. Ajoute le tien : {u}", { u: siteUrl() });
    try { await B.saveFile(sh.blob, sh.name, "mosaic.army", text); }
    catch(e){ if (e && e.name !== "AbortError") toast(e.message || String(e)); }
    if (/webm$/.test(sh.name)) toast(webmNote("webm"), 6000);
  }
  function closeShare(){
    const back = sh && sh.back; $("shareModal").classList.remove("open"); sh = null;
    // ouverte depuis une fiche : on y revient (avec son message)
    if (back){ openFiche(back.slot); if (back.note){ $("fNote").textContent = back.note; $("fNote").classList.remove("hidden"); } }
  }
  $("shMake").onclick = makeShare; $("shGo").onclick = sendShare; $("shClose").onclick = closeShare;
  $("shareModal").addEventListener("click", e => { if (e.target.id === "shareModal") closeShare(); });

  $("shareBtn").onclick = () => { if (maxSlot) openShare("walk", idx + 1); };
  $("fTime").onclick = () => { const s = ficheSlot, note = $("fNote").classList.contains("hidden") ? "" : $("fNote").textContent; closeFiche(); openShare("time", s, "vid", { slot: s, note }); };
  $("fVideo").onclick = () => { const s = ficheSlot, note = $("fNote").classList.contains("hidden") ? "" : $("fNote").textContent; closeFiche(); openShare("walk", s, undefined, { slot: s, note }); };
  $("pvVideoBtn").onclick = () => openShare("mine");
  $("shareMine").onclick = () => openShare("mine");
  $("fullVideo").onclick = () => openShare("mine");

  /* ---------- PAYS : qui fait marcher la marche ---------- */
  let countries = { countries: 0, top: [] };
  async function loadCountries(){ try { countries = await B.countries(); renderCountries(); } catch(e){} }
  function renderCountries(){
    const box = $("cList"); box.innerHTML = "";
    const list = countries.top || [], max = list.length ? list[0].n : 1;
    $("cSum").textContent = list.length ? t(plural(countries.countries) ? "Des pas dessinés depuis {n} pays. Le classement des plus productifs :" : "Des pas dessinés depuis {n} pays pour l'instant.", { n: nf(countries.countries) })
                                        : t("Chaque pas garde la trace du pays d'où il a été dessiné. Le classement apparaîtra avec les premiers pas.");
    list.forEach((x, i) => {
      const bar = el("span",{className:"bar"}, el("i",{style:`width:${Math.max(2, Math.round(100 * x.n / max))}%`}));
      box.appendChild(el("li",{}, el("span",{className:"rk",textContent:`#${i+1}`}), el("span",{className:"fl",textContent:flag(x.c)}),
        el("b",{textContent:cname(x.c)}), bar, el("span",{className:"n",textContent: t(plural(x.n) ? "{n} pas" : "{n} pas", { n: nf(x.n) })})));
    });
  }
  setInterval(() => { if (!document.hidden) loadCountries(); }, 300000);

  /* ---------- GALERIE : tous les pas comme une collection, par paquets de 8 (un cycle de marche complet), en défilement continu ---------- */
  const GP = 8, G_BATCH = 3;
  let gOpen = false, gMode = "order", gPage = 0, gTop = { page: 0, items: [], more: false }, gTimer = null, gSeq = 0;
  let gFrom = 0, gTo = 0, gBusy = false, gTick = 0, gPosT = null;
  const gVisible = new Set();   // paquets à l'écran : seuls eux s'animent
  const gPages = () => Math.max(1, Math.ceil(maxSlot / GP));
  const gRoute = () => B.galleryRoute ? B.galleryRoute(gMode === "order" ? gPage + 1 : 0) : "#galerie";
  const gScroller = () => $("gallery");
  const gList = () => $("gGrid");
  const packSlots = p => { const a = p * GP + 1, out = []; for (let s = a; s < a + GP && s <= Math.max(maxSlot, 1); s++) out.push(s); return out; };
  let gObs = null;
  function openGallery(page){
    gOpen = true; setPlaying(false);
    if (page === null || page === undefined) page = Math.floor(idx / GP);   // par défaut : là où en est la marche
    $("gallery").classList.remove("hidden"); document.body.classList.add("gLock");
    gStart(page); $("gBack").focus();
  }
  function closeGallery(){
    gOpen = false; clearInterval(gTimer); gTimer = null; gVisible.clear();
    $("gallery").classList.add("hidden"); document.body.classList.remove("gLock");
    try { history.replaceState(null, "", B.routeFor ? B.routeFor(0) : location.pathname); } catch(e){}
    setPlaying(true);
  }
  // (re)part d'un paquet : la liste se remplit ensuite vers le haut et vers le bas au fil du défilement
  function gStart(page){
    const my = ++gSeq;
    document.querySelectorAll("[data-gm]").forEach(b => b.classList.toggle("on", b.dataset.gm === gMode));
    $("gallery").classList.toggle("noplay", gMode !== "order");
    gList().innerHTML = ""; gVisible.clear();
    if (gObs) gObs.disconnect();
    gObs = new IntersectionObserver(es => { for (const e of es){ const p = +e.target.dataset.p; if (e.isIntersecting) gVisible.add(p); else gVisible.delete(p); } gUpdatePos(); }, { root: gScroller(), threshold: 0.25 });
    if (gMode === "order"){
      gPage = Math.max(0, Math.min(gPages() - 1, page || 0)); gFrom = gTo = gPage;
      if (!maxSlot){ gList().append(el("p",{className:"note",textContent:t("aucun pas pour l'instant")})); gUpdatePos(); return; }
      gAppend(my).then(() => { if (my === gSeq){ const sec = gList().querySelector(`[data-p="${gPage}"]`); if (sec) gScroller().scrollTop = sec.offsetTop - 8; gFill(); } });
    } else {
      gTop = { page: 0, items: [], more: true }; gFrom = 0; gTo = 0;
      gScroller().scrollTop = 0; gAppend(my);
    }
    clearInterval(gTimer); gTimer = setInterval(gAnimate, 1000 / FPS);
    gUpdatePos();
  }
  // une section = un paquet de 8 (ordre) ou 8 places du classement
  function gSection(p, slots, ranks){
    const order = gMode === "order";
    const sec = el("section",{className:"gPack"}); sec.dataset.p = p;
    const head = el("div",{className:"gPackHead"});
    if (order){
      const a = p * GP + 1, z = Math.min(Math.max(maxSlot, a), a + GP - 1);
      const cv = el("canvas",{width:W,height:H,className:"gPackAnim"}); cv.title = t("le cycle de 8 en mouvement");
      head.append(cv, el("div",{className:"gPackT px",textContent:t("pas {a} à {z}", { a: nf(a), z: nf(z) })}), el("div",{className:"note",textContent:t("paquet {p} / {n}", { p: nf(p + 1), n: nf(gPages()) })}));
    } else head.append(el("div",{className:"gPackT px",textContent:t("classement : n°{a} à {z}", { a: ranks[0], z: ranks[ranks.length - 1] })}));
    const grid = el("div",{className:"gGridRow"});
    sec.append(head, grid); sec._slots = slots; sec._ranks = ranks;
    gPaintSection(sec);
    return sec;
  }
  function gCard(slot, rank){
    const f = frameAt(slot);
    const cv = canvasOf(slotImage(slot));
    const img = el("button",{className:"gImg",title:t("Ouvrir la fiche de ce pas")}, cv); img.setAttribute("aria-label", t("Pas n°{s}", { s: slot }));
    img.onclick = () => openFiche(slot);
    // une information par ligne, toujours au même endroit : numéro, nom, pays (les textes trop longs sont coupés par « … »)
    const line = (txt, cls) => el("span",{className:"gL" + (cls ? " " + cls : ""), textContent:txt, title:txt});
    const info = el("div",{className:"gInfo"});
    const num = line((rank ? `#${rank} · ` : "") + t("pas n°{s}", { s: nf(slot) }));
    if (f === undefined) info.append(num, line(t("Chargement…")), line("\u00a0"));
    else if (f) info.append(num, line(f.name || anon(), "gName"), line(f.c ? `${flag(f.c)} ${cname(f.c)}` : "\u00a0"));
    else info.append(num, line(t("case libre"), "gName"), line(t("pose {p}/8", { p: poseOf(slot) + 1 })));
    const card = el("div",{className:"gCard" + (f ? "" : " robot")}, img, info);
    if (f){
      const mine = myVotes.has(f.id);
      const h = el("button",{className:"chip heart" + (mine ? " on" : ""), textContent:(mine ? "♥ " : "♡ ") + (f.v || 0), title:t("Coup de cœur pour ce pas")});
      h.setAttribute("aria-pressed", mine ? "true" : "false");
      h.onclick = () => vote(f);
      const m = marketBtn(f, true);
      card.append(m ? el("div",{className:"gActs"}, h, m) : h);
    }
    return card;
  }
  function gPaintSection(sec){
    const grid = sec.querySelector(".gGridRow"); grid.innerHTML = "";
    sec._slots.forEach((slot, i) => grid.append(gCard(slot, sec._ranks ? sec._ranks[i] : 0)));
  }
  // charge et ajoute la suite (en bas)
  async function gAppend(my){
    if (gBusy) return; gBusy = true;
    try {
      if (gMode === "order"){
        const end = Math.min(gPages(), gTo + G_BATCH); if (gTo >= end) return;
        const secs = []; for (let p = gTo; p < end; p++){ const sec = gSection(p, packSlots(p)); secs.push(sec); gList().append(sec); gObs.observe(sec); }
        gTo = end;
        await ensureRange(secs[0]._slots[0], secs[secs.length - 1]._slots.slice(-1)[0]);
        if (my !== gSeq) return; secs.forEach(gPaintSection);
      } else {
        if (!gTop.more) return;
        const r = await B.topPage(gTop.page * GP, GP); if (my !== gSeq) return;
        gTop.more = r.more;
        if (!r.top.length && !gTop.page){ gList().append(el("p",{className:"note",textContent:t("Pas encore de coup de cœur. Passe en « dans l'ordre » pour voter.")})); return; }
        const slots = r.top.map(x => x.slot), ranks = slots.map((_, i) => gTop.page * GP + i + 1);
        const sec = gSection(gTop.page, slots, ranks); gList().append(sec); gObs.observe(sec); gTop.page++;
        for (const s of slots) await ensureRange(s, s);
        if (my !== gSeq) return; gPaintSection(sec);
      }
    } catch(e){ toast(e.message || String(e)); }
    finally { gBusy = false; }
    if (my === gSeq) setTimeout(gFill, 50);
  }
  // charge les paquets d'avant (en haut), sans faire sauter l'écran
  async function gPrepend(my){
    if (gBusy || gMode !== "order" || gFrom <= 0) return; gBusy = true;
    try {
      const start = Math.max(0, gFrom - G_BATCH), sc = gScroller(), h0 = sc.scrollHeight, first = gList().firstChild, secs = [];
      for (let p = start; p < gFrom; p++){ const sec = gSection(p, packSlots(p)); secs.push(sec); gList().insertBefore(sec, first); gObs.observe(sec); }
      sc.scrollTop += sc.scrollHeight - h0;
      gFrom = start;
      await ensureRange(secs[0]._slots[0], secs[secs.length - 1]._slots.slice(-1)[0]);
      if (my !== gSeq) return;
      const h1 = sc.scrollHeight; secs.forEach(gPaintSection); sc.scrollTop += sc.scrollHeight - h1;
    } finally { gBusy = false; }
  }
  // tant que le bas (ou le haut) de la liste est en vue, on en charge davantage
  function gFill(){
    if (!gOpen || gBusy) return;
    const sc = gScroller(), my = gSeq;
    if (sc.scrollTop + sc.clientHeight > sc.scrollHeight - 900) { if (gMode === "order" ? gTo < gPages() : gTop.more) { gAppend(my); return; } }
    if (gMode === "order" && sc.scrollTop < 500 && gFrom > 0) gPrepend(my);
  }
  // le paquet en haut de l'écran : affiché dans la barre et dans l'adresse
  function gUpdatePos(){
    if (!gOpen) return;
    if (gMode === "order"){
      const sc = gScroller(), top = sc.scrollTop + 80;
      let cur = gFrom; for (const sec of gList().children) { if (sec.dataset && sec.dataset.p !== undefined && sec.offsetTop <= top) cur = +sec.dataset.p; }
      gPage = cur;
      const a = gPage * GP + 1, z = Math.min(maxSlot, a + GP - 1);
      $("gPos").textContent = maxSlot ? t("pas {a} à {z} · sur {n}", { a: nf(a), z: nf(Math.max(a, z)), n: nf(maxSlot) }) : t("aucun pas pour l'instant");
    } else $("gPos").textContent = t("les plus aimés, du premier au dernier");
    clearTimeout(gPosT); gPosT = setTimeout(() => { try { if (gOpen) history.replaceState(null, "", gRoute()); } catch(e){} }, 400);
  }
  // chaque paquet visible joue son cycle de 8 ; la carte en cours est soulignée
  function gAnimate(){
    if (!gOpen || gMode !== "order" || document.hidden) return;
    gTick++;
    for (const p of gVisible){
      const sec = gList().querySelector(`[data-p="${p}"]`); if (!sec) continue;
      const k = gTick % sec._slots.length, cv = sec.querySelector(".gPackAnim");
      if (cv) cv.getContext("2d").putImageData(slotImage(sec._slots[k]), 0, 0);
      [...sec.querySelector(".gGridRow").children].forEach((c, j) => c.classList.toggle("playing", j === k));
    }
  }
  // données mises à jour (votes, pas chargés) : on repeint ce qui est affiché
  function paintGallery(){
    if (!gOpen) return;
    for (const sec of gList().children) if (sec._slots) gPaintSection(sec);
    gUpdatePos();
  }
  function gStep(d){   // flèches du clavier : un paquet plus haut ou plus bas
    const sc = gScroller(), secs = [...gList().children].filter(x => x._slots);
    const cur = secs.findIndex(x => +x.dataset.p === gPage), target = secs[Math.max(0, Math.min(secs.length - 1, cur + d))];
    if (target) sc.scrollTo({ top: target.offsetTop - 8, behavior: "smooth" });
  }
  $("gallery").addEventListener("scroll", () => { gUpdatePos(); gFill(); }, { passive: true });
  ["galleryBtn","galleryBtn2"].forEach(id => $(id).onclick = () => openGallery(null));
  $("gBack").onclick = closeGallery;
  $("gFirst").onclick = () => { gMode = "order"; gStart(0); };
  $("gLast").onclick = () => { gMode = "order"; gStart(gPages() - 1); };
  $("gRand").onclick = () => { gMode = "order"; gStart(Math.floor(Math.random() * gPages())); };
  $("gJump").onsubmit = e => { e.preventDefault(); const n = parseInt($("gJumpQ").value.replace(/\D/g, ""), 10);
    if (!n){ return; } gMode = "order"; $("gJumpQ").value = ""; $("gJumpQ").blur(); gStart(Math.floor((Math.min(n, Math.max(1, maxSlot)) - 1) / GP)); };
  document.querySelectorAll("[data-gm]").forEach(b => b.onclick = () => { if (gMode === b.dataset.gm) return; gMode = b.dataset.gm; gStart(0); });

  /* ---------- PAGES LÉGALES (mentions, conditions de vente, confidentialité) ---------- */
  const LG_SLUG = { mentions: "mentions-legales", cgv: "cgv", privacy: "confidentialite" };
  let lgPage = null, lgFromPay = false;
  function legalInfo(){
    const L = CONF.legal || {}, en = I18N.lang === "en";
    return Object.assign({}, L, {
      site: location.hostname && !/claude|localhost|usercontent/.test(location.hostname) ? location.hostname.replace(/^www\./, "") : "mosaic.army",
      price: euros(1), next: nextPrice(), royalty: String((CONF.legal && CONF.legal.royalty) || 10),
      status: L.status ? (en && /micro-entreprise|entrepreneur individuel/i.test(L.status) ? "sole trader (French micro-enterprise)" : L.status) : (en ? "sole trader (French micro-enterprise)" : "entrepreneur individuel (micro-entreprise)"),
      vat: L.vatExempt === false ? (en ? "VAT included" : "TVA incluse") : (en ? "VAT not applicable, article 293 B of the French Tax Code" : "TVA non applicable, article 293 B du CGI"),
      vatno: L.vatNumber ? (en ? " · VAT number: " : " · N° de TVA intracommunautaire : ") + L.vatNumber : "\u200b",
    });
  }
  function renderLegal(){
    const p = LEGAL.get(lgPage, I18N.lang, legalInfo()); if (!p) return;
    $("lgTitle").textContent = p.title; $("lgBody").innerHTML = p.html;
    document.querySelectorAll("[data-lgtab]").forEach(b => b.classList.toggle("on", b.dataset.lgtab === lgPage));
  }
  function openLegal(page){
    lgPage = page; lgFromPay = $("modal").classList.contains("open");
    if (lgFromPay) $("modal").classList.remove("open");      // la fenêtre de paiement reste prête derrière
    $("legalView").classList.remove("hidden"); document.body.classList.add("gLock"); $("legalView").scrollTop = 0;
    renderLegal();
    try { history.replaceState(null, "", B.routeFor && B.routeFor(0) === "/" ? "/" + LG_SLUG[page] : "#" + LG_SLUG[page]); } catch(e){}
    $("lgBack").focus();
  }
  function closeLegal(){
    lgPage = null; $("legalView").classList.add("hidden");
    if (!gOpen) document.body.classList.remove("gLock");
    try { history.replaceState(null, "", gOpen ? gRoute() : B.routeFor ? B.routeFor(0) : location.pathname); } catch(e){}
    if (lgFromPay){ lgFromPay = false; $("modal").classList.add("open"); }
  }
  $("lgBack").onclick = closeLegal;
  document.querySelectorAll("[data-lgtab]").forEach(b => b.onclick = () => { lgPage = b.dataset.lgtab; renderLegal(); $("legalView").scrollTop = 0;
    try { history.replaceState(null, "", B.routeFor && B.routeFor(0) === "/" ? "/" + LG_SLUG[lgPage] : "#" + LG_SLUG[lgPage]); } catch(e){} });
  // tous les liens [data-legal], y compris ceux insérés par la traduction
  document.addEventListener("click", e => { const a = e.target.closest && e.target.closest("[data-legal]"); if (!a) return; e.preventDefault(); openLegal(a.dataset.legal); });

  // noms gardés pour le reste de l'interface (appelables avant que la frise soit prête)
  var frReady = false;
  function drawMosaic(){ if (frReady) drawFrise(); }
  function refreshMosaicImage(){}
  /* ---------- LA FRISE : tous les pas à la suite, du premier au dernier, qui défilent tout seuls ----------
     Glisser pour remonter le temps, cliquer sur un pas pour ouvrir sa fiche. Au bout : une case « ton pas ici ». */
  const fr = $("frise"), fctx = fr.getContext("2d");
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  const FR_LABEL = 30, FR_SPEED = 0.7;                       // hauteur de la légende (px css) · vitesse (pas par seconde)
  let frSel = 0, frPos = 0, frVisible = false, frHover = 0, frAuto = true, frPausedUntil = 0, frLast = performance.now(), frUserPaused = false;
  const frTiles = () => (maxSlot || 8) + 1;                   // les pas (ou 8 robots si la marche est vide) + « ton pas ici »
  function frGeom(){
    const r = fr.getBoundingClientRect(), d = dpr(), w = Math.round(r.width * d), h = Math.round(r.height * d);
    if (w && h && (fr.width !== w || fr.height !== h)){ fr.width = w; fr.height = h; }
    const th = fr.height - FR_LABEL * d, tw = th * W / H;     // une case = un dessin entier, sans déformation
    return { d, tw, th, per: fr.width / tw };
  }
  const frMax = g => Math.max(0, frTiles() - g.per + 0.4);
  function frClamp(g){ frPos = Math.min(frMax(g), Math.max(0, frPos)); }
  function frTileAt(clientX){
    const g = frGeom(), r = fr.getBoundingClientRect(), x = (clientX - r.left) * g.d;
    const i = Math.floor(frPos + x / g.tw); return i >= 0 && i < frTiles() ? i : -1;
  }
  const frIsGhost = i => i === frTiles() - 1;
  function drawFrise(){
    if (!frVisible) return;
    const g = frGeom(); frClamp(g);
    const { d, tw, th } = g, i0 = Math.floor(frPos), off = -(frPos - i0) * tw;
    fctx.clearRect(0, 0, fr.width, fr.height); fctx.imageSmoothingEnabled = false;
    fctx.font = `${11 * d}px "IBM Plex Mono", monospace`; fctx.textBaseline = "middle";
    for (let k = 0; ; k++){
      const i = i0 + k, x = Math.round(off + k * tw); if (x >= fr.width || i >= frTiles()) break;
      const xw = Math.round(off + (k + 1) * tw) - x;
      if (frIsGhost(i)){                                     // la case vide au bout : la prochaine, c'est la tienne
        fctx.fillStyle = "rgba(255,200,37,.08)"; fctx.fillRect(x, 0, xw, th);
        fctx.setLineDash([6 * d, 5 * d]); fctx.strokeStyle = "#ffc825"; fctx.lineWidth = 2 * d;
        fctx.strokeRect(x + 4 * d, 4 * d, xw - 8 * d, th - 8 * d); fctx.setLineDash([]);
        fctx.fillStyle = "#ffc825"; fctx.textAlign = "center";
        fctx.fillText(t("ton pas ici"), x + xw / 2, th / 2 - 9 * d); fctx.fillText(t("dessiner →"), x + xw / 2, th / 2 + 9 * d);
        continue;
      }
      const slot = i + 1, live = maxSlot > 0;
      if (live) want(chunkOf(slot));
      const img = live ? slotImage(slot) : robotImgs[i % 8];
      sctx.putImageData(img, 0, 0); fctx.drawImage(scratch, x, 0, xw, th);
      if (frHover === slot && live){ fctx.fillStyle = "rgba(255,255,255,.12)"; fctx.fillRect(x, 0, xw, th); }
      fctx.fillStyle = "rgba(20,17,26,.12)"; fctx.fillRect(x, 0, Math.max(1, d), th * .82);   // fine séparation entre deux pas
      if (live && slot === frSel){ fctx.strokeStyle = "#ffc825"; fctx.lineWidth = 4 * d; fctx.strokeRect(x + 2 * d, 2 * d, xw - 4 * d, th - 4 * d); }
      // légende sous le dessin : numéro et auteur
      const f = live ? frameAt(slot) : null;
      fctx.textAlign = "left"; fctx.save(); fctx.beginPath(); fctx.rect(x, th, xw - 4 * d, FR_LABEL * d); fctx.clip();
      fctx.fillStyle = live && slot === frSel ? "#ffc825" : "#a59cae";
      fctx.fillText(live ? "n°" + nf(slot) : "", x + 5 * d, th + 9 * d);
      fctx.fillStyle = "#f4efe6"; fctx.fillText(f ? (f.name || anon()) + (f.c ? " " + flag(f.c) : "") : "", x + 5 * d, th + 22 * d);
      fctx.restore();
    }
    const rg = $("frRange"); rg.max = Math.max(1, Math.ceil(frMax(g)) + 1); if (document.activeElement !== rg) rg.value = Math.round(frPos) + 1;
    frInfo();
  }
  function frInfo(){
    const info = $("mvInfo");
    if (!maxSlot){ info.textContent = t("La frise se remplira pas à pas. Le prochain dessin, ce peut être le tien."); return; }
    if (frHover){ const f = frameAt(frHover);
      info.textContent = f ? t("pas n°{s} · par {name} — clique pour ouvrir sa fiche", { s: nf(frHover), name: f.name || anon() })
                           : f === null ? t("pas n°{s} · en attente d'un dessin", { s: nf(frHover) }) : t("pas n°{s}", { s: nf(frHover) }); }
    else info.textContent = t("{n} pas · fais glisser pour remonter le temps", { n: nf(maxSlot) });
    if (!frSel || frameAt(frSel) !== undefined) frSelInfo();
  }
  function frGoto(pos, smooth){
    const g = frGeom(), target = Math.min(frMax(g), Math.max(0, pos));
    frPausedUntil = performance.now() + 6000;
    if (!smooth){ frPos = target; drawFrise(); return; }
    const from = frPos, t0 = performance.now();
    const step = now => { const k = Math.min(1, (now - t0) / 450), e = 1 - Math.pow(1 - k, 3); frPos = from + (target - from) * e; drawFrise(); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  function frTick(now){
    const dt = Math.min(0.1, (now - frLast) / 1000); frLast = now;
    if (frVisible && !document.hidden){
      if (frAuto && !frUserPaused && !frSel && !frDrag && !frHover && now > frPausedUntil){
        const g = frGeom();
        if (frPos >= frMax(g) - 0.01){ frPausedUntil = now + 3500; frPos = 0; }   // au bout : petite pause, puis on repart du début
        else frPos += FR_SPEED * dt;
      }
      drawFrise();
    }
    requestAnimationFrame(frTick);
  }
  requestAnimationFrame(frTick);
  new IntersectionObserver(es => { frVisible = es.some(e => e.isIntersecting); if (frVisible) drawFrise(); }, { rootMargin: "100px" }).observe(fr);
  window.addEventListener("resize", () => drawFrise());
  // glisser (souris ou doigt), molette horizontale, clic pour ouvrir une fiche
  let frDrag = null;
  fr.addEventListener("pointerdown", e => { frDrag = { x: e.clientX, y: e.clientY, pos: frPos, moved: 0, id: e.pointerId, horiz: e.pointerType === "mouse" }; });
  fr.addEventListener("pointermove", e => {
    if (frDrag && e.pointerId === frDrag.id){
      const dx = e.clientX - frDrag.x, dy = e.clientY - frDrag.y; frDrag.moved = Math.max(frDrag.moved, Math.hypot(dx, dy));
      if (!frDrag.horiz && frDrag.moved > 6){ frDrag.horiz = Math.abs(dx) > Math.abs(dy); if (frDrag.horiz) try { fr.setPointerCapture(e.pointerId); } catch(_){} }
      if (frDrag.horiz){ const g = frGeom(); frPos = frDrag.pos - dx * g.d / g.tw; frPausedUntil = performance.now() + 6000; drawFrise(); }
      return;
    }
    if (e.pointerType === "mouse"){ const i = frTileAt(e.clientX), s = i >= 0 && !frIsGhost(i) && maxSlot ? i + 1 : 0; if (s !== frHover){ frHover = s; drawFrise(); } }
  });
  const frEnd = e => {
    if (!frDrag || e.pointerId !== frDrag.id) return;
    const tap = frDrag.moved < 6; frDrag = null;
    if (tap && e.type === "pointerup"){ const i = frTileAt(e.clientX); if (i < 0) return;
      if (frIsGhost(i)) $("dessiner").scrollIntoView({ behavior: "smooth", block: "start" });
      else if (maxSlot) frSelect(frSel === i + 1 ? 0 : i + 1); }
  };
  function frSelect(slot){
    frSel = slot; $("frBtns").classList.toggle("hidden", !slot); frSelInfo(); drawFrise();
  }
  function frSelInfo(){
    const tx = $("frSelTxt"); tx.textContent = "";
    if (!maxSlot) return;
    if (!frSel){ tx.append(t("Clique sur un pas pour l'enregistrer en image, ou en vidéo de 10, 20 ou 30 secondes à partir de lui.")); return; }
    const f = frameAt(frSel);
    tx.append(el("b",{textContent: t("Pas n°{s}", { s: nf(frSel) })}), f ? " · " + t("par {name}", { name: f.name || anon() }) + (f.c ? " " + flag(f.c) : "") : f === null ? " · " + t("en attente d'un dessin") : "");
  }
  $("frBtns").addEventListener("click", e => {
    const b = e.target.closest("[data-frx]"); if (!b || !frSel) return;
    const k = b.dataset.frx;
    if (k === "fiche"){ openFiche(frSel); return; }
    openShare("walk", frSel, k); makeShare();
  });
  fr.addEventListener("pointerup", frEnd); fr.addEventListener("pointercancel", frEnd);
  fr.addEventListener("pointerleave", () => { if (frHover){ frHover = 0; drawFrise(); } });
  fr.addEventListener("wheel", e => { const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0; if (!dx) return;
    e.preventDefault(); const g = frGeom(); frPos += dx * (e.deltaMode ? 20 : 1) / g.tw; frPausedUntil = performance.now() + 6000; drawFrise(); }, { passive: false });
  const frPage = dir => { const g = frGeom(); frGoto(frPos + dir * Math.max(1, Math.floor(g.per) - 1), true); };
  $("frPrev").onclick = () => frPage(-1); $("frNext").onclick = () => frPage(1);
  $("frStart").onclick = () => frGoto(0, true);
  $("frEnd").onclick = () => frGoto(1e9, true);
  // aller directement à un pas en tapant son numéro : la frise s'y place et le sélectionne
  $("frGo").addEventListener("submit", e => {
    e.preventDefault();
    const n = parseInt($("frGoIn").value.replace(/\D/g, ""), 10);
    if (!n || !maxSlot) return;
    if (n > maxSlot){ toast(t("Il n'y a pas encore de pas n°{s} : la marche en compte {n}.", { s: nf(n), n: nf(maxSlot) })); return; }
    const g = frGeom(); frSelect(n); frGoto(n - 1 - g.per / 2 + 0.5, true); $("frGoIn").blur();
  });
  $("frPlay").onclick = () => { frUserPaused = !frUserPaused; frPausedUntil = 0; $("frPlay").firstChild.textContent = frUserPaused ? "▶︎" : "❚❚"; $("frPlay").setAttribute("aria-label", frUserPaused ? "Lecture" : "Pause"); };
  $("frRange").addEventListener("input", e => frGoto(+e.target.value - 1, false));
  frReady = true;

  /* ---------- PAIEMENT ---------- */
  const prev = $("prev"), pctx = prev.getContext("2d"); let prevTimer=null, tsToken = "", tsWidget = null;
  function loadTurnstile(){
    if (!CONF.turnstileSiteKey) return Promise.resolve(null);
    if (window.turnstile) return Promise.resolve(window.turnstile);
    return new Promise(resolve => { const s = el("script",{src:"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",async:true});
      s.onload = () => resolve(window.turnstile || null); s.onerror = () => resolve(null); document.head.appendChild(s); });
  }
  const showErr = m => { $("mErr").textContent = m; $("mErr").classList.toggle("hidden", !m); };
  $("payBtn").onclick = async () => {
    const mine = myFrames();
    if (!mine.length){ toast(t("Ton dessin est vide : dessine ton pas d'abord.")); return; }
    if (CONF.payment === "off"){ toast(t("Les contributions ne sont pas encore ouvertes. Reviens très vite !")); return; }
    if (!online){ toast(t("La marche ne répond pas pour l'instant, réessaie dans un instant.")); return; }
    let m = me();
    if (!(m.status === "reserved" && m.until > B.now() && m.n >= mine.length)) m = await reserve(mine.length, "user", true) || me();
    if (m.status === "queued"){ toast(m.position === 1 ? t("Tu es le prochain dans la file : tu pourras publier dès qu'une case se libère. Ton dessin est gardé.") : t("Tu es {n}e dans la file : tu pourras publier dès qu'une case se libère. Ton dessin est gardé.", { n: m.position }), 6000); return; }
    if (m.status !== "reserved" || m.n < mine.length){ toast(m.extendFailed ? t("Les cases qui suivent la tienne ont été prises : retire un pas de ta série ou publie-la en plusieurs fois.") : t("Impossible de réserver ta case pour l'instant, réessaie.")); return; }
    const a = m.start, z = a + mine.length - 1;
    payTitle = mine.length > 1 ? t("Tes pas dans la marche") : t("Ton pas dans la marche");
    $("mTitle").textContent = mine.length > 1 ? t("Vérifie tes {n} pas", { n: mine.length }) : t("Vérifie ton dessin");
    $("chkOk").textContent = t("C'est bon, je continue →");
    const th = $("chkThumbs"); th.innerHTML = "";
    if (mine.length > 1) mine.forEach((p, i) => { const c = el("canvas", { width: 54, height: 96 }); c.getContext("2d").putImageData(pxImage(p), 0, 0);
      th.append(el("figure", {}, c, el("figcaption", { textContent: t("pas {i}", { i: i + 1 }) }))); });
    $("mCheck").classList.remove("hidden"); $("mForm").classList.add("hidden");
    $("mNum").textContent = mine.length > 1 ? t("Tes {n} pas", { n: mine.length }) : t("Ton pas");
    $("mPrice").textContent = euros(mine.length);
    $("mGift").classList.toggle("hidden", !(CONF.nft && mine.length >= 2) || $("giveOk").checked);
    $("mSigIn").value = sigName.trim();
    $("confirm").textContent = CONF.payment === "mock" ? t("Simuler le paiement") : t("Payer {p}", { p: euros(mine.length) });
    const seq = mine.map(pxImage); let k=0;   // seulement tes pas : ceux des autres peuvent encore changer
    clearInterval(prevTimer); pctx.putImageData(seq[0],0,0);
    prevTimer = setInterval(()=>{ k=(k+1)%seq.length; pctx.putImageData(seq[k],0,0); }, 1000/FPS);
    const free = mine.length >= 3;
    $("lastWrap").classList.toggle("hidden", !free);
    if (free){
      const g = GUIDE[poseOf(z)], d = pxImage(mine[mine.length-1]);
      for (let i=0;i<N;i++) if (g[i]===1){ d.data[i*4]=0; d.data[i*4+1]=152; d.data[i*4+2]=220; }
      $("lastCheck").getContext("2d").putImageData(d,0,0);
      $("lastLbl").textContent = t("Ton dernier pas reprend-il la pose {p}/8 (en bleu) ?", { p: poseOf(z)+1 });
    }
    showErr("");
    $("modal").classList.add("open"); $("chkOk").focus();
    loadTurnstile();   // chargé pendant la vérification, affiché à l'étape suivante
  };
  let payTitle = "";
  // étape 2 : signature, e-mail, conditions, paiement
  $("chkOk").onclick = async () => {
    $("mCheck").classList.add("hidden"); $("mForm").classList.remove("hidden");
    $("mTitle").textContent = payTitle; $("modal").querySelector(".card").scrollTop = 0;
    (!$("mSigIn").value.trim() ? $("mSigIn") : CONF.nft ? $("email") : $("confirm")).focus();
    const ts = await loadTurnstile();
    if (ts && tsWidget === null) tsWidget = ts.render("#ts", { sitekey: CONF.turnstileSiteKey, theme: "dark", callback: t => { tsToken = t; }, "expired-callback": () => { tsToken = ""; } });
  };
  $("chkAgain").onclick = () => { $("mForm").classList.add("hidden"); $("mCheck").classList.remove("hidden"); showErr("");
    $("mTitle").textContent = myFrames().length > 1 ? t("Vérifie tes {n} pas", { n: myFrames().length }) : t("Vérifie ton dessin"); $("chkOk").focus(); };
  $("chkBack").onclick = () => closePay();
  function closePay(){ $("modal").classList.remove("open"); clearInterval(prevTimer); }
  $("cancel").onclick = closePay;
  $("modal").addEventListener("click", e => { if (e.target.id==="modal") closePay(); });

  // mesure d'audience (seulement si le visiteur a accepté les cookies : sinon Google Tag Manager n'est pas chargé)
  function track(event, data){ try { if (window.dataLayer && store.get("mosaic-consent") === "yes") window.dataLayer.push(Object.assign({ event }, data || {})); } catch(e){} }
  function onPublished(n, slot, mine, txId){
    let toWallet = !!$("wallet").value.trim();   // NFT envoyé directement au portefeuille Solana indiqué
    let gave = !!$("giveOk").checked;
    try { const pd = JSON.parse(store.get("mosaic-pending") || "{}"); toWallet = toWallet || !!pd.w; gave = gave || !!pd.g; } catch(e){}
    const nftOn = CONF.nft && !gave;   // NFT laissé à mosaic.army : on ne parle pas de NFT dans le message
    $("giveOk").checked = false; $("walletField").classList.toggle("hidden", !CONF.nft);
    if (!txId || store.get("mosaic-tracked") !== txId){ if (txId) store.set("mosaic-tracked", txId); track("purchase", { ecommerce: { transaction_id: txId || ("local-" + Date.now()), value: seriesCents(n) / 100, currency: "EUR",
      items: [{ item_id: "pas", item_name: "Pas de la marche", price: seriesCents(n) / 100 / n, quantity: n }] } }); }
    if (slot){   // on montre mes pas tout de suite, la marche les confirmera en arrière-plan
      const frames = mine || myFrames(), name = $("mSigIn").value.trim() || sigName.trim();
      frames.slice(0, n).forEach((p, k) => justPaid.set(slot + k, { img: pxImage(p), meta: { name, c: CONF.country || "", v: 0, t: Date.now() } }));
      maxSlot = Math.max(maxSlot, slot + n - 1); $("empty").style.display = "none"; $("scrub").max = maxSlot;
      ensureRange(slot, slot + n - 1).then(scheduleRedraw).catch(() => {});
    }
    resetSeries(); renderBatch(); refreshEditor();
    store.del("mosaic-pending");
    clearTimeout(listsTimer); listsTimer = setTimeout(refreshLists, 2500);
    if (slot){ idx = Math.max(0, slot - 1); }
    setPlaying(true);
    toast(n > 1 ? (slot ? t("Merci ! Tes pas n°{a} à {z} sont dans la marche.", { a: nf(slot), z: nf(slot + n - 1) }) : t("Merci ! Tes {n} pas sont dans la marche.", { n })) + (nftOn ? (toWallet ? t(" Tes NFT arrivent dans ton portefeuille Solana d'ici quelques minutes.") : t(" Tu vas recevoir un e-mail avec un lien pour récupérer tes NFT dans ton portefeuille Solana, quand tu veux pendant 3 mois.")) : "")
                : t("Merci ! Ton pas est dans la marche.") + (nftOn ? (toWallet ? t(" Ton NFT arrive dans ton portefeuille Solana d'ici quelques minutes.") : t(" Tu vas recevoir un e-mail avec un lien pour récupérer ton NFT dans ton portefeuille Solana, quand tu veux pendant 3 mois.")) : ""), 10000);
    if (slot) setTimeout(() => { openFiche(slot); $("fNote").textContent = (n > 1 ? t("Tes pas n°{a} à {z} sont dans la marche ! Télécharge le timelapse de chaque dessin, ou crée la vidéo de ta série pour la partager en story.", { a: nf(slot), z: nf(slot + n - 1) }) : t("Ton pas est dans la marche ! Télécharge le timelapse de ton dessin, ou crée sa vidéo pour la partager en story.")) + (nftOn && toWallet ? " " + (n > 1 ? t("Tes NFT arrivent dans ton portefeuille Solana d'ici quelques minutes.") : t("Ton NFT arrive dans ton portefeuille Solana d'ici quelques minutes.")) : ""); $("fNote").classList.remove("hidden"); }, 600);
  }
  $("confirm").onclick = async () => {
    const em = $("email").value.trim();
    const sigName = $("mSigIn").value.trim();
    if (!sigName){ showErr(t("Signe ton pas avec ton nom ou un pseudo : il apparaîtra dans la marche.")); $("mSigIn").focus(); return; }
    if (CONF.nft && !em){ showErr(t("Indique ton e-mail pour recevoir ton NFT.")); $("email").focus(); return; }
    if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)){ showErr(t("Cet e-mail ne semble pas valide.")); $("email").focus(); return; }
    const give = CONF.nft && $("giveOk").checked, wal = give ? "" : $("wallet").value.trim();
    if (wal && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wal)){ showErr(t("Cette adresse de portefeuille Solana ne semble pas valide.")); $("wallet").focus(); return; }
    if (!$("cgvOk").checked){ showErr(t("Coche la case des conditions de vente pour continuer.")); $("cgvOk").focus(); return; }
    if (CONF.turnstileSiteKey && !tsToken){ showErr(t("Coche la case « Vérifiez que vous êtes humain » juste au-dessus, puis réessaie.")); $("ts").scrollIntoView({ block: "center", behavior: "smooth" }); $("ts").classList.remove("flash"); void $("ts").offsetWidth; $("ts").classList.add("flash"); return; }
    showErr("");
    const btn=$("confirm"), label = btn.textContent; btn.disabled=true; btn.textContent=t("Un instant…");
    const mine = myFrames(), slot = me().start;
    track("begin_checkout", { ecommerce: { value: seriesCents(mine.length) / 100, currency: "EUR", items: [{ item_id: "pas", item_name: "Pas de la marche", quantity: mine.length }] } });
    try {
      hFlush();
      const hl = [...hist.batch, ...(isEmpty(tailOf()) ? [] : [hist.tail])], per = Math.min(HIST_MAX, Math.floor(650000 / Math.max(1, hl.length)));
      const r = await B.publish({ lang: I18N.lang === "en" ? "en" : "fr", hist: hl.map(h => h.length > per ? hCompact(h, null, per) : h), frames: mine.map(enc), name: $("mSigIn").value.trim().slice(0,24), email: em, turnstileToken: tsToken, start: slot, cgv: $("cgvOk").checked, newsletter: $("newsOk").checked, wallet: wal, give, embedded: !!CONF.stripePk });
      if (r.clientSecret){ store.set("mosaic-pending", JSON.stringify({ id: r.submissionId, n: mine.length, slot, w: wal ? 1 : 0, g: give ? 1 : 0 })); closePay(); openStripe(r.clientSecret, r.submissionId); return; }
      if (r.url){ store.set("mosaic-pending", JSON.stringify({ id: r.submissionId, n: mine.length, slot, w: wal ? 1 : 0, g: give ? 1 : 0 })); leavingForPay = true; window.location.href = r.url; return; }
      closePay(); state.me = { status: "none" }; renderResv();
      onPublished(mine.length, r.slot || slot, mine);
    } catch(e){
      showErr(e.message);
      if (window.turnstile && tsWidget !== null){ window.turnstile.reset(tsWidget); tsToken = ""; }
    } finally { btn.disabled=false; btn.textContent=label; }
  };
  $("email").addEventListener("input", () => showErr(""));
  // « je ne veux pas de NFT » : plus besoin d'adresse Solana
  $("giveOk").addEventListener("change", () => { const g = $("giveOk").checked; $("walletField").classList.toggle("hidden", g || !CONF.nft); if (g) $("wallet").value = "";
    $("mGift").classList.toggle("hidden", g || !(CONF.nft && myFrames().length >= 2)); });
  $("cgvOk").addEventListener("change", () => showErr(""));
  // la signature saisie dans la fenêtre de paiement et celle du panneau restent identiques
  $("mSigIn").addEventListener("input", () => { showErr(""); sigName = $("mSigIn").value; store.set("mosaic-sig", sigName); });

  /* ---------- paiement Stripe intégré : une fenêtre au-dessus du site, sans le quitter ---------- */
  let stripeCheckout = null, stripeSub = null, leavingForPay = false;
  // quitter le site (onglet fermé, autre site) libère la place tout de suite ; sauf si on part payer sur la page Stripe
  window.addEventListener("pagehide", () => { if (!leavingForPay && me().status === "reserved" && B.releaseNow) B.releaseNow(); });
  window.addEventListener("pageshow", e => { leavingForPay = false; if (e.persisted && B.refresh) B.refresh(); });
  function loadStripeJs(){
    if (window.Stripe) return Promise.resolve(window.Stripe);
    return new Promise((ok, ko) => { const s = el("script",{src:"https://js.stripe.com/v3/",async:true}); s.onload = () => ok(window.Stripe); s.onerror = () => ko(new Error(t("Le paiement n'a pas pu se charger. Vérifie ta connexion et réessaie."))); document.head.appendChild(s); });
  }
  async function openStripe(clientSecret, submissionId){
    stripeSub = submissionId;
    const mount = $("stripeMount"); mount.innerHTML = ""; mount.append(el("p",{className:"note",textContent:t("Chargement du paiement…")}));
    $("stripeModal").classList.add("open");
    try {
      const S = await loadStripeJs(), stripe = S(CONF.stripePk);
      if (stripeCheckout){ try { stripeCheckout.destroy(); } catch(e){} }
      stripeCheckout = await stripe.initEmbeddedCheckout({ fetchClientSecret: async () => clientSecret,
        onComplete: () => { closeStripe(true); awaitPaid(submissionId); } });
      mount.innerHTML = ""; stripeCheckout.mount("#stripeMount");
    } catch(e){ closeStripe(true); toast(e.message || String(e), 6000); }
  }
  function closeStripe(done){
    if (!$("stripeModal").classList.contains("open")) return;
    $("stripeModal").classList.remove("open");
    if (stripeCheckout){ try { stripeCheckout.destroy(); } catch(e){} stripeCheckout = null; }
    if (!done){ store.del("mosaic-pending"); if (stripeSub && B.cancelCheckout) B.cancelCheckout(stripeSub); toast(t("Paiement annulé : ton dessin t'attend toujours.")); }
    stripeSub = null;
  }
  $("stripeClose").onclick = () => closeStripe(false);

  async function handleReturn(){
    const q = new URLSearchParams(location.search);
    const paid = q.get("paid"), cancelled = q.get("annule");
    if (paid || cancelled) history.replaceState(null, "", location.pathname + location.hash);
    if (cancelled){ toast(t("Paiement annulé : ton dessin t'attend toujours.")); return; }
    if (!paid || !/^[a-f0-9]{24}$/.test(paid) || !B.submissionStatus) return;
    awaitPaid(paid);
  }
  async function awaitPaid(paid){
    let pend = {}; try { pend = JSON.parse(store.get("mosaic-pending") || "{}"); } catch(e){}
    const n = pend.n || Math.max(1, myFrames().length);
    toast(t("Paiement reçu, tes pas entrent dans la marche…"), 8000);
    for (let i=0;i<20;i++){
      try { const s = await B.submissionStatus(paid); if (s.status === "paid"){ onPublished(n, s.slot || pend.slot, null, paid); return; } if (s.status === "expired"){ toast(t("Ce paiement a expiré. Ton dessin est toujours là.")); return; } } catch(e){}
      await new Promise(r=>setTimeout(r,1500));
    }
    toast(t("Paiement bien reçu ; tes pas apparaîtront dans la marche d'ici quelques minutes."), 8000);
  }

  /* ---------- cookies / Google Tag Manager ---------- */
  function setupConsent(){
    if (!CONF.gtmId) return;
    const load = () => { window.dataLayer = window.dataLayer || []; window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      document.head.appendChild(el("script",{async:true,src:"https://www.googletagmanager.com/gtm.js?id="+encodeURIComponent(CONF.gtmId)})); };
    $("cookieLink").classList.remove("hidden");
    const c = store.get("mosaic-consent");
    if (c === "yes") load(); else if (c !== "no") $("consent").classList.remove("hidden");
    $("consentYes").onclick = () => { store.set("mosaic-consent","yes"); $("consent").classList.add("hidden"); load(); };
    $("consentNo").onclick = () => { store.set("mosaic-consent","no"); $("consent").classList.add("hidden"); };
    $("cookieBtn").onclick = e => { e.preventDefault(); $("consent").classList.remove("hidden"); };
  }

  /* ---------- LANGUE ---------- */
  function applyLang(){
    I18N.applyStatic(); if ($("guideChip")) $("guideChip").textContent = "👁 " + t(showGuide ? "robot guide · masquer" : "afficher le robot guide"); if ($("mineChip")) syncMineChip();
    document.querySelectorAll(".langSw button").forEach(x => x.classList.toggle("on", x.dataset.lang === I18N.lang));
    document.querySelectorAll(".unitPrice").forEach(x => x.textContent = euros(1));
    document.querySelectorAll(".nextPrice").forEach(x => x.textContent = nextPrice());
    $("emailField").classList.toggle("hidden", !CONF.nft); $("walletField").classList.toggle("hidden", !CONF.nft || !/^solana/.test(CONF.chain || "solana")); $("newsBox").classList.toggle("hidden", !CONF.nft); $("giveBox").classList.toggle("hidden", !CONF.nft);
    if (CONF.nftNote) $("emailNote").textContent = t(CONF.nftNote);
    $("mockNote").classList.toggle("hidden", CONF.payment !== "mock");
    if (CONF.mockText) $("mockNote").innerHTML = t(CONF.mockText);
    $("stripeNote").classList.toggle("hidden", CONF.payment !== "stripe");
    if (CONF.payment === "off") $("payNote").textContent = t("Les contributions ouvrent bientôt : tu peux déjà dessiner, ton dessin est gardé dans ce navigateur.");
    $("playBtn").textContent = playing ? t("❚❚ pause") : t("▶ lecture");
    if (!pvTimer) $("pvBtn").textContent = t("▶ jouer");
    setColor(color);
    renderBatch(); renderCounters(); drawLoop(); renderResv(); renderTop(); renderCredits(); renderCountries(); refreshEditor(); drawMosaic(); if (gOpen) paintGallery(); if (lgPage) renderLegal();
    if ($("ficheModal").classList.contains("open")) openFiche(ficheSlot);
  }
  document.querySelectorAll(".langSw button").forEach(x => x.onclick = () => { I18N.set(x.dataset.lang, true); applyLang(); });

  /* ---------- DÉMARRAGE ---------- */
  applyLang();
  (async () => {
    try { CONF = Object.assign(CONF, await B.start({ onState })); }
    catch(e){ $("status").textContent = t("La marche ne répond pas pour l'instant…"); }
    loadMyVotes(); loadTop(); loadCountries(); loadCredits(true); renderAdmin();
    setInterval(() => { if (!document.hidden) loadTop(); }, 60000);
    if (!I18N.remembered() && CONF.country && !/^\/en(\/|$)/.test(location.pathname)) I18N.set(I18N.detect(CONF.country));
    setupConsent(); applyLang();
    handleReturn(); handleRoute();
    if (hasDrawing() && !store.get("mosaic-pending") && !/[?&](paid|annule)=/.test(location.search) && me().status !== "reserved") setTimeout(() => { if (!keepMode && !$("modal").classList.contains("open")) askKeep("resume"); }, 600);
  })();
})();
