# Mosaic Army

Une œuvre d'art interactive qui ne sera jamais finie : un personnage marche, et chacun de ses pas est dessiné en pixel art par une personne différente. Chaque pas coûte 1 € et devient le NFT de son auteur, envoyé par e-mail.

## Ce que fait le site

- **Header plein écran** : la marche tourne en boucle, avec pause, pas à pas et vitesse de 1 à 30 images/seconde.
- **Éditeur pixel art** : grille 54 × 96 (export 1080 × 1920), palette de 64 couleurs, crayon, gomme, pot de peinture, pipette, annuler/rétablir.
- **Guide de marche** : un bonhomme bâton en 8 poses, plus le pas précédent en calque.
- **Réservation** : ton numéro est bloqué 20 minutes pendant que tu dessines (prolongeable), puis pendant le paiement.
- **Séries** : jusqu'à 12 pas d'affilée, payés en une fois. Dès 3 pas, **mode libre** : danse, saut… à condition de revenir à la pose du guide à la fin.
- **Paiement Stripe** (page de paiement hébergée par Stripe) : les pas n'entrent dans la marche qu'une fois le paiement confirmé.
- **NFT par e-mail via Crossmint** : un NFT par pas, créé après le paiement, avec relances automatiques en cas de panne. L'e-mail est effacé dès que les NFT sont envoyés.
- **Coups de cœur** (un par personne et par pas), **top 12** et **crédits**.
- **Anti-robots** Cloudflare Turnstile.
- **Admin** sur `/admin` : retirer ou remettre un pas, relancer un NFT, suivre les paiements.
- **Statistiques** Google Tag Manager, chargées seulement si le visiteur accepte les cookies.

Le serveur n'a **aucune dépendance** : il suffit de Node 18 ou plus récent, pas besoin de `npm install`.

## Essayer sur ton ordinateur

```bash
cp .env.example .env
# dans .env : PAYMENT_MODE=mock et ADMIN_PASSWORD=un-mot-de-passe-long
node server.js
```

Ouvre http://localhost:3012 (le site) et http://localhost:3012/admin (l'admin). En mode `mock`, les paiements sont simulés.

## Mettre en ligne

1. **Serveur** : un VPS avec Node 18+, derrière nginx (ou Caddy) en https. Lance `node server.js` avec un gestionnaire comme `pm2` pour qu'il redémarre tout seul.
2. **`.env`** : remplis `PUBLIC_URL` (ton adresse https), `ADMIN_PASSWORD`, et `TRUST_PROXY=1` si tu es derrière nginx.
3. **Stripe**
   - Mets ta clé secrète dans `STRIPE_SECRET_KEY`.
   - Dans Stripe > Développeurs > Webhooks, ajoute le point de terminaison `https://ton-site/api/stripe/webhook` avec les événements `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` et `checkout.session.expired`.
   - Copie le secret de signature (`whsec_...`) dans `STRIPE_WEBHOOK_SECRET`.
   - Commence avec les clés **test** et la carte 4242 4242 4242 4242, puis passe aux clés **live**.
4. **Crossmint**
   - Crée une clé API serveur dans la console Crossmint (d'abord en staging) et mets-la dans `CROSSMINT_API_KEY`.
   - En test : `CROSSMINT_ENV=staging`, `CROSSMINT_CHAIN=polygon-amoy`. Vérifie que les e-mails de NFT arrivent bien.
   - Pour les vrais NFT : crée une collection en production dans la console Crossmint, puis `CROSSMINT_ENV=production`, `CROSSMINT_CHAIN` (polygon, base ou zora) et `CROSSMINT_COLLECTION_ID`.
   - `PUBLIC_URL` doit être une adresse https publique : c'est là que les NFT vont chercher leur image (`/frames/<id>.png`, 1080 × 1920).
5. **Turnstile** : crée un widget dans Cloudflare et remplis `TURNSTILE_SITE_KEY` et `TURNSTILE_SECRET_KEY`.
6. **Statistiques** : `GTM_ID` (un bandeau de consentement s'affiche automatiquement).

## Données

Tout est enregistré dans `data/db.json` (pas publiés, paiements, votes) et `data/png/` (images des NFT). **Sauvegarde le dossier `data/` régulièrement** : c'est l'œuvre. Ce dossier n'est jamais publié sur GitHub.

## Ce qui a changé par rapport à la première version

- Format vertical 1080 × 1920, nouvel éditeur, guide généré (plus d'images de planche de walk cycle).
- Les pas sont publiés **après** confirmation du paiement par Stripe (webhook signé), plus avant.
- NFT : vraie adresse d'image, un NFT par pas, file d'attente avec relances, suivi dans l'admin.
- Admin : plus de mot de passe par défaut dans le code, protection contre les essais répétés, retrait réversible.
- Votes : un cœur par personne et par pas.
- Plus de vidéo générée par ffmpeg : l'animation est dessinée directement dans le navigateur.
- La modération automatique par IA n'est pas reprise.
