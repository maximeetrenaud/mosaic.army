<?php
// Copie ce fichier en config.php et remplis-le. Ne publie JAMAIS config.php (il contient tes clés secrètes).
return [
    // Adresse publique du site, en https (liens Stripe et images des NFT)
    'public_url' => 'https://mosaic.army',
    // Prix en centimes : le premier pas d'une série (200 = 2 €), puis chaque pas suivant de la même série (100 = 1 €)
    'price_cents' => 200,
    'price_next_cents' => 100,
    'max_series' => 12,
    // Nombre de personnes qui peuvent dessiner en même temps (au-delà : file d'attente)
    'window' => 8,
    // Un pas signalé ce nombre de fois est masqué en attendant ta décision dans /admin
    'report_hide' => 3,

    // Base de données. Chez OVH : Hébergement > Bases de données (les infos de connexion y sont).
    'db' => [
        'driver' => 'mysql',          // 'mysql' chez OVH ; 'sqlite' pour essayer sur ton ordinateur
        'host' => 'xxxxxx.mysql.db',  // nom du serveur de la base, donné par OVH
        'port' => 3306,
        'name' => 'mosaicarmy',
        'user' => 'mosaicarmy',
        'password' => '',
    ],

    // E-mails aux acheteurs (lien pour récupérer le NFT, etc.), envoyés depuis la boîte nft@ créée chez OVH.
    // Mets ici le mot de passe de cette boîte : sans lui, le site utilise l'envoi de l'hébergement, qui arrive plus souvent en spam.
    'mail' => [
        'from' => 'nft@mosaic.army',
        'smtp' => ['host' => 'smtp.mail.ovh.net', 'port' => 465, 'user' => 'nft@mosaic.army', 'pass' => ''],
    ],

    // Instagram (publications validées dans l'admin) : compte professionnel + application Meta « Instagram API with Instagram Login ».
    // user_id = l'identifiant du compte Instagram ; token = le jeton d'accès (renouvelé tout seul ensuite). Laisse vide pour désactiver.
    'instagram' => ['user_id' => '', 'token' => ''],

    // Admin (page /admin) : 12 caractères minimum, sinon l'admin reste désactivé
    'admin_password' => '',

    // Paiement Stripe : clés test (sk_test_…) pour essayer, puis clés live (sk_live_…)
    'stripe' => [
        'secret_key' => '',
        'publishable_key' => '',      // pk_test_… / pk_live_… (même compte que la clé secrète) : paiement dans une fenêtre au-dessus du site
        'webhook_secret' => '',       // whsec_… (Stripe > Développeurs > Webhooks)
    ],
    // Pour essayer sans Stripe : 'mock' (paiements simulés — jamais en production)
    'payment_mode' => '',

    // Anti-robots Cloudflare Turnstile (facultatif mais conseillé)
    'turnstile' => ['site_key' => '', 'secret_key' => ''],

    // NFT par e-mail via Crossmint
    'crossmint' => [
        'api_key' => '',
        'env' => 'staging',           // 'staging' = test (NFT sans valeur) ; 'production' = vrais NFT
        'chain' => 'solana',          // 'solana' (≈ 0,02 $ par NFT, test et production) ou 'polygon' (≈ 0,10 $)
        'collection_id' => '',        // vide = collection créée d'office ; ou l'identifiant de ta propre collection « mosaic.army »
    ],

    // Pages légales (mentions légales, CGV, confidentialité) : ces informations sont affichées publiquement sur le site
    'legal' => [
        'name' => '',          // ton nom (ou celui de ton entreprise)
        'status' => 'entrepreneur individuel (micro-entreprise)',
        'address' => '',       // adresse professionnelle (ou de domiciliation)
        'siret' => '',
        'email' => '',         // adresse de contact affichée
        'mediator' => '',      // médiateur de la consommation : nom + site web (obligatoire pour vendre aux particuliers)
        'vat_number' => '',           // n° de TVA intracommunautaire (facultatif), ex. FR12345678901
        'vat_exempt' => true,  // true = « TVA non applicable, art. 293 B du CGI » (franchise en base de TVA)
    ],

    // Statistiques Google Tag Manager (chargées seulement si le visiteur accepte les cookies)
    'gtm_id' => 'GTM-K92HQ25S',

    // Mettre true seulement si le site est derrière Cloudflare ou un proxy
    'trust_proxy' => false,
];
