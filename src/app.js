/* Mosaic Army — interface (commune au prototype et au site en ligne).
   Les données passent par window.MosaicBackend (voir backend-*.js). */
(() => {
  const { W, H, N, PAL, RGB, enc, dec, GUIDE } = window.Mosaic;
  const B = window.MosaicBackend;
  const t = window.I18N.t;
  const FPS = 8, IDLE_MS = 5 * 60 * 1000;
  let CONF = { priceCents: 100, maxSeries: 12, payment: "off", turnstileSiteKey: "", gtmId: "", nft: false, window: 8 };

  const $ = id => document.getElementById(id);
  const toast = (m, ms=3600) => { const t=$("toast"); t.textContent=m; t.classList.add("show"); clearTimeout(toast.t); toast.t=setTimeout(()=>t.classList.remove("show"),ms); };
  const euros = n => { const v = n * CONF.priceCents / 100; return new Intl.NumberFormat(I18N.locale(), { style: "currency", currency: "EUR", minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v); };
  const fmtDate = ms => { try { return new Date(ms).toLocaleDateString(I18N.locale(),{day:"numeric",month:"short",year:"numeric"}); } catch(e){ return ""; } };
  const nf = n => (n || 0).toLocaleString(I18N.locale());
  const anon = () => t("anonyme");
  const plural = n => I18N.lang === "en" ? n !== 1 : n > 1;   // 0 artist(s) : singulier en français, pluriel en anglais
  const poseOf = slot => (slot - 1) % 8;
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
  // les dessins restent compressés ; on ne décode que ce qu'on affiche (petit cache)
  const pxCache = new Map();
  function framePx(f){
    let p = pxCache.get(f.id);
    if (!p){ p = dec(f.rle); if (!p) p = new Uint8Array(N); pxCache.set(f.id, p); if (pxCache.size > 160) pxCache.delete(pxCache.keys().next().value); }
    return p;
  }
  function slotImage(slot){ const f = bySlot.get(slot); return f ? pxImage(framePx(f)) : robotImgs[poseOf(slot)]; }
  function slotPx(slot){ const f = bySlot.get(slot); return f ? framePx(f) : null; }
  const canvasOf = (img, cls) => { const c = el("canvas", { width: W, height: H }); if (cls) c.className = cls; c.getContext("2d").putImageData(img, 0, 0); return c; };

  /* ---------- données ---------- */
  const frames = new Map();              // id -> frame (publiées, y compris masquées)
  let bySlot = new Map(), maxSlot = 0, liveCount = 0;
  let state = { me: { status: "none" }, drawing: 0, queueLen: 0, artists: 0 };
  let votes = new Map(), myVotes = new Set();
  let started = false, online = false;

  function rebuild(){
    bySlot = new Map(); maxSlot = 0;
    for (const f of frames.values()){
      if (f.hidden) continue;
      const cur = bySlot.get(f.slot);
      if (!cur || f.t < cur.t) bySlot.set(f.slot, f);
      if (f.slot > maxSlot) maxSlot = f.slot;
    }
    liveCount = bySlot.size;
  }
  function onFrames(list, replace){
    if (replace){ frames.clear(); pxCache.clear(); }
    for (const f of list){ if (f.removed) { frames.delete(f.id); pxCache.delete(f.id); } else frames.set(f.id, f); }
    const before = maxSlot;
    rebuild();
    if (!started && maxSlot){ idx = Math.max(0, maxSlot - 64); started = true; }
    if (before === 0 && maxSlot) idx = Math.max(0, maxSlot - 64);
    $("empty").style.display = maxSlot ? "none" : "flex";
    $("scrub").max = Math.max(1, maxSlot);
    drawLoop(); renderCounters(); renderTop(); renderCredits(); renderAdmin(); refreshEditor(); handleRoute();
  }
  function onState(s){
    state = Object.assign(state, s);
    online = true;
    renderCounters(); renderResv(); refreshEditor();
  }
  function onVotes(v){
    votes = new Map(Object.entries(v.counts || {}));
    myVotes = new Set(v.mine || []);
    drawLoop(); renderTop(); renderAdmin();
  }

  /* ---------- compteurs ---------- */
  function renderCounters(){
    const c = $("counters"); c.textContent = "";
    if (!online && !liveCount){ c.append(t("une œuvre interactive qui ne sera jamais finie · un pas = {p}", { p: euros(1) })); return; }
    // le nombre en gras, le reste du texte traduit autour
    const part = (key, n) => { const [before, after] = t(key, { n: "\u0000" }).split("\u0000"); return [before, el("b", { textContent: nf(n) }), after]; };
    const a = state.artists || 0, d = state.drawing || 0;
    c.append(...part("{n} pas · ", liveCount), ...part(plural(a) ? "{n} artistes · " : "{n} artiste · ", a), ...part(plural(d) ? "{n} dessinent en ce moment" : "{n} dessine en ce moment", d));
  }

  /* ---------- LECTEUR ---------- */
  const loop = $("loop"), lctx = loop.getContext("2d");
  let playing = true, idx = 0, acc = 0, last = performance.now();
  function drawLoop(){
    if (!maxSlot){ lctx.putImageData(robotImgs[idx % 8], 0, 0); $("status").textContent = online ? t("Aucun pas pour l'instant.") : t("Chargement de la marche…"); return; }
    idx = ((idx % maxSlot) + maxSlot) % maxSlot;
    const slot = idx + 1, f = bySlot.get(slot);
    lctx.putImageData(slotImage(slot), 0, 0);
    const st = $("status"); st.textContent = "";
    st.textContent = f ? t("pas {s} / {m} · par {name}", { s: slot, m: maxSlot, name: f.name || anon() }) : t("pas {s} / {m} · en attente d'un dessin", { s: slot, m: maxSlot });
    $("scrub").value = slot;
    $("heartN").textContent = f ? (votes.get(f.id) || 0) : 0;
    const mine = f && myVotes.has(f.id);
    $("heart").classList.toggle("on", !!mine); $("heart").firstChild.textContent = mine ? "♥ " : "♡ ";
    $("heart").disabled = !f; $("flagBtn").disabled = !f;
  }
  function tick(t){
    const dt = t - last; last = t;
    if (playing){ acc += dt; const step = 1000/FPS;
      if (acc >= step){ acc %= step; idx = (idx+1) % (maxSlot || 8); drawLoop(); } }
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
    if (m) return m.start + batch.length;
    return null;
  }
  function guessSlot(){ // estimation quand on n'a pas encore de case : premier trou
    for (let s = 1; s <= maxSlot + 1; s++) if (!bySlot.has(s)) return s;
    return maxSlot + 1;
  }
  async function reserve(n, why){
    if (!online || resvBusy) return null;
    resvBusy = true;
    try {
      const r = await B.reserve(n);
      state.me = r; renderResv(); refreshEditor();
      return r;
    } catch(e){ if (why === "user") toast(e.message); return null; }
    finally { resvBusy = false; }
  }
  function touchActivity(){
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
      box.append(z > a ? t("Cases n°{a} à {z} réservées pour toi", { a, z }) : t("Case n°{a} réservée pour toi", { a }));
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
  setInterval(renderResv, 1000);

  /* ---------- ÉDITEUR ---------- */
  const ed = $("ed"), ectx = ed.getContext("2d");
  const off = el("canvas",{width:W,height:H}), octx = off.getContext("2d");
  let px = new Uint8Array(N);
  let tool = "pen", color = 1, size = 1, onion = 2, showGrid = true, showGuide = true;
  const undoS = [], redoS = [];
  let batch = [];

  { const d = dec(store.get("mosaic-draft")); if (d) px = d; $("sig").value = store.get("mosaic-sig") || ""; }
  try { const b = JSON.parse(store.get("mosaic-batch")||"[]"); if (Array.isArray(b)) batch = b.map(dec).filter(Boolean).slice(0,23); } catch(e){}
  let saveT; const saveDraft = () => { clearTimeout(saveT); saveT = setTimeout(()=>{ store.set("mosaic-draft", enc(px)); renderBatch(); }, 300); };
  const saveBatch = () => store.set("mosaic-batch", JSON.stringify(batch.map(enc)));

  const editSlot = () => currentSlot() || (guessSlot() + batch.length);
  // pas précédents : d'abord mes propres pas mis de côté, puis la marche, puis le robot
  function prevPx(k){ // k = 1, 2, 3 pas en arrière
    if (batch.length - k >= 0) return batch[batch.length - k];
    const s = editSlot() - k;
    if (s < 1) return null;
    return slotPx(s) || "robot:" + poseOf(s);
  }
  function renderEd(){
    const d = pxImage(px);
    const tint = [[234,50,60,.32],[234,50,60,.18],[234,50,60,.1]];
    for (let k = Math.min(onion,3); k >= 1; k--){
      const g = prevPx(k); if (!g) continue;
      const [r,gg,b,a] = tint[k-1];
      if (typeof g === "string"){ const rob = GUIDE[+g.split(":")[1]];
        for (let i=0;i<N;i++) if (px[i]===0 && rob[i]===1){ d.data[i*4]=Math.round(d.data[i*4]*(1-a)+r*a); d.data[i*4+1]=Math.round(d.data[i*4+1]*(1-a)+gg*a); d.data[i*4+2]=Math.round(d.data[i*4+2]*(1-a)+b*a); }
        continue; }
      for (let i=0;i<N;i++) if (px[i]===0 && g[i]!==0){ const c=RGB[g[i]];
        d.data[i*4]   = Math.round(d.data[i*4]*(1-a)   + (c[0]*.4+r*.6)*a);
        d.data[i*4+1] = Math.round(d.data[i*4+1]*(1-a) + (c[1]*.4+gg*.6)*a);
        d.data[i*4+2] = Math.round(d.data[i*4+2]*(1-a) + (c[2]*.4+b*.6)*a); }
    }
    if (showGuide){
      const g = GUIDE[poseOf(editSlot())], b = [0,152,220];
      for (let i=0;i<N;i++) if (g[i] && px[i]===0){ const a = g[i]===1 ? .5 : .14;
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
  let drawing = false, lx = 0, ly = 0, sx0 = 0, sy0 = 0, base = null, pinch = null;
  function applyZoom(){
    const r = wrap.getBoundingClientRect(), w = r.width, h = r.height;
    zoom.s = Math.min(6, Math.max(1, zoom.s));
    zoom.x = Math.min(0, Math.max(w - w*zoom.s, zoom.x)); zoom.y = Math.min(0, Math.max(h - h*zoom.s, zoom.y));
    zoomer.style.transform = `translate(${zoom.x}px,${zoom.y}px) scale(${zoom.s})`;
    $("zoomReset").classList.toggle("hidden", zoom.s <= 1.01);
  }
  $("zoomReset").onclick = () => { zoom = { s:1, x:0, y:0 }; applyZoom(); };
  wrap.addEventListener("pointerdown", e => {
    if (e.target.id === "zoomReset") return;
    e.preventDefault();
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
    drawing = true; wrap.setPointerCapture(e.pointerId); lx=sx0=x; ly=sy0=y;
    if (tool==="pen"||tool==="eraser") stamp(x,y, tool==="eraser"?0:color);
    else if (tool==="line") line(x,y,x,y,color);
    else if (tool==="rect") rect(x,y,x,y,color);
    renderEd();
  });
  wrap.addEventListener("pointermove", e => {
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
    if (tool==="pen"||tool==="eraser"){ if (x!==lx||y!==ly){ line(lx,ly,x,y, tool==="eraser"?0:color); lx=x; ly=y; renderEd(); } }
    else if (tool==="line"){ px = base.slice(); line(sx0,sy0,x,y,color); renderEd(); }
    else if (tool==="rect"){ px = base.slice(); rect(sx0,sy0,x,y,color); renderEd(); }
  });
  const end = e => {
    if (e && e.pointerType === "touch"){ touches.delete(e.pointerId); if (touches.size < 2) pinch = null; }
    if (drawing){ drawing=false; base=null; saveDraft(); }
  };
  wrap.addEventListener("pointerup", end); wrap.addEventListener("pointercancel", end);
  wrap.addEventListener("contextmenu", e=>e.preventDefault());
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
  $("guide").onchange = e => { showGuide=e.target.checked; renderEd(); };
  $("sig").oninput = e => store.set("mosaic-sig", e.target.value);

  document.addEventListener("keydown", e => {
    if (e.target.tagName==="INPUT") return;
    const k=e.key.toLowerCase();
    if ((e.ctrlKey||e.metaKey) && k==="z"){ e.preventDefault(); e.shiftKey?redo():undo(); return; }
    if ((e.ctrlKey||e.metaKey) && k==="y"){ e.preventDefault(); redo(); return; }
    if (document.querySelector(".modal.open")){ if (k==="escape"){ closePay(); closeFiche(); } return; }
    if (e.shiftKey && k.startsWith("arrow")){ e.preventDefault(); shift(k==="arrowleft"?-1:k==="arrowright"?1:0, k==="arrowup"?-1:k==="arrowdown"?1:0); return; }
    if (k==="b") setTool("pen"); else if (k==="e") setTool("eraser"); else if (k==="g") setTool("fill"); else if (k==="i") setTool("pick");
    else if (k==="l") setTool("line"); else if (k==="r") setTool("rect"); else if (k==="x") mirror();
    else if (k==="o") setOnion((onion+1)%4);
    else if (k==="m") $("guide").click();
    else if (k==="#") $("grid").click();
  });

  /* ---------- APERÇU DU MOUVEMENT ---------- */
  const isEmpty = p => !p.some(v=>v!==0);
  const myFrames = () => isEmpty(px) ? batch.slice() : [...batch, px.slice()];
  function contextSeq(firstSlot, count, extra){ // images : `count` cases avant firstSlot, puis `extra`
    const seq = [];
    for (let s = Math.max(1, firstSlot - count); s < firstSlot; s++) seq.push(slotImage(s));
    for (const p of extra) seq.push(pxImage(p));
    return seq;
  }
  let pvTimer = null;
  $("pvBtn").onclick = () => {
    const pctx = $("pvCanvas").getContext("2d");
    if (pvTimer){ clearInterval(pvTimer); pvTimer = null; $("pvBtn").textContent = t("▶ jouer"); renderPvStill(); return; }
    const mine = [...batch, px.slice()], first = editSlot() - batch.length;
    const seq = contextSeq(first, 7, mine); let k = 0;
    pctx.putImageData(seq[0],0,0);
    pvTimer = setInterval(() => { k=(k+1)%seq.length; pctx.putImageData(seq[k],0,0); }, 1000/FPS);
    $("pvBtn").textContent = t("■ arrêter");
  };
  function renderPvStill(){ $("pvCanvas").getContext("2d").putImageData(pxImage(px),0,0); }

  /* ---------- SÉRIE + MODE LIBRE ---------- */
  function renderBatch(){
    const box = $("batch"); box.innerHTML = "";
    batch.forEach((b,i) => {
      const x = el("button",{textContent:"×",title:t("Retirer le pas {n}", { n: i+1 })}); x.setAttribute("aria-label",t("Retirer le pas {n}", { n: i+1 }));
      x.onclick = () => { batch.splice(i,1); saveBatch(); renderBatch(); refreshEditor(); };
      box.appendChild(el("div",{className:"thumb"}, canvasOf(pxImage(b)), el("span",{textContent:i+1}), x));
    });
    box.style.display = batch.length ? "grid" : "none";
    $("batchCount").textContent = batch.length ? (batch.length === 1 ? t("· 1 pas en attente") : t("· {n} pas en attente", { n: batch.length })) : "";
    $("nextBtn").disabled = batch.length >= CONF.maxSeries-1;
    const free = batch.length + 1 >= 3;
    $("freeNote").classList.toggle("hidden", !free);
    if (free) $("freeNote").textContent = t("✦ Mode libre débloqué. Tes pas du milieu peuvent danser, sauter, tomber… Seule règle : ton dernier pas reprend la pose du robot, pour que la marche continue après toi.");
    $("seriesNote").classList.toggle("hidden", free);
    const n = Math.max(1, myFrames().length);
    $("payBtn").textContent = n > 1 ? t("Ajouter mes {n} pas · {p}", { n, p: euros(n) }) : t("Ajouter mon pas · {p}", { p: euros(1) });
    if (!pvTimer) renderPvStill();
  }
  $("nextBtn").onclick = async () => {
    if (isEmpty(px)){ toast(t("Dessine d'abord ce pas avant de passer au suivant.")); return; }
    if (batch.length >= CONF.maxSeries-1){ toast(t("{n} pas maximum par série.", { n: CONF.maxSeries })); return; }
    if (online){
      const r = await reserve(batch.length + 2, "user");
      if (r && r.extendFailed){ toast(t("La case suivante vient d'être prise par quelqu'un : publie ta série maintenant, tu pourras en commencer une autre après."), 6500); return; }
      if (r && r.status === "queued"){ toast(t("Tu es dans la file d'attente : tu pourras continuer ta série dès qu'une place se libère."), 5000); }
    }
    batch.push(px.slice()); saveBatch(); snapshot(); px.fill(0); saveDraft();
    renderBatch(); refreshEditor();
    toast(batch.length+1 === 3 ? t("Mode libre débloqué ! Le calque montre maintenant tes propres pas.") : t("Pas {n} mis de côté. Le calque montre maintenant ton propre pas.", { n: batch.length }));
  };

  /* ---------- VOTES + SIGNALEMENTS ---------- */
  async function vote(f){
    const was = myVotes.has(f.id);
    if (was) myVotes.delete(f.id); else myVotes.add(f.id);
    votes.set(f.id, Math.max(0, (votes.get(f.id)||0) + (was ? -1 : 1)));
    drawLoop();
    try { const r = await B.vote(f.id); votes.set(f.id, r.count); if (r.on) myVotes.add(f.id); else myVotes.delete(f.id); }
    catch(e){ toast(e.message); if (was) myVotes.add(f.id); else myVotes.delete(f.id); }
    drawLoop(); renderTop();
  }
  $("heart").onclick = () => { setPlaying(false); const f = bySlot.get(idx+1); if (f) vote(f); };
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
    const f = bySlot.get(idx+1); if (!f) return;
    if (!flagArmed){ flagArmed = true; toast(t("Signaler ce pas comme choquant ? Clique encore sur ⚑ pour confirmer.")); setTimeout(()=>flagArmed=false, 3000); return; }
    flagArmed = false; report(f);
  };
  function renderTop(){
    const box = $("top"); box.innerHTML = "";
    const ranked = [...bySlot.values()].map(f=>({f,v:votes.get(f.id)||0})).filter(x=>x.v>0).sort((a,b)=>b.v-a.v||a.f.slot-b.f.slot).slice(0,12);
    if (!ranked.length){ box.append(el("p",{className:"note",textContent:t("Pas encore de coup de cœur. Mets la marche en pause et clique sur ♡ sous l'animation.")})); return; }
    ranked.forEach((x,r) => {
      const info = el("div",{}, el("span",{className:"rk",textContent:`#${r+1} `}), t("pas {s} · ♥ {v}", { s: x.f.slot, v: x.v }), el("br"), el("b",{textContent:x.f.name||anon()}));
      const b = el("button",{className:"card-f"}, canvasOf(pxImage(framePx(x.f))), info);
      b.onclick = () => openFiche(x.f.slot);
      box.appendChild(b);
    });
  }

  /* ---------- CRÉDITS ---------- */
  function renderCredits(){
    const box = $("creditList"); box.innerHTML = "";
    const list = [...bySlot.values()].sort((a,b)=>a.slot-b.slot);
    if (!list.length){ box.append(el("li",{textContent:t("Personne pour l'instant.")})); return; }
    let i = 0;
    while (i < list.length){
      const f = list[i]; let j = i;
      while (j+1 < list.length && list[j+1].sub===f.sub && list[j+1].slot===list[j].slot+1) j++;
      box.appendChild(el("li",{}, i===j ? t("n°{a} · ", { a: f.slot }) : t("n°{a}–{z} · ", { a: f.slot, z: list[j].slot }), el("b",{textContent:f.name||anon()}), ` · ${fmtDate(f.t)}`));
      i = j+1;
    }
  }

  /* ---------- ADMIN (prototype : la propriétaire, directement dans la page) ---------- */
  function renderAdmin(){
    const A = B.admin;
    $("admin").classList.toggle("hidden", !(A && A.isOwner));
    if (!(A && A.isOwner)) return;
    const box = $("adminList"); box.innerHTML = "";
    const all = [...frames.values()].sort((a,b)=>(b.hidden?1:0)-(a.hidden?1:0) || (b.reports||0)-(a.reports||0) || b.t-a.t);
    if (!all.length){ box.append(el("p",{className:"note",textContent:"Aucun pas pour l'instant."})); return; }
    for (const f of all){
      const info = el("div",{className:"note"}, el("b",{textContent:`Pas n°${f.slot}`,style:"color:var(--paper);font-weight:500"}));
      if (f.hidden) info.append(el("span",{className:"tagr",textContent:"masqué"}));
      else if (f.reports) info.append(el("span",{className:"tagr",textContent:`⚑ ${f.reports}`}));
      info.append(el("br"), `${f.name||"anonyme"} · ${fmtDate(f.t)} · ♥ ${votes.get(f.id)||0}`);
      const acts = el("div",{style:"display:flex;flex-direction:column;gap:6px"});
      if (f.reports || f.hidden){ const ok = el("button",{className:"ghostbtn",textContent:"Garder"}); ok.onclick = async () => { ok.disabled = true; try { await A.restore(f.id); toast("Pas rétabli, signalements effacés."); } catch(e){ toast(e.message); ok.disabled=false; } }; acts.append(ok); }
      const del = el("button",{className:"del",textContent:"Retirer"}); let armed = false;
      del.onclick = async () => {
        if (!armed){ armed=true; del.classList.add("armed"); del.textContent="Confirmer"; setTimeout(()=>{armed=false;del.classList.remove("armed");del.textContent="Retirer";},3000); return; }
        del.disabled = true; try { await A.remove(f.id); toast(`Pas n°${f.slot} retiré : le robot reprend sa case.`); } catch(e){ toast(e.message); del.disabled=false; }
      };
      acts.append(del);
      box.appendChild(el("div",{className:"admin-row"}, canvasOf(pxImage(framePx(f))), info, acts));
    }
  }

  /* ---------- FICHE D'UN PAS ---------- */
  let ficheSlot = 0, ficheTimer = null;
  function openFiche(slot){
    ficheSlot = slot; setPlaying(false);
    const f = bySlot.get(slot);
    $("fTitle").textContent = t("Pas n°{s}", { s: slot });
    $("fCanvas").getContext("2d").putImageData(slotImage(slot),0,0);
    const meta = $("fMeta"); meta.textContent = "";
    if (f){
      meta.append(t("dessiné par "), el("b",{textContent:f.name||anon()}), t(" · {d} · pose {p}/8 · ♥ {v}", { d: fmtDate(f.t), p: poseOf(slot)+1, v: votes.get(f.id)||0 }), el("br"),
        CONF.nft ? t("Ce pas est un NFT qui appartient à son auteur.") : "");
    } else meta.append(t("Cette case attend encore son dessin (pose {p}/8) : c'est le robot qui marche à sa place.", { p: poseOf(slot)+1 }));
    $("fFlag").classList.toggle("hidden", !f); $("fVideo").disabled = false;
    $("fNote").classList.add("hidden"); $("vidProg").classList.add("hidden");
    $("fLoop").textContent = t("▶ voir le mouvement"); $("fFlag").textContent = t("⚑ signaler"); $("fVideo").textContent = t("vidéo pour Instagram");
    $("ficheModal").classList.add("open");
    try { if (location.hash !== "#pas-"+slot) history.replaceState(null, "", B.routeFor ? B.routeFor(slot) : "#pas-"+slot); } catch(e){}
  }
  function closeFiche(){
    $("ficheModal").classList.remove("open"); clearInterval(ficheTimer); ficheTimer = null;
    try { history.replaceState(null, "", B.routeFor ? B.routeFor(0) : location.pathname + location.search); } catch(e){}
  }
  $("fClose").onclick = closeFiche;
  $("ficheModal").addEventListener("click", e => { if (e.target.id==="ficheModal") closeFiche(); });
  $("fGo").onclick = () => { idx = ficheSlot - 1; drawLoop(); closeFiche(); window.scrollTo({top:0,behavior:"smooth"}); };
  $("fLoop").onclick = () => {
    const c = $("fCanvas").getContext("2d");
    if (ficheTimer){ clearInterval(ficheTimer); ficheTimer = null; c.putImageData(slotImage(ficheSlot),0,0); $("fLoop").textContent = t("▶ voir le mouvement"); return; }
    const seq = []; for (let s = Math.max(1, ficheSlot-4); s <= Math.min(Math.max(maxSlot, ficheSlot), ficheSlot+3); s++) seq.push(slotImage(s));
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
    const f = bySlot.get(ficheSlot); if (!f) return;
    if (!ficheFlagArmed){ ficheFlagArmed = true; $("fFlag").textContent = t("⚑ confirmer le signalement"); setTimeout(()=>{ ficheFlagArmed=false; $("fFlag").textContent=t("⚑ signaler"); }, 3000); return; }
    ficheFlagArmed = false; $("fFlag").textContent = t("⚑ signaler"); report(f);
  };
  $("fVideo").onclick = () => makeVideo(ficheSlot, null);
  function handleRoute(){
    const m = (location.hash.match(/^#pas-(\d+)$/) || location.pathname.match(/\/pas\/(\d+)\/?$/));
    if (!m) return;
    const s = +m[1];
    if (s >= 1 && (s <= maxSlot) && !$("ficheModal").classList.contains("open")) openFiche(s);
  }
  window.addEventListener("hashchange", handleRoute);

  /* ---------- VIDÉO VERTICALE 1080 × 1920 (stories Instagram) ---------- */
  async function makeVideo(slot, mineOverride){
    if (typeof MediaRecorder === "undefined"){ toast(t("Ton navigateur ne sait pas créer de vidéo. Essaie avec Chrome, Safari ou Firefox récents.")); return; }
    const btn = $("fVideo"); btn.disabled = true; btn.textContent = t("création de la vidéo…");
    const prog = $("vidProg"); prog.classList.remove("hidden"); prog.firstChild.style.width = "0";
    try {
      const f = bySlot.get(slot);
      const seq = [];
      const from = Math.max(1, slot - 7), to = mineOverride ? slot - 1 : slot;
      for (let s = from; s <= to; s++) seq.push(slotImage(s));
      if (mineOverride) mineOverride.forEach(p => seq.push(pxImage(p)));
      const loops = Math.max(2, Math.ceil(40 / seq.length));
      const W2 = 1080, H2 = 1920, cv = el("canvas",{width:W2,height:H2}), c = cv.getContext("2d");
      const small = el("canvas",{width:W,height:H}), sc = small.getContext("2d");
      try { await document.fonts.load("40px Silkscreen"); } catch(e){}
      const name = f ? (f.name || anon()) : ($("sig").value.trim() || anon());
      const draw = img => {
        sc.putImageData(img,0,0); c.imageSmoothingEnabled = false;
        c.drawImage(small, 0, 0, W2, H2);
        c.fillStyle = "rgba(20,17,26,.88)"; c.fillRect(0, H2-190, W2, 190);
        c.fillStyle = "#f4efe6"; c.font = "56px Silkscreen, monospace"; c.textBaseline = "middle";
        c.fillText("MOSAIC ARMY", 60, H2-125);
        c.fillStyle = "#ffc825"; c.font = "34px Silkscreen, monospace";
        c.fillText(t("pas n°{s} · par {name}", { s: slot, name }).slice(0, 40), 60, H2-62);
      };
      draw(seq[0]);
      const types = ["video/mp4;codecs=avc1.42E01E","video/mp4","video/webm;codecs=vp9","video/webm"];
      const type = types.find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
      const stream = cv.captureStream(FPS), rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 6e6 } : undefined);
      const chunks = []; rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      const done = new Promise(r => rec.onstop = r);
      rec.start();
      const total = seq.length * loops;
      for (let i = 0; i < total; i++){
        draw(seq[i % seq.length]);
        prog.firstChild.style.width = Math.round(100*(i+1)/total) + "%";
        await new Promise(r => setTimeout(r, 1000/FPS));
      }
      rec.stop(); await done;
      const mime = rec.mimeType || type || "video/webm", ext = mime.includes("mp4") ? "mp4" : "webm";
      const blob = new Blob(chunks, { type: mime.split(";")[0] });
      await B.saveFile(blob, `mosaic-army-pas-${slot}.${ext}`, `Mosaic Army — pas n°${slot}`);
      if (ext === "webm"){ $("fNote").textContent = t("Vidéo au format WebM : pour Instagram, ouvre-la depuis ton téléphone ou convertis-la en MP4."); $("fNote").classList.remove("hidden"); }
    } catch(e){
      if (e && e.name !== "AbortError") toast(t("La vidéo n'a pas pu être créée : {e}", { e: e.message || e }));
    } finally { btn.disabled = false; btn.textContent = t("vidéo pour Instagram"); prog.classList.add("hidden"); }
  }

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
    if (!mine.length){ toast(t("Ta frame est vide : dessine ton pas d'abord.")); return; }
    if (CONF.payment === "off"){ toast(t("Les contributions ne sont pas encore ouvertes. Reviens très vite !")); return; }
    if (!online){ toast(t("La marche ne répond pas pour l'instant, réessaie dans un instant.")); return; }
    let m = me();
    if (!(m.status === "reserved" && m.until > B.now() && m.n >= mine.length)) m = await reserve(mine.length, "user") || me();
    if (m.status === "queued"){ toast(m.position === 1 ? t("Tu es le prochain dans la file : tu pourras publier dès qu'une case se libère. Ton dessin est gardé.") : t("Tu es {n}e dans la file : tu pourras publier dès qu'une case se libère. Ton dessin est gardé.", { n: m.position }), 6000); return; }
    if (m.status !== "reserved" || m.n < mine.length){ toast(m.extendFailed ? t("Les cases qui suivent la tienne ont été prises : retire un pas de ta série ou publie-la en plusieurs fois.") : t("Impossible de réserver ta case pour l'instant, réessaie.")); return; }
    const a = m.start, z = a + mine.length - 1;
    $("mTitle").textContent = mine.length > 1 ? t("Tes pas dans la marche") : t("Ton pas dans la marche");
    $("mNum").textContent = mine.length > 1 ? t("Cases n°{a} à {z}", { a, z }) : t("Case n°{a}", { a });
    $("mPrice").textContent = euros(mine.length);
    $("mSig").textContent = $("sig").value.trim() || anon();
    $("confirm").textContent = CONF.payment === "mock" ? t("Simuler le paiement") : t("Payer {p}", { p: euros(mine.length) });
    const seq = contextSeq(a, 3, mine); let k=0;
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
    $("modal").classList.add("open"); (CONF.nft ? $("email") : $("confirm")).focus();
    const ts = await loadTurnstile();
    if (ts && tsWidget === null) tsWidget = ts.render("#ts", { sitekey: CONF.turnstileSiteKey, theme: "dark", callback: t => { tsToken = t; }, "expired-callback": () => { tsToken = ""; } });
  };
  function closePay(){ $("modal").classList.remove("open"); clearInterval(prevTimer); }
  $("cancel").onclick = closePay;
  $("modal").addEventListener("click", e => { if (e.target.id==="modal") closePay(); });

  function onPublished(n, slot, mine){
    snapshot(); px.fill(0); batch = []; saveBatch(); store.set("mosaic-draft", enc(px)); renderBatch(); refreshEditor();
    store.del("mosaic-pending");
    if (slot){ idx = Math.max(0, slot - 1); }
    setPlaying(true);
    toast(n > 1 ? t("Merci ! Tes {n} pas sont dans la marche.", { n }) + (CONF.nft ? t(" Tes NFT arrivent par e-mail.") : "")
                : t("Merci ! Ton pas est dans la marche.") + (CONF.nft ? t(" Ton NFT arrive par e-mail.") : ""), 6000);
    if (slot) setTimeout(() => { openFiche(slot + n - 1); $("fNote").textContent = t("Ton pas est dans la marche ! Crée sa vidéo pour la partager en story."); $("fNote").classList.remove("hidden"); }, 600);
  }
  $("confirm").onclick = async () => {
    const em = $("email").value.trim();
    if (CONF.nft && !em){ showErr(t("Indique ton e-mail pour recevoir ton NFT.")); $("email").focus(); return; }
    if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)){ showErr(t("Cet e-mail ne semble pas valide.")); $("email").focus(); return; }
    if (CONF.turnstileSiteKey && !tsToken){ showErr(t("Attends la vérification anti-robots juste au-dessus, puis réessaie.")); return; }
    showErr("");
    const btn=$("confirm"), label = btn.textContent; btn.disabled=true; btn.textContent=t("Un instant…");
    const mine = myFrames(), slot = me().start;
    try {
      const r = await B.publish({ frames: mine.map(enc), name: $("sig").value.trim().slice(0,24), email: em, turnstileToken: tsToken, start: slot });
      if (r.url){ store.set("mosaic-pending", JSON.stringify({ id: r.submissionId, n: mine.length, slot })); window.location.href = r.url; return; }
      closePay(); state.me = { status: "none" }; renderResv();
      onPublished(mine.length, r.slot || slot, mine);
    } catch(e){
      showErr(e.message);
      if (window.turnstile && tsWidget !== null){ window.turnstile.reset(tsWidget); tsToken = ""; }
    } finally { btn.disabled=false; btn.textContent=label; }
  };
  $("email").addEventListener("input", () => showErr(""));

  async function handleReturn(){
    const q = new URLSearchParams(location.search);
    const paid = q.get("paid"), cancelled = q.get("annule");
    if (paid || cancelled) history.replaceState(null, "", location.pathname + location.hash);
    if (cancelled){ toast(t("Paiement annulé : ton dessin t'attend toujours.")); return; }
    if (!paid || !/^[a-f0-9]{24}$/.test(paid) || !B.submissionStatus) return;
    let pend = {}; try { pend = JSON.parse(store.get("mosaic-pending") || "{}"); } catch(e){}
    const n = pend.n || Math.max(1, myFrames().length);
    toast(t("Paiement reçu, tes pas entrent dans la marche…"), 8000);
    for (let i=0;i<20;i++){
      try { const s = await B.submissionStatus(paid); if (s.status === "paid"){ onPublished(n, s.slot || pend.slot); return; } if (s.status === "expired"){ toast(t("Ce paiement a expiré. Ton dessin est toujours là.")); return; } } catch(e){}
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
    I18N.applyStatic();
    document.querySelectorAll(".langSw button").forEach(x => x.classList.toggle("on", x.dataset.lang === I18N.lang));
    document.querySelectorAll(".unitPrice").forEach(x => x.textContent = euros(1));
    $("emailField").classList.toggle("hidden", !CONF.nft);
    if (CONF.nftNote) $("emailNote").textContent = t(CONF.nftNote);
    $("mockNote").classList.toggle("hidden", CONF.payment !== "mock");
    if (CONF.mockText) $("mockNote").innerHTML = t(CONF.mockText);
    $("stripeNote").classList.toggle("hidden", CONF.payment !== "stripe");
    if (CONF.payment === "off") $("payNote").textContent = t("Les contributions ouvrent bientôt : tu peux déjà dessiner, ton dessin est gardé dans ce navigateur.");
    $("playBtn").textContent = playing ? t("❚❚ pause") : t("▶ lecture");
    if (!pvTimer) $("pvBtn").textContent = t("▶ jouer");
    setColor(color);
    renderBatch(); renderCounters(); drawLoop(); renderResv(); renderTop(); renderCredits(); refreshEditor();
    if ($("ficheModal").classList.contains("open")) openFiche(ficheSlot);
  }
  document.querySelectorAll(".langSw button").forEach(x => x.onclick = () => { I18N.set(x.dataset.lang, true); applyLang(); });

  /* ---------- DÉMARRAGE ---------- */
  applyLang();
  (async () => {
    try { CONF = Object.assign(CONF, await B.start({ onFrames, onState, onVotes })); }
    catch(e){ $("status").textContent = t("La marche ne répond pas pour l'instant…"); }
    if (!I18N.remembered() && CONF.country) I18N.set(I18N.detect(CONF.country));
    setupConsent(); applyLang();
    handleReturn(); handleRoute();
  })();
})();
