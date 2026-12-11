<?php
// mosaic.army — API du site. Les adresses /api/... et /frames/<id>.png arrivent ici (voir .htaccess).
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/services.php';
require __DIR__ . '/lib/core.php';
require __DIR__ . '/lib/instagram.php';
require __DIR__ . '/lib/solana.php';
require __DIR__ . '/lib/i18n.php';

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: strict-origin-when-cross-origin');

function send(int $code, array $payload, array $headers = []): never {
    if (isset($payload['error']) && is_string($payload['error'])) $payload['error'] = tr($payload['error']);
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    foreach ($headers as $h) header($h);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
/** Répond tout de suite au navigateur, puis continue un travail en arrière-plan (création des NFT). */
function send_then(int $code, array $payload, callable $after): never {
    $body = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    ignore_user_abort(true);
    @set_time_limit(180);
    if (function_exists('fastcgi_finish_request')) { echo $body; fastcgi_finish_request(); }
    else { header('Connection: close'); header('Content-Length: ' . strlen($body)); echo $body; while (ob_get_level()) ob_end_flush(); flush(); }
    try { $after(); } catch (Throwable $e) { log_line('Tâche en arrière-plan : ' . $e->getMessage()); }
    exit;
}
function body_json(): array {
    $raw = file_get_contents('php://input', false, null, 0, 1_000_000);
    $j = json_decode((string) $raw, true);
    if (!is_array($j)) send(400, ['error' => 'Requête invalide']);
    return $j;
}
// image d'aperçu de la collection (choisie dans l'admin) : data/collection-image.<ext>
function colimg_file(): ?string { foreach (['png', 'jpg', 'gif', 'webp'] as $e) { $f = data_dir() . "/collection-image.$e"; if (is_file($f)) return $f; } return null; }
function colimg_url(): string { $f = colimg_file(); return $f ? public_url() . '/api/collection-image.' . pathinfo($f, PATHINFO_EXTENSION) . '?v=' . substr(md5_file($f), 0, 8) : public_url() . '/og.png'; }
function method(string $m): bool { return ($_SERVER['REQUEST_METHOD'] ?? 'GET') === $m; }

function admin_check(): void {
    header('Cache-Control: no-store'); header('X-Robots-Tag: noindex');
    $pwd = (string) cfg('admin_password', '');
    if (strlen($pwd) < 12) send(503, ['error' => 'Admin désactivé : définis admin_password (12 caractères minimum) dans config.php.']);
    $key = 'adminfail:' . client_ip();
    $row = q('SELECT n, reset_ms FROM ma_limits WHERE k = ?', [$key])->fetch();
    if ($row && (int) $row['reset_ms'] > now_ms() && (int) $row['n'] >= 10) send(429, ['error' => "Trop d'essais, réessaie dans 15 minutes."]);
    $got = $_SERVER['HTTP_X_ADMIN_KEY'] ?? '';
    if ($got === '') $got = preg_replace('/^Bearer\s+/i', '', $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
    if ($got !== '' && hash_equals(hash('sha256', $pwd), hash('sha256', (string) $got))) return;
    limited($key, 10, 15 * 60 * 1000);
    send(403, ['error' => 'Mot de passe incorrect.']);
}

try {
    $r = trim((string) ($_GET['r'] ?? ''), '/');
    // filet de sécurité : si le serveur a appelé api.php sans passer par la réécriture (/api/state → api.php), on lit la route dans l'adresse
    if ($r === '' && preg_match('#/api(?:\.php)?/([^?]*)#', (string) ($_SERVER['REQUEST_URI'] ?? ''), $mm)) $r = trim(rawurldecode($mm[1]), '/');
    $ip = client_ip();
    if (mt_rand(1, 20) === 1 && every('cleanup', 60)) cleanup();   // ménage : au plus une fois par minute, même avec beaucoup de visiteurs

    /* ---------- configuration publique ---------- */
    if ($r === 'config' && method('GET')) {
        $gtm = (string) cfg('gtm_id', '');
        send(200, ['stripePk' => payment_mode() === 'stripe' ? stripe_pk() : '', 'priceCents' => price_cents(), 'priceNextCents' => price_next_cents(), 'currency' => 'eur', 'maxSeries' => max_series(), 'payment' => payment_mode(), 'window' => window_size(),
            'turnstileSiteKey' => (string) cfg('turnstile.site_key', ''), 'gtmId' => preg_match('/^GTM-[A-Z0-9]+$/', $gtm) ? $gtm : '', 'nft' => nft_on(), 'country' => visitor_country(), 'legal' => legal_info(), 'market' => nft_on() && meta_get('market_on') ? 'tensor' : '']);
    }

    /* ---------- la marche, en flux : une tranche de 64 pas à la fois ---------- */
    if (preg_match('#^chunk/(\d{1,7})$#', $r, $m) && method('GET')) {
        $k = (int) $m[1]; $a = $k * MA_CHUNK + 1; $b = $a + MA_CHUNK - 1;
        $rows = q("SELECT f.id, f.slot, f.t, f.name, f.submission_id, f.country, f.mint, f.nft_status, f.held, f.interest, (SELECT COUNT(*) FROM ma_votes v WHERE v.frame_id = f.id) AS v
                   FROM ma_frames f WHERE f.status = 'live' AND f.slot BETWEEN ? AND ? ORDER BY f.slot", [$a, $b])->fetchAll();
        send(200, ['k' => $k, 'rev' => chunk_rev($k), 'frames' => array_map(fn($f) => ['slot' => (int) $f['slot'], 'id' => $f['id'], 't' => (int) $f['t'],
            'name' => $f['name'], 'sub' => short_hash($f['submission_id']), 'v' => (int) $f['v'], 'c' => $f['country'], 'h' => is_file(hist_file($f['id'])) ? 1 : 0,
            'm' => (string) ($f['mint'] ?? ''), 'cl' => ($f['nft_status'] === 'claim' || (int) $f['held'] === 1) ? 1 : 0, 'i' => (int) $f['interest']], $rows)], ['Cache-Control: public, max-age=10']);
    }
    // planche PNG d'une tranche (le numéro de révision dans l'adresse permet de la garder en cache pour toujours)
    if (preg_match('#^sheet/(\d{1,7})-(\d{1,12})$#', $r, $m) && method('GET')) {
        $k = (int) $m[1]; $rev = chunk_rev($k); $dir = data_dir() . '/chunks'; if (!is_dir($dir)) @mkdir($dir, 0750, true);
        $file = "$dir/$k-$rev.png";
        if (!is_file($file)) { foreach (glob("$dir/$k-*.png") ?: [] as $old) @unlink($old); file_put_contents($file, sheet_png($k)); }
        header('Content-Type: image/png');
        header((int) $m[2] === $rev ? 'Cache-Control: public, max-age=31536000, immutable' : 'Cache-Control: public, max-age=10');
        header('Content-Length: ' . filesize($file));
        readfile($file); exit;
    }
    // informations des NFT créés par le site (nom, image, auteur…) : servies en direct, l'image suit les corrections
    if (preg_match('#^nftmeta/(collection|[a-f0-9]{12}|s-[a-f0-9]{24})\.json$#', $r, $m) && method('GET')) {
        $bps = (int) cfg('royalty_bps', 1000); $creators = [['address' => sol_royalty_wallet(), 'share' => 100]];
        if ($m[1] === 'collection') {
            $meta = ['name' => 'mosaic.army', 'symbol' => 'MOSAIC', 'image' => colimg_url(), 'external_url' => public_url(),
                'description' => "mosaic.army, l'œuvre qui ne sera jamais finie : une marche infinie en pixel art, dont chaque pas est dessiné par une personne différente."];
        } elseif (str_starts_with($m[1], 's-')) {
            $s = q("SELECT * FROM ma_submissions WHERE id = ? AND status = 'paid'", [substr($m[1], 2)])->fetch();
            $fr = $s ? series_frames($s['id']) : [];
            if (!$s || count($fr) < 2) send(404, ['error' => 'Série introuvable']);
            $meta = series_meta($s, $fr); $meta['symbol'] = 'MOSAIC';
        } else {
            $f = q("SELECT * FROM ma_frames WHERE id = ? AND status IN ('live','hidden')", [$m[1]])->fetch();
            if (!$f) send(404, ['error' => 'Pas introuvable']);
            $meta = frame_meta($f); $meta['symbol'] = 'MOSAIC';
        }
        $meta['seller_fee_basis_points'] = $bps;
        $meta['properties'] = ['category' => 'image', 'files' => [['uri' => $meta['image'], 'type' => preg_match('#\.(gif|jpg|webp)(\?|$)#', $meta['image'], $mt) ? ['gif' => 'image/gif', 'jpg' => 'image/jpeg', 'webp' => 'image/webp'][$mt[1]] : 'image/png']], 'creators' => $creators];
        send(200, $meta, ['Cache-Control: public, max-age=300']);
    }
    if (preg_match('#^collection-image\.(png|jpg|gif|webp)$#', $r) && method('GET')) {
        $f = colimg_file(); if (!$f) { header('Location: ' . public_url() . '/og.png', true, 302); exit; }
        $types = ['png' => 'image/png', 'jpg' => 'image/jpeg', 'gif' => 'image/gif', 'webp' => 'image/webp'];
        header('Content-Type: ' . $types[pathinfo($f, PATHINFO_EXTENSION)]); header('Cache-Control: public, max-age=86400'); header('Content-Length: ' . filesize($f));
        readfile($f); exit;
    }
    if ($r === 'admin/sol/image' && method('POST')) {   // changer l'image d'aperçu de la collection (aucune transaction : l'info est servie par le site)
        admin_check();
        $j = json_decode((string) file_get_contents('php://input', false, null, 0, 6_000_000), true);
        if (!empty($j['reset'])) { foreach (glob(data_dir() . '/collection-image.*') ?: [] as $o) @unlink($o); send(200, ['ok' => true, 'image' => colimg_url()]); }
        if (!is_array($j) || !preg_match('#^data:image/[a-z]+;base64,(.+)$#s', (string) ($j['data'] ?? ''), $mm)) send(400, ['error' => 'Image invalide']);
        $bin = base64_decode($mm[1], true);
        if ($bin === false || strlen($bin) > 4_000_000) send(400, ['error' => 'Image trop lourde (4 Mo maximum)']);
        $info = @getimagesizefromstring($bin);
        $ext = [IMAGETYPE_PNG => 'png', IMAGETYPE_JPEG => 'jpg', IMAGETYPE_GIF => 'gif', IMAGETYPE_WEBP => 'webp'][$info[2] ?? 0] ?? null;
        if (!$ext) send(400, ['error' => 'Format non reconnu (PNG, JPEG, GIF ou WebP)']);
        foreach (glob(data_dir() . '/collection-image.*') ?: [] as $o) @unlink($o);
        file_put_contents(data_dir() . "/collection-image.$ext", $bin);
        log_line("NFT : nouvelle image d'aperçu de la collection ({$info[0]}×{$info[1]})");
        send(200, ['ok' => true, 'image' => colimg_url(), 'w' => $info[0], 'h' => $info[1]]);
    }
    // Instagram : image JPEG d'un pas au format 4:5 (Instagram vient la chercher au moment de publier)
    if (preg_match('#^igimg/([a-f0-9]{12})\.jpg$#', $r, $m) && method('GET')) {
        $px = q("SELECT px FROM ma_frames WHERE id = ? AND status = 'live'", [$m[1]])->fetchColumn();
        if (!$px || !($d = rle_decode($px))) send(404, ['error' => 'Pas introuvable']);
        $file = ig_dir() . "/{$m[1]}-" . substr(md5($px), 0, 8) . '.jpg';
        if (!is_file($file)) { foreach (glob(ig_dir() . "/{$m[1]}-*.jpg") ?: [] as $old) @unlink($old); file_put_contents($file, ig_jpeg($d)); }
        header('Content-Type: image/jpeg'); header('Cache-Control: public, max-age=86400'); header('Content-Length: ' . filesize($file));
        readfile($file); exit;
    }
    // Instagram : vidéo d'un palier, jointe par l'éditeur
    if (preg_match('#^igvid/([a-f0-9]{16}\.mp4)$#', $r, $m) && method('GET')) {
        $file = ig_dir() . '/' . $m[1];
        if (!is_file($file)) send(404, ['error' => 'Vidéo introuvable']);
        header('Content-Type: video/mp4'); header('Cache-Control: public, max-age=86400'); header('Content-Length: ' . filesize($file));
        readfile($file); exit;
    }
    // vue mosaïque : un pixel par pas, régénérée au plus une fois par minute
    if ($r === 'mosaic' && method('GET')) {
        $dir = data_dir() . '/chunks'; if (!is_dir($dir)) @mkdir($dir, 0750, true);
        $file = "$dir/mosaic.png"; $rev = meta_get('rev');
        $meta = @json_decode((string) @file_get_contents("$file.json"), true) ?: [];
        if (!is_file($file) || (($meta['rev'] ?? -1) !== $rev && now_ms() - ($meta['at'] ?? 0) > 60000)) {
            file_put_contents($file, mosaic_png(), LOCK_EX); file_put_contents("$file.json", json_encode(['rev' => $rev, 'at' => now_ms()]));
        }
        header('Content-Type: image/png'); header('Cache-Control: public, max-age=60'); header('Content-Length: ' . filesize($file));
        readfile($file); exit;
    }
    // classement des coups de cœur, par pages (la galerie les parcourt 8 par 8)
    if ($r === 'top' && method('GET')) {
        $off = min(100000, max(0, (int) ($_GET['offset'] ?? 0))); $lim = min(24, max(1, (int) ($_GET['limit'] ?? 12)));
        $top = cache_get("top-$off-$lim", 60000, fn() => array_map(fn($f) => ['slot' => (int) $f['slot'], 'id' => $f['id'], 'name' => $f['name'], 'v' => (int) $f['n'], 'c' => $f['country']],
            q("SELECT f.id, f.slot, f.name, f.country, COUNT(*) AS n FROM ma_votes v JOIN ma_frames f ON f.id = v.frame_id AND f.status = 'live'
               GROUP BY f.id, f.slot, f.name, f.country ORDER BY n DESC, f.slot LIMIT " . ($lim + 1) . " OFFSET $off")->fetchAll()));
        $more = count($top) > $lim; if ($more) array_pop($top);
        send(200, ['top' => $top, 'more' => $more], ['Cache-Control: public, max-age=30']);
    }
    // les pays qui marchent le plus
    if ($r === 'countries' && method('GET')) {
        $data = cache_get('countries', 300000, function () {
            $rows = q("SELECT country, COUNT(*) AS n, COUNT(DISTINCT submission_id) AS s FROM ma_frames WHERE status = 'live' AND country <> '' GROUP BY country ORDER BY n DESC, country")->fetchAll();
            return ['countries' => count($rows), 'top' => array_map(fn($x) => ['c' => $x['country'], 'n' => (int) $x['n'], 's' => (int) $x['s']], array_slice($rows, 0, 12))];
        });
        send(200, $data, ['Cache-Control: public, max-age=120']);
    }
    if ($r === 'credits' && method('GET')) {
        $qs = trim((string) ($_GET['q'] ?? '')); $after = max(0, (int) ($_GET['after'] ?? 0)); $limit = 300;
        if ($qs !== '' && ctype_digit($qs)) { $after = max(0, (int) $qs - 1); $qs = ''; }
        if ($qs !== '') {
            $like = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], mb_substr($qs, 0, 24)) . '%';
            $rows = q("SELECT slot, name, t, submission_id, country FROM ma_frames WHERE status = 'live' AND name LIKE ? ORDER BY slot LIMIT 200", [$like])->fetchAll();
            $next = null;
        } else {
            $rows = q("SELECT slot, name, t, submission_id, country FROM ma_frames WHERE status = 'live' AND slot > ? ORDER BY slot LIMIT " . ($limit + 1), [$after])->fetchAll();
            $next = count($rows) > $limit ? (int) $rows[$limit - 1]['slot'] : null; if ($next !== null) array_pop($rows);
        }
        send(200, ['items' => array_map(fn($f) => ['slot' => (int) $f['slot'], 'name' => $f['name'], 't' => (int) $f['t'], 'sub' => short_hash($f['submission_id']), 'c' => $f['country']], $rows), 'next' => $next]);
    }

    if ($r === 'state' && method('GET')) {
        $cid = $_GET['clientId'] ?? null; $cid = is_client_id($cid) ? $cid : null;
        $shared = cache_get('state', 2500, function () {
            $now = now_ms(); $rows = q('SELECT client_id, start_slot, n, queued, until_ms FROM ma_resv WHERE until_ms > ?', [$now])->fetchAll();
            return ['rev' => meta_get('rev'), 'maxSlot' => max_slot(), 'live' => live_count(),
                'drawing' => count(array_filter($rows, fn($x) => !(int) $x['queued'])), 'queueLen' => count(array_filter($rows, fn($x) => (int) $x['queued'])),
                'nextSlot' => find_start(1, occupied_by_others('', $rows)) ?? (max_slot() + 1)];
        });
        $shared['artists'] = cache_get('artists', 60000, fn() => artists_count());
        $me = $cid ? me_of($cid) : ['status' => 'none'];
        if ($me['status'] === 'reserved' && $me['until'] > now_ms()) $shared['drawing'] = max(0, $shared['drawing'] - 1);
        // affluence : les pages espacent leurs appels (en ms : [qui regarde, qui dessine])
        $lvl = load_level();
        $payload = $shared + ['me' => $me, 'now' => now_ms(), 'poll' => [[30000, 10000], [45000, 15000], [60000, 20000]][$lvl]];
        if (cache_get('nftdue', 15000, fn() => nft_due())) send_then(200, $payload, fn() => run_nft(3));
        send(200, $payload);
    }

    if ($r === 'votes' && method('GET')) {
        $cid = $_GET['clientId'] ?? null;
        $mine = is_client_id($cid) ? q('SELECT frame_id FROM ma_votes WHERE voter = ? LIMIT 5000', [short_hash($cid)])->fetchAll(PDO::FETCH_COLUMN) : [];
        send(200, ['mine' => $mine]);
    }

    if ($r === 'reserve' && method('POST')) {
        $b = body_json(); $cid = $b['clientId'] ?? null;
        if (!is_client_id($cid)) send(400, ['error' => 'Identifiant invalide']);
        if (limited('resv:' . $ip, 120, 60000)) send(429, ['error' => 'Trop de requêtes, patiente un instant.']);
        if (!resv_row($cid) && (int) q('SELECT COUNT(*) FROM ma_resv WHERE ip = ? AND until_ms > ?', [$ip, now_ms()])->fetchColumn() >= 6)
            send(429, ['error' => 'Trop de réservations depuis cette connexion.']);
        send(200, reserve_or_queue($cid, min(max_series(), max(1, (int) ($b['n'] ?? 1))), $ip, 0, !empty($b['relocate'])));
    }

    if ($r === 'checkout/cancel' && method('POST')) {   // paiement abandonné dans la fenêtre intégrée
        $b = body_json(); $cid = $b['clientId'] ?? null; $sid = (string) ($b['submissionId'] ?? '');
        if (!is_client_id($cid) || !preg_match('/^[a-f0-9]{24}$/', $sid)) send(400, ['error' => 'Requête invalide.']);
        $sub = q("SELECT id, stripe_session FROM ma_submissions WHERE id = ? AND client_id = ? AND status = 'awaiting_payment'", [$sid, $cid])->fetch();
        if ($sub) {
            try { if ($sub['stripe_session'] && payment_mode() === 'stripe') stripe_expire($sub['stripe_session']); }
            catch (Throwable $e) { log_line("Annulation Stripe $sid : " . $e->getMessage()); send(200, ['ok' => false]); }
            q("UPDATE ma_submissions SET status = 'expired', frames = NULL, email = NULL WHERE id = ? AND status = 'awaiting_payment'", [$sid]);
            // la case n'est plus bloquée 30 min pour le paiement : elle redevient une réservation normale de 5 min
            q('UPDATE ma_resv SET until_ms = ? WHERE client_id = ? AND until_ms > ?', [now_ms() + MA_RESV_MS, $cid, now_ms() + MA_RESV_MS]);
        }
        send(200, ['ok' => true]);
    }

    if ($r === 'release' && method('POST')) {
        $b = body_json(); if (is_client_id($b['clientId'] ?? null)) release($b['clientId']);
        send(200, ['ok' => true]);
    }

    if ($r === 'vote' && method('POST')) {
        $b = body_json(); $fid = $b['frameId'] ?? null;
        if (!is_client_id($b['clientId'] ?? null) || !is_string($fid) || !preg_match('/^[a-f0-9]{12}$/', $fid)) send(400, ['error' => 'Requête invalide']);
        if (limited('vote:' . $ip, 60, 60000)) send(429, ['error' => 'Doucement avec les cœurs !']);
        if (!q("SELECT COUNT(*) FROM ma_frames WHERE id = ? AND status = 'live'", [$fid])->fetchColumn()) send(404, ['error' => 'Pas introuvable']);
        $voter = short_hash($b['clientId']);
        $on = q('DELETE FROM ma_votes WHERE frame_id = ? AND voter = ?', [$fid, $voter])->rowCount() === 0;
        if ($on) { try { q('INSERT INTO ma_votes (frame_id, voter) VALUES (?, ?)', [$fid, $voter]); } catch (PDOException $e) { /* double clic */ } }
        foreach (glob(data_dir() . '/cache-top-*.json') ?: [] as $c) @unlink($c);
        send(200, ['on' => $on, 'count' => (int) q('SELECT COUNT(*) FROM ma_votes WHERE frame_id = ?', [$fid])->fetchColumn()]);
    }

    if ($r === 'report' && method('POST')) {
        $b = body_json(); $fid = $b['frameId'] ?? null;
        if (!is_client_id($b['clientId'] ?? null) || !is_string($fid) || !preg_match('/^[a-f0-9]{12}$/', $fid)) send(400, ['error' => 'Requête invalide']);
        if (limited('report:' . $ip, 20, 3600000)) send(429, ['error' => 'Trop de signalements depuis cette connexion.']);
        if (!q("SELECT COUNT(*) FROM ma_frames WHERE id = ? AND status IN ('live','hidden')", [$fid])->fetchColumn()) send(404, ['error' => 'Pas introuvable']);
        // un signalement par personne : on combine l'identifiant du navigateur et la connexion
        send(200, report_frame($fid, short_hash($b['clientId'] . '|' . $ip)));
    }

    /* ---------- paiement ---------- */
    if ($r === 'checkout' && method('POST')) {
        $mode = payment_mode();
        if ($mode === 'off') send(503, ['error' => "Le paiement n'est pas encore configuré sur ce serveur."]);
        if (limited('checkout:' . $ip, 20, 3600000)) send(429, ['error' => 'Trop de tentatives, réessaie plus tard.']);
        $b = body_json(); $cid = $b['clientId'] ?? null;
        if (!is_client_id($cid)) send(400, ['error' => 'Identifiant invalide']);
        if (empty($b['cgv'])) send(400, ['error' => 'Accepte les conditions générales de vente pour continuer.']);
        if (clean_name($b['name'] ?? '') === '') send(400, ['error' => 'Signe ton pas avec ton nom ou un pseudo : il apparaîtra dans la marche.']);
        $list = $b['frames'] ?? null;
        if (!is_array($list) || !$list || count($list) > max_series()) send(400, ['error' => tr('Entre 1 et {n} pas par envoi.', ['n' => max_series()])]);
        $frames = [];
        foreach ($list as $s) { $px = rle_decode($s); if (!$px) send(400, ['error' => 'Dessin illisible.']); if (is_blank($px)) send(400, ['error' => 'Un des pas est vide.']); $frames[] = rle_encode($px); }
        $email = is_string($b['email'] ?? null) ? trim($b['email']) : '';
        if ($email !== '' && !is_email($email)) send(400, ['error' => 'Cet e-mail ne semble pas valide.']);
        if (nft_on() && $email === '') send(400, ['error' => 'Indique ton e-mail : il te permet de réclamer ton NFT.']);
        $gift = nft_on() && !empty($b['give']);   // « je ne veux pas de NFT » : il revient à l'éditeur
        $wallet = $gift ? '' : (is_string($b['wallet'] ?? null) ? trim($b['wallet']) : '');
        if ($wallet !== '' && !preg_match('/^[1-9A-HJ-NP-Za-km-z]{32,44}$/', $wallet)) send(400, ['error' => "Cette adresse de portefeuille Solana ne semble pas valide."]);
        if (!turnstile_ok($b['turnstileToken'] ?? null, $ip)) send(400, ['error' => 'Vérification anti-robots échouée, réessaie.']);

        $id = rid(12); $now = now_ms(); $expires = $now + 31 * 60000;
        $me = reserve_or_queue($cid, count($frames), $ip, $expires + 120000, true);   // la place reste bloquée pendant le paiement
        if ($me['status'] !== 'reserved' || $me['n'] < count($frames)) {
            send(409, ['error' => $me['status'] === 'queued' ? "Tu es dans la file d'attente : tu pourras publier dès qu'une case se libère." : "Les cases qui suivent la tienne ont été prises : retire un pas de ta série ou publie-la en plusieurs fois.", 'me' => $me]);
        }
        $slot = $me['start']; $last = $slot + count($frames) - 1;
        // timelapse : l'historique de chaque dessin attend le paiement dans un fichier à part
        $hl = is_array($b['hist'] ?? null) ? $b['hist'] : []; $hists = [];
        foreach ($frames as $k => $rle) $hists[] = hist_clean($hl[$k] ?? '', array_fill(0, MA_N, 0), rle_decode($rle));
        try { file_put_contents(hist_dir() . "/sub-$id.json", json_encode($hists)); } catch (Throwable $e) {}
        q('INSERT INTO ma_submissions (id, client_id, frames, name, email, slot, created_at, status, amount, country, newsletter, wallet, lang, gift) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ' . ($gift ? 1 : 0) . ')',
            [$id, $cid, json_encode($frames), clean_name($b['name'] ?? ''), $email ?: null, $slot, $now, 'awaiting_payment', series_cents(count($frames)), visitor_country(), ($email !== '' && !empty($b['newsletter'])) ? 1 : 0, $wallet ?: null, ($b['lang'] ?? '') === 'en' ? 'en' : 'fr']);

        if ($mode === 'mock') { finalize($id, 'mock'); $slot = (int) q('SELECT slot FROM ma_submissions WHERE id = ?', [$id])->fetchColumn(); send_then(200, ['ok' => true, 'submissionId' => $id, 'slot' => $slot], fn() => run_nft()); }
        try {
            $base = public_url() ?: ((isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off' ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost'));
            // paiement intégré dans une fenêtre au-dessus du site (si la clé publiable est configurée), sinon page Stripe classique
            $embedded = !empty($b['embedded']) && stripe_pk() !== '';
            $session = stripe_checkout(array_filter([
                'mode' => 'payment',
                'ui_mode' => $embedded ? 'embedded' : null, 'redirect_on_completion' => $embedded ? 'never' : null,
                // un seul paiement pour toute la série : le premier pas, puis les pas suivants à prix réduit
                'line_items' => array_values(array_filter([
                    ['quantity' => 1, 'price_data' => ['currency' => 'eur', 'unit_amount' => price_cents(), 'product_data' => ['name' => tr('mosaic.army — ton pas dans la marche')]]],
                    count($frames) > 1 && price_next_cents() > 0 ? ['quantity' => count($frames) - 1, 'price_data' => ['currency' => 'eur', 'unit_amount' => price_next_cents(), 'product_data' => ['name' => tr('mosaic.army — pas suivant de ta série')]]] : null,
                ])),
                'success_url' => $embedded ? null : "$base/?paid=$id", 'cancel_url' => $embedded ? null : "$base/?annule=1#dessiner",
                'customer_email' => $email ?: null, 'client_reference_id' => $id, 'metadata' => ['submissionId' => $id],
                'expires_at' => intdiv($expires, 1000), 'locale' => lang() === 'en' ? 'en' : 'fr',
            ], fn($v) => $v !== null));
            q('UPDATE ma_submissions SET stripe_session = ? WHERE id = ?', [(string) ($session['id'] ?? ''), $id]);
            send(200, $embedded ? ['clientSecret' => (string) ($session['client_secret'] ?? ''), 'submissionId' => $id] : ['url' => $session['url'], 'submissionId' => $id]);
        } catch (Throwable $e) {
            log_line('Création du paiement impossible : ' . $e->getMessage());
            q("UPDATE ma_submissions SET status = 'error', frames = NULL, email = NULL WHERE id = ?", [$id]);
            send(502, ['error' => "Le paiement n'a pas pu démarrer, réessaie dans un instant."]);
        }
    }

    if ($r === 'stripe/webhook' && method('POST')) {
        if (payment_mode() !== 'stripe') send(404, ['error' => 'Stripe non configuré']);
        $raw = (string) file_get_contents('php://input', false, null, 0, 1_000_000);
        try { $ev = stripe_verify($raw, $_SERVER['HTTP_STRIPE_SIGNATURE'] ?? null, (string) cfg('stripe.webhook_secret')); }
        catch (Throwable $e) { log_line('Webhook refusé : ' . $e->getMessage()); if (!empty($_SERVER['HTTP_STRIPE_SIGNATURE'])) @file_put_contents(data_dir() . '/webhook-status.json', json_encode(['ok' => false, 'at' => now_ms(), 'error' => $e->getMessage()])); send(400, ['error' => $e->getMessage()]); }
        @file_put_contents(data_dir() . '/webhook-status.json', json_encode(['ok' => true, 'at' => now_ms()]));
        $obj = $ev['data']['object'] ?? []; $type = $ev['type'] ?? '';
        $subId = (string) ($obj['metadata']['submissionId'] ?? $obj['client_reference_id'] ?? '');
        if (($type === 'checkout.session.completed' && ($obj['payment_status'] ?? '') === 'paid') || $type === 'checkout.session.async_payment_succeeded') {
            if ($subId !== '') fill_country($subId, stripe_country($obj));   // l'hébergeur n'a pas situé l'IP : on prend le pays de Stripe
            if ($subId !== '' && finalize($subId, 'stripe')) send_then(200, ['received' => true], fn() => run_nft());
        } elseif ($type === 'checkout.session.expired' || $type === 'checkout.session.async_payment_failed') {
            $sub = q('SELECT client_id, status FROM ma_submissions WHERE id = ?', [$subId])->fetch();
            if ($sub && $sub['status'] === 'awaiting_payment') {
                q("UPDATE ma_submissions SET status = 'expired', frames = NULL, email = NULL WHERE id = ?", [$subId]);
                release($sub['client_id']);
            }
        }
        send(200, ['received' => true]);
    }

    if (preg_match('#^submission/([a-f0-9]{24})$#', $r, $m) && method('GET')) {
        $row = q('SELECT status, slot FROM ma_submissions WHERE id = ?', [$m[1]])->fetch();
        if (!$row) send(404, ['error' => 'Introuvable']);
        // au retour de Stripe : si le webhook n'est pas encore passé, on demande directement à Stripe
        if ($row['status'] === 'awaiting_payment' && !limited('subcheck:' . $m[1], 30, 600000)) {
            reconcile_stripe(1, $m[1]);
            $row = q('SELECT status, slot FROM ma_submissions WHERE id = ?', [$m[1]])->fetch();
        }
        send(200, ['status' => $row['status'] === 'paid_orphan' ? 'paid' : $row['status'], 'slot' => (int) $row['slot']]);
    }

    /* ---------- image d'un pas (utilisée par les NFT) ---------- */
    if (preg_match('#^png/([a-f0-9]{12})$#', $r, $m) && method('GET')) {
        $px = q("SELECT px FROM ma_frames WHERE id = ? AND status = 'live'", [$m[1]])->fetchColumn();
        if (!$px) send(404, ['error' => 'Pas introuvable']);
        $dir = data_dir() . '/png'; if (!is_dir($dir)) @mkdir($dir, 0750, true);
        $file = "$dir/{$m[1]}-" . substr(md5($px), 0, 8) . '.png';   // l'empreinte change si l'auteur corrige son dessin
        if (!is_file($file)) file_put_contents($file, frame_png(rle_decode($px)));
        header('Content-Type: image/png');
        header('Cache-Control: public, max-age=86400');
        header('Content-Length: ' . filesize($file));
        readfile($file); exit;
    }

    /* ---------- « ça m'intéresse » : prévenir l'auteur d'un NFT pas encore réclamé ---------- */
    if ($r === 'interest' && method('POST')) {
        $b = body_json(); $fid = $b['frameId'] ?? null;
        if (!is_client_id($b['clientId'] ?? null) || !is_string($fid) || !preg_match('/^[a-f0-9]{12}$/', $fid)) send(400, ['error' => 'Requête invalide']);
        if (limited('interest:' . $ip, 30, 3600000)) send(429, ['error' => 'Trop de demandes, réessaie plus tard.']);
        $f = q("SELECT * FROM ma_frames WHERE id = ? AND status = 'live'", [$fid])->fetch();
        if (!$f) send(404, ['error' => 'Pas introuvable']);
        send(200, interest_add($f, short_hash($b['clientId'] . '|' . $ip)));
    }

    /* ---------- réclamer ses NFT (lien reçu par e-mail) ---------- */
    if (preg_match('#^claim/([a-f0-9]{24})$#', $r, $m)) {
        $b = method('POST') ? body_json() : $_GET; $tok = (string) ($b['token'] ?? '');
        if (limited('claim:' . $ip, 60, 3600000)) send(429, ['error' => 'Trop de demandes, réessaie dans une heure.']);
        $s = q("SELECT * FROM ma_submissions WHERE id = ? AND status = 'paid'", [$m[1]])->fetch();
        if (!$s || !hash_equals(claim_token($m[1]), $tok)) send(404, ['error' => "Ce lien n'est pas valable."]);
        $fr = q("SELECT id, slot, nft_status, nft_xfer, held, status FROM ma_frames WHERE submission_id = ? ORDER BY slot", [$m[1]])->fetchAll();
        $info = fn($s, $fr) => ['ok' => true, 'held' => nft_site() || (bool) array_filter($fr, fn($f) => (int) $f['held'] === 1), 'name' => $s['name'], 'lang' => $s['lang'], 'until' => (int) $s['claim_until'], 'wallet' => (string) $s['wallet'],
            'expired' => $s['claim_until'] !== null && (int) $s['claim_until'] < now_ms() && trim((string) $s['wallet']) === '',
            'series' => $s['series_nft'] !== 'none' && $s['series_nft'] !== 'cancelled',
            'steps' => array_map(fn($f) => ['slot' => (int) $f['slot'], 'img' => '/frames/' . $f['id'] . '.png', 'nft' => in_array($f['nft_xfer'], ['pending', 'retry'], true) ? 'pending' : $f['nft_status'], 'live' => $f['status'] === 'live'],
                array_values(array_filter($fr, fn($f) => $f['status'] !== 'removed')))];
        if (method('GET')) send(200, $info($s, $fr));
        if (method('POST')) {
            $wallet = trim((string) ($b['wallet'] ?? ''));
            if (!preg_match('/^[1-9A-HJ-NP-Za-km-z]{32,44}$/', $wallet)) send(400, ['error' => 'Cette adresse de portefeuille Solana ne semble pas valide.']);
            if (trim((string) $s['wallet']) !== '') send(409, ['error' => 'Ces NFT ont déjà été réclamés.'] + $info($s, $fr));
            if ($s['claim_until'] === null || (int) $s['claim_until'] < now_ms()) send(410, ['error' => 'Le délai pour réclamer ces NFT est passé.']);
            claim_apply($s, $wallet);
            $s['wallet'] = $wallet; $fr = q("SELECT id, slot, nft_status, nft_xfer, held, status FROM ma_frames WHERE submission_id = ? ORDER BY slot", [$m[1]])->fetchAll();
            send_then(200, $info($s, $fr), fn() => run_nft());
        }
    }

    /* ---------- timelapse d'un dessin ---------- */
    if (preg_match('#^hist/([a-f0-9]{12})$#', $r, $m) && method('GET')) {
        $px = q("SELECT px FROM ma_frames WHERE id = ? AND status = 'live'", [$m[1]])->fetchColumn();
        $file = hist_file($m[1]);
        if (!$px || !is_file($file)) send(404, ['error' => "Ce pas n'a pas de timelapse."]);
        send(200, ['hist' => (string) file_get_contents($file), 'px' => $px], ['Cache-Control: public, max-age=60']);
    }

    /* ---------- bêta : l'auteur corrige son pas (7 jours après l'achat) ---------- */
    if (preg_match('#^fix/([a-f0-9]{12})$#', $r, $m) && method('GET')) {
        $cid = (string) ($_GET['clientId'] ?? ''); $tok = (string) ($_GET['token'] ?? '');
        if ($cid !== '' && !is_client_id($cid)) $cid = '';
        if ($cid === '' && $tok === '') send(200, ['ok' => false]);
        if (limited('fixq:' . ($cid ?: $tok), 120, 600000)) send(429, ['error' => 'Trop de demandes, réessaie dans quelques minutes.']);
        $c = fix_check($m[1], $cid, $tok);
        if (is_string($c)) {   // l'auteur (même appareil) peut demander une modification à l'éditeur
            $mine = $cid !== '' && (bool) q('SELECT COUNT(*) FROM ma_frames f JOIN ma_submissions s ON s.id = f.submission_id WHERE f.id = ? AND s.client_id = ?', [$m[1], $cid])->fetchColumn();
            send(200, ['ok' => false, 'reason' => $c, 'mine' => $mine, 'ask' => mail_from()]);
        }
        [$f, , $until] = $c;
        send(200, ['ok' => true, 'until' => $until, 'slot' => (int) $f['slot'], 'px' => $f['px'], 'left' => MA_FIX_MAX - (int) $f['fix_count'], 'hidden' => $f['status'] === 'hidden']);
    }
    if (preg_match('#^fix/([a-f0-9]{12})$#', $r, $m) && method('POST')) {
        $b = body_json(); $cid = (string) ($b['clientId'] ?? ''); $tok = (string) ($b['token'] ?? '');
        if ($cid !== '' && !is_client_id($cid)) $cid = '';
        if (limited('fix:' . ($cid ?: $tok), 30, 3600000)) send(429, ['error' => 'Trop de corrections d\'un coup, réessaie dans une heure.']);
        $rle = $b['px'] ?? null;
        if (rle_decode($rle) === null) send(400, ['error' => 'Dessin invalide.']);
        $c = fix_check($m[1], $cid, $tok);
        if (is_string($c)) send(403, ['error' => $c]);
        [$f, $s] = $c;
        fix_apply($f, $s, $rle, $b['hist'] ?? '');
        send_then(200, ['ok' => true, 'review' => $f['status'] === 'hidden'], fn() => run_nft());
    }

    /* ---------- GIF animé d'une série (utilisé par le NFT de la série) ---------- */
    if (preg_match('#^gif/([a-f0-9]{24})$#', $r, $m) && method('GET')) {
        $fr = series_frames($m[1]);
        if (count($fr) < 2) send(404, ['error' => 'Série introuvable']);
        $dir = data_dir() . '/gif'; if (!is_dir($dir)) @mkdir($dir, 0750, true);
        $file = "$dir/{$m[1]}-" . substr(md5(implode(',', array_column($fr, 'id')) . '|' . implode(',', array_column($fr, 'px'))), 0, 8) . '.gif';
        if (!is_file($file)) file_put_contents($file, series_gif(array_map(fn($f) => rle_decode($f['px']), $fr)));
        header('Content-Type: image/gif');
        header('Cache-Control: public, max-age=86400');
        header('Content-Length: ' . filesize($file));
        readfile($file); exit;
    }

    /* ---------- admin ---------- */
    if ($r === 'admin/overview' && method('GET')) {
        admin_check();
        $filter = (string) ($_GET['filter'] ?? 'all'); $page = max(0, (int) ($_GET['page'] ?? 0)); $per = 60;
        $where = ['all' => '1 = 1', 'live' => "f.status = 'live'", 'removed' => "f.status = 'removed'",
            'reported' => "f.status <> 'removed' AND (f.status = 'hidden' OR EXISTS (SELECT 1 FROM ma_reports r WHERE r.frame_id = f.id))",
            'nft' => "f.nft_status IN ('failed','retry','pending')"][$filter] ?? '1 = 1';
        $args = [];
        if (isset($_GET['slot']) && ctype_digit((string) $_GET['slot'])) { $where .= ' AND f.slot = ?'; $args[] = (int) $_GET['slot']; }
        $rows = q("SELECT f.*, (SELECT mail_status FROM ma_submissions s WHERE s.id = f.submission_id) AS mail, (SELECT gift FROM ma_submissions s WHERE s.id = f.submission_id) AS gift, (SELECT CASE WHEN s.email IS NULL OR s.email = '' THEN 0 ELSE 1 END FROM ma_submissions s WHERE s.id = f.submission_id AND s.status = 'paid') AS has_email, (SELECT COUNT(*) FROM ma_votes v WHERE v.frame_id = f.id) AS votes, (SELECT COUNT(*) FROM ma_reports r WHERE r.frame_id = f.id) AS reports
                   FROM ma_frames f WHERE $where ORDER BY f.seq DESC LIMIT " . ($per + 1) . ' OFFSET ' . ($page * $per), $args)->fetchAll();
        $more = count($rows) > $per; if ($more) array_pop($rows);
        $frames = array_map(fn($f) => ['id' => $f['id'], 'position' => (int) $f['slot'], 'name' => $f['name'], 'country' => $f['country'], 't' => (int) $f['t'], 'status' => $f['status'], 'px' => $f['px'],
            'votes' => (int) $f['votes'], 'reports' => (int) $f['reports'], 'mail' => (string) $f['mail'], 'hasEmail' => $f['has_email'] === null ? null : (int) $f['has_email'], 'nft' => ['status' => $f['nft_status'], 'error' => $f['nft_error'], 'attempts' => (int) $f['nft_attempts'], 'held' => (int) $f['held'], 'xfer' => $f['nft_xfer'], 'mine' => $f['nft_owner'] !== null && $f['nft_owner'] === site_custody() && !(int) $f['held'], 'gift' => (int) $f['gift'], 'site' => str_starts_with((string) $f['nft_id'], 'sol:'), 'mint' => (string) $f['mint']]], $rows);
        $stats = cache_get('adminstats', 10000, function () {
            $count = fn(string $st) => (int) q('SELECT COUNT(*) FROM ma_submissions WHERE status = ?', [$st])->fetchColumn();
            $now = now_ms();
            return ['live' => live_count(), 'paid' => $count('paid'), 'awaiting' => $count('awaiting_payment'), 'expired' => $count('expired'), 'orphans' => $count('paid_orphan'),
                'revenueCents' => (int) q("SELECT COALESCE(SUM(amount),0) FROM ma_submissions WHERE status IN ('paid','paid_orphan')")->fetchColumn(),
                'drawing' => (int) q('SELECT COUNT(*) FROM ma_resv WHERE queued = 0 AND until_ms > ?', [$now])->fetchColumn(),
                'queue' => (int) q('SELECT COUNT(*) FROM ma_resv WHERE queued = 1 AND until_ms > ?', [$now])->fetchColumn(),
                'artists' => artists_count(),
                'reported' => (int) q("SELECT COUNT(*) FROM ma_frames f WHERE f.status <> 'removed' AND (f.status = 'hidden' OR EXISTS (SELECT 1 FROM ma_reports r WHERE r.frame_id = f.id))")->fetchColumn()];
        });
        // NFT qui n'arrivent pas à partir (ex. plus de crédits Crossmint) : toujours à jour, pas mis en cache
        $nftStuck = (int) q("SELECT COUNT(*) FROM ma_frames WHERE status <> 'removed' AND nft_status IN ('retry','failed')")->fetchColumn();
        $nftErr = $nftStuck ? (string) (q("SELECT nft_error FROM ma_frames WHERE status <> 'removed' AND nft_status IN ('retry','failed') ORDER BY seq DESC LIMIT 1")->fetchColumn() ?: '') : '';
        $wh = @json_decode((string) @file_get_contents(data_dir() . '/webhook-status.json'), true) ?: null;
        if ($wh && ($wh['error'] ?? '') === 'Signature absente') $wh = null;   // requête qui ne venait pas de Stripe
        $stats['webhook'] = $wh; $stats['awaitingNow'] = (int) q("SELECT COUNT(*) FROM ma_submissions WHERE status = 'awaiting_payment'")->fetchColumn();
        $stats['nftStuck'] = $nftStuck; $stats['nftFailed'] = $nftStuck ? (int) q("SELECT COUNT(*) FROM ma_frames WHERE status <> 'removed' AND nft_status = 'failed'")->fetchColumn() : 0; $stats['nftError'] = $nftErr;
        send_then(200, ['frames' => $frames, 'page' => $page, 'more' => $more, 'stats' => $stats,
            'config' => ['market' => meta_get('market_on') ? 1 : 0, 'payment' => payment_mode(), 'nft' => nft_on() ? (cfg('crossmint.env', 'staging') . ' · ' . nft_chain() . ' · ' . nft_collection()) : 'désactivé',
                'publicUrl' => public_url() ?: '(non défini)', 'window' => window_size(), 'reportHide' => report_hide(), 'resetAllowed' => reset_allowed()]], fn() => reconcile_stripe(10));
    }
    // remise à zéro de la marche (phase de test uniquement : refusée dès que Stripe ou Crossmint sont en réel)
    if ($r === 'admin/custody' && method('GET')) {   // NFT gardés pour les auteurs sans portefeuille : à qui les envoyer, et jusqu'à quand
        admin_check();
        $rows = q("SELECT s.id, LOWER(s.email) AS email, s.name, s.paid_at, s.claim_until, s.series_nft, f.slot, f.nft_status, f.nft_id, f.status
                   FROM ma_submissions s JOIN ma_frames f ON f.submission_id = s.id
                   WHERE s.status = 'paid' AND (s.wallet IS NULL OR s.wallet = '') AND s.gift = 0 AND s.paid_at >= ? ORDER BY s.paid_at, f.slot", [MA_CUSTODY_SINCE])->fetchAll();
        date_default_timezone_set('Europe/Paris');
        $d = fn(int $ms) => $ms ? date('Y-m-d', intdiv($ms, 1000)) : '';
        $cell = function ($v) { $v = (string) $v; if ($v !== '' && strpbrk($v[0], '=+-@') !== false) $v = "'" . $v; return '"' . str_replace('"', '""', $v) . '"'; };
        $out = "\xEF\xBB\xBF" . implode(';', ['e-mail', 'signature', 'NFT', 'état du NFT', 'identifiant Crossmint', 'acheté le', 'réclamable jusqu\'au']) . "\r\n";
        $series = [];
        foreach ($rows as $x) {
            $lim = $d((int) ($x['claim_until'] ?: (int) $x['paid_at'] + 365 * 86400000));
            $out .= implode(';', array_map($cell, [$x['email'], $x['name'], 'Pas n°' . $x['slot'] . ($x['status'] !== 'live' ? ' (retiré)' : ''), $x['nft_status'], (string) $x['nft_id'], $d((int) $x['paid_at']), $lim])) . "\r\n";
            if ($x['series_nft'] !== 'none') $series[$x['id']][] = $x;
        }
        foreach ($series as $sid => $xs) {
            $s = q('SELECT series_nft, series_nft_id FROM ma_submissions WHERE id = ?', [$sid])->fetch();
            $x = $xs[0]; $z = end($xs);
            $out .= implode(';', array_map($cell, [$x['email'], $x['name'], 'Série animée n°' . $x['slot'] . ' à ' . $z['slot'], $s['series_nft'], (string) $s['series_nft_id'], $d((int) $x['paid_at']), $d((int) ($x['claim_until'] ?: (int) $x['paid_at'] + 365 * 86400000))])) . "\r\n";
        }
        header('Content-Type: text/csv; charset=utf-8'); header('Content-Disposition: attachment; filename="mosaic-army-nft-gardes-' . date('Y-m-d') . '.csv"'); header('Cache-Control: no-store');
        echo $out; exit;
    }
    if ($r === 'admin/emails' && method('GET')) {   // carnet d'adresses des auteurs (paiements validés), au format tableur
        admin_check();
        $rows = q("SELECT LOWER(email) AS email, name, country, amount, paid_at, newsletter, (SELECT COUNT(*) FROM ma_frames f WHERE f.submission_id = s.id) AS n
                   FROM ma_submissions s WHERE status IN ('paid','paid_orphan') AND email IS NOT NULL AND email <> '' ORDER BY paid_at")->fetchAll();
        $by = [];
        foreach ($rows as $x) {
            $e = $x['email'];
            if (!isset($by[$e])) $by[$e] = ['name' => $x['name'], 'country' => $x['country'], 'n' => 0, 'cents' => 0, 'first' => (int) $x['paid_at'], 'last' => 0, 'news' => 0];
            $o = &$by[$e]; $o['n'] += (int) $x['n']; $o['cents'] += (int) $x['amount']; $o['last'] = (int) $x['paid_at']; $o['name'] = $x['name'] ?: $o['name'];
            if ((int) $x['newsletter']) $o['news'] = 1; unset($o);
        }
        date_default_timezone_set('Europe/Paris');
        $d = fn(int $ms) => $ms ? date('Y-m-d H:i', intdiv($ms, 1000)) : '';
        $cell = function ($v) { $v = (string) $v; if ($v !== '' && strpbrk($v[0], '=+-@') !== false) $v = "'" . $v; return '"' . str_replace('"', '""', $v) . '"'; };
        $out = "\xEF\xBB\xBF" . implode(';', ['e-mail', 'signature', 'pays', 'pas', 'total (€)', 'premier achat', 'dernier achat', 'accepte les nouvelles']) . "\r\n";
        foreach ($by as $e => $o) $out .= implode(';', array_map($cell, [$e, $o['name'], $o['country'], $o['n'], number_format($o['cents'] / 100, 2, ',', ''), $d($o['first']), $d($o['last']), $o['news'] ? 'oui' : 'non'])) . "\r\n";
        header('Content-Type: text/csv; charset=utf-8'); header('Content-Disposition: attachment; filename="mosaic-army-emails-' . date('Y-m-d') . '.csv"'); header('Cache-Control: no-store');
        echo $out; exit;
    }
    if ($r === 'admin/reset' && method('POST')) {
        admin_check();
        if (!reset_allowed()) send(403, ['error' => 'Remise à zéro impossible : le site est en mode réel (clé Stripe live ou Crossmint en production).']);
        if (trim((string) (body_json()['confirm'] ?? '')) !== 'EFFACER') send(400, ['error' => 'Tape EFFACER pour confirmer.']);
        $pdo = db(); $pdo->beginTransaction();
        try {
            foreach (['ma_votes', 'ma_reports', 'ma_resv', 'ma_frames', 'ma_submissions', 'ma_chunks', 'ma_limits'] as $t) $pdo->exec("DELETE FROM $t");
            // le compteur de révisions continue de monter : les anciennes planches gardées en cache ne peuvent pas réapparaître
            q("UPDATE ma_meta SET v = v + 1 WHERE k IN ('rev', 'epoch')");
            q("UPDATE ma_meta SET v = 0 WHERE k IN ('seq', 'contig', 'nft_lock', 'slot_lock')");
            $pdo->commit();
        } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
        foreach (['/chunks/*', '/png/*', '/cache-*.json'] as $g) foreach (glob(data_dir() . $g) ?: [] as $f) if (is_file($f)) @unlink($f);
        log_line('Marche remise à zéro depuis l\'admin (phase de test).');
        send(200, ['ok' => true]);
    }
    // relancer d'un coup tous les NFT en attente ou en échec (après une recharge de crédits Crossmint)
    /* ---------- Instagram : publications à valider ---------- */
    if ($r === 'admin/ig' && method('GET')) {
        admin_check();
        if (!ig_on()) send(200, ['on' => false, 'items' => []]);
        ig_scan();
        $rows = q("SELECT * FROM ma_ig ORDER BY CASE status WHEN 'failed' THEN 0 WHEN 'draft' THEN 1 WHEN 'approved' THEN 2 WHEN 'processing' THEN 2 ELSE 3 END, created DESC LIMIT 60")->fetchAll();
        $items = [];
        foreach ($rows as $it) {
            $imgs = [];
            foreach (json_decode((string) $it['media'], true) ?: [] as $fid) {
                $f = q('SELECT id, slot, px, status FROM ma_frames WHERE id = ?', [$fid])->fetch();
                $imgs[] = $f ? ['slot' => (int) $f['slot'], 'url' => '/api/igimg/' . $f['id'] . '.jpg?v=' . substr(md5($f['px']), 0, 8), 'ok' => $f['status'] === 'live'] : ['slot' => 0, 'url' => '', 'ok' => false];
            }
            $items[] = ['id' => $it['id'], 'kind' => $it['kind'], 'ref' => $it['ref'], 'status' => $it['status'], 'caption' => (string) $it['caption'], 'imgs' => $imgs,
                'video' => $it['video'] ? '/api/igvid/' . $it['video'] : '', 'error' => (string) $it['error'], 'permalink' => (string) $it['permalink'], 'created' => (int) $it['created'], 'published' => (int) $it['published']];
        }
        send(200, ['on' => true, 'items' => $items, 'pending' => (int) q("SELECT COUNT(*) FROM ma_ig WHERE status = 'draft'")->fetchColumn()]);
    }
    if ($r === 'admin/ig/skip-all' && method('POST')) { admin_check(); q("UPDATE ma_ig SET status = 'skipped' WHERE status = 'draft'"); send(200, ['ok' => true]); }
    if (preg_match('#^admin/ig/([a-f0-9]{16})/(approve|skip|retry|caption|video)$#', $r, $m) && method('POST')) {
        admin_check();
        $it = q('SELECT * FROM ma_ig WHERE id = ?', [$m[1]])->fetch();
        if (!$it) send(404, ['error' => 'Publication introuvable']);
        if ($m[2] === 'video') {   // vidéo de la marche pour un palier (MP4), envoyée depuis l'admin
            $raw = file_get_contents('php://input');
            if (!$raw || strlen($raw) > 200 * 1024 * 1024 || substr($raw, 4, 4) !== 'ftyp') send(400, ['error' => 'Envoie une vidéo MP4 (créée avec « partager » sur le site, par exemple).']);
            $name = bin2hex(random_bytes(8)) . '.mp4'; file_put_contents(ig_dir() . '/' . $name, $raw);
            if ($it['video']) @unlink(ig_dir() . '/' . $it['video']);
            q('UPDATE ma_ig SET video = ? WHERE id = ?', [$name, $it['id']]);
            send(200, ['ok' => true]);
        }
        $b = body_json();
        if (isset($b['caption']) && in_array($it['status'], ['draft', 'failed'], true)) q('UPDATE ma_ig SET caption = ? WHERE id = ?', [mb_substr((string) $b['caption'], 0, 2200), $it['id']]);
        if ($m[2] === 'skip') q("UPDATE ma_ig SET status = 'skipped' WHERE id = ? AND status IN ('draft','failed')", [$it['id']]);
        if ($m[2] === 'approve' || $m[2] === 'retry') {
            if (!in_array($it['status'], ['draft', 'failed', 'skipped'], true)) send(409, ['error' => 'Cette publication est déjà partie ou en cours.']);
            q("UPDATE ma_ig SET status = 'approved', next = 0, attempts = 0, error = NULL, step = NULL WHERE id = ?", [$it['id']]);
            send_then(200, ['ok' => true], fn() => run_nft());
        }
        send(200, ['ok' => true]);
    }
    /* ---------- NFT créés par le site (Solana) ---------- */
    if ($r === 'admin/sol' && method('GET')) {
        admin_check();
        $st = sol_state(); $w = sol_wallet(); $out = ['image' => colimg_url(), 'helius' => sol_helius_key() !== '', 'alertTo' => alert_email(),
            'legacy' => (int) q("SELECT COUNT(*) FROM ma_frames WHERE status IN ('live','hidden') AND (nft_status = 'claim' OR (nft_status IN ('minted','retry','failed') AND (nft_id IS NULL OR nft_id NOT LIKE 'sol:%')))")->fetchColumn(),
            'held' => (int) q("SELECT COUNT(*) FROM ma_frames WHERE held = 1")->fetchColumn(),
            'xferWait' => (int) q("SELECT COUNT(*) FROM ma_frames WHERE nft_xfer IN ('pending','retry')")->fetchColumn() + (int) q("SELECT COUNT(*) FROM ma_submissions WHERE series_xfer IN ('pending','retry')")->fetchColumn(),
            'xferFailed' => (int) q("SELECT COUNT(*) FROM ma_frames WHERE nft_xfer = 'failed'")->fetchColumn() + (int) q("SELECT COUNT(*) FROM ma_submissions WHERE series_xfer = 'failed'")->fetchColumn(),
            'network' => sol_net(), 'provider' => meta_get('nft_provider') === 1 ? 'site' : 'crossmint', 'active' => nft_site(),
            'wallet' => $w['pub'] ?? '', 'collection' => $st['collection'] ?? '', 'tree' => $st['tree'] ?? '', 'royalty' => sol_royalty_wallet(),
            'minted' => (int) q("SELECT COUNT(*) FROM ma_frames WHERE nft_id LIKE 'sol:%'")->fetchColumn() + (int) q("SELECT COUNT(*) FROM ma_submissions WHERE series_nft_id LIKE 'sol:%'")->fetchColumn(),
            'capacity' => (int) ($st['tree_capacity'] ?? 0), 'test' => $st['test'] ?? null];
        try {
            if ($w) $out['balance'] = sol_balance($w['pub']) / 1e9;
            $c = sol_costs(); $out['cost_collection'] = $c['collection'] / 1e9; $out['cost_tree'] = $c['tree'] / 1e9;
        } catch (Throwable $e) { $out['rpc_error'] = $e->getMessage(); }
        send(200, $out);
    }
    if (preg_match('#^admin/sol/(wallet|airdrop|collection|tree|test|provider|network|backup|remint|xfer-retry)$#', $r, $m) && method('POST')) {
        admin_check(); $b = body_json();
        try {
            switch ($m[1]) {
                case 'wallet': $w = sol_wallet(true); send(200, ['ok' => true, 'wallet' => $w['pub']]);
                case 'airdrop':
                    if (sol_mainnet()) send(400, ['error' => 'Pas de SOL gratuits sur le réseau réel.']);
                    $w = sol_wallet(true); $sig = sol_rpc('requestAirdrop', [$w['pub'], 1000000000]);
                    send(200, ['ok' => true, 'sig' => $sig]);
                case 'collection': send(200, ['ok' => true, 'collection' => sol_create_collection()]);
                case 'tree': send(200, ['ok' => true, 'tree' => sol_create_tree()]);
                case 'test':   // un NFT d'essai, envoyé dans le portefeuille des royalties (ton Phantom)
                    $sig = sol_mint_send(sol_royalty_wallet(), 'mosaic.army — essai', public_url() . '/api/nftmeta/collection.json');
                    $stt = sol_wait($sig, 40);
                    if (!$stt || !$stt['ok']) throw new RuntimeException('essai non confirmé' . ($stt ? ' : ' . json_encode($stt['err']) : '') . " ($sig)");
                    $asset = sol_mint_result($sig); $s = sol_state(); $s['test'] = ['asset' => $asset, 'sig' => $sig, 'at' => now_ms()]; sol_state_put($s);
                    log_line('Solana (' . sol_net() . ") : NFT d'essai créé $asset");
                    send(200, ['ok' => true, 'asset' => $asset, 'sig' => $sig]);
                case 'network':
                    meta_put('sol_mainnet', !empty($b['mainnet']) ? 1 : 0);
                    if (empty($b['mainnet'])) meta_put('nft_provider', 0);
                    send(200, ['ok' => true]);
                case 'provider':
                    if (!empty($b['site']) && !(sol_mainnet() && sol_ready())) send(400, ['error' => "Il faut d'abord le réseau réel, avec la collection et le registre créés."]);
                    meta_put('nft_provider', !empty($b['site']) ? 1 : 0);
                    log_line('NFT : les nouveaux NFT sont désormais créés par ' . (!empty($b['site']) ? 'le site' : 'Crossmint'));
                    send(200, ['ok' => true]);
                case 'remint': $n = sol_remint_legacy(); cache_clear(); send_then(200, ['ok' => true, 'count' => $n], fn() => run_nft(20));
                case 'xfer-retry':
                    $n = q("UPDATE ma_frames SET nft_xfer = 'pending', nft_attempts = 0, nft_next = 0 WHERE nft_xfer IN ('retry','failed')")->rowCount()
                       + q("UPDATE ma_submissions SET series_xfer = 'pending', series_attempts = 0, series_next = 0 WHERE series_xfer IN ('retry','failed')")->rowCount();
                    send_then(200, ['ok' => true, 'count' => $n], fn() => run_nft(20));
                case 'backup':   // clé secrète du portefeuille du site, à importer dans Phantom (« Importer une clé privée »)
                    $w = sol_wallet(); if (!$w) send(404, ['error' => "Le portefeuille du site n'existe pas encore."]);
                    log_line('Solana : sauvegarde de la clé du portefeuille du site affichée dans l\'admin');
                    send(200, ['ok' => true, 'secret' => b58enc($w['sk']), 'wallet' => $w['pub']]);
            }
        } catch (Throwable $e) { send(502, ['error' => $e->getMessage()]); }
    }
    if ($r === 'admin/alert-test' && method('POST')) {   // e-mail d'essai des alertes
        admin_check(); meta_put('alert_test', 0); $GLOBALS['ma_mail_err'] = '';
        $ok = send_alert('test', "e-mail d'essai", ["Ceci est un e-mail d'essai des alertes de mosaic.army.", "Tu recevras ce type d'e-mail si le portefeuille du site manque de SOL, si le registre des NFT est presque plein, ou si des NFT restent bloqués."]);
        send($ok ? 200 : 502, $ok ? ['ok' => true, 'to' => alert_email()] : ['error' => "L'e-mail n'est pas parti" . (($GLOBALS['ma_mail_err'] ?? '') !== '' ? ' : ' . $GLOBALS['ma_mail_err'] : '.')]);
    }
    if ($r === 'admin/market' && method('POST')) {   // boutons « Acheter / faire une offre » vers Magic Eden (une fois la collection validée)
        admin_check(); $b = body_json();
        meta_put('market_on', !empty($b['on']) ? 1 : 0); cache_clear();
        send(200, ['ok' => true, 'on' => meta_get('market_on') ? 1 : 0]);
    }
    if ($r === 'admin/nft/retry-all' && method('POST')) {
        admin_check();
        $n = q("UPDATE ma_frames SET nft_status = 'pending', nft_attempts = 0, nft_next = 0 WHERE status <> 'removed' AND nft_status IN ('failed','retry')")->rowCount();
        cache_clear();
        send_then(200, ['ok' => true, 'count' => $n], fn() => run_nft(20));
    }
    if (preg_match('#^admin/frames/([a-f0-9]{12})/(remove|restore|keep|retry-nft|burn|move|allow-fix|hide|claim-link|resend-mail|set-email)$#', $r, $m) && method('POST')) {
        admin_check();
        $f = q('SELECT id, slot, status, nft_status, nft_id, submission_id FROM ma_frames WHERE id = ?', [$m[1]])->fetch();
        if (!$f) send(404, ['error' => 'Pas introuvable']);
        if ($m[2] === 'set-email') {   // retrouver l'e-mail d'un ancien achat (effacé par les premières versions du site ; il est dans Stripe)
            $e = trim((string) (body_json()['email'] ?? ''));
            if (!is_email($e)) send(400, ['error' => 'Cet e-mail ne semble pas valide.']);
            q("UPDATE ma_submissions SET email = ? WHERE id = ? AND status = 'paid'", [$e, $f['submission_id']]);
            log_line("E-mail ajouté à la main pour l'achat du pas n°{$f['slot']}");
            send(200, ['ok' => true]);
        }
        if ($m[2] === 'claim-link') {   // lien de réclamation des NFT, à renvoyer à l'auteur
            $lang = (string) q('SELECT lang FROM ma_submissions WHERE id = ?', [$f['submission_id']])->fetchColumn();
            send(200, ['ok' => true, 'url' => claim_url($f['submission_id'], $lang === 'en' ? 'en' : 'fr')]);
        }
        if ($m[2] === 'resend-mail') {   // envoi immédiat, avec le résultat affiché dans l'admin
            $s = q('SELECT * FROM ma_submissions WHERE id = ?', [$f['submission_id']])->fetch();
            if (!$s || !is_email((string) $s['email'])) send(400, ['error' => "Pas d'e-mail enregistré pour l'achat du pas n°{$f['slot']} (sur les premiers achats, l'e-mail était effacé une fois le NFT envoyé : il n'est plus que dans Stripe)."]);
            $fr = q("SELECT id, slot FROM ma_frames WHERE submission_id = ? AND status = 'live' ORDER BY slot", [$s['id']])->fetchAll();
            if (!$fr) send(400, ['error' => "Aucun pas de cet achat n'est dans la marche."]);
            [$subject, $html, $text] = purchase_mail($s, $fr);
            if (!send_mail((string) $s['email'], $subject, $html, $text)) { log_line("Échec de l'envoi manuel de l'e-mail ({$s['id']})"); send(502, ['error' => "Le serveur d'e-mail d'OVH a refusé l'envoi" . (!empty($GLOBALS['ma_mail_err']) ? ' : ' . $GLOBALS['ma_mail_err'] . (str_contains($GLOBALS['ma_mail_err'], '535') ? " (mot de passe de la boîte nft@ incorrect dans config.php ?)" : '') : '') . ". Réessaie dans quelques minutes ; si ça continue, envoie-moi ce message."]); }
            q("UPDATE ma_submissions SET mail_status = 'sent' WHERE id = ?", [$s['id']]);
            log_line("E-mail d'achat envoyé à la main ({$s['id']})");
            $e = (string) $s['email']; $at = strpos($e, '@');
            send(200, ['ok' => true, 'to' => substr($e, 0, min(2, $at)) . '…' . substr($e, $at)]);
        }
        $slotTaken = fn() => (int) q("SELECT COUNT(*) FROM ma_frames WHERE slot = ? AND status = 'live' AND id <> ?", [$f['slot'], $f['id']])->fetchColumn() > 0;
        if ($m[2] === 'remove') { q("UPDATE ma_frames SET status = 'removed' WHERE id = ?", [$f['id']]); foreach (glob(data_dir() . "/png/{$f['id']}*.png") ?: [] as $old) @unlink($old); chunk_touch((int) $f['slot']); contig_drop((int) $f['slot']); cache_clear(); }
        if ($m[2] === 'hide' && $f['status'] === 'live') {   // modération : masqué le temps que l'auteur corrige ; l'éditeur décide ensuite
            q("UPDATE ma_frames SET status = 'hidden' WHERE id = ?", [$f['id']]); chunk_touch((int) $f['slot']); contig_drop((int) $f['slot']); cache_clear();
        }
        if ($m[2] === 'restore' || $m[2] === 'keep') {
            if ($f['status'] !== 'live' && $slotTaken()) send(409, ['error' => tr("La case n°{slot} a déjà été redessinée par quelqu'un d'autre.", ['slot' => $f['slot']])]);
            if ($m[2] === 'keep') q('DELETE FROM ma_reports WHERE frame_id = ?', [$f['id']]);
            q("UPDATE ma_frames SET status = 'live' WHERE id = ?", [$f['id']]); chunk_touch((int) $f['slot']); contig_advance(); cache_clear();
        }
        if ($m[2] === 'burn') {   // retirer le pas (s'il ne l'est pas déjà) puis détruire son NFT : irréversible
            if ($f['nft_status'] !== 'minted' || !$f['nft_id']) send(409, ['error' => "Ce pas n'a pas de NFT envoyé à détruire."]);
            if ($f['status'] !== 'removed') { q("UPDATE ma_frames SET status = 'removed' WHERE id = ?", [$f['id']]); foreach (glob(data_dir() . "/png/{$f['id']}*.png") ?: [] as $old) @unlink($old); chunk_touch((int) $f['slot']); contig_drop((int) $f['slot']); cache_clear(); }
            try { crossmint_burn((string) $f['nft_id']); }
            catch (Throwable $e) { log_line("Destruction du NFT du pas n°{$f['slot']} impossible : " . $e->getMessage()); send(502, ['error' => 'Le pas est retiré, mais Crossmint a refusé de détruire le NFT : ' . $e->getMessage()]); }
            q("UPDATE ma_frames SET nft_status = 'burned', nft_error = NULL WHERE id = ?", [$f['id']]);
        }
        if ($m[2] === 'allow-fix') {   // bêta : permettre à l'auteur de corriger ce pas depuis n'importe quel appareil, 7 jours
            $until = now_ms() + MA_FIX_DAYS * 86400000;
            q('UPDATE ma_submissions SET fix_until = ? WHERE id = ?', [$until, $f['submission_id']]);
            q('UPDATE ma_frames SET fix_count = 0 WHERE id = ?', [$f['id']]);
            log_line("Admin : correction ouverte pour le pas n°{$f['slot']}");
            send(200, ['ok' => true, 'url' => public_url() . '/?corriger=' . $f['id'] . '.' . fix_token($f['id'], $until), 'until' => $until]);
        }
        if ($m[2] === 'move') {   // NFT coincé dans un portefeuille e-mail Crossmint : on le détruit et on le recrée dans le portefeuille indiqué
            $w = trim((string) (body_json()['wallet'] ?? ''));
            if (!preg_match('/^[1-9A-HJ-NP-Za-km-z]{32,44}$/', $w)) send(400, ['error' => "Adresse de portefeuille Solana invalide."]);
            if ($f['nft_status'] !== 'minted' || !$f['nft_id'] || $f['status'] !== 'live') send(409, ['error' => "Ce pas n'a pas de NFT envoyé à déplacer."]);
            try { crossmint_burn((string) $f['nft_id']); }
            catch (Throwable $e) { log_line("Déplacement du NFT du pas n°{$f['slot']} : destruction refusée : " . $e->getMessage()); send(502, ['error' => "Crossmint a refusé de détruire l'ancien NFT, rien n'a changé : " . $e->getMessage()]); }
            q("UPDATE ma_frames SET nft_status = 'pending', nft_attempts = 0, nft_next = 0, nft_error = NULL, nft_id = NULL WHERE id = ?", [$f['id']]);
            q("UPDATE ma_submissions SET wallet = ? WHERE id = (SELECT submission_id FROM ma_frames WHERE id = ?)", [$w, $f['id']]);
            log_line("Admin : NFT du pas n°{$f['slot']} détruit, recréé vers $w");
            send_then(200, ['ok' => true], fn() => run_nft());
        }
        log_line("Admin : {$m[2]} sur le pas n°{$f['slot']} ({$f['id']})");
        if ($m[2] === 'retry-nft') {
            q("UPDATE ma_frames SET nft_status = 'pending', nft_attempts = 0, nft_next = 0 WHERE id = ? AND nft_status IN ('failed','retry','cancelled')", [$f['id']]);
            send_then(200, ['ok' => true], fn() => run_nft());
        }
        send(200, ['ok' => true]);
    }

    send(404, ['error' => 'Route inconnue']);
} catch (Throwable $e) {
    log_line('Erreur : ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    if (!headers_sent()) send(500, ['error' => 'Erreur serveur']);
}
