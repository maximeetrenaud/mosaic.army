// Création d'un NFT envoyé à une adresse e-mail via l'API Crossmint (même appel que l'ancienne version).
async function mintToEmail(cfg, { email, metadata }) {
  const base = cfg.baseUrl || (cfg.env === "production" ? "https://www.crossmint.com" : "https://staging.crossmint.com");
  const url = `${base}/api/2022-06-09/collections/${encodeURIComponent(cfg.collectionId || "default")}/nfts`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "x-api-key": cfg.apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ recipient: `email:${email}:${cfg.chain}`, metadata }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Crossmint ${res.status} : ${body.message || body.error || JSON.stringify(body).slice(0, 200)}`);
  return body; // { id, onChain: {...}, actionId, ... }
}

module.exports = { mintToEmail };
