<?php
// Messages du serveur en anglais (le navigateur envoie sa langue dans l'en-tête X-Lang).
declare(strict_types=1);

function lang(): string {
    static $l = null;
    if ($l === null) $l = (($_SERVER['HTTP_X_LANG'] ?? '') === 'en') ? 'en' : 'fr';
    return $l;
}
/** Traduit un message (le français sert de clé). {x} est remplacé par $p['x']. */
function tr(string $fr, array $p = []): string {
    static $EN = [
        "La case n°{slot} a déjà été redessinée par quelqu'un d'autre." => "Square #{slot} has already been redrawn by someone else.",
        "Le paiement n'a pas pu démarrer, réessaie dans un instant." => "Payment couldn't start, please try again in a moment.",
        "Le paiement n'est pas encore configuré sur ce serveur." => "Payment isn't set up on this server yet.",
        "Cet e-mail ne semble pas valide." => "This email doesn't look valid.",
        "Dessin illisible." => "Unreadable drawing.",
        "Doucement avec les cœurs !" => "Easy on the hearts!",
        "Entre 1 et {n} pas par envoi." => "Between 1 and {n} steps per submission.",
        "Erreur serveur" => "Server error",
        "Identifiant invalide" => "Invalid identifier",
        "Indique ton e-mail pour recevoir ton NFT." => "Enter your email to receive your NFT.",
        "Introuvable" => "Not found",
        "Pas introuvable" => "Step not found",
        "Requête invalide" => "Invalid request",
        "Trop de requêtes, patiente un instant." => "Too many requests, please wait a moment.",
        "Trop de réservations depuis cette connexion." => "Too many reservations from this connection.",
        "Trop de signalements depuis cette connexion." => "Too many reports from this connection.",
        "Trop de tentatives, réessaie plus tard." => "Too many attempts, please try again later.",
        "Un des pas est vide." => "One of the steps is empty.",
        "Vérification anti-robots échouée, réessaie." => "Anti-bot check failed, please try again.",
        "Tu es dans la file d'attente : tu pourras publier dès qu'une case se libère." => "You're in the queue: you can publish as soon as a square frees up.",
        "Les cases qui suivent la tienne ont été prises : retire un pas de ta série ou publie-la en plusieurs fois." => "The squares after yours have been taken: remove a step from your series or publish it in several goes.",
        "mosaic.army — ton pas dans la marche" => "mosaic.army — your step in the walk",
        "mosaic.army — pas suivant de ta série" => "mosaic.army — next step of your series",
        "Accepte les conditions générales de vente pour continuer." => "Please accept the terms of sale to continue.",
        "Signe ton pas avec ton nom ou un pseudo : il apparaîtra dans la marche." => "Sign your step with your name or a nickname: it will appear in the walk.",
    ];
    $s = lang() === 'en' && isset($EN[$fr]) ? $EN[$fr] : $fr;
    foreach ($p as $k => $v) $s = str_replace('{' . $k . '}', (string) $v, $s);
    return $s;
}
/** Pays de la connexion, si Cloudflare (ou l'hébergeur) le fournit. */
function visitor_country(): string {
    foreach (['HTTP_CF_IPCOUNTRY', 'GEOIP_COUNTRY_CODE', 'HTTP_X_COUNTRY_CODE'] as $h) {
        $c = strtoupper(trim((string) ($_SERVER[$h] ?? '')));
        if (preg_match('/^[A-Z]{2}$/', $c) && $c !== 'XX' && $c !== 'T1') return $c;
    }
    return '';
}
