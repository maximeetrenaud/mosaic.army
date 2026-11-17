/* Mosaic Army — branchement du SITE EN LIGNE (api.php sur l'hébergement OVH). */
(() => {
  const STATE_MS = 10000, VOTES_MS = 60000, PAGE = 1000;
  let skew = 0, H = null, epoch = null, seq = 0, loading = false;
  const clientId = (() => {
    let c = null; try { c = localStorage.getItem("mosaic-client"); } catch(e){}
    if (!/^[a-zA-Z0-9]{16,40}$/.test(c || "")){ c = [...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,"0")).join(""); try { localStorage.setItem("mosaic-client", c); } catch(e){} }
    return c;
  })();
  async function api(path, body){
    const lang = window.I18N ? I18N.lang : "fr";
    const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json", "X-Lang": lang }, body: JSON.stringify(Object.assign({ clientId, lang }, body)) } : { cache: "no-store", headers: { "X-Lang": lang } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || (window.I18N ? I18N.t("La marche ne répond pas pour l'instant.") : "La marche ne répond pas pour l'instant.")), { status: r.status });
    return j;
  }
  const mapFrame = f => ({ id: f.id, slot: f.slot, t: f.t, name: f.name || "", rle: f.px, sub: f.sub });

  // téléchargement progressif : par pages de 1000, seulement ce qui est nouveau
  async function loadFrames(full){
    if (loading) return; loading = true;
    try {
      let after = full ? 0 : seq, first = true;
      for (;;){
        const r = await api(`/api/frames?epoch=${full ? "" : epoch}&after=${after}&limit=${PAGE}`);
        const replace = (full || r.full) && first;
        if (r.full && !full){ full = true; }
        epoch = r.epoch;
        H.onFrames(r.frames.map(mapFrame), replace);
        if (r.frames.length) after = Math.max(after, ...r.frames.map(f => f.seq));
        first = false;
        if (!r.more) { seq = Math.max(after, seq); break; }
      }
    } finally { loading = false; }
  }
  async function pollState(){
    try {
      const s = await api("/api/state?clientId=" + clientId);
      skew = (s.now || Date.now()) - Date.now();
      H.onState({ me: s.me, drawing: s.drawing, queueLen: s.queueLen, artists: s.artists });
      if (epoch === null || s.epoch !== epoch) await loadFrames(true);
      else if (s.seq > seq) await loadFrames(false);
    } catch(e){ /* nouvel essai au prochain tour */ }
  }
  async function pollVotes(){ try { H.onVotes(await api("/api/votes?clientId=" + clientId)); } catch(e){} }

  window.MosaicBackend = {
    now: () => Date.now() + skew,
    admin: null,
    async start(handlers){
      H = handlers;
      const conf = await api("/api/config");
      await pollState(); pollVotes();
      setInterval(() => { if (!document.hidden) pollState(); }, STATE_MS);
      setInterval(() => { if (!document.hidden) pollVotes(); }, VOTES_MS);
      document.addEventListener("visibilitychange", () => { if (!document.hidden) pollState(); });
      return conf;
    },
    async reserve(n){ const me = await api("/api/reserve", { n }); return me; },
    async release(){ try { await api("/api/release", {}); } catch(e){} },
    async publish({ frames, name, email, turnstileToken }){
      const r = await api("/api/checkout", { frames, name, email, turnstileToken });
      if (!r.url) setTimeout(pollState, 300);
      return r;
    },
    submissionStatus: id => api("/api/submission/" + id),
    async vote(id){ return api("/api/vote", { frameId: id }); },
    async report(id){ const r = await api("/api/report", { frameId: id }); if (r.hidden) setTimeout(() => loadFrames(true), 300); return r; },
    async saveFile(blob, filename, title){
      const file = new File([blob], filename, { type: blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })){
        try { await navigator.share({ files: [file], title }); return; } catch(e){ if (e.name === "AbortError") return; }
      }
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: filename });
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    },
    permalink: slot => `${location.origin}/pas/${slot}`,
    routeFor: slot => slot ? `/pas/${slot}` : "/",
  };
})();
