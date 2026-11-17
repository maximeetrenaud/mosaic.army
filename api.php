<?php
// Mosaic Army — API du site. Les adresses /api/... et /frames/<id>.png arrivent ici (voir .htaccess).
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/services.php';
require __DIR__ . '/lib/core.php';

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: strict-origin-when-cross-origin');

function send(int $code, array $payload, array $headers = []): never {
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
function method(string $m): bool { return ($_SERVER['REQUEST_METHOD'] ?? 'GET') === $m; }

function admin_check(): void {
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
    $ip = client_ip();
    if (mt_rand(1, 50) === 1) cleanup();

    /* ---------- configuration publique ---------- */
    if ($r === 'config' && method('GET')) {
        $gtm = (string) cfg('gtm_id', '');
        send(200, ['priceCents' => price_cents(), 'currency' => 'eur', 'maxSeries' => max_series(), 'payment' => payment_mode(),
            'turnstileSiteKey' => (string) cfg('turnstile.site_key', ''), 'gtmId' => preg_match('/^GTM-[A-Z0-9]+$/', $gtm) ? $gtm : '', 'nft' => nft_on()]);
    }

    /* ---------- la marche ---------- */
    if ($r === 'frames' && method('GET')) {
        $v = meta_get('version'); $etag = '"v' . $v . '"';
        if (($_SERVER['HTTP_IF_NONE_MATCH'] ?? '') === $etag) { http_response_code(304); header('ETag: ' . $etag); exit; }
        $frames = array_map(fn($f) => ['id' => $f['id'], 'slot' => (int) $f['slot'], 's' => (int) $f['s'], 't' => (int) $f['t'], 'name' => $f['name'],
            'px' => $f['px'], 'sub' => short_hash($f['submission_id'])], live_frames());
        send(200, ['version' => $v, 'frames' => $frames], ['ETag: ' . $etag]);
    }

    if ($r === 'state' && method('GET')) {
        $cid = $_GET['clientId'] ?? null; $cid = is_client_id($cid) ? $cid : null;
        $act = active_resv(); $live = live_count();
        $me = $cid ? reservation($cid) : null;
        $votes = []; $mine = [];
        foreach (q("SELECT v.frame_id, COUNT(*) AS c FROM ma_votes v JOIN ma_frames f ON f.id = v.frame_id AND f.status = 'live' GROUP BY v.frame_id")->fetchAll() as $row) $votes[$row['frame_id']] = (int) $row['c'];
        if ($cid) $mine = q('SELECT frame_id FROM ma_votes WHERE voter = ?', [short_hash($cid)])->fetchAll(PDO::FETCH_COLUMN);
        $payload = ['version' => meta_get('version'), 'live' => $live,
            'resv' => ['me' => $me ? ['until' => (int) $me['until_ms'], 'n' => (int) $me['n'], 'slot' => $live + ahead_of($cid, $act) + 1, 'ahead' => ahead_of($cid, $act)] : null,
                'drawing' => count(array_filter($act, fn($x) => $x['client_id'] !== $cid)), 'nextSlot' => $live + ahead_of($cid, $act) + 1],
            'votes' => (object) $votes, 'myVotes' => $mine, 'now' => now_ms()];
        if (nft_due()) send_then(200, $payload, fn() => run_nft(3));
        send(200, $payload);
    }

    if ($r === 'reserve' && method('POST')) {
        $b = body_json();
        if (!is_client_id($b['clientId'] ?? null)) send(400, ['error' => 'Identifiant invalide']);
        if (limited('resv:' . $ip, 120, 60000)) send(429, ['error' => 'Trop de requêtes']);
        $cid = $b['clientId'];
        if (!reservation($cid) && count(array_filter(active_resv(), fn($x) => $x['ip'] === $ip)) >= 3) send(429, ['error' => 'Trop de réservations depuis cette connexion.']);
        reserve($cid, min(max_series(), max(1, (int) ($b['n'] ?? 1))), $ip);
        $me = reservation($cid); $act = active_resv();
        send(200, ['until' => (int) $me['until_ms'], 'n' => (int) $me['n'], 'slot' => slot_for($cid, $act), 'ahead' => ahead_of($cid, $act)]);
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
        if ($on) { try { q('INSERT INTO ma_votes (frame_id, voter) VALUES (?, ?)', [$fid, $voter]); } catch (PDOException $e) { /* déjà voté (double clic) */ } }
        send(200, ['on' => $on, 'count' => (int) q('SELECT COUNT(*) FROM ma_votes WHERE frame_id = ?', [$fid])->fetchColumn()]);
    }

    /* ---------- paiement ---------- */
    if ($r === 'checkout' && method('POST')) {
        $mode = payment_mode();
        if ($mode === 'off') send(503, ['error' => "Le paiement n'est pas encore configuré sur ce serveur."]);
        if (limited('checkout:' . $ip, 20, 3600000)) send(429, ['error' => 'Trop de tentatives, réessaie plus tard.']);
        $b = body_json(); $cid = $b['clientId'] ?? null;
        if (!is_client_id($cid)) send(400, ['error' => 'Identifiant invalide']);
        $list = $b['frames'] ?? null;
        if (!is_array($list) || !$list || count($list) > max_series()) send(400, ['error' => 'Entre 1 et ' . max_series() . ' pas par envoi.']);
        $frames = [];
        foreach ($list as $s) { $px = rle_decode($s); if (!$px) send(400, ['error' => 'Dessin illisible.']); if (is_blank($px)) send(400, ['error' => 'Un des pas est vide.']); $frames[] = rle_encode($px); }
        $email = is_string($b['email'] ?? null) ? trim($b['email']) : '';
        if ($email !== '' && !is_email($email)) send(400, ['error' => 'Cet e-mail ne semble pas valide.']);
        if (nft_on() && $email === '') send(400, ['error' => 'Indique ton e-mail pour recevoir ton NFT.']);
        if (!turnstile_ok($b['turnstileToken'] ?? null, $ip)) send(400, ['error' => 'Vérification anti-robots échouée, réessaie.']);

        $id = rid(12); $slot = slot_for($cid); $now = now_ms(); $expires = $now + 31 * 60000;
        reserve($cid, count($frames), $ip, $expires + 120000);   // la place reste bloquée pendant le paiement
        q('INSERT INTO ma_submissions (id, client_id, frames, name, email, slot, created_at, status, amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$id, $cid, json_encode($frames), clean_name($b['name'] ?? ''), $email ?: null, $slot, $now, 'awaiting_payment', count($frames) * price_cents()]);

        if ($mode === 'mock') { finalize($id, 'mock'); send_then(200, ['ok' => true, 'submissionId' => $id], fn() => run_nft()); }
        try {
            $base = public_url() ?: ((isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off' ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost'));
            $session = stripe_checkout(array_filter([
                'mode' => 'payment',
                'line_items' => [['quantity' => count($frames), 'price_data' => ['currency' => 'eur', 'unit_amount' => price_cents(), 'product_data' => ['name' => 'Mosaic Army — un pas de la marche']]]],
                'success_url' => "$base/?paid=$id", 'cancel_url' => "$base/?annule=1#dessiner",
                'customer_email' => $email ?: null, 'client_reference_id' => $id, 'metadata' => ['submissionId' => $id],
                'expires_at' => intdiv($expires, 1000), 'locale' => 'fr',
            ], fn($v) => $v !== null));
            q('UPDATE ma_submissions SET stripe_session = ? WHERE id = ?', [(string) ($session['id'] ?? ''), $id]);
            send(200, ['url' => $session['url'], 'submissionId' => $id]);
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
        catch (Throwable $e) { log_line('Webhook refusé : ' . $e->getMessage()); send(400, ['error' => $e->getMessage()]); }
        $obj = $ev['data']['object'] ?? []; $type = $ev['type'] ?? '';
        $subId = (string) ($obj['metadata']['submissionId'] ?? $obj['client_reference_id'] ?? '');
        if (($type === 'checkout.session.completed' && ($obj['payment_status'] ?? '') === 'paid') || $type === 'checkout.session.async_payment_succeeded') {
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
        $st = q('SELECT status FROM ma_submissions WHERE id = ?', [$m[1]])->fetchColumn();
        if (!$st) send(404, ['error' => 'Introuvable']);
        send(200, ['status' => $st === 'paid_orphan' ? 'paid' : $st]);
    }

    /* ---------- image d'un pas (utilisée par les NFT) ---------- */
    if (preg_match('#^png/([a-f0-9]{12})$#', $r, $m) && method('GET')) {
        $px = q("SELECT px FROM ma_frames WHERE id = ? AND status = 'live'", [$m[1]])->fetchColumn();
        if (!$px) send(404, ['error' => 'Pas introuvable']);
        $dir = data_dir() . '/png'; if (!is_dir($dir)) @mkdir($dir, 0750, true);
        $file = "$dir/{$m[1]}.png";
        if (!is_file($file)) file_put_contents($file, frame_png(rle_decode($px)));
        header('Content-Type: image/png');
        header('Cache-Control: public, max-age=31536000, immutable');
        header('Content-Length: ' . filesize($file));
        readfile($file); exit;
    }

    /* ---------- admin ---------- */
    if ($r === 'admin/overview' && method('GET')) {
        admin_check();
        $pos = []; foreach (live_frames() as $i => $f) $pos[$f['id']] = $i + 1;
        $votes = []; foreach (q('SELECT frame_id, COUNT(*) AS c FROM ma_votes GROUP BY frame_id')->fetchAll() as $row) $votes[$row['frame_id']] = (int) $row['c'];
        $frames = array_map(fn($f) => ['id' => $f['id'], 'position' => $pos[$f['id']] ?? null, 'name' => $f['name'], 't' => (int) $f['t'], 'status' => $f['status'], 'px' => $f['px'],
            'votes' => $votes[$f['id']] ?? 0, 'nft' => ['status' => $f['nft_status'], 'error' => $f['nft_error'], 'attempts' => (int) $f['nft_attempts']]],
            q('SELECT * FROM ma_frames ORDER BY t DESC, slot DESC, s DESC')->fetchAll());
        $count = fn(string $st) => (int) q('SELECT COUNT(*) FROM ma_submissions WHERE status = ?', [$st])->fetchColumn();
        send(200, ['frames' => $frames,
            'stats' => ['live' => count($pos), 'paid' => $count('paid'), 'awaiting' => $count('awaiting_payment'), 'expired' => $count('expired'),
                'revenueCents' => (int) q("SELECT COALESCE(SUM(amount),0) FROM ma_submissions WHERE status IN ('paid','paid_orphan')")->fetchColumn(),
                'drawing' => count(active_resv()), 'orphans' => $count('paid_orphan')],
            'config' => ['payment' => payment_mode(), 'nft' => nft_on() ? (cfg('crossmint.env', 'staging') . ' · ' . (cfg('crossmint.chain') ?: (cfg('crossmint.env') === 'production' ? 'polygon' : 'polygon-amoy'))) : 'désactivé',
                'publicUrl' => public_url() ?: '(non défini)']]);
    }
    if (preg_match('#^admin/frames/([a-f0-9]{12})/(remove|restore|retry-nft)$#', $r, $m) && method('POST')) {
        admin_check();
        if (!q('SELECT COUNT(*) FROM ma_frames WHERE id = ?', [$m[1]])->fetchColumn()) send(404, ['error' => 'Pas introuvable']);
        if ($m[2] === 'remove') { q("UPDATE ma_frames SET status = 'removed' WHERE id = ?", [$m[1]]); @unlink(data_dir() . "/png/{$m[1]}.png"); bump_version(); }
        if ($m[2] === 'restore') { q("UPDATE ma_frames SET status = 'live' WHERE id = ?", [$m[1]]); bump_version(); }
        log_line("Admin : {$m[2]} sur le pas {$m[1]}");
        if ($m[2] === 'retry-nft') {
            q("UPDATE ma_frames SET nft_status = 'pending', nft_attempts = 0, nft_next = 0 WHERE id = ? AND nft_status IN ('failed','retry','cancelled')", [$m[1]]);
            send_then(200, ['ok' => true], fn() => run_nft());
        }
        send(200, ['ok' => true]);
    }

    send(404, ['error' => 'Route inconnue']);
} catch (Throwable $e) {
    log_line('Erreur : ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    if (!headers_sent()) send(500, ['error' => 'Erreur serveur']);
}
