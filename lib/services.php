<?php
// Services externes : Stripe (paiement), Crossmint (NFT par e-mail), Cloudflare Turnstile (anti-robots), image PNG.
declare(strict_types=1);

function stripe_checkout(array $params): array {
    [$code, $body] = http_post((cfg('stripe.base_url') ?: 'https://api.stripe.com') . '/v1/checkout/sessions', http_build_query($params),
        ['Authorization: Bearer ' . cfg('stripe.secret_key'), 'Content-Type: application/x-www-form-urlencoded']);
    if ($code < 200 || $code >= 300) throw new RuntimeException('Stripe ' . $code . ' : ' . ($body['error']['message'] ?? 'erreur inconnue'));
    return $body;
}

/** Annule une session de paiement Stripe encore ouverte (la personne est revenue au dessin) : sa case se libère tout de suite. */
function stripe_expire(string $id): void {
    [$code, $body] = http_post((cfg('stripe.base_url') ?: 'https://api.stripe.com') . '/v1/checkout/sessions/' . rawurlencode($id) . '/expire', '',
        ['Authorization: Bearer ' . cfg('stripe.secret_key'), 'Content-Type: application/x-www-form-urlencoded']);
    if (($code < 200 || $code >= 300) && ($body['error']['code'] ?? '') !== 'checkout_session_expired') throw new RuntimeException('Stripe ' . $code . ' : ' . ($body['error']['message'] ?? 'erreur inconnue'));
}

/** Lit une session de paiement chez Stripe (pour vérifier un paiement sans attendre le webhook). */
function stripe_session(string $id): array {
    $ch = curl_init((cfg('stripe.base_url') ?: 'https://api.stripe.com') . '/v1/checkout/sessions/' . rawurlencode($id));
    curl_setopt_array($ch, [CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . cfg('stripe.secret_key')], CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_CONNECTTIMEOUT => 6]);
    $out = curl_exec($ch); $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE); $err = curl_error($ch); curl_close($ch);
    if ($out === false) throw new RuntimeException('Stripe injoignable : ' . $err);
    $body = json_decode((string) $out, true) ?? [];
    if ($code < 200 || $code >= 300) throw new RuntimeException('Stripe ' . $code . ' : ' . ($body['error']['message'] ?? 'erreur inconnue'));
    return $body;
}

/** Vérifie la signature d'un webhook Stripe. Renvoie l'événement décodé ou lève une exception. */
function stripe_verify(string $raw, ?string $header, string $secret, int $tolerance = 300): array {
    if (!$header) throw new RuntimeException('Signature absente');
    $t = null; $sigs = [];
    foreach (explode(',', $header) as $kv) {
        [$k, $v] = array_pad(explode('=', $kv, 2), 2, '');
        if ($k === 't') $t = $v; elseif ($k === 'v1') $sigs[] = $v;
    }
    if (!$t || !$sigs) throw new RuntimeException('Signature mal formée');
    if (abs(time() - (int) $t) > $tolerance) throw new RuntimeException('Signature trop ancienne');
    $expected = hash_hmac('sha256', $t . '.' . $raw, $secret);
    foreach ($sigs as $s) if (hash_equals($expected, $s)) return json_decode($raw, true) ?? [];
    throw new RuntimeException('Signature invalide');
}

function crossmint_mint(string $email, array $metadata, string $wallet = ''): array {
    $base = cfg('crossmint.base_url') ?: (cfg('crossmint.env') === 'production' ? 'https://www.crossmint.com' : 'https://staging.crossmint.com');
    $chain = nft_chain();
    if (cfg('crossmint.env') === 'production' && $chain === 'polygon-amoy') $chain = 'polygon';   // ancien réglage de test
    if (cfg('crossmint.env') !== 'production' && $chain === 'polygon') $chain = 'polygon-amoy';
    $url = rtrim($base, '/') . '/api/2022-06-09/collections/' . rawurlencode(nft_collection()) . '/nfts';
    $metadata = with_royalty($metadata, $chain);
    if ($wallet === '' && str_starts_with($chain, 'solana')) $wallet = custody_wallet();   // pas d'adresse : gardé par l'éditeur, réclamable 1 an
    [$code, $body] = http_post($url, json_encode(['recipient' => ($wallet !== '' && str_starts_with($chain, 'solana')) ? "$chain:$wallet" : "email:$email:$chain", 'metadata' => $metadata, 'sendNotification' => !($wallet !== '' && str_starts_with($chain, 'solana'))], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        ['x-api-key: ' . cfg('crossmint.api_key'), 'Content-Type: application/json']);
    if ($code < 200 || $code >= 300) throw new RuntimeException('Crossmint ' . $code . ' : ' . substr((string) ($body['message'] ?? $body['error'] ?? json_encode($body)), 0, 200));
    return $body;
}

/** Met à jour les métadonnées (dont l'image) d'un NFT déjà créé : correction par l'auteur pendant la bêta, ou retrait par la modération. */
function crossmint_edit(string $nftId, array $metadata): array {
    $base = cfg('crossmint.base_url') ?: (cfg('crossmint.env') === 'production' ? 'https://www.crossmint.com' : 'https://staging.crossmint.com');
    $url = rtrim($base, '/') . '/api/2022-06-09/collections/' . rawurlencode(nft_collection()) . '/nfts/' . rawurlencode($nftId);
    [$code, $body] = http_call('PATCH', $url, json_encode(['metadata' => with_royalty($metadata, nft_chain()), 'reuploadLinkedFiles' => true], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        ['x-api-key: ' . cfg('crossmint.api_key'), 'Content-Type: application/json']);
    if ($code < 200 || $code >= 300) throw new RuntimeException('Crossmint ' . $code . ' : ' . substr((string) ($body['message'] ?? $body['error'] ?? json_encode($body)), 0, 200));
    return is_array($body) ? $body : [];
}
/** Infos d'un NFT créé : l'adresse sur la blockchain (onChain.mintHash) sert aux liens vers les places de marché. */
function crossmint_get(string $nftId): array {
    $base = cfg('crossmint.base_url') ?: (cfg('crossmint.env') === 'production' ? 'https://www.crossmint.com' : 'https://staging.crossmint.com');
    $url = rtrim($base, '/') . '/api/2022-06-09/collections/' . rawurlencode(nft_collection()) . '/nfts/' . rawurlencode($nftId);
    [$code, $body] = http_call('GET', $url, null, ['x-api-key: ' . cfg('crossmint.api_key')]);
    if ($code < 200 || $code >= 300) throw new RuntimeException('Crossmint ' . $code);
    return is_array($body) ? $body : [];
}
/** Royalties sur les reventes (Solana : réglées sur chaque NFT, dans ses métadonnées ; les marketplaces peuvent ne pas les payer). */
function with_royalty(array $metadata, string $chain): array {
    $bps = (int) cfg('royalty_bps', 1000); $rw = (string) cfg('royalty_wallet', '3Kn7fjXq8eh7fHcsq2PQ5sD7mA7cKsijYTKb4vgVo6My');
    if ($bps > 0 && $rw !== '' && str_starts_with($chain, 'solana')) {
        $metadata['seller_fee_basis_points'] = min($bps, 10000);
        $metadata['properties'] = ['creators' => [['address' => $rw, 'share' => 100]]];
    }
    return $metadata;
}

/** Détruit un NFT déjà envoyé (retrait d'un contenu contraire aux règles, prévu dans les CGV). Irréversible. */
function crossmint_burn(string $nftId): array {
    $base = cfg('crossmint.base_url') ?: (cfg('crossmint.env') === 'production' ? 'https://www.crossmint.com' : 'https://staging.crossmint.com');
    $url = rtrim($base, '/') . '/api/2022-06-09/collections/' . rawurlencode(nft_collection()) . '/nfts/' . rawurlencode($nftId);
    [$code, $body] = http_call('DELETE', $url, null, ['x-api-key: ' . cfg('crossmint.api_key')]);
    if ($code < 200 || $code >= 300) throw new RuntimeException('Crossmint ' . $code . ' : ' . substr((string) ($body['message'] ?? $body['error'] ?? json_encode($body)), 0, 200));
    return $body;
}

function turnstile_ok($token, string $ip): bool {
    $secret = cfg('turnstile.secret_key');
    if (!$secret) return true;
    if (!is_string($token) || $token === '') return false;
    try {
        [, $body] = http_post('https://challenges.cloudflare.com/turnstile/v0/siteverify',
            http_build_query(['secret' => $secret, 'response' => $token, 'remoteip' => $ip]), ['Content-Type: application/x-www-form-urlencoded']);
        return !empty($body['success']);
    } catch (Throwable $e) { log_line('Turnstile injoignable : ' . $e->getMessage()); return false; }
}

/** Image PNG d'une frame, agrandie en pixels nets (1080 × 1920). Sans bibliothèque graphique. */
function frame_png(array $px, int $scale = MA_SCALE): string {
    $pal = palette(); $raw = '';
    for ($y = 0; $y < MA_H; $y++) {
        $row = "\0";
        for ($x = 0; $x < MA_W; $x++) { $c = $pal[$px[$y * MA_W + $x]]; $row .= str_repeat(chr($c[0]) . chr($c[1]) . chr($c[2]), $scale); }
        $raw .= str_repeat($row, $scale);
    }
    $chunk = fn(string $type, string $data) => pack('N', strlen($data)) . $type . $data . pack('N', crc32($type . $data));
    return "\x89PNG\r\n\x1a\n"
        . $chunk('IHDR', pack('NNCCCCC', MA_W * $scale, MA_H * $scale, 8, 2, 0, 0, 0))
        . $chunk('IDAT', gzcompress($raw, 9))
        . $chunk('IEND', '');
}

/** GIF animé d'une série de pas (en boucle), agrandi en pixels nets. Sans bibliothèque graphique. */
function series_gif(array $frames, int $scale = 6, int $delayCs = 13): string {
    $pal = palette(); $bits = 1; while ((1 << $bits) < count($pal)) $bits++; $bits = max(2, $bits);
    $size = 1 << $bits; $ct = '';
    for ($i = 0; $i < $size; $i++) { $c = $pal[$i] ?? [0, 0, 0]; $ct .= chr($c[0]) . chr($c[1]) . chr($c[2]); }
    $w = MA_W * $scale; $h = MA_H * $scale;
    $out = 'GIF89a' . pack('vv', $w, $h) . chr(0x80 | (($bits - 1) << 4) | ($bits - 1)) . "\0\0" . $ct
         . "\x21\xFF\x0BNETSCAPE2.0\x03\x01\x00\x00\x00";   // boucle infinie
    foreach ($frames as $px) {
        $idx = '';
        for ($y = 0; $y < MA_H; $y++) {
            $row = '';
            for ($x = 0; $x < MA_W; $x++) $row .= str_repeat(chr($px[$y * MA_W + $x]), $scale);
            $idx .= str_repeat($row, $scale);
        }
        $data = gif_lzw($idx, $bits);
        $out .= "\x21\xF9\x04\x04" . pack('v', $delayCs) . "\0\0"
              . "\x2C" . pack('vvvv', 0, 0, $w, $h) . "\0" . chr($bits);
        foreach (str_split($data, 255) as $blk) $out .= chr(strlen($blk)) . $blk;
        $out .= "\0";
    }
    return $out . ';';
}
/** Compression LZW du format GIF (codes de taille variable, au plus 12 bits). */
function gif_lzw(string $idx, int $min): string {
    $clear = 1 << $min; $eoi = $clear + 1;
    $out = ''; $acc = 0; $nb = 0;
    $emit = function (int $code, int $size) use (&$out, &$acc, &$nb) {
        $acc |= $code << $nb; $nb += $size;
        while ($nb >= 8) { $out .= chr($acc & 0xFF); $acc >>= 8; $nb -= 8; }
    };
    $reset = function () use (&$dict, &$next, &$size, $clear, $min) {
        $dict = []; for ($i = 0; $i < $clear; $i++) $dict[chr($i)] = $i;
        $next = $clear + 2; $size = $min + 1;
    };
    $dict = []; $next = 0; $size = 0; $reset();
    $emit($clear, $size);
    $cur = $idx[0]; $len = strlen($idx);
    for ($i = 1; $i < $len; $i++) {
        $k = $cur . $idx[$i];
        if (isset($dict[$k])) { $cur = $k; continue; }
        $emit($dict[$cur], $size);
        if ($next < 4096) { $dict[$k] = $next++; if ($next > (1 << $size) && $size < 12) $size++; }
        else { $emit($clear, $size); $reset(); }
        $cur = $idx[$i];
    }
    $emit($dict[$cur], $size); $emit($eoi, $size);
    if ($nb > 0) $out .= chr($acc & 0xFF);
    return $out;
}

/** PNG RGBA à partir de lignes déjà prêtes (chaque ligne = largeur × 4 octets). */
function png_rgba(int $w, int $h, array $rows): string {
    $raw = '';
    foreach ($rows as $r) $raw .= "\0" . $r;
    $chunk = fn(string $type, string $data) => pack('N', strlen($data)) . $type . $data . pack('N', crc32($type . $data));
    return "\x89PNG\r\n\x1a\n"
        . $chunk('IHDR', pack('NNCCCCC', $w, $h, 8, 6, 0, 0, 0))
        . $chunk('IDAT', gzcompress($raw, 6))
        . $chunk('IEND', '');
}
