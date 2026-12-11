<?php
// Tâche planifiée OVH (toutes les heures) : relance les NFT en attente et fait le ménage.
// Dans l'espace client OVH : Hébergement > Tâches planifiées - Cron > Ajouter, script : www/cron.php
declare(strict_types=1);
if (PHP_SAPI !== 'cli' && !defined('MA_ALLOW_WEB_CRON')) { http_response_code(403); exit; }
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/services.php';
require __DIR__ . '/lib/core.php';
require __DIR__ . '/lib/instagram.php';
require __DIR__ . '/lib/solana.php';
reconcile_stripe(30); // paiements Stripe dont le webhook n'est pas arrivé
cleanup();
backfill_avg(30000); // couleurs moyennes des anciens pas (vue mosaïque)
$n = run_nft(50);
echo date('c') . " — ménage fait, $n NFT créés\n";
