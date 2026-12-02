# mosaic.army

Une œuvre d'art interactive qui ne sera jamais finie : un robot marche, et chacun de ses pas est dessiné en pixel art par une personne différente. Chaque pas coûte 2 € et devient le NFT de son auteur, envoyé par e-mail.

Cette version est faite pour un **hébergement web classique OVH** (offre Perso ou Pro) : PHP + MySQL, aucun serveur à gérer.

## Ce que fait le site

- **Header plein écran** : la marche tourne en boucle à 8 images/seconde. Elle démarre sur les derniers pas ; une frise permet de parcourir toute la marche, avec pause et pas à pas.
- **Compteurs vivants** : nombre de pas, d'artistes et de personnes qui dessinent en ce moment.
- **Cases fixes** : chaque case de la marche a sa pose de 1 à 8, pour toujours. Une case pas encore dessinée (ou abandonnée) montre le robot en gris, jusqu'à ce que quelqu'un la reprenne.
- **8 personnes à la fois** : chaque nouvel arrivant reçoit la plus petite case libre parmi les 8 premières cases non dessinées (les trous d'abord). Au-delà, **file d'attente** (« tu es 2e »), on peut s'entraîner en attendant.
- **Réservation** : la case reste à toi tant que tu dessines, et se libère après 5 minutes d'inactivité. Pendant le paiement, elle reste bloquée.
- **Éditeur pixel art** : grille 54 × 96 (export 1080 × 1920), 64 couleurs, crayon, gomme, ligne, rectangle, pot de peinture, pipette, miroir, déplacement d'un pixel, annuler/rétablir. **Zoom à deux doigts** sur téléphone.
- **Calque** des 1 à 3 pas précédents, **guide robot** dans la pose de la case, et **aperçu** du mouvement avant de payer.
- **Séries** : jusqu'à 12 pas d'affilée, payés en une fois. Dès 3 pas, **mode libre** (danse, saut…), à condition de revenir à la pose du guide.
- **Paiement Stripe** : les pas n'entrent dans la marche qu'une fois le paiement confirmé.
- **NFT par e-mail via Crossmint** : un NFT par pas (« mosaic.army — Pas n°124 »), avec relances automatiques. L'e-mail est effacé dès que les NFT sont envoyés.
- **Fiche de chaque pas** à l'adresse `/pas/124` : auteur, date, mouvement, lien à copier.
- **Vidéo verticale pour Instagram** (1080 × 1920) : générée dans le navigateur depuis la fiche d'un pas, avec partage direct sur téléphone.
- **Coups de cœur** (un par personne et par pas), **top 12** et **crédits**.
- **Signalement** : un pas signalé 3 fois est masqué (le robot reprend sa place) en attendant ta décision dans l'admin.
- **Anti-robots** Cloudflare Turnstile, **admin** sur `/admin`, **statistiques** Google Tag Manager avec bandeau de cookies.
- **Français / anglais** : sélecteur FR | EN en haut à droite (le choix est mémorisé). Au premier passage, le site s'affiche en français pour une connexion française (DOM-TOM compris) et en anglais ailleurs. Le pays est fourni par **Cloudflare** : sans Cloudflare devant le site, c'est la langue du navigateur qui décide. Le paiement Stripe et les messages du serveur suivent la langue choisie.

**Tenue de charge** : la page ne télécharge que les nouveaux pas (par paquets de 1000) et ne décode en mémoire que ce qu'elle affiche ; elle interroge le serveur toutes les 10 secondes, et le serveur garde ses réponses communes en cache quelques secondes. Pour un lancement avec du monde, prends l'offre Pro plutôt que Perso et mets Cloudflare (gratuit) devant le site.

## Tenir un million de pas
La page ne télécharge jamais toute la marche. Elle charge des tranches de 64 pas : une planche d'images (`/chunks/N-R.png`) et leurs infos (`/api/chunk/N`). Elle prépare la tranche suivante pendant la lecture. Les planches portent leur numéro de version dans l'adresse, donc Cloudflare et les navigateurs peuvent les garder en cache pour toujours. Les crédits, les coups de cœur et la page admin sont découpés en pages, avec une recherche par nom ou par numéro. La section « La marche entière » montre tous les pas sur une carte zoomable : de loin, un point de couleur par pas ; de près, les vrais dessins.
Après une mise à jour depuis une ancienne version, la base est convertie toute seule à la première visite. Les couleurs de la mosaïque pour les anciens pas sont calculées petit à petit, par la tâche planifiée `cron.php` ou à la première demande de la mosaïque.

## Pays et galerie
Chaque pas garde le pays d'où il a été payé (le code à deux lettres envoyé par Cloudflare, jamais l'adresse IP). Le pays s'affiche sur la fiche, dans les crédits, dans la galerie, et il est ajouté aux attributs du NFT. La section « Les pays qui marchent » classe les 12 pays les plus actifs (mise à jour toutes les 5 minutes). Sans Cloudflare devant le site, le pays reste vide : il faut donc garder l'étape Cloudflare de la mise en ligne. À mentionner dans la politique de confidentialité.
La galerie (`/galerie`, ou `/galerie/12` pour le 12e paquet) montre les pas 8 par 8 — un cycle de marche complet, animé à côté — avec un cœur sous chaque dessin. On y navigue avec les flèches, au clavier, en glissant sur mobile, au hasard, ou en tapant un numéro de pas. Le mode « les plus aimés » parcourt le classement des cœurs, toujours 8 par 8.

## Pages légales et phase de test
Les mentions légales, les conditions de vente et la page de confidentialité (`/mentions-legales`, `/cgv`, `/confidentialite`, en français et en anglais) prennent les informations de l'éditrice dans la rubrique `legal` de `config.php` : rien de personnel n'est écrit dans le code publié. Tant qu'une information manque, la page affiche « à compléter ». Avant de payer, le visiteur doit cocher la case qui accepte les conditions et renonce au droit de rétractation (contenu numérique fourni tout de suite) ; le serveur refuse le paiement sans elle.
Pendant la phase de test, la page admin propose « Remettre la marche à zéro » (taper EFFACER) : tout est effacé pour repartir d'une marche vierge. Ce bouton disparaît dès que la clé Stripe est une clé `sk_live_` ou que Crossmint est en `production`.

## Les fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `admin.html`, `shared.js` | les pages du site (`index.html` est généré depuis `src/`) |
| `src/` | les sources de la page et le script qui la génère (`src/i18n.js` contient les textes anglais) |
| `api.php`, `lib/` | la partie serveur (paiement, NFT, base de données) |
| `cron.php` | la tâche planifiée (relances de NFT, ménage) |
| `config.example.php` | modèle de configuration → à copier en `config.php` |
| `.htaccess`, `.ovhconfig` | réglages Apache et PHP pour OVH |
| `data/` | journal et images des NFT (créé automatiquement) |
| `dev-router.php` | pour essayer le site sur ton ordinateur |

## Mettre en ligne chez OVH

1. **Base de données** — Espace client OVH > Web Cloud > Hébergements > ton hébergement > onglet *Bases de données* > *Créer une base de données* (MySQL). Note le serveur, le nom, l'utilisateur et le mot de passe.
2. **Configuration** — Copie `config.example.php` en `config.php` et remplis :
   - `public_url` : ton adresse, par ex. `https://mosaic.army` ;
   - `db` : les infos de la base de l'étape 1 (`driver` = `mysql`) ;
   - `admin_password` : un mot de passe d'au moins 12 caractères.
   Les tables se créent toutes seules à la première visite.
3. **Envoi des fichiers** — Envoie tout le dossier dans le dossier `www` de l'hébergement, par FTP (FileZilla) ou avec la fonction *Git* de l'hébergement OVH reliée à ton dépôt GitHub. `config.php` n'est pas dans Git : envoie-le à part, par FTP.
4. **PHP** — `.ovhconfig` demande PHP 8.3. Vérifie dans l'onglet *Informations générales* que la version est bien prise en compte.
5. **https** — Active le certificat SSL (gratuit, onglet *Informations générales*), puis décommente les deux lignes « https obligatoire » dans `.htaccess`.
6. **Tâche planifiée** — Onglet *Tâches planifiées - Cron* > *Ajouter une planification* : commande `www/cron.php`, langage PHP 8.3, fréquence toutes les heures. Elle relance les NFT en attente et fait le ménage. Les NFT partent en général tout de suite après le paiement, la tâche n'est qu'un filet de sécurité.
7. **Stripe**
   - Mets ta clé secrète dans `stripe.secret_key`.
   - Dans Stripe > Développeurs > Webhooks, ajoute le point de terminaison `https://ton-site/api/stripe/webhook` avec les événements `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` et `checkout.session.expired`.
   - Copie le secret de signature (`whsec_...`) dans `stripe.webhook_secret`.
   - Commence avec les clés **test** et la carte 4242 4242 4242 4242, puis passe aux clés **live**.
8. **Crossmint**
   - Crée une clé API serveur dans la console Crossmint (d'abord en staging) et mets-la dans `crossmint.api_key`.
   - En test : `env` = `staging`, `chain` = `polygon-amoy`. Vérifie que les e-mails de NFT arrivent bien.
   - Pour les vrais NFT : crée une collection en production dans la console Crossmint, puis `env` = `production`, `chain` (polygon, base ou zora) et `collection_id`.
9. **Cloudflare** (conseillé, gratuit) — fais passer ton nom de domaine par Cloudflare : il protège le site, l'accélère et indique le pays de chaque visiteur, ce qui permet d'afficher la bonne langue. Si tu l'utilises, mets `'trust_proxy' => true` dans `config.php`.
10. **Turnstile** (conseillé) — crée un widget dans Cloudflare et remplis `turnstile.site_key` et `turnstile.secret_key`.
11. **Vérification** — ouvre `https://ton-site/admin` : la ligne de configuration indique le mode de paiement, le réseau NFT et l'adresse publique.

## Essayer sur ton ordinateur

Il faut PHP 8.1 ou plus récent.

```bash
cp config.example.php config.php
# dans config.php : 'db' => ['driver' => 'sqlite'], 'payment_mode' => 'mock', et un admin_password
php -S localhost:8000 dev-router.php
```

Ouvre http://localhost:8000 (le site) et http://localhost:8000/admin. En mode `mock`, les paiements sont simulés.

## Sauvegardes

L'œuvre, c'est la base de données. Chez OVH, les sauvegardes de la base se font depuis l'onglet *Bases de données* (bouton *…* > *Créer une sauvegarde*). Pense à en télécharger une régulièrement.

## Ce qui a changé par rapport à la première version

- Format vertical 1080 × 1920, nouvel éditeur, guide robot généré (plus d'images de planche de walk cycle).
- PHP + MySQL pour l'hébergement OVH classique, à la place de Node.
- Les pas sont publiés **après** confirmation du paiement par Stripe (webhook signé), plus avant.
- NFT : vraie adresse d'image, un NFT par pas, file d'attente avec relances, suivi dans l'admin.
- Admin : plus de mot de passe par défaut dans le code, protection contre les essais répétés, retrait réversible.
- Votes : un cœur par personne et par pas.
- Plus de vidéo générée : l'animation est dessinée directement dans le navigateur.
- La modération automatique par IA n'est pas reprise.
