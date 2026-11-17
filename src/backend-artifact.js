/* Mosaic Army — branchement du PROTOTYPE (base partagée de Claude). Paiement simulé, pas de vrai NFT. */
(() => {
  const FMT = "v3", WINDOW = 8, RESV_MS = 5 * 60 * 1000, QUEUE_MS = 60 * 1000, HIDE_AT = 3;
  const ARTIFACT_URL = "https://claude.ai/artifact/HqrcssHYT1PSpkEhQDAMvp";
  let db = null, uid = null, H = null;
  let frameDocs = [], resvDocs = new Map(), voteDocs = [], reportDocs = [];
  const rid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  const err = m => new Error(window.I18N ? I18N.t(m) : m);

  /* ---------- calculs ---------- */
  function reportCounts(){ const m = new Map(); for (const d of reportDocs) for (const id of new Set(d.ids)) m.set(id, (m.get(id)||0)+1); return m; }
  function allFrames(){
    const rc = reportCounts(), out = [];
    for (const d of frameDocs) for (const it of d.items){
      const n = rc.get(it.id) || 0;
      out.push({ id: it.id, slot: it.slot, t: it.t, name: it.name, rle: it.px, sub: d.id, doc: d.id, reports: n, hidden: n >= HIDE_AT });
    }
    return out;
  }
  function liveSlots(){ const s = new Set(); for (const f of allFrames()) if (!f.hidden) s.add(f.slot); return s; }
  const active = r => r && r.until > Date.now();
  function reservedOthers(){ const occ = new Set();
    for (const [id, r] of resvDocs) if (id !== uid && active(r) && !r.queued) for (let k = 0; k < r.n; k++) occ.add(r.start + k);
    return occ; }
  function queueList(){ return [...resvDocs.entries()].filter(([, r]) => active(r) && r.queued).sort((a, b) => (a[1].qat - b[1].qat) || (a[0] < b[0] ? -1 : 1)); }
  function findStart(n, live, occ){
    const cands = []; for (let s = 1; cands.length < WINDOW; s++) if (!live.has(s)) cands.push(s);
    for (const c of cands){ let ok = true; for (let k = 0; k < n; k++){ const s = c + k; if (live.has(s) || occ.has(s)) { ok = false; break; } } if (ok) return c; }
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
    H.onState({ me: myState(), drawing: act.length, queueLen: queueList().length, artists: frameDocs.filter(d => d.items.length).length });
  }
  function emitFrames(){ if (H) H.onFrames(allFrames().map(f => Object.assign({}, f)), true); }
  function emitVotes(){
    if (!H) return;
    const counts = {}; let mine = [];
    for (const d of voteDocs){ const s = new Set(d.ids); for (const id of s) counts[id] = (counts[id]||0)+1; if (d.id === uid) mine = [...s]; }
    H.onVotes({ counts, mine });
  }

  /* ---------- réservation : fenêtre de 8 cases, trous d'abord, file d'attente ---------- */
  async function writeResv(v){ await db.doc("resv/" + uid).set(v); resvDocs.set(uid, v); }
  async function reserve(n){
    if (!db || !uid) throw err("Connecte-toi à claude.ai pour participer.");
    const now = Date.now(), mine = resvDocs.get(uid), live = liveSlots(), occ = reservedOthers();
    if (active(mine) && !mine.queued){
      let extendFailed = false, newN = n;
      if (n > mine.n){ for (let s = mine.start + mine.n; s < mine.start + n; s++) if (live.has(s) || occ.has(s)) { extendFailed = true; break; } }
      if (extendFailed) newN = mine.n;
      await writeResv({ start: mine.start, n: newN, at: mine.at, until: Math.max(mine.until, now + RESV_MS), queued: false, qat: 0 });
      emitState();
      return Object.assign(myState(), extendFailed ? { extendFailed: true } : {});
    }
    const myQat = active(mine) && mine.queued ? mine.qat : now;
    const ahead = queueList().filter(([id, r]) => id !== uid && r.qat < myQat);
    if (!ahead.length){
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
      const conf = { priceCents: 100, maxSeries: 12, payment: db ? "mock" : "off", nft: true, window: WINDOW,
        nftNote: "Prototype : ton e-mail n'est pas enregistré et aucun NFT n'est créé.",
        mockText: "<b>Prototype —</b> sur le vrai site, cette étape comprend la vérification anti-robots, le paiement sécurisé (Stripe) et l'envoi de ton NFT par e-mail (Crossmint). Ici, rien n'est encaissé." };
      if (!db){ H.onState({ me: { status: "none" } }); return conf; }
      db.collection("frames").onSnapshot(snap => {
        frameDocs = snap.docs.map(doc => ({ id: doc.id, items: ((doc.data()||{}).items || []).filter(it => it && it.fmt === FMT && typeof it.id === "string" && Number.isInteger(it.slot) && it.slot > 0 && typeof it.px === "string")
          .map(it => ({ id: it.id, slot: it.slot, t: +it.t || 0, name: typeof it.name === "string" ? it.name.slice(0,24) : "", px: it.px })) }));
        emitFrames(); emitState();
      }, () => {});
      db.collection("resv").onSnapshot(snap => {
        resvDocs = new Map(snap.docs.map(doc => { const v = doc.data() || {};
          return [doc.id, { start: v.start|0, n: Math.max(1, Math.min(24, v.n|0)), at: +v.at || 0, until: +v.until || 0, queued: !!v.queued, qat: +v.qat || 0 }]; }));
        emitState(); resolveConflicts();
      }, () => {});
      db.collection("votes").onSnapshot(snap => { voteDocs = snap.docs.map(doc => ({ id: doc.id, ids: ((doc.data()||{}).ids || []).filter(x => typeof x === "string").slice(0, 2000) })); emitVotes(); }, () => {});
      db.collection("reports").onSnapshot(snap => { reportDocs = snap.docs.map(doc => ({ id: doc.id, ids: ((doc.data()||{}).ids || []).filter(x => typeof x === "string").slice(0, 2000) })); emitFrames(); }, () => {});
      setInterval(emitState, 5000);
      return conf;
    },
    reserve,
    async release(){ if (db && uid){ try { await db.doc("resv/" + uid).delete(); resvDocs.delete(uid); emitState(); } catch(e){} } },
    async publish({ frames, name }){
      const m = myState();
      if (m.status !== "reserved" || m.n < frames.length) throw err("Ta case n'est plus réservée : reprends ton dessin pour en obtenir une nouvelle.");
      const live = liveSlots();
      for (let k = 0; k < frames.length; k++) if (live.has(m.start + k)) throw err("Une de tes cases vient d'être prise : réessaie, une nouvelle case va t'être donnée.");
      const ref = db.doc("frames/" + uid), cur = await ref.get();
      const items = cur.exists && Array.isArray(cur.data().items) ? cur.data().items.slice() : [];
      const now = Date.now();
      frames.forEach((px, k) => items.push({ id: rid(), px, name: (name || "").slice(0, 24), t: now, slot: m.start + k, fmt: FMT }));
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
    routeFor: slot => slot ? `#pas-${slot}` : location.pathname + location.search,
  };

  const adminApi = {
    isOwner: false,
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
