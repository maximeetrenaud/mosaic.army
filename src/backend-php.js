/* mosaic.army — branchement du SITE EN LIGNE (api.php sur l'hébergement OVH). */
(() => {
  // fréquence des mises à jour : 10 s pour qui dessine, 30 s pour qui regarde ; le serveur l'allonge en cas d'affluence
  let skew = 0, H = null, rev = 0, poll = [30000, 10000], meStatus = "none", polls = 0, pollTimer = null;
  const clientId = (() => {
    let c = null; try { c = localStorage.getItem("mosaic-client"); } catch(e){}
    if (!/^[a-zA-Z0-9]{16,40}$/.test(c || "")){ c = [...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,"0")).join(""); try { localStorage.setItem("mosaic-client", c); } catch(e){} }
    return c;
  })();
  async function api(path, body, cacheable){
    const lang = window.I18N ? I18N.lang : "fr";
    const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json", "X-Lang": lang }, body: JSON.stringify(Object.assign({ clientId, lang }, body)) } : { cache: cacheable ? "default" : "no-store", headers: { "X-Lang": lang } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || (window.I18N ? I18N.t("La marche ne répond pas pour l'instant.") : "La marche ne répond pas pour l'instant.")), { status: r.status });
    return j;
  }
  const loadImg = url => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error("image")); i.src = url; });

  function schedule(){ clearTimeout(pollTimer); pollTimer = setTimeout(async () => { if (!document.hidden) await pollState(); schedule(); }, meStatus === "none" ? poll[0] : poll[1]); }
  // une réservation vient de changer : on le note tout de suite (sinon le prochain appel, sans identifiant, la croirait perdue)
  function noteMe(me){ const was = meStatus; if (me && me.status) meStatus = me.status; if (was === "none" && meStatus !== "none") schedule(); return me; }
  async function pollState(){
    try {
      // l'identifiant n'est envoyé que si l'on dessine (ou de temps en temps) : sans lui, le serveur ne consulte pas les réservations
      const withMe = meStatus !== "none" || polls++ % 6 === 0;
      const s = await api("/api/state" + (withMe ? "?clientId=" + clientId : ""));
      if (!withMe) s.me = { status: "none" };
      meStatus = (s.me && s.me.status) || "none";
      if (Array.isArray(s.poll) && s.poll.length === 2) poll = s.poll.map(v => Math.min(120000, Math.max(5000, +v || 10000)));
      skew = (s.now || Date.now()) - Date.now(); rev = s.rev;
      H.onState({ me: s.me, drawing: s.drawing, queueLen: s.queueLen, artists: s.artists, live: s.live, maxSlot: s.maxSlot, rev: s.rev, nextSlot: s.nextSlot });
    } catch(e){ /* nouvel essai au prochain tour */ }
  }

  window.MosaicBackend = {
    now: () => Date.now() + skew,
    admin: null,
    async start(handlers){
      H = handlers;
      const conf = await api("/api/config");
      await pollState();
      schedule();
      document.addEventListener("visibilitychange", () => { if (!document.hidden) pollState(); });
      return conf;
    },
    // une tranche de 64 pas : leurs infos + la planche d'images (gardée en cache par le navigateur et Cloudflare)
    async getChunk(k, have){
      const j = await api(`/api/chunk/${k}?v=${rev}`, null, true);
      let img = null;
      if (j.frames.length) img = have && have.rev === j.rev && have.img ? have.img : await loadImg(`/chunks/${k}-${j.rev}.png`);
      return { rev: j.rev, img, frames: j.frames.map(f => ({ slot: f.slot, id: f.id, name: f.name || "", t: f.t, sub: f.sub, v: f.v || 0, c: f.c || "", h: f.h || 0, m: f.m || "", cl: f.cl || 0, i: f.i || 0 })) };
    },
    mosaicImage: () => loadImg(`/api/mosaic?v=${rev}`),
    top: async () => (await api("/api/top?limit=10", null, true)).top,
    topPage: (offset, limit) => api(`/api/top?offset=${offset}&limit=${limit}`, null, true),
    countries: () => api("/api/countries", null, true),
    credits: ({ after, q }) => api(`/api/credits?after=${after || 0}&q=${encodeURIComponent(q || "")}`),
    myVotes: async () => (await api("/api/votes?clientId=" + clientId)).mine,
    async reserve(n, relocate){ const me = await api("/api/reserve", { n, relocate: !!relocate }); return noteMe(me); },
    async release(){ try { await api("/api/release", {}); } catch(e){} },
    // la personne quitte le site : sa place se libère tout de suite (même si la page se ferme)
    releaseNow(){ try { navigator.sendBeacon("/api/release", new Blob([JSON.stringify({ clientId })], { type: "application/json" })); } catch(e){} },
    async cancelCheckout(submissionId){ try { await api("/api/checkout/cancel", { submissionId }); } catch(e){} },
    refresh(){ pollState(); },
    async publish({ frames, hist, lang, name, email, turnstileToken, cgv, newsletter, wallet, give, embedded }){
      const r = await api("/api/checkout", { lang: lang || "fr", frames, hist: hist || [], name, email, turnstileToken, cgv: !!cgv, newsletter: !!newsletter, wallet: wallet || "", give: !!give, embedded: !!embedded });
      if (!r.url && !r.clientSecret) setTimeout(pollState, 300);
      return r;
    },
    submissionStatus: id => api("/api/submission/" + id),
    // bêta : l'auteur corrige son pas (7 jours) ; « token » = lien de correction ouvert depuis l'admin
    fixInfo: (fid, token) => api("/api/fix/" + fid + "?clientId=" + clientId + (token ? "&token=" + encodeURIComponent(token) : "")),
    fixSave: (fid, px, token, hist) => api("/api/fix/" + fid, { px, token: token || "", hist: hist || "" }),
    // timelapse : l'historique d'un dessin, étape par étape
    hist: fid => api("/api/hist/" + fid),
    async vote(id){ return api("/api/vote", { frameId: id }); },
    interest: id => api("/api/interest", { frameId: id }),
    async report(id){ const r = await api("/api/report", { frameId: id }); if (r.hidden) setTimeout(pollState, 300); return r; },
    async saveFile(blob, filename, title, text){
      const file = new File([blob], filename, { type: blob.type });
      // la feuille de partage seulement sur téléphone / tablette (sur ordinateur, elle ne propose pas d'enregistrer) : ailleurs, téléchargement
      const touch = window.matchMedia && matchMedia("(hover: none) and (pointer: coarse)").matches;
      if (touch && navigator.canShare && navigator.canShare({ files: [file] })){
        try { await navigator.share(Object.assign({ files: [file], title }, text ? { text } : {})); return; } catch(e){ if (e.name === "AbortError") return; }
      }
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: filename });
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    },
    permalink: slot => `${location.origin}/pas/${slot}`,
    routeFor: slot => slot ? `/pas/${slot}` : "/",
    siteUrl: () => location.origin + (window.I18N && I18N.lang === "en" ? "/en" : ""),   // en anglais : l'aperçu du lien est en anglais
    galleryRoute: page => page ? `/galerie/${page}` : "/galerie",
  };
})();
