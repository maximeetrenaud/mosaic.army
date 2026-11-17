// Stockage dans un fichier JSON, écrit de façon atomique (fichier temporaire puis renommage).
// Suffisant pour un serveur unique ; à remplacer par une base de données si le site grossit beaucoup.
const fs = require("fs");
const path = require("path");

function createStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "db.json");
  let data = { version: 1, frames: [], submissions: {}, votes: {} };
  if (fs.existsSync(file)) {
    try { data = Object.assign(data, JSON.parse(fs.readFileSync(file, "utf8"))); }
    catch (e) { throw new Error(`Impossible de lire ${file} : ${e.message}. Corrige ou restaure le fichier avant de relancer.`); }
  }
  let timer = null;
  function saveNow() {
    clearTimeout(timer); timer = null;
    const tmp = file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  }
  return {
    get data() { return data; },
    /** Modifie les données puis enregistre tout de suite (pour les paiements, NFT, admin). */
    mutate(fn) { const r = fn(data); data.version++; saveNow(); return r; },
    /** Modifie puis enregistre dans la seconde (pour les votes, plus fréquents). */
    mutateSoon(fn) { const r = fn(data); data.version++; if (!timer) timer = setTimeout(saveNow, 1000); return r; },
    flush() { if (timer) saveNow(); },
  };
}

module.exports = { createStore };
