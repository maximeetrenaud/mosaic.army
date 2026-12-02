/* mosaic.army — branchement du PROTOTYPE (base partagée de Claude). Paiement simulé, pas de vrai NFT. */
(() => {
  const FMT = "v3", WINDOW = 8, RESV_MS = 5 * 60 * 1000, QUEUE_MS = 60 * 1000, HIDE_AT = 3;
  const ARTIFACT_URL = "https://claude.ai/artifact/HqrcssHYT1PSpkEhQDAMvp";
  let db = null, uid = null, H = null;
  let frameDocs = [], resvDocs = new Map(), voteDocs = [], reportDocs = [], revN = 1;
  const M = () => window.Mosaic;
  // prototype : pas d'adresse IP ici, on prend la région réglée dans le navigateur (fr-FR → France)
  const myCountry = () => { try { const r = new Intl.Locale(navigator.language || "").maximize().region; return /^[A-Z]{2}$/.test(r || "") ? r : ""; } catch(e){ return ""; } };
  const rid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  const err = m => new Error(window.I18N ? I18N.t(m) : m);

  /* ---------- calculs ---------- */
  function reportCounts(){ const m = new Map(); for (const d of reportDocs) for (const id of new Set(d.ids)) m.set(id, (m.get(id)||0)+1); return m; }
  function allFrames(){
    const rc = reportCounts(), out = [];
    for (const d of frameDocs) for (const it of d.items){
      const n = rc.get(it.id) || 0;
      out.push({ id: it.id, slot: it.slot, t: it.t, name: it.name, rle: it.px, sub: d.id, doc: d.id, reports: n, hidden: n >= HIDE_AT, c: it.c || "" });
    }
    return out;
  }
  function liveSlots(){ const s = new Set(); for (const f of allFrames()) if (!f.hidden) s.add(f.slot); return s; }
  // pas visibles, un par case (le plus ancien gagne)
  function liveBySlot(){ const m = new Map(); for (const f of allFrames()){ if (f.hidden) continue; const c = m.get(f.slot); if (!c || f.t < c.t) m.set(f.slot, f); } return m; }
  function voteCounts(){ const c = new Map(); for (const d of voteDocs) for (const id of new Set(d.ids)) c.set(id, (c.get(id)||0)+1); return c; }
  const active = r => r && r.until > Date.now();
  function reservedOthers(){ const occ = new Set();
    for (const [id, r] of resvDocs) if (id !== uid && active(r) && !r.queued) for (let k = 0; k < r.n; k++) occ.add(r.start + k);
    return occ; }
  function queueList(){ return [...resvDocs.entries()].filter(([, r]) => active(r) && r.queued).sort((a, b) => (a[1].qat - b[1].qat) || (a[0] < b[0] ? -1 : 1)); }
  // première place libre pour n pas (les trous d'abord) ; avec `pose`, une place qui commence sur cette pose, au besoin au bout de la marche
  function findStart(n, live, occ, pose){
    const free = c => { for (let k = 0; k < n; k++){ const s = c + k; if (live.has(s) || occ.has(s)) return false; } return true; };
    const poseOf = s => (s - 1) % 8;
    const cands = []; for (let s = 1; cands.length < WINDOW; s++) if (!live.has(s)) cands.push(s);
    for (const c of cands) if ((pose == null || poseOf(c) === pose) && free(c)) return c;
    // les 8 premières places sont prises : on n'attend jamais, on dessine plus loin
    let s = 1; if (pose != null) while (poseOf(s) !== pose) s++;
    for (let i = 0; i < 100000; i++, s += (pose == null ? 1 : 8)) if (free(s)) return s;
    return null;
  }
  function myState(){
    const r = resvDocs.get(uid);
    if (!active(r)) return r && !r.queued ? { status: "reserved", start: r.start, n: r.n, until: r.until } : { status: "none" };
    if (r.queued){ const q = queueList(); return { status: "queued", position: q.findIndex(([id]) => id === uid) + 1 || q.length + 1 }; }
    return { status: "reserved", start: r.start, n: r.n, until: r.until };
  }
  function emitState(){
    if (!H) return;
    const act = [...resvDocs.entries()].filter(([id, r]) => id !== uid && active(r) && !r.queued);
    const live = liveSlots(); let max = 0; for (const x of live) if (x > max) max = x;
    H.onState({ me: myState(), drawing: act.length, queueLen: queueList().length, artists: frameDocs.filter(d => d.items.length).length,
      live: live.size, maxSlot: max, rev: revN, nextSlot: findStart(1, live, reservedOthers()) || max + 1 });
  }
  const changed = () => { revN++; sheets.clear(); emitState(); };

  /* ---------- tranches de 64 pas, fabriquées ici à partir de la base ---------- */
  const sheets = new Map();
  function buildChunk(k){
    const { W, H: Hh, CHUNK, SHEET_COLS, RGB, dec } = M();
    const by = liveBySlot(), votes = voteCounts(), frames = [];
    const cv = document.createElement("canvas"); cv.width = SHEET_COLS * W; cv.height = CHUNK / SHEET_COLS * Hh;
    const ctx = cv.getContext("2d");
    for (let i = 0; i < CHUNK; i++){
      const slot = k * CHUNK + i + 1, f = by.get(slot); if (!f) continue;
      frames.push({ slot, id: f.id, name: f.name, t: f.t, sub: f.sub, v: votes.get(f.id) || 0, c: f.c });
      const p = dec(f.rle) || new Uint8Array(W * Hh), d = new ImageData(W, Hh);
      for (let n = 0; n < W * Hh; n++){ const c = RGB[p[n]] || [255,255,255]; d.data[n*4] = c[0]; d.data[n*4+1] = c[1]; d.data[n*4+2] = c[2]; d.data[n*4+3] = 255; }
      ctx.putImageData(d, (i % SHEET_COLS) * W, Math.floor(i / SHEET_COLS) * Hh);
    }
    return { rev: revN, frames, img: frames.length ? cv : null };
  }
  function mosaicCanvas(){
    const { W, H: Hh, N, CHUNK, SHEET_COLS, MOSAIC_COLS, RGB, dec } = M();
    const by = liveBySlot(); let max = 0; for (const x of by.keys()) if (x > max) max = x;
    const chunks = Math.max(1, Math.ceil(max / CHUNK)), rowsPer = CHUNK / SHEET_COLS;
    const cv = document.createElement("canvas"); cv.width = MOSAIC_COLS * SHEET_COLS; cv.height = Math.ceil(chunks / MOSAIC_COLS) * rowsPer;
    const d = new ImageData(cv.width, cv.height);
    for (const [slot, f] of by){
      const p = dec(f.rle); let r = 0, g = 0, b = 0, n = 0;
      if (p) for (let i = 0; i < N; i++) if (p[i]){ const c = RGB[p[i]]; r += c[0]; g += c[1]; b += c[2]; n++; }
      const k = Math.floor((slot - 1) / CHUNK), i = (slot - 1) % CHUNK;
      const x = (k % MOSAIC_COLS) * SHEET_COLS + i % SHEET_COLS, y = Math.floor(k / MOSAIC_COLS) * rowsPer + Math.floor(i / SHEET_COLS), o = (y * cv.width + x) * 4;
      d.data[o] = n ? r / n : 255; d.data[o+1] = n ? g / n : 255; d.data[o+2] = n ? b / n : 255; d.data[o+3] = 255;
    }
    cv.getContext("2d").putImageData(d, 0, 0);
    return cv;
  }

  /* ---------- réservation : fenêtre de 8 cases, trous d'abord, file d'attente ---------- */
  async function writeResv(v){ await db.doc("resv/" + uid).set(v); resvDocs.set(uid, v); }
  async function reserve(n, relocate){
    if (!db || !uid) throw err("Connecte-toi à claude.ai pour participer.");
    const now = Date.now(), mine = resvDocs.get(uid), live = liveSlots(), occ = reservedOthers();
    if (active(mine) && !mine.queued){
      let extendFailed = false, newN = n;
      if (n > mine.n){ for (let s = mine.start + mine.n; s < mine.start + n; s++) if (live.has(s) || occ.has(s)) { extendFailed = true; break; } }
      let start = mine.start, moved = false;
      if (extendFailed && relocate){ const to = findStart(n, live, occ, (mine.start - 1) % 8); if (to){ start = to; extendFailed = false; moved = true; } }
      if (extendFailed) newN = mine.n;
      await writeResv({ start, n: newN, at: mine.at, until: Math.max(mine.until, now + RESV_MS), queued: false, qat: 0 });
      emitState();
      return Object.assign(myState(), extendFailed ? { extendFailed: true } : {}, moved ? { moved: true } : {});
    }
    const myQat = active(mine) && mine.queued ? mine.qat : now;
    const ahead = queueList().filter(([id, r]) => id !== uid && r.qat < myQat);
    { // plus de file d'attente : il y a toujours une place, au besoin plus loin dans la marche
      const start = findStart(n, live, occ);
      if (start){ await writeResv({ start, n, at: now, until: now + RESV_MS, queued: false, qat: 0 }); emitState(); return myState(); }
    }
    await writeResv({ start: 0, n, at: now, until: now + QUEUE_MS, queued: true, qat: myQat });
    emitState();
    return myState();
  }
  // deux personnes ont pris la même case au même instant : la plus récente se décale
  let fixing = false;
  async function resolveConflicts(){
    const mine = resvDocs.get(uid);
    if (fixing || !active(mine) || mine.queued) return;
    for (const [id, r] of resvDocs){
      if (id === uid || !active(r) || r.queued) continue;
      const overlap = r.start < mine.start + mine.n && mine.start < r.start + r.n;
      const theyWin = r.at < mine.at || (r.at === mine.at && id < uid);
      if (overlap && theyWin){ fixing = true; try { resvDocs.delete(uid); await reserve(mine.n); } finally { fixing = false; } return; }
    }
  }

  window.MosaicBackend = {
    now: () => Date.now(),
    admin: null,
    async start(handlers){
      H = handlers;
      const [d, user] = await Promise.all([claude.use("db"), claude.use("user")]);
      db = d;
      if (user){ try { uid = await user.id(); const owner = await user.isOwner(); if (owner) this.admin = adminApi; adminApi.isOwner = owner; } catch(e){} }
      const conf = { priceCents: 200, priceNextCents: 100, maxSeries: 12, payment: db ? "mock" : "off", nft: true, window: WINDOW,
        nftNote: "Prototype : ton e-mail n'est pas enregistré et aucun NFT n'est créé.",
        mockText: "<b>Prototype —</b> sur le vrai site, cette étape comprend la vérification anti-robots, le paiement sécurisé (Stripe) et l'envoi de ton NFT par e-mail (Crossmint). Ici, rien n'est encaissé." };
      if (!db){ H.onState({ me: { status: "none" } }); return conf; }
      db.collection("frames").onSnapshot(snap => {
        frameDocs = snap.docs.map(doc => ({ id: doc.id, items: ((doc.data()||{}).items || []).filter(it => it && it.fmt === FMT && typeof it.id === "string" && Number.isInteger(it.slot) && it.slot > 0 && typeof it.px === "string")
          .map(it => ({ id: it.id, slot: it.slot, t: +it.t || 0, name: typeof it.name === "string" ? it.name.slice(0,24) : "", px: it.px, c: /^[A-Z]{2}$/.test(it.c || "") ? it.c : "" })) }));
        changed();
      }, () => {});
      db.collection("resv").onSnapshot(snap => {
        resvDocs = new Map(snap.docs.map(doc => { const v = doc.data() || {};
          return [doc.id, { start: v.start|0, n: Math.max(1, Math.min(24, v.n|0)), at: +v.at || 0, until: +v.until || 0, queued: !!v.queued, qat: +v.qat || 0 }]; }));
        emitState(); resolveConflicts();
      }, () => {});
      db.collection("votes").onSnapshot(snap => { voteDocs = snap.docs.map(doc => ({ id: doc.id, ids: ((doc.data()||{}).ids || []).filter(x => typeof x === "string").slice(0, 2000) })); changed(); }, () => {});
      db.collection("reports").onSnapshot(snap => { reportDocs = snap.docs.map(doc => ({ id: doc.id, ids: ((doc.data()||{}).ids || []).filter(x => typeof x === "string").slice(0, 2000) })); changed(); }, () => {});
      setInterval(emitState, 5000);
      return conf;
    },
    async getChunk(k){ const key = k + ":" + revN; if (!sheets.has(key)) sheets.set(key, buildChunk(k)); return sheets.get(key); },
    async mosaicImage(){ return mosaicCanvas(); },
    async top(){ return (await this.topPage(0, 12)).top; },
    async topPage(offset, limit){
      const by = liveBySlot(), votes = voteCounts();
      const all = [...by.values()].map(f => ({ slot: f.slot, id: f.id, name: f.name, v: votes.get(f.id) || 0, c: f.c })).filter(x => x.v > 0).sort((a, b) => b.v - a.v || a.slot - b.slot);
      return { top: all.slice(offset, offset + limit), more: all.length > offset + limit };
    },
    async countries(){
      const m = new Map(); for (const f of liveBySlot().values()) if (f.c) m.set(f.c, (m.get(f.c) || 0) + 1);
      const top = [...m.entries()].map(([c, n]) => ({ c, n })).sort((a, b) => b.n - a.n || (a.c < b.c ? -1 : 1));
      return { countries: top.length, top: top.slice(0, 12) };
    },
    async credits({ after, q }){
      let list = [...liveBySlot().values()].sort((a, b) => a.slot - b.slot).map(f => ({ slot: f.slot, name: f.name, t: f.t, sub: f.sub, c: f.c }));
      q = (q || "").trim();
      if (/^\d+$/.test(q)){ after = +q - 1; q = ""; }
      if (q){ const l = q.toLowerCase(); return { items: list.filter(f => f.name.toLowerCase().startsWith(l)).slice(0, 200), next: null }; }
      list = list.filter(f => f.slot > (after || 0));
      return list.length > 300 ? { items: list.slice(0, 300), next: list[299].slot } : { items: list, next: null };
    },
    async myVotes(){ return (voteDocs.find(d => d.id === uid) || { ids: [] }).ids; },
    reserve,
    async release(){ if (db && uid){ try { await db.doc("resv/" + uid).delete(); resvDocs.delete(uid); emitState(); } catch(e){} } },
    async publish({ frames, name }){
      if (!(name || "").trim()) throw err("Signe ton pas avec ton nom ou un pseudo : il apparaîtra dans la marche.");
      const m = myState();
      if (m.status !== "reserved" || m.n < frames.length) throw err("Ta case n'est plus réservée : reprends ton dessin pour en obtenir une nouvelle.");
      const live = liveSlots();
      for (let k = 0; k < frames.length; k++) if (live.has(m.start + k)) throw err("Une de tes cases vient d'être prise : réessaie, une nouvelle case va t'être donnée.");
      const ref = db.doc("frames/" + uid), cur = await ref.get();
      const items = cur.exists && Array.isArray(cur.data().items) ? cur.data().items.slice() : [];
      const now = Date.now();
      frames.forEach((px, k) => items.push({ id: rid(), px, name: (name || "").slice(0, 24), t: now, slot: m.start + k, fmt: FMT, c: myCountry() }));
      try { await ref.set({ items }); }
      catch(e){ throw err(e && e.code === "quota_exceeded" ? "Ta part de la marche est pleine pour ce prototype." : e && e.code === "invalid_argument" ? "Ton accès ne permet pas de publier (il faut être contributeur)." : "La publication a échoué, réessaie."); }
      await this.release();
      return { ok: true, slot: m.start };
    },
    async vote(id){
      if (!db || !uid) throw err("Connecte-toi pour donner un cœur.");
      const mine = new Set((voteDocs.find(d => d.id === uid) || { ids: [] }).ids);
      const on = !mine.has(id); if (on) mine.add(id); else mine.delete(id);
      await db.doc("votes/" + uid).set({ ids: [...mine].slice(-2000) });
      let count = 0; for (const d of voteDocs) if (d.id !== uid && d.ids.includes(id)) count++;
      return { on, count: count + (on ? 1 : 0) };
    },
    async report(id){
      if (!db || !uid) throw err("Connecte-toi pour signaler un pas.");
      const mine = new Set((reportDocs.find(d => d.id === uid) || { ids: [] }).ids);
      mine.add(id);
      await db.doc("reports/" + uid).set({ ids: [...mine].slice(-2000) });
      const n = reportCounts().get(id) || 0;
      return { count: n, hidden: n >= HIDE_AT };
    },
    async saveFile(blob, filename){
      const dl = await claude.use("downloads");
      if (!dl) throw err("le téléchargement n'est pas disponible ici");
      await dl.save({ filename, data: blob });
    },
    permalink: slot => `${ARTIFACT_URL}#pas-${slot}`,
    siteUrl: () => ARTIFACT_URL,
    routeFor: slot => slot ? `#pas-${slot}` : location.pathname + location.search,
    galleryRoute: page => page ? `#galerie-${page}` : "#galerie",
  };

  const adminApi = {
    isOwner: false,
    async list(){ const votes = voteCounts();
      return allFrames().map(f => Object.assign({ v: votes.get(f.id) || 0 }, f)).sort((a,b)=>(b.hidden?1:0)-(a.hidden?1:0) || (b.reports||0)-(a.reports||0) || b.t-a.t); },
    async remove(id){
      const f = allFrames().find(x => x.id === id); if (!f) throw err("Pas introuvable");
      const ref = db.doc("frames/" + f.doc), cur = await ref.get();
      const items = cur.exists && Array.isArray(cur.data().items) ? cur.data().items.filter(it => !(it && it.id === id)) : [];
      await ref.set({ items });
    },
    async restore(id){
      for (const d of reportDocs) if (d.ids.includes(id)) await db.doc("reports/" + d.id).set({ ids: d.ids.filter(x => x !== id) });
    },
  };
})();
