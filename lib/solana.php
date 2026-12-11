<?php
/* ---------- NFT compressés créés directement par le site, sur Solana (sans Crossmint) ----------
   Tout est écrit en PHP, sans bibliothèque : base58, adresses dérivées (PDA), transactions signées (ed25519 via sodium),
   appels RPC. La collection (norme Token Metadata) et le registre (arbre Bubblegum v1) appartiennent au portefeuille
   du site ; chaque NFT est créé directement dans le portefeuille de son propriétaire. Les métadonnées (nom, image…)
   sont servies par le site : une correction de dessin met l'image à jour sans transaction. */

const SOL_SYSTEM   = '11111111111111111111111111111111';
const SOL_TOKEN    = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const SOL_ATA      = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const SOL_TM       = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';
const SOL_BGUM     = 'BGUMAp9Gq7iTEuizy4pqaxsTyUCBK68MDfK752saRPUY';
const SOL_CMPR     = 'cmtDvXumGCrqC1Age74AVPhSRVXJMd8PJS91L8KbNCK';
const SOL_NOOP     = 'noopb9bkMVfRPU8AsbpTUg8AQkHtKwMYZiFUjNRtMmV';
const SOL_RENT     = 'SysvarRent111111111111111111111111111111111';
// registre : 8 192 NFT (profondeur 13, tampon 32, « canopy » 7)
const SOL_TREE_DEPTH = 13, SOL_TREE_BUFFER = 32, SOL_TREE_CANOPY = 7;

/* ---------- base58 ---------- */
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58enc(string $bin): string {
    $bytes = array_values(unpack('C*', $bin) ?: []); $zeros = 0;
    while ($zeros < count($bytes) && $bytes[$zeros] === 0) $zeros++;
    $digits = [];
    foreach ($bytes as $b) {
        $carry = $b;
        for ($j = 0; $j < count($digits); $j++) { $carry += $digits[$j] << 8; $digits[$j] = $carry % 58; $carry = intdiv($carry, 58); }
        while ($carry > 0) { $digits[] = $carry % 58; $carry = intdiv($carry, 58); }
    }
    $s = str_repeat('1', $zeros);
    for ($i = count($digits) - 1; $i >= 0; $i--) $s .= B58[$digits[$i]];
    return $s;
}
function b58dec(string $s): string {
    $bytes = []; $zeros = 0;
    while ($zeros < strlen($s) && $s[$zeros] === '1') $zeros++;
    for ($i = 0; $i < strlen($s); $i++) {
        $v = strpos(B58, $s[$i]); if ($v === false) throw new InvalidArgumentException('adresse base58 invalide');
        $carry = $v;
        for ($j = 0; $j < count($bytes); $j++) { $carry += $bytes[$j] * 58; $bytes[$j] = $carry & 0xff; $carry >>= 8; }
        while ($carry > 0) { $bytes[] = $carry & 0xff; $carry >>= 8; }
    }
    return str_repeat("\0", $zeros) . pack('C*', ...array_reverse($bytes));
}
function sol_pk(string $b58): string { $b = b58dec($b58); if (strlen($b) !== 32) throw new InvalidArgumentException("adresse Solana invalide : $b58"); return $b; }

/* ---------- « ce point est-il sur la courbe ed25519 ? » (pour les adresses dérivées), d'après TweetNaCl ---------- */
function gf_(array $a = []): array { $r = array_fill(0, 16, 0); foreach ($a as $i => $v) $r[$i] = $v; return $r; }
function gf_car(array &$o): void {
    $c = 1;
    for ($i = 0; $i < 16; $i++) { $v = $o[$i] + $c + 65535; $c = $v >> 16; $o[$i] = $v - ($c << 16); }
    $o[0] += $c - 1 + 37 * ($c - 1);
}
function gf_add(array $a, array $b): array { $o = []; for ($i = 0; $i < 16; $i++) $o[$i] = $a[$i] + $b[$i]; return $o; }
function gf_sub(array $a, array $b): array { $o = []; for ($i = 0; $i < 16; $i++) $o[$i] = $a[$i] - $b[$i]; return $o; }
function gf_mul(array $a, array $b): array {
    $t = array_fill(0, 31, 0);
    for ($i = 0; $i < 16; $i++) { $ai = $a[$i]; for ($j = 0; $j < 16; $j++) $t[$i + $j] += $ai * $b[$j]; }
    for ($i = 0; $i < 15; $i++) $t[$i] += 38 * $t[$i + 16];
    $o = array_slice($t, 0, 16); gf_car($o); gf_car($o); return $o;
}
function gf_pack(array $n): string {
    $t = $n; gf_car($t); gf_car($t); gf_car($t);
    for ($j = 0; $j < 2; $j++) {
        $m = array_fill(0, 16, 0);
        $m[0] = $t[0] - 0xffed;
        for ($i = 1; $i < 15; $i++) { $m[$i] = $t[$i] - 0xffff - (($m[$i - 1] >> 16) & 1); $m[$i - 1] &= 0xffff; }
        $m[15] = $t[15] - 0x7fff - (($m[14] >> 16) & 1);
        $b = ($m[15] >> 16) & 1; $m[14] &= 0xffff;
        if (1 - $b) $t = $m;
    }
    $o = ''; for ($i = 0; $i < 16; $i++) $o .= chr($t[$i] & 0xff) . chr(($t[$i] >> 8) & 0xff);
    return $o;
}
function gf_pow2523(array $i): array { $c = $i; for ($a = 250; $a >= 0; $a--) { $c = gf_mul($c, $c); if ($a !== 1) $c = gf_mul($c, $i); } return $c; }
function sol_on_curve(string $p): bool {
    static $D = [0x78a3, 0x1359, 0x4dca, 0x75eb, 0xd8ab, 0x4141, 0x0a4d, 0x0070, 0xe898, 0x7779, 0x4079, 0x8cc7, 0xfe73, 0x2b6f, 0x6cee, 0x5203];
    static $I = [0xa0b0, 0x4a0e, 0x1b27, 0xc4ee, 0xe478, 0xad2f, 0x1806, 0x2f43, 0xd7a7, 0x3dfb, 0x0099, 0x2b4d, 0xdf0b, 0x4fc1, 0x2480, 0x2b83];
    $one = gf_([1]);
    $y = []; for ($i = 0; $i < 16; $i++) $y[$i] = ord($p[2 * $i]) + (ord($p[2 * $i + 1]) << 8); $y[15] &= 0x7fff;
    $num = gf_mul($y, $y);
    $den = gf_mul($num, $D);
    $num = gf_sub($num, $one);
    $den = gf_add($one, $den);
    $den2 = gf_mul($den, $den); $den4 = gf_mul($den2, $den2); $den6 = gf_mul($den4, $den2);
    $t = gf_mul(gf_mul($den6, $num), $den);
    $t = gf_pow2523($t);
    $t = gf_mul(gf_mul(gf_mul($t, $num), $den), $den);
    $x = gf_mul($t, $den);
    $chk = gf_mul(gf_mul($x, $x), $den);
    if (gf_pack($chk) !== gf_pack($num)) $x = gf_mul($x, $I);
    $chk = gf_mul(gf_mul($x, $x), $den);
    return gf_pack($chk) === gf_pack($num);
}

/* ---------- adresses dérivées (PDA) ---------- */
function sol_pda(array $seeds, string $programB58): array {
    $prog = sol_pk($programB58);
    for ($bump = 255; $bump >= 0; $bump--) {
        $h = hash('sha256', implode('', $seeds) . chr($bump) . $prog . 'ProgramDerivedAddress', true);
        if (!sol_on_curve($h)) return [b58enc($h), $bump];
    }
    throw new RuntimeException('adresse dérivée introuvable');
}
function sol_ata(string $owner, string $mint): string { return sol_pda([sol_pk($owner), sol_pk(SOL_TOKEN), sol_pk($mint)], SOL_ATA)[0]; }
function sol_tm_metadata(string $mint): string { return sol_pda(['metadata', sol_pk(SOL_TM), sol_pk($mint)], SOL_TM)[0]; }
function sol_tm_edition(string $mint): string { return sol_pda(['metadata', sol_pk(SOL_TM), sol_pk($mint), 'edition'], SOL_TM)[0]; }
function sol_tree_config(string $tree): string { return sol_pda([sol_pk($tree)], SOL_BGUM)[0]; }
function sol_bgum_signer(): string { return sol_pda(['collection_cpi'], SOL_BGUM)[0]; }
function sol_asset_id(string $tree, int $leaf): string { return sol_pda(['asset', sol_pk($tree), pack('P', $leaf)], SOL_BGUM)[0]; }

/* ---------- encodage (borsh) ---------- */
function bs_str(string $s): string { return pack('V', strlen($s)) . $s; }
function bs_bool(bool $b): string { return $b ? "\1" : "\0"; }
function sol_shortvec(int $n): string { $o = ''; do { $b = $n & 0x7f; $n >>= 7; if ($n) $b |= 0x80; $o .= chr($b); } while ($n); return $o; }
function anchor_disc(string $name): string { return substr(hash('sha256', "global:$name", true), 0, 8); }

/* ---------- transactions ---------- */
/** $ixs = [['program' => b58, 'keys' => [[b58, signer, writable], …], 'data' => bin], …] ; $signers = [b58 => secret 64 octets] */
function sol_tx(array $ixs, string $payer, array $signers, string $blockhash): string {
    $meta = [$payer => [true, true]];
    foreach ($ixs as $ix) {
        foreach ($ix['keys'] as [$k, $s, $w]) { $m = $meta[$k] ?? [false, false]; $meta[$k] = [$m[0] || $s, $m[1] || $w]; }
        if (!isset($meta[$ix['program']])) $meta[$ix['program']] = [false, false];
    }
    $groups = [[], [], [], []];
    foreach ($meta as $k => [$s, $w]) { if ($k === $payer) continue; $groups[$s ? ($w ? 0 : 1) : ($w ? 2 : 3)][] = $k; }
    $keys = array_merge([$payer], ...$groups);
    $idx = array_flip($keys);
    $nSig = 1 + count($groups[0]) + count($groups[1]);
    $msg = chr($nSig) . chr(count($groups[1])) . chr(count($groups[3])) . sol_shortvec(count($keys));
    foreach ($keys as $k) $msg .= sol_pk($k);
    $msg .= sol_pk($blockhash) . sol_shortvec(count($ixs));
    foreach ($ixs as $ix) {
        $msg .= chr($idx[$ix['program']]) . sol_shortvec(count($ix['keys']));
        foreach ($ix['keys'] as [$k]) $msg .= chr($idx[$k]);
        $msg .= sol_shortvec(strlen($ix['data'])) . $ix['data'];
    }
    $sigs = '';
    for ($i = 0; $i < $nSig; $i++) {
        if (!isset($signers[$keys[$i]])) throw new RuntimeException('signature manquante pour ' . $keys[$i]);
        $sigs .= sodium_crypto_sign_detached($msg, $signers[$keys[$i]]);
    }
    $tx = sol_shortvec($nSig) . $sigs . $msg;
    if (strlen($tx) > 1232) throw new RuntimeException('transaction trop grande (' . strlen($tx) . ' octets)');
    return base64_encode($tx);
}

/* ---------- réseau ---------- */
function sol_mainnet(): bool { return meta_get('sol_mainnet') === 1; }
function sol_net(): string { return sol_mainnet() ? 'mainnet' : 'devnet'; }
function sol_rpc_url(): string {
    $hk = sol_helius_key();
    return sol_mainnet() ? (string) cfg('solana.rpc_mainnet', $hk !== '' ? "https://mainnet.helius-rpc.com/?api-key=$hk" : 'https://api.mainnet-beta.solana.com')
                         : (string) cfg('solana.rpc_devnet', $hk !== '' ? "https://devnet.helius-rpc.com/?api-key=$hk" : 'https://api.devnet.solana.com');
}
/** Clé Helius (gratuite) : nécessaire pour transférer un NFT compressé (preuve de Merkle, « DAS »). Dans config.php : 'solana' => ['helius_key' => '…']. */
function sol_helius_key(): string { $k = trim((string) cfg('solana.helius_key', '')); return preg_match('/^[A-Za-z0-9-]{8,80}$/', $k) ? $k : ''; }
function sol_das_url(): string {
    $u = (string) cfg('solana.das_url', ''); if ($u !== '') return $u;
    $k = sol_helius_key(); return $k === '' ? '' : (sol_mainnet() ? 'https://mainnet.helius-rpc.com/?api-key=' : 'https://devnet.helius-rpc.com/?api-key=') . $k;
}
function sol_das(string $method, array $params) {
    $url = sol_das_url(); if ($url === '') throw new RuntimeException("clé Helius manquante dans config.php ('solana' => ['helius_key' => …])");
    [$code, $body] = http_call('POST', $url, json_encode(['jsonrpc' => '2.0', 'id' => 1, 'method' => $method, 'params' => $params]), ['Content-Type: application/json']);
    if (isset($body['error'])) throw new RuntimeException('Helius : ' . ($body['error']['message'] ?? 'erreur'));
    if ($code < 200 || $code >= 300 || !array_key_exists('result', $body)) throw new RuntimeException("Helius injoignable ($code)");
    return $body['result'];
}
function sol_rpc(string $method, array $params = []) {
    [$code, $body] = http_call('POST', sol_rpc_url(), json_encode(['jsonrpc' => '2.0', 'id' => 1, 'method' => $method, 'params' => $params]), ['Content-Type: application/json']);
    if (isset($body['error'])) {
        $logs = $body['error']['data']['logs'] ?? [];
        $hint = ''; foreach ($logs as $l) if (stripos($l, 'error') !== false || stripos($l, 'failed') !== false) { $hint = ' — ' . $l; break; }
        throw new RuntimeException('Solana : ' . ($body['error']['message'] ?? 'erreur') . $hint);
    }
    if ($code < 200 || $code >= 300 || !array_key_exists('result', $body)) throw new RuntimeException("Solana injoignable ($code)");
    return $body['result'];
}
function sol_balance(string $addr): int { return (int) (sol_rpc('getBalance', [$addr, ['commitment' => 'confirmed']])['value'] ?? 0); }
function sol_rent(int $space): int { return (int) sol_rpc('getMinimumBalanceForRentExemption', [$space]); }
function sol_blockhash(): string { return (string) sol_rpc('getLatestBlockhash', [['commitment' => 'confirmed']])['value']['blockhash']; }
function sol_send(string $txB64): string { return (string) sol_rpc('sendTransaction', [$txB64, ['encoding' => 'base64', 'preflightCommitment' => 'confirmed']]); }
/** null = encore inconnue ; sinon ['ok' => bool, 'err' => …] */
function sol_status(string $sig): ?array {
    $v = sol_rpc('getSignatureStatuses', [[$sig], ['searchTransactionHistory' => true]])['value'][0] ?? null;
    if (!$v || !in_array($v['confirmationStatus'] ?? '', ['confirmed', 'finalized'], true)) return null;
    return ['ok' => $v['err'] === null, 'err' => $v['err']];
}
function sol_wait(string $sig, int $seconds = 25): ?array {
    $end = time() + $seconds;
    do { $s = sol_status($sig); if ($s) return $s; usleep(1500000); } while (time() < $end);
    return null;
}

/* ---------- portefeuille du site (une clé par réseau, gardée dans data/, jamais servie) ---------- */
function sol_state_file(): string { return data_dir() . '/solana-' . sol_net() . '.json'; }
function sol_state(): array { $f = sol_state_file(); $j = is_file($f) ? json_decode((string) file_get_contents($f), true) : null; return is_array($j) ? $j : []; }
function sol_state_put(array $s): void { $f = sol_state_file(); file_put_contents($f, json_encode($s, JSON_PRETTY_PRINT), LOCK_EX); @chmod($f, 0600); }
function sol_wallet(bool $create = false): ?array {
    $s = sol_state();
    if (empty($s['secret'])) {
        if (!$create) return null;
        $kp = sodium_crypto_sign_seed_keypair(random_bytes(32));
        $s['secret'] = base64_encode(sodium_crypto_sign_secretkey($kp)); $s['created'] = now_ms();
        sol_state_put($s);
        log_line('Solana (' . sol_net() . ') : portefeuille du site créé ' . b58enc(sodium_crypto_sign_publickey($kp)));
    }
    $sk = base64_decode($s['secret']);
    return ['pub' => b58enc(substr($sk, 32)), 'sk' => $sk];
}
function sol_ready(): bool { $s = sol_state(); return !empty($s['secret']) && !empty($s['collection']) && !empty($s['tree']); }
function sol_royalty_wallet(): string { $w = (string) cfg('royalty_wallet', ''); return $w !== '' ? $w : custody_wallet(); }

/* ---------- mise en place : collection, registre ---------- */
function sol_tree_space(): int {
    $d = SOL_TREE_DEPTH; $b = SOL_TREE_BUFFER;
    return 56 + 24 + $b * (32 + 32 * $d + 8) + (32 * $d + 32 + 8) + ((2 ** (SOL_TREE_CANOPY + 1)) - 2) * 32;
}
function sol_costs(): array {
    $mint = sol_rent(82); $tokenAcc = sol_rent(165); $metadata = sol_rent(679); $edition = sol_rent(282);
    return ['collection' => $mint + $tokenAcc + $metadata + $edition + 20000, 'tree' => sol_rent(sol_tree_space()) + sol_rent(96) + 15000];
}
function sol_create_collection(): string {
    $w = sol_wallet(); if (!$w) throw new RuntimeException("crée d'abord le portefeuille du site");
    $s = sol_state(); if (!empty($s['collection'])) return $s['collection'];
    $kp = sodium_crypto_sign_seed_keypair(random_bytes(32));
    $mintSk = sodium_crypto_sign_secretkey($kp); $mint = b58enc(sodium_crypto_sign_publickey($kp));
    $me = $w['pub']; $ata = sol_ata($me, $mint); $md = sol_tm_metadata($mint); $ed = sol_tm_edition($mint);
    $creators = "\1" . pack('V', 1) . sol_pk(sol_royalty_wallet()) . "\0" . chr(100);
    $ixs = [
        ['program' => SOL_SYSTEM, 'keys' => [[$me, true, true], [$mint, true, true]], 'data' => pack('V', 0) . pack('P', sol_rent(82)) . pack('P', 82) . sol_pk(SOL_TOKEN)],
        ['program' => SOL_TOKEN, 'keys' => [[$mint, false, true]], 'data' => chr(20) . chr(0) . sol_pk($me) . "\1" . sol_pk($me)],
        ['program' => SOL_ATA, 'keys' => [[$me, true, true], [$ata, false, true], [$me, false, false], [$mint, false, false], [SOL_SYSTEM, false, false], [SOL_TOKEN, false, false]], 'data' => chr(1)],
        ['program' => SOL_TOKEN, 'keys' => [[$mint, false, true], [$ata, false, true], [$me, true, false]], 'data' => chr(7) . pack('P', 1)],
        ['program' => SOL_TM, 'keys' => [[$md, false, true], [$mint, false, false], [$me, true, false], [$me, true, true], [$me, true, false], [SOL_SYSTEM, false, false], [SOL_RENT, false, false]],
            'data' => chr(33) . bs_str('mosaic.army') . bs_str('MOSAIC') . bs_str(public_url() . '/api/nftmeta/collection.json') . pack('v', (int) cfg('royalty_bps', 1000))
                . $creators . "\0" . "\0" . bs_bool(true) . "\0"],
        ['program' => SOL_TM, 'keys' => [[$ed, false, true], [$mint, false, true], [$me, true, false], [$me, true, false], [$me, true, true], [$md, false, true], [SOL_TOKEN, false, false], [SOL_SYSTEM, false, false], [SOL_RENT, false, false]],
            'data' => chr(17) . "\1" . pack('P', 0)],
    ];
    $sig = sol_send(sol_tx($ixs, $me, [$me => $w['sk'], $mint => $mintSk], sol_blockhash()));
    $st = sol_wait($sig, 40);
    if (!$st || !$st['ok']) throw new RuntimeException('la création de la collection a échoué' . ($st ? ' : ' . json_encode($st['err']) : ' (pas de confirmation)') . " — transaction $sig");
    $s = sol_state(); $s['collection'] = $mint; $s['collection_tx'] = $sig; sol_state_put($s);
    log_line('Solana (' . sol_net() . ") : collection créée $mint");
    return $mint;
}
function sol_create_tree(): string {
    $w = sol_wallet(); if (!$w) throw new RuntimeException("crée d'abord le portefeuille du site");
    $s = sol_state(); if (!empty($s['tree'])) return $s['tree'];
    $kp = sodium_crypto_sign_seed_keypair(random_bytes(32));
    $treeSk = sodium_crypto_sign_secretkey($kp); $tree = b58enc(sodium_crypto_sign_publickey($kp));
    $me = $w['pub']; $space = sol_tree_space();
    $ixs = [
        ['program' => SOL_SYSTEM, 'keys' => [[$me, true, true], [$tree, true, true]], 'data' => pack('V', 0) . pack('P', sol_rent($space)) . pack('P', $space) . sol_pk(SOL_CMPR)],
        ['program' => SOL_BGUM, 'keys' => [[sol_tree_config($tree), false, true], [$tree, false, true], [$me, true, true], [$me, true, false], [SOL_NOOP, false, false], [SOL_CMPR, false, false], [SOL_SYSTEM, false, false]],
            'data' => anchor_disc('create_tree') . pack('V', SOL_TREE_DEPTH) . pack('V', SOL_TREE_BUFFER) . "\1" . "\0"],
    ];
    $sig = sol_send(sol_tx($ixs, $me, [$me => $w['sk'], $tree => $treeSk], sol_blockhash()));
    $st = sol_wait($sig, 40);
    if (!$st || !$st['ok']) throw new RuntimeException('la création du registre a échoué' . ($st ? ' : ' . json_encode($st['err']) : ' (pas de confirmation)') . " — transaction $sig");
    $s = sol_state(); $s['tree'] = $tree; $s['tree_tx'] = $sig; $s['tree_capacity'] = 2 ** SOL_TREE_DEPTH; sol_state_put($s);
    log_line('Solana (' . sol_net() . ") : registre créé $tree");
    return $tree;
}

/* ---------- création d'un NFT compressé, directement chez son propriétaire ---------- */
function sol_metadata_args(string $name, string $uri, string $collection): string {
    $name = mb_strcut($name, 0, 32, 'UTF-8');
    return bs_str($name) . bs_str('MOSAIC') . bs_str($uri) . pack('v', (int) cfg('royalty_bps', 1000))
        . bs_bool(false) . bs_bool(true)          // primary_sale_happened, is_mutable
        . "\0"                                    // edition_nonce : aucun
        . "\1\0"                                  // token_standard : NonFungible
        . "\1" . bs_bool(false) . sol_pk($collection)
        . "\0"                                    // uses : aucun
        . "\0"                                    // token_program_version : Original
        . pack('V', 1) . sol_pk(sol_royalty_wallet()) . bs_bool(false) . chr(100);
}
/** Envoie la transaction ; renvoie la signature (à confirmer avec sol_mint_result). */
function sol_mint_send(string $owner, string $name, string $uri): string {
    $w = sol_wallet(); $s = sol_state();
    if (!$w || empty($s['collection']) || empty($s['tree'])) throw new RuntimeException("la collection ou le registre du site n'est pas encore créé");
    $me = $w['pub']; $tree = $s['tree']; $col = $s['collection'];
    sol_pk($owner);
    $ix = ['program' => SOL_BGUM, 'keys' => [
        [sol_tree_config($tree), false, true], [$owner, false, false], [$owner, false, false], [$tree, false, true],
        [$me, true, true], [$me, true, false], [$me, true, false], [SOL_BGUM, false, false],
        [$col, false, false], [sol_tm_metadata($col), false, true], [sol_tm_edition($col), false, false], [sol_bgum_signer(), false, false],
        [SOL_NOOP, false, false], [SOL_CMPR, false, false], [SOL_TM, false, false], [SOL_SYSTEM, false, false],
    ], 'data' => anchor_disc('mint_to_collection_v1') . sol_metadata_args($name, $uri, $col)];
    return sol_send(sol_tx([$ix], $me, [$me => $w['sk']], sol_blockhash()));
}
/** Après confirmation : l'identifiant du NFT, lu dans le journal de la transaction (« Leaf asset ID »). */
function sol_mint_result(string $sig): string {
    for ($i = 0; $i < 6; $i++) {
        $tx = sol_rpc('getTransaction', [$sig, ['encoding' => 'json', 'commitment' => 'confirmed', 'maxSupportedTransactionVersion' => 0]]);
        foreach ($tx['meta']['logMessages'] ?? [] as $l) if (preg_match('/Leaf asset ID: ([1-9A-HJ-NP-Za-km-z]{32,44})/', $l, $m)) return $m[1];
        if ($tx) break; sleep(2);
    }
    throw new RuntimeException("NFT créé, mais son identifiant n'a pas été trouvé (transaction $sig)");
}

/** Une tâche de création (pas ou série) : gère la transaction en cours pour ne jamais créer deux fois le même NFT.
 *  $pending = « signature|ms » d'un envoi précédent, ou ''. Renvoie ['asset' => id] une fois créé, ['wait' => pending] s'il faut patienter. */
function sol_mint_job(string $pending, string $owner, string $name, string $uri): array {
    if ($pending !== '') {
        [$sig, $at] = explode('|', $pending) + [1 => 0];
        $st = sol_status($sig);
        if ($st && $st['ok']) return ['asset' => sol_mint_result($sig), 'owner' => explode('|', $pending)[2] ?? $owner];
        if (!$st && now_ms() - (int) $at < 150000) return ['wait' => $pending];   // la transaction peut encore aboutir
        // échouée, ou trop ancienne pour aboutir encore : on recommence
    }
    $sig = sol_mint_send($owner, $name, $uri);
    $st = sol_wait($sig, 25);
    if (!$st) return ['wait' => $sig . '|' . now_ms() . '|' . $owner];
    if (!$st['ok']) throw new RuntimeException('transaction refusée : ' . json_encode($st['err']) . " ($sig)");
    return ['asset' => sol_mint_result($sig), 'owner' => $owner];
}

/* ---------- transfert d'un NFT gardé par le site vers son auteur ---------- */
/** Transaction Bubblegum « transfer » : le portefeuille du site (propriétaire actuel) envoie le NFT à $to. */
function sol_transfer_send(string $asset, string $to): string {
    $w = sol_wallet(); if (!$w) throw new RuntimeException("le portefeuille du site n'existe pas");
    sol_pk($to);
    $a = sol_das('getAsset', ['id' => $asset]);
    $c = $a['compression'] ?? []; $o = $a['ownership'] ?? [];
    if (empty($c['compressed']) || empty($c['tree'])) throw new RuntimeException("ce NFT n'est pas un NFT compressé");
    if (($o['owner'] ?? '') !== $w['pub']) throw new RuntimeException("ce NFT n'est plus dans le portefeuille du site (propriétaire : " . ($o['owner'] ?? '?') . ')');
    $p = sol_das('getAssetProof', ['id' => $asset]);
    $tree = (string) $c['tree']; $delegate = (string) (($o['delegate'] ?? '') ?: $w['pub']);
    $proof = array_slice((array) ($p['proof'] ?? []), 0, SOL_TREE_DEPTH - SOL_TREE_CANOPY);
    $keys = [[sol_tree_config($tree), false, false], [$w['pub'], true, false], [$delegate, false, false], [$to, false, false], [$tree, false, true],
             [SOL_NOOP, false, false], [SOL_CMPR, false, false], [SOL_SYSTEM, false, false]];
    foreach ($proof as $n) $keys[] = [(string) $n, false, false];
    $leaf = (int) $c['leaf_id'];
    $data = anchor_disc('transfer') . sol_pk((string) $p['root']) . sol_pk((string) $c['data_hash']) . sol_pk((string) $c['creator_hash']) . pack('P', $leaf) . pack('V', $leaf);
    return sol_send(sol_tx([['program' => SOL_BGUM, 'keys' => $keys, 'data' => $data]], $w['pub'], [$w['pub'] => $w['sk']], sol_blockhash()));
}
/** Propriétaire actuel d'un NFT (selon Helius). */
function sol_asset_owner(string $asset): string { return (string) (sol_das('getAsset', ['id' => $asset])['ownership']['owner'] ?? ''); }
/** Une tâche de transfert : ne transfère jamais deux fois. Renvoie ['done' => 1] ou ['wait' => « signature|ms »]. */
function sol_xfer_job(string $asset, string $pending, string $to): array {
    if (sol_asset_owner($asset) === $to) return ['done' => 1];
    if ($pending !== '') {
        [$sig, $at] = explode('|', $pending) + [1 => 0];
        $st = sol_status($sig);
        if ($st && $st['ok']) return ['done' => 1];   // confirmé (l'index Helius peut avoir quelques secondes de retard)
        if (!$st && now_ms() - (int) $at < 150000) return ['wait' => $pending];
    }
    $sig = sol_transfer_send($asset, $to);
    $st = sol_wait($sig, 25);
    if (!$st) return ['wait' => $sig . '|' . now_ms()];
    if (!$st['ok']) throw new RuntimeException('transfert refusé : ' . json_encode($st['err']) . " ($sig)");
    return ['done' => 1];
}
