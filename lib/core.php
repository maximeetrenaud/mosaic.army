<?php
// La marche : cases fixes, réservations par fenêtre de 8, file d'attente, paiements validés, NFT, signalements, ménage.
declare(strict_types=1);

const MA_RESV_MS = 5 * 60 * 1000;   // une case reste réservée 5 min après la dernière activité
const MA_QUEUE_MS = 60 * 1000;      // une place dans la file tient 1 min sans nouvelles du navigateur

/** Pose d'une case : 1 à 8, fixe pour toujours. */
function pose_of(int $slot): int { return ($slot - 1) % 8 + 1; }

const MA_CHUNK = 64, MA_SHEET_COLS = 8, MA_MOSAIC_COLS = 32;

/** Cases dessinées (en ligne) entre $a et $b. On ne charge jamais toute la marche. */
function live_in_range(int $a, int $b): array {
    $out = [];
    if ($b < $a) return $out;
    foreach (q("SELECT slot FROM ma_frames WHERE status = 'live' AND slot BETWEEN ? AND ?", [$a, $b])->fetchAll(PDO::FETCH_COLUMN) as $s) $out[(int) $s] = true;
    return $out;
}
function max_slot(): int { return (int) q("SELECT COALESCE(MAX(slot), 0) FROM ma_frames WHERE status = 'live'")->fetchColumn(); }
function chunk_of(int $slot): int { return intdiv($slot - 1, MA_CHUNK); }

/* « contig » : toutes les cases de 1 à contig sont dessinées. Les trous sont forcément au-delà. */
function contig_advance(): void {
    $c = meta_get('contig');
    while (true) {
        $rows = q("SELECT slot FROM ma_frames WHERE status = 'live' AND slot > ? ORDER BY slot LIMIT 1000", [$c])->fetchAll(PDO::FETCH_COLUMN);
        $gap = false;
        foreach ($rows as $sl) { $sl = (int) $sl; if ($sl === $c + 1) $c++; elseif ($sl > $c + 1) { $gap = true; break; } }
        if ($gap || count($rows) < 1000) break;
    }
    q("UPDATE ma_meta SET v = ? WHERE k = 'contig'", [$c]);
}
function contig_drop(int $slot): void { q("UPDATE ma_meta SET v = ? WHERE k = 'contig' AND v >= ?", [$slot - 1, $slot]); }

/** Une tranche a changé : nouvelle révision (pour que les navigateurs et Cloudflare rechargent sa planche). */
function chunk_touch(int $slot): void {
    $k = chunk_of($slot);
    q("UPDATE ma_meta SET v = v + 1 WHERE k = 'rev'"); $rev = meta_get('rev');
    if (!q('UPDATE ma_chunks SET rev = ? WHERE k = ?', [$rev, $k])->rowCount()) {
        try { q('INSERT INTO ma_chunks (k, rev) VALUES (?, ?)', [$k, $rev]); } catch (PDOException $e) { q('UPDATE ma_chunks SET rev = ? WHERE k = ?', [$rev, $k]); }
    }
}
function chunk_rev(int $k): int { return (int) (q('SELECT rev FROM ma_chunks WHERE k = ?', [$k])->fetchColumn() ?: 0); }

/** Couleur moyenne d'un dessin (hors fond blanc), pour la vue mosaïque. */
function avg_color(string $rle): int {
    $px = rle_decode($rle); if (!$px) return 0xFFFFFF;
    $pal = palette(); $r = $g = $b = $n = 0;
    foreach ($px as $c) if ($c !== 0) { $r += $pal[$c][0]; $g += $pal[$c][1]; $b += $pal[$c][2]; $n++; }
    if (!$n) return 0xFFFFFF;
    return (intdiv($r, $n) << 16) | (intdiv($g, $n) << 8) | intdiv($b, $n);
}
function live_count(): int { return (int) q("SELECT COUNT(*) FROM ma_frames WHERE status = 'live'")->fetchColumn(); }
function artists_count(): int { return (int) q("SELECT COUNT(DISTINCT client_id) FROM ma_submissions WHERE status IN ('paid','paid_orphan')")->fetchColumn(); }

/* ---------- réservations ---------- */
function resv_row(string $cid): ?array {
    $r = q('SELECT * FROM ma_resv WHERE client_id = ?', [$cid])->fetch();
    return $r ?: null;
}
function active_rows(): array { return q('SELECT * FROM ma_resv WHERE until_ms > ?', [now_ms()])->fetchAll(); }
function occupied_by_others(string $cid, array $rows): array {
    $occ = [];
    foreach ($rows as $r) if ($r['client_id'] !== $cid && !(int) $r['queued']) for ($k = 0; $k < (int) $r['n']; $k++) $occ[(int) $r['start_slot'] + $k] = true;
    return $occ;
}
/** Plus petite case de départ pour n pas d'affilée, parmi les 8 premières cases non dessinées (trous d'abord). */
/** Première case libre pour n pas (les trous d'abord). Avec $pose : on cherche une place qui commence sur cette pose du robot,
 *  au besoin au bout de la marche (pour déplacer une série sans changer les poses déjà dessinées). */
function find_start(int $n, array $occ, ?int $pose = null): ?int {
    $c0 = meta_get('contig'); $live = live_in_range($c0 + 1, $c0 + 50000);
    $free = function (int $c) use ($n, $live, $occ): bool { for ($k = 0; $k < $n; $k++) { $s = $c + $k; if (isset($live[$s]) || isset($occ[$s])) return false; } return true; };
    $cands = [];
    for ($s = $c0 + 1; count($cands) < window_size(); $s++) if (!isset($live[$s])) $cands[] = $s;
    if ($n === 1 && $pose === null) {
        // un seul pas : le plus petit trou d'abord (les « miettes » entre deux pas dessinés), à égalité le plus proche du début
        $best = null; $bestLen = PHP_INT_MAX; $end = max(max_slot(), $c0);
        foreach ($cands as $c) {
            if (!$free($c)) continue;
            $a = $c; while ($a - 1 > 0 && !isset($live[$a - 1]) && $a - 1 > $c0) $a--;
            $z = $c; while (!isset($live[$z + 1]) && $z + 1 <= $end) $z++;
            $len = isset($live[$z + 1]) ? $z - $a + 1 : PHP_INT_MAX - 1;   // au bout de la marche : trou « infini »
            if ($len < $bestLen) { $best = $c; $bestLen = $len; }
        }
        if ($best !== null) return $best;
    }
    foreach ($cands as $c) if (($pose === null || pose_of($c) === $pose) && $free($c)) return $c;
    // les 8 premières places sont prises : on n'attend jamais, on dessine plus loin (le premier trou libre au-delà)
    $s = $c0 + 1; if ($pose !== null) while (pose_of($s) !== $pose) $s++;
    for ($i = 0; $i < 100000; $i++, $s += ($pose === null ? 1 : 8)) if ($free($s)) return $s;
    return null;
}
function me_of(string $cid, ?array $rows = null): array {
    $r = resv_row($cid); $now = now_ms();
    if (!$r) return ['status' => 'none'];
    if (!(int) $r['queued']) return ['status' => 'reserved', 'start' => (int) $r['start_slot'], 'n' => (int) $r['n'], 'until' => (int) $r['until_ms'], 'pose' => pose_of((int) $r['start_slot'])];
    if ((int) $r['until_ms'] <= $now) return ['status' => 'none'];
    $ahead = (int) q('SELECT COUNT(*) FROM ma_resv WHERE queued = 1 AND until_ms > ? AND (qat < ? OR (qat = ? AND client_id < ?))', [$now, $r['qat'], $r['qat'], $cid])->fetchColumn();
    return ['status' => 'queued', 'position' => $ahead + 1];
}
function upsert_resv(string $cid, array $v): void {
    q('DELETE FROM ma_resv WHERE client_id = ?', [$cid]);
    q('INSERT INTO ma_resv (client_id, start_slot, n, at, until_ms, queued, qat, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [$cid, $v['start'], $v['n'], $v['at'], $v['until'], $v['queued'] ? 1 : 0, $v['qat'], $v['ip']]);
}
/**
 * Réserve n cases d'affilée, prolonge une réservation, ou place dans la file d'attente.
 * Tout se passe sous un verrou pour que deux personnes n'obtiennent jamais la même case.
 */
function reserve_or_queue(string $cid, int $n, string $ip, int $minUntil = 0, bool $relocate = false): array {
    $pdo = db(); $pdo->beginTransaction();
    try {
        q("UPDATE ma_meta SET v = v + 1 WHERE k = 'slot_lock'");          // verrou
        $now = now_ms();
        q('DELETE FROM ma_resv WHERE until_ms <= ? AND queued = 1', [$now]);
        $rows = active_rows(); $mine = null;
        foreach ($rows as $r) if ($r['client_id'] === $cid) $mine = $r;
        $occ = occupied_by_others($cid, $rows);
        $extra = [];
        if ($mine && !(int) $mine['queued']) {
            $start = (int) $mine['start_slot']; $have = (int) $mine['n']; $newN = $n;
            if ($n > $have) { $live = live_in_range($start + $have, $start + $n - 1);
                for ($s = $start + $have; $s < $start + $n; $s++) if (isset($live[$s]) || isset($occ[$s])) { $newN = $have; $extra['extendFailed'] = true; break; } }
            // pas de place juste après : on déplace toute la série (rien n'est encore publié) vers une place qui garde les mêmes poses
            if (!empty($extra['extendFailed']) && $relocate) {
                $to = find_start($n, $occ, pose_of($start));
                if ($to !== null) { $start = $to; $newN = $n; unset($extra['extendFailed']); $extra['moved'] = true; }
            }
            upsert_resv($cid, ['start' => $start, 'n' => $newN, 'at' => (int) $mine['at'], 'until' => max((int) $mine['until_ms'], $now + MA_RESV_MS, $minUntil), 'queued' => false, 'qat' => 0, 'ip' => $ip]);
        } else {
            $myQat = ($mine && (int) $mine['queued']) ? (int) $mine['qat'] : $now;
            $ahead = 0;
            foreach ($rows as $r) if ((int) $r['queued'] && $r['client_id'] !== $cid && ((int) $r['qat'] < $myQat || ((int) $r['qat'] === $myQat && $r['client_id'] < $cid))) $ahead++;
            $start = find_start($n, $occ);   // plus de file d'attente : il y a toujours une place
            if ($start !== null) upsert_resv($cid, ['start' => $start, 'n' => $n, 'at' => $now, 'until' => max($now + MA_RESV_MS, $minUntil), 'queued' => false, 'qat' => 0, 'ip' => $ip]);
            else upsert_resv($cid, ['start' => 0, 'n' => $n, 'at' => $now, 'until' => $now + MA_QUEUE_MS, 'queued' => true, 'qat' => $myQat, 'ip' => $ip]);
        }
        $pdo->commit();
    } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
    return me_of($cid) + $extra;
}
function release(string $cid): void { q('DELETE FROM ma_resv WHERE client_id = ?', [$cid]); }

/* ---------- paiement validé : les pas prennent leurs cases ---------- */
/** Première case (la plus proche du début) où n pas d'affilée tiennent, en commençant sur la pose donnée. Seuls les pas déjà
 *  dessinés comptent : une réservation n'est qu'une indication de pose pour celui qui dessine. */
function first_paid_place(int $n, int $pose): int {
    $c0 = meta_get('contig'); $s = $c0 + 1; while (pose_of($s) !== $pose) $s++;
    for ($base = $c0 + 1; ; $base += 4096) {
        $live = live_in_range($base, $base + 4096 + $n);
        for (; $s < $base + 4096; $s += 8) {
            $ok = true; for ($k = 0; $k < $n; $k++) if (isset($live[$s + $k])) { $ok = false; break; }
            if ($ok) return $s;
        }
    }
}

function finalize(string $subId, string $via): int {
    $pdo = db(); $pdo->beginTransaction();
    try {
        q("UPDATE ma_meta SET v = v + 1 WHERE k = 'slot_lock'");
        $sub = q('SELECT * FROM ma_submissions WHERE id = ?', [$subId])->fetch();
        if (!$sub || $sub['status'] === 'paid' || $sub['status'] === 'paid_orphan') { $pdo->commit(); return 0; }
        $frames = $sub['frames'] ? json_decode($sub['frames'], true) : null;
        if (!is_array($frames)) {
            q("UPDATE ma_submissions SET status = 'paid_orphan', paid_at = ? WHERE id = ?", [now_ms(), $subId]);
            $pdo->commit();
            log_line("Paiement $subId reçu mais dessins introuvables (statut {$sub['status']}) : à rembourser depuis Stripe.");
            return 0;
        }
        $n = count($frames); $planned = (int) $sub['slot'];
        // La case définitive se décide au paiement : la première place libre (pas encore dessinée) qui commence sur la même pose
        // du robot. Les trous laissés par ceux qui abandonnent sont ainsi repris par ceux qui paient.
        $start = first_paid_place($n, pose_of(max(1, $planned)));
        if ($start !== $planned) { q('UPDATE ma_submissions SET slot = ? WHERE id = ?', [$start, $subId]); log_line("Paiement $subId : case prévue $planned, placé à la case $start."); }
        $now = now_ms();
        // sans adresse Solana : le NFT n'est créé qu'au moment où l'auteur le réclame (lien reçu par e-mail), directement dans son portefeuille
        $gift = (int) ($sub['gift'] ?? 0) === 1;   // l'acheteur laisse son NFT à l'éditeur
        $claim = nft_on() && $sub['email'] && str_starts_with(nft_chain(), 'solana') && trim((string) $sub['wallet']) === '' && !$gift;
        // NFT créés par le site : créés tout de suite, gardés dans le portefeuille du site, puis transférés à l'auteur quand il les réclame
        $nft = nft_on() && $sub['email'] ? ($claim && !nft_site() ? 'claim' : 'pending') : 'none'; $ids = [];
        foreach ($frames as $k => $px) {
            $ids[$k] = rid(6);
            q('INSERT INTO ma_frames (id, seq, submission_id, slot, t, name, px, status, nft_status, avg, country) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [$ids[$k], next_seq(), $subId, $start + $k, $now, $sub['name'], $px, 'live', $nft, avg_color($px), (string) ($sub['country'] ?? '')]);
            chunk_touch($start + $k);
        }
        contig_advance();
        q("UPDATE ma_submissions SET status = 'paid', paid_at = ?, via = ?, frames = NULL, series_nft = ?, claim_until = ?, mail_status = ?, mail_next = ? WHERE id = ?",
            [$now, $via, ($nft !== 'none' && $n >= 2) ? $nft : 'none', $claim ? $now + MA_CLAIM_DAYS * 86400000 : null, $sub['email'] ? 'pending' : 'none', $now, $subId]);
        release($sub['client_id']);
        $pdo->commit();
        cache_clear();
        if (function_exists('ig_scan')) { try { ig_scan(); } catch (Throwable $e) {} }
        try { hist_attach($subId, $ids); } catch (Throwable $e) { log_line("Timelapse non enregistré ($subId) : " . $e->getMessage()); }
        log_line("Paiement $subId validé ($via) : $n pas, cases $start à " . ($start + $n - 1));
        return $n;
    } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
}

/* ---------- NFT à réclamer + e-mail après l'achat ---------- */
const MA_CLAIM_DAYS = 90;   // 3 mois pour réclamer son NFT, à compter de l'achat
function mail_from(): string { return (string) cfg('mail.from', 'nft@mosaic.army'); }
// clé tirée au hasard une fois pour toutes (dans data/, jamais servi) : les liens envoyés restent valables même si les mots de passe changent
function claim_key(): string {
    $f = data_dir() . '/claim.key';
    $k = is_file($f) ? trim((string) file_get_contents($f)) : '';
    if (strlen($k) < 32) { $k = bin2hex(random_bytes(32)); file_put_contents($f, $k, LOCK_EX); @chmod($f, 0600); }
    return $k;
}
function claim_token(string $subId): string { return substr(hash_hmac('sha256', "claim:$subId", claim_key()), 0, 24); }
function claim_url(string $subId, string $lang = 'fr'): string { return public_url() . ($lang === 'en' ? '/en' : '') . "/nft/$subId." . claim_token($subId); }
/** L'auteur donne son adresse Solana : ses NFT sont créés directement dans son portefeuille. */
function claim_apply(array $s, string $wallet): void {
    q('UPDATE ma_submissions SET wallet = ? WHERE id = ?', [$wallet, $s['id']]);
    q("UPDATE ma_frames SET nft_status = 'pending', nft_next = 0, nft_attempts = 0 WHERE submission_id = ? AND nft_status = 'claim'", [$s['id']]);
    q("UPDATE ma_submissions SET series_nft = 'pending', series_next = 0 WHERE id = ? AND series_nft = 'claim'", [$s['id']]);
    // déjà créés et gardés par le site : transférés à l'auteur
    q("UPDATE ma_frames SET nft_xfer = 'pending', nft_next = 0, nft_attempts = 0, nft_error = NULL, held = 0 WHERE submission_id = ? AND nft_status = 'minted' AND held = 1", [$s['id']]);
    q("UPDATE ma_submissions SET series_xfer = 'pending', series_next = 0, series_attempts = 0, series_error = NULL, series_held = 0 WHERE id = ? AND series_nft = 'minted' AND series_held = 1", [$s['id']]);
    log_line("NFT réclamés pour l'achat {$s['id']} : envoi vers " . substr($wallet, 0, 6) . '…');
}
/** Un an sans réclamation : les NFT sont créés dans le portefeuille de l'éditeur (comme prévu par les CGV). */
function claim_expire(): void {
    if (!meta_get('claim_3m')) {   // une seule fois : 3 mois pour tout le monde, y compris les premiers achats (décidé le 11/12/2026)
        q("INSERT INTO ma_meta (k, v) VALUES ('claim_3m', 1)");
        $n = q("UPDATE ma_submissions SET claim_until = paid_at + ? WHERE claim_until IS NOT NULL AND paid_at IS NOT NULL AND claim_until > paid_at + ?", [MA_CLAIM_DAYS * 86400000, MA_CLAIM_DAYS * 86400000])->rowCount();
        if ($n) log_line("Délai de réclamation ramené à 3 mois pour $n achat(s).");
    }
    $exp = "SELECT id FROM ma_submissions WHERE claim_until IS NOT NULL AND claim_until < ? AND (wallet IS NULL OR wallet = '')";
    q("UPDATE ma_frames SET held = 0 WHERE held = 1 AND submission_id IN ($exp)", [now_ms()]);
    q("UPDATE ma_submissions SET series_held = 0 WHERE series_held = 1 AND id IN (SELECT id FROM ($exp) x)", [now_ms()]);
    $subs = q("SELECT id FROM ma_submissions WHERE claim_until IS NOT NULL AND claim_until < ? AND (wallet IS NULL OR wallet = '') AND (series_nft = 'claim' OR EXISTS (SELECT 1 FROM ma_frames f WHERE f.submission_id = ma_submissions.id AND f.nft_status = 'claim'))", [now_ms()])->fetchAll(PDO::FETCH_COLUMN);
    foreach ($subs as $id) {
        q("UPDATE ma_frames SET nft_status = 'pending', nft_next = 0 WHERE submission_id = ? AND nft_status = 'claim'", [$id]);
        q("UPDATE ma_submissions SET series_nft = 'pending', series_next = 0 WHERE id = ? AND series_nft = 'claim'", [$id]);
        log_line("NFT non réclamés dans le délai (achat $id) : créés dans le portefeuille de l'éditeur.");
    }
}
function send_mail(string $to, string $subject, string $html, string $text): bool {
    $from = mail_from(); $b = 'b' . bin2hex(random_bytes(8)); $dom = substr(strrchr($from, '@') ?: '@mosaic.army', 1);
    $headers = ['From: mosaic.army <' . $from . '>', 'Reply-To: ' . $from, 'Date: ' . date(DATE_RFC2822), 'Message-ID: <' . bin2hex(random_bytes(12)) . '@' . $dom . '>',
        'MIME-Version: 1.0', "Content-Type: multipart/alternative; boundary=\"$b\""];
    $body = "--$b\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($text))
          . "--$b\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($html)) . "--$b--\r\n";
    $subj = '=?UTF-8?B?' . base64_encode($subject) . '?=';
    $dir = (string) cfg('mail.dir', '');   // essais en local : le message est écrit dans un fichier au lieu d'être envoyé
    if ($dir !== '') { if (!is_dir($dir)) @mkdir($dir, 0750, true);
        return (bool) file_put_contents("$dir/" . now_ms() . '-' . preg_replace('/[^a-z0-9@.]/i', '_', $to) . '.eml', "To: $to\r\nSubject: $subj\r\n" . implode("\r\n", $headers) . "\r\n\r\n$body"); }
    // envoi conseillé par OVH : SMTP authentifié avec la boîte nft@ (meilleure délivrabilité, signature DKIM) ; sinon la fonction mail() de l'hébergement
    if (cfg('mail.smtp.pass')) {
        try { smtp_send($from, $to, "To: $to\r\nSubject: $subj\r\n" . implode("\r\n", $headers) . "\r\n\r\n" . $body); return true; }
        catch (Throwable $e) { $GLOBALS['ma_mail_err'] = $e->getMessage(); log_line('SMTP : ' . $e->getMessage()); return false; }
    }
    return @mail($to, $subj, $body, implode("\r\n", $headers), '-f' . $from);
}
function smtp_send(string $from, string $to, string $data): void {
    $host = (string) cfg('mail.smtp.host', 'smtp.mail.ovh.net'); $port = (int) cfg('mail.smtp.port', 465);
    $secure = (string) cfg('mail.smtp.secure', 'ssl');   // « ssl » (port 465) ; « none » seulement pour les essais en local
    $fp = @stream_socket_client(($secure === 'ssl' ? 'ssl://' : 'tcp://') . "$host:$port", $errno, $errstr, 15);
    if (!$fp) throw new RuntimeException("connexion à $host:$port impossible ($errstr)");
    stream_set_timeout($fp, 20);
    $read = function () use ($fp) { $out = ''; while (($l = fgets($fp, 1024)) !== false) { $out .= $l; if (strlen($l) < 4 || $l[3] === ' ') break; } return $out; };
    $cmd = function (?string $c, array $ok) use ($fp, $read) {
        if ($c !== null) fwrite($fp, $c . "\r\n");
        $r = $read(); $code = (int) substr($r, 0, 3);
        if (!in_array($code, $ok, true)) throw new RuntimeException('le serveur a répondu « ' . trim(substr($r, 0, 160)) . ' »' . ($c !== null && preg_match('/^(EHLO|MAIL|RCPT|DATA)/', $c) ? ' à ' . strtok($c, ':') : ''));
        return $r;
    };
    try {
        $cmd(null, [220]);
        $cmd('EHLO ' . (parse_url(public_url(), PHP_URL_HOST) ?: 'mosaic.army'), [250]);
        $cmd('AUTH LOGIN', [334]); $cmd(base64_encode((string) cfg('mail.smtp.user', $from)), [334]); $cmd(base64_encode((string) cfg('mail.smtp.pass')), [235]);
        $cmd("MAIL FROM:<$from>", [250]); $cmd("RCPT TO:<$to>", [250, 251]); $cmd('DATA', [354]);
        $data = preg_replace('/^\./m', '..', str_replace(["\r\n", "\n"], ["\n", "\r\n"], $data));
        fwrite($fp, $data . "\r\n.\r\n"); $cmd(null, [250]);
        $cmd('QUIT', [221]);
    } finally { fclose($fp); }
}
/** E-mails après l'achat : tout de suite si le NFT est à réclamer, sinon une fois les NFT créés (2 h au plus tard). */
function run_mails(int $max): int {
    $done = 0; $now = now_ms();
    foreach (q("SELECT * FROM ma_submissions WHERE mail_status = 'pending' AND mail_next <= ? ORDER BY paid_at LIMIT " . (int) $max, [$now])->fetchAll() as $s) {
        $waiting = (int) q("SELECT COUNT(*) FROM ma_frames WHERE submission_id = ? AND nft_status IN ('pending','retry') AND status = 'live'", [$s['id']])->fetchColumn();
        if ($waiting && $now - (int) $s['paid_at'] < 2 * 3600000) { q('UPDATE ma_submissions SET mail_next = ? WHERE id = ?', [$now + 60000, $s['id']]); continue; }
        $fr = q("SELECT id, slot FROM ma_frames WHERE submission_id = ? AND status = 'live' ORDER BY slot", [$s['id']])->fetchAll();
        if (!$fr || !is_email((string) $s['email'])) { q("UPDATE ma_submissions SET mail_status = 'none' WHERE id = ?", [$s['id']]); continue; }
        [$subject, $html, $text] = purchase_mail($s, $fr);
        if (send_mail((string) $s['email'], $subject, $html, $text)) {
            q("UPDATE ma_submissions SET mail_status = 'sent' WHERE id = ?", [$s['id']]); log_line("E-mail envoyé pour l'achat {$s['id']}"); $done++;
        } else {
            $att = (int) $s['mail_attempts'] + 1;
            q('UPDATE ma_submissions SET mail_status = ?, mail_attempts = ?, mail_next = ? WHERE id = ?', [$att >= 5 ? 'failed' : 'pending', $att, $now + 600000 * $att, $s['id']]);
            log_line("Échec de l'envoi de l'e-mail pour l'achat {$s['id']} (essai $att)");
        }
    }
    return $done;
}
function purchase_mail(array $s, array $fr): array {
    $en = ($s['lang'] ?? 'fr') === 'en'; $T = fn(string $fr_, string $en_) => $en ? $en_ : $fr_;
    $h = fn($v) => htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');
    $base = public_url(); $n = count($fr); $a = (int) $fr[0]['slot']; $z = (int) end($fr)['slot'];
    $name = trim((string) $s['name']) ?: $T('toi', 'you');
    $claim = $s['claim_until'] !== null && trim((string) $s['wallet']) === '' && nft_on();
    $minted = !$claim && trim((string) $s['wallet']) !== '' && nft_on();
    date_default_timezone_set('Europe/Paris');
    $until = $claim ? ($en ? date('F j, Y', intdiv((int) $s['claim_until'], 1000)) : date('d/m/Y', intdiv((int) $s['claim_until'], 1000))) : '';
    $subject = $n > 1 ? $T("Tes pas n°$a à $z sont dans la marche", "Your steps #$a to #$z are in the walk") : $T("Ton pas n°$a est dans la marche", "Your step #$a is in the walk");
    $pasUrl = $base . ($en ? '/en' : '') . "/pas/$a";
    $modSubj = $T("Modification du pas n°$a", "Change to step #$a");
    $modBody = $T("Bonjour,\n\nJe voudrais modifier mon pas n°$a" . ($n > 1 ? " (série n°$a à $z)" : '') . ".\nCe que je voudrais changer : \n\nMerci !", "Hello,\n\nI would like to change my step #$a" . ($n > 1 ? " (series #$a to #$z)" : '') . ".\nWhat I would like to change: \n\nThank you!");
    $modUrl = 'mailto:' . mail_from() . '?subject=' . rawurlencode($modSubj) . '&body=' . rawurlencode($modBody);
    $btn = fn(string $url, string $label, bool $main) => '<a href="' . $h($url) . '" style="display:inline-block;margin:6px 8px 6px 0;padding:12px 18px;font:600 15px Arial,sans-serif;text-decoration:none;border-radius:4px;'
        . ($main ? 'background:#ffc825;color:#14111a' : 'background:#ffffff;color:#14111a;border:2px solid #14111a') . '">' . $h($label) . '</a>';
    $imgs = '';
    foreach (array_slice($fr, 0, 8) as $f) $imgs .= '<img src="' . $h("$base/frames/{$f['id']}.png") . '" width="81" height="144" alt="' . $h($T('pas n°', 'step #') . $f['slot']) . '" style="image-rendering:pixelated;border:1px solid #ddd;margin:0 6px 6px 0;background:#fff">';
    $p = []; $txt = [];
    $p[] = '<p>' . $h($T("Merci $name !", "Thank you $name!")) . ' ' . $h($n > 1 ? $T("Tes $n pas ont rejoint la marche de mosaic.army, aux cases n°$a à $z.", "Your $n steps have joined the mosaic.army walk, in squares #$a to #$z.") : $T("Ton pas a rejoint la marche de mosaic.army, à la case n°$a.", "Your step has joined the mosaic.army walk, in square #$a.")) . '</p>';
    $txt[] = strip_tags($p[0]);
    $buttons = '';
    if ($claim && nft_site()) {   // déjà créé, gardé par le site : transféré dès que l'auteur donne son adresse
        $msg = $n > 1 ? $T("Tes NFT sont créés et t'attendent dans le portefeuille de mosaic.army. Donne-nous l'adresse de ton portefeuille Solana et ils y seront transférés : ils seront alors à toi, et tu pourras les garder, les offrir ou les revendre.", "Your NFTs have been created and are waiting for you in the mosaic.army wallet. Give us your Solana wallet address and they will be transferred to it: they will then be yours to keep, give away or sell.")
                      : $T("Ton NFT est créé et t'attend dans le portefeuille de mosaic.army. Donne-nous l'adresse de ton portefeuille Solana et il y sera transféré : il sera alors à toi, et tu pourras le garder, l'offrir ou le revendre.", "Your NFT has been created and is waiting for you in the mosaic.army wallet. Give us your Solana wallet address and it will be transferred to it: it will then be yours to keep, give away or sell.");
        $p[] = '<p>' . $h($msg) . '</p><p style="color:#555;font-size:13px">' . $h($T("Pas encore de portefeuille ? La page t'explique comment en créer un en deux minutes. Tu as jusqu'au $until ; passé ce délai, le NFT reste dans le portefeuille de mosaic.army.", "No wallet yet? The page explains how to create one in two minutes. You have until $until; after that, the NFT stays in the mosaic.army wallet.")) . '</p>';
        $buttons .= $btn(claim_url($s['id'], $en ? 'en' : 'fr'), $n > 1 ? $T('Récupérer mes NFT', 'Claim my NFTs') : $T('Récupérer mon NFT', 'Claim my NFT'), true);
        $txt[] = $msg; $txt[] = $T('Récupérer : ', 'Claim: ') . claim_url($s['id'], $en ? 'en' : 'fr') . "\n" . $T("(jusqu'au $until)", "(until $until)");
    } elseif ($claim) {
        $msg = $n > 1 ? $T("Tes NFT t'attendent. Ils seront créés directement dans ton portefeuille Solana dès que tu nous donnes son adresse : ils seront alors à toi, et tu pourras les garder, les offrir ou les revendre.", "Your NFTs are waiting for you. They will be created directly in your Solana wallet as soon as you give us its address: they will then be yours to keep, give away or sell.")
                      : $T("Ton NFT t'attend. Il sera créé directement dans ton portefeuille Solana dès que tu nous donnes son adresse : il sera alors à toi, et tu pourras le garder, l'offrir ou le revendre.", "Your NFT is waiting for you. It will be created directly in your Solana wallet as soon as you give us its address: it will then be yours to keep, give away or sell.");
        $p[] = '<p>' . $h($msg) . '</p><p style="color:#555;font-size:13px">' . $h($T("Pas encore de portefeuille ? La page t'explique comment en créer un en deux minutes. Tu as jusqu'au $until ; passé ce délai, le NFT est créé dans le portefeuille de mosaic.army.", "No wallet yet? The page explains how to create one in two minutes. You have until $until; after that, the NFT is created in the mosaic.army wallet.")) . '</p>';
        $buttons .= $btn(claim_url($s['id'], $en ? 'en' : 'fr'), $n > 1 ? $T('Récupérer mes NFT', 'Claim my NFTs') : $T('Récupérer mon NFT', 'Claim my NFT'), true);
        $txt[] = $msg; $txt[] = $T('Récupérer : ', 'Claim: ') . claim_url($s['id'], $en ? 'en' : 'fr') . "\n" . $T("(jusqu'au $until)", "(until $until)");
    } elseif ((int) ($s['gift'] ?? 0) === 1 && nft_on()) {
        $msg = $n > 1 ? $T("Tu as choisi de laisser tes NFT à mosaic.army : merci ! Tes pas restent dans la marche, avec ta signature.", "You chose to leave your NFTs to mosaic.army: thank you! Your steps stay in the walk, with your signature.")
                      : $T("Tu as choisi de laisser ton NFT à mosaic.army : merci ! Ton pas reste dans la marche, avec ta signature.", "You chose to leave your NFT to mosaic.army: thank you! Your step stays in the walk, with your signature.");
        $p[] = '<p>' . $h($msg) . '</p>'; $txt[] = $msg;
    } elseif ($minted) {
        $msg = $n > 1 ? $T('Tes NFT sont dans ton portefeuille Solana.', 'Your NFTs are in your Solana wallet.') : $T('Ton NFT est dans ton portefeuille Solana.', 'Your NFT is in your Solana wallet.');
        $p[] = '<p>' . $h($msg) . '</p>';
        $w = "https://orbmarkets.io/address/" . trim((string) $s['wallet']) . "/portfolio?tab=nfts";
        $buttons .= $btn($w, $n > 1 ? $T('Voir mes NFT', 'See my NFTs') : $T('Voir mon NFT', 'See my NFT'), true);
        $txt[] = $msg . ' ' . $w;
    }
    $buttons .= $btn($pasUrl, $T('Voir mon pas et son timelapse', 'See my step and its timelapse'), !$claim && !$minted);
    $buttons .= $btn($modUrl, $T('Demander une modification', 'Ask for a change'), false);
    $txt[] = $T('Ton pas et son timelapse : ', 'Your step and its timelapse: ') . $pasUrl;
    $txt[] = $T('Une modification ? Écris-nous à ', 'A change? Write to us at ') . mail_from();
    $html = '<!doctype html><html><body style="margin:0;background:#f4efe6"><div style="max-width:560px;margin:0 auto;padding:28px 22px;font:15px/1.55 Arial,sans-serif;color:#14111a">'
        . '<div style="font:700 22px monospace;letter-spacing:1px;margin-bottom:18px">mosaic.army</div>'
        . '<div>' . $imgs . '</div>' . implode('', $p) . '<div style="margin:16px 0 22px">' . $buttons . '</div>'
        . '<p style="color:#777;font-size:12px;border-top:1px solid #ddd;padding-top:12px">' . $h($T("mosaic.army — l'œuvre qui ne sera jamais finie. Une question ? Réponds simplement à cet e-mail.", "mosaic.army — the artwork that will never be finished. A question? Just reply to this email.")) . '</p></div></body></html>';
    return [$subject, $html, implode("\n\n", $txt) . "\n\n— mosaic.army"];
}

/* ---------- place de marché ---------- */
/** Retrouve l'adresse sur la blockchain des NFT créés (pour « Acheter / faire une offre » sur Magic Eden). */
function fetch_mints(int $max): int {
    $done = 0; $now = now_ms();
    foreach (q("SELECT id, nft_id FROM ma_frames WHERE nft_status = 'minted' AND mint IS NULL AND nft_id IS NOT NULL AND nft_id NOT LIKE 'sol:%' AND status = 'live' AND mint_try <= ? LIMIT " . (int) $max, [$now])->fetchAll() as $f) {
        try {
            $r = crossmint_get((string) $f['nft_id']); $m = (string) ($r['onChain']['mintHash'] ?? $r['onChain']['mintAddress'] ?? '');
            if (preg_match('/^[1-9A-HJ-NP-Za-km-z]{32,44}$/', $m)) { q('UPDATE ma_frames SET mint = ? WHERE id = ?', [$m, $f['id']]); cache_clear(); $done++; }
            else q('UPDATE ma_frames SET mint_try = ? WHERE id = ?', [$now + 600000, $f['id']]);   // pas encore confirmé sur la blockchain
        } catch (Throwable $e) { q('UPDATE ma_frames SET mint_try = ? WHERE id = ?', [$now + 1800000, $f['id']]); }
    }
    return $done;
}
/** « Ça m'intéresse » sur un pas dont le NFT n'est pas encore réclamé : l'auteur est prévenu (une fois par semaine au plus). */
function interest_add(array $f, string $who): array {
    try { q('INSERT INTO ma_interest (frame_id, who, t) VALUES (?, ?, ?)', [$f['id'], $who, now_ms()]); $new = true; } catch (PDOException $e) { $new = false; }
    if ($new) q('UPDATE ma_frames SET interest = interest + 1 WHERE id = ?', [$f['id']]);
    $f = q('SELECT * FROM ma_frames WHERE id = ?', [$f['id']])->fetch();
    if ($new && ($f['nft_status'] === 'claim' || (int) $f['held'] === 1) && (int) $f['interest_mail'] < now_ms() - 7 * 86400000) {
        $s = q('SELECT * FROM ma_submissions WHERE id = ?', [$f['submission_id']])->fetch();
        if ($s && is_email((string) $s['email']) && $s['claim_until'] !== null && (int) $s['claim_until'] > now_ms()) {
            q('UPDATE ma_frames SET interest_mail = ? WHERE id = ?', [now_ms(), $f['id']]);
            [$subject, $html, $text] = interest_mail($s, $f);
            if (send_mail((string) $s['email'], $subject, $html, $text)) log_line("Auteur du pas n°{$f['slot']} prévenu : quelqu'un aimerait acheter son pas");
        }
    }
    cache_clear();
    return ['count' => (int) $f['interest']];
}
function interest_mail(array $s, array $f): array {
    $en = ($s['lang'] ?? 'fr') === 'en'; $T = fn(string $a, string $b) => $en ? $b : $a;
    $h = fn($v) => htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');
    $n = (int) $f['slot']; $c = (int) $f['interest']; $url = claim_url($s['id'], $en ? 'en' : 'fr'); $base = public_url();
    $subject = $T("Quelqu'un aimerait acheter ton pas n°$n", "Someone would like to buy your step #$n");
    $lines = [
        $c > 1 ? $T("$c personnes aimeraient acheter ton pas n°$n sur mosaic.army !", "$c people would like to buy your step #$n on mosaic.army!") : $T("Quelqu'un aimerait acheter ton pas n°$n sur mosaic.army !", "Someone would like to buy your step #$n on mosaic.army!"),
        $T("Pour pouvoir le vendre, récupère d'abord ton NFT dans ton portefeuille Solana : il y sera envoyé, et il sera à toi.", "To be able to sell it, first claim your NFT into your Solana wallet: it will be sent there, and it will be yours."),
        $T("Ensuite, mets-le en vente sur Tensor au prix que tu veux : connecte ton portefeuille sur tensor.trade, ouvre ton portfolio, choisis ton pas et mets-le en vente. Les acheteurs le trouveront depuis mosaic.army.", "Then list it on Tensor at the price you want: connect your wallet on tensor.trade, open your portfolio, pick your step and list it. Buyers will find it from mosaic.army."),
    ];
    $html = '<!doctype html><html><body style="margin:0;background:#f4efe6"><div style="max-width:560px;margin:0 auto;padding:28px 22px;font:15px/1.55 Arial,sans-serif;color:#14111a">'
        . '<div style="font:700 22px monospace;letter-spacing:1px;margin-bottom:18px">mosaic.army</div>'
        . '<img src="' . $h("$base/frames/{$f['id']}.png") . '" width="81" height="144" alt="" style="image-rendering:pixelated;border:1px solid #ddd;background:#fff">'
        . implode('', array_map(fn($l) => '<p>' . $h($l) . '</p>', $lines))
        . '<p><a href="' . $h($url) . '" style="display:inline-block;padding:12px 18px;font:600 15px Arial,sans-serif;text-decoration:none;border-radius:4px;background:#ffc825;color:#14111a">' . $h($T('Récupérer mon NFT', 'Claim my NFT')) . '</a></p>'
        . '<p style="color:#777;font-size:12px;border-top:1px solid #ddd;padding-top:12px">' . $h($T("Tu reçois ce message au plus une fois par semaine, seulement quand quelqu'un s'intéresse à ton pas. Une question ? Réponds simplement à cet e-mail.", "You get this message at most once a week, only when someone is interested in your step. A question? Just reply to this email.")) . '</p></div></body></html>';
    return [$subject, $html, implode("\n\n", $lines) . "\n\n" . $T('Récupérer mon NFT : ', 'Claim my NFT: ') . $url . "\n\n— mosaic.army"];
}

/* ---------- timelapse : l'historique de chaque dessin ---------- */
// étapes séparées par « ; », chacune = plages de pixels changés « début.longueur.couleur » en base 36
const MA_HIST_MAX = 200000;
function hist_dir(): string { $d = data_dir() . '/hist'; if (!is_dir($d)) @mkdir($d, 0750, true); return $d; }
function hist_file(string $fid): string { return data_dir() . "/hist/$fid.txt"; }
/** Rejoue l'historique sur $px ; null s'il est illisible. */
function hist_replay(string $h, array $px): ?array {
    if ($h === '') return $px;
    $nc = count(palette());
    foreach (explode(';', $h) as $step) {
        if ($step === '') continue;
        foreach (explode(',', $step) as $run) {
            $p = explode('.', $run);
            if (count($p) !== 3 || !ctype_alnum($p[0] . $p[1] . $p[2]) || $p[0] === '' || $p[1] === '' || $p[2] === '') return null;
            $i = intval($p[0], 36); $n = intval($p[1], 36); $c = intval($p[2], 36);
            if ($n < 1 || $i + $n > MA_N || $c >= $nc) return null;
            for ($k = 0; $k < $n; $k++) $px[$i + $k] = $c;
        }
    }
    return $px;
}
function hist_diff(array $a, array $b): string {
    $o = [];
    for ($i = 0; $i < MA_N; ) {
        if ($a[$i] === $b[$i]) { $i++; continue; }
        $c = $b[$i]; $j = $i + 1;
        while ($j < MA_N && $a[$j] !== $b[$j] && $b[$j] === $c) $j++;
        $o[] = base_convert((string) $i, 10, 36) . '.' . base_convert((string) ($j - $i), 10, 36) . '.' . base_convert((string) $c, 10, 36);
        $i = $j;
    }
    return implode(',', $o);
}
/** Historique reçu, vérifié et terminé exactement sur le dessin final. */
function hist_clean($h, array $base, array $final): string {
    if (!is_string($h) || strlen($h) > MA_HIST_MAX) $h = '';
    $end = hist_replay($h, $base);
    if ($end === null) { $h = ''; $end = $base; }
    $fix = hist_diff($end, $final);
    return $fix === '' ? $h : ($h === '' ? $fix : "$h;$fix");
}
/** Après le paiement : chaque pas reçoit l'historique de son dessin. */
function hist_attach(string $subId, array $frameIds): void {
    $tmp = data_dir() . "/hist/sub-$subId.json";
    if (!is_file($tmp)) return;
    $hs = json_decode((string) file_get_contents($tmp), true);
    if (is_array($hs)) foreach ($frameIds as $k => $fid) if (is_string($hs[$k] ?? null) && $hs[$k] !== '') file_put_contents(hist_file($fid), $hs[$k]);
    @unlink($tmp);
}

/* ---------- signalements ---------- */
function report_frame(string $fid, string $reporter): array {
    try { q('INSERT INTO ma_reports (frame_id, reporter, t) VALUES (?, ?, ?)', [$fid, $reporter, now_ms()]); } catch (PDOException $e) { /* déjà signalé */ }
    $n = (int) q('SELECT COUNT(*) FROM ma_reports WHERE frame_id = ?', [$fid])->fetchColumn();
    $hidden = false;
    if ($n >= report_hide() && q("UPDATE ma_frames SET status = 'hidden' WHERE id = ? AND status = 'live'", [$fid])->rowCount()) {
        $slot = (int) q('SELECT slot FROM ma_frames WHERE id = ?', [$fid])->fetchColumn();
        chunk_touch($slot); contig_drop($slot); cache_clear();
        $hidden = true; log_line("Pas $fid masqué après $n signalements");
    }
    return ['count' => $n, 'hidden' => $hidden || q('SELECT status FROM ma_frames WHERE id = ?', [$fid])->fetchColumn() === 'hidden'];
}

/* ---------- NFT : file d'attente avec relances ---------- */
const MA_BACKOFF = [60000, 300000, 900000, 3600000, 10800000, 43200000];

function nft_due(): int {
    if (!nft_on()) return 0;
    remint_into_new_collection();
    backfill_countries();
    return (int) q("SELECT COUNT(*) FROM ma_frames WHERE (nft_status IN ('pending','retry') OR (nft_edit IN ('pending','retry') AND nft_status = 'minted' AND status = 'live')) AND nft_next <= ?", [now_ms()])->fetchColumn()
         + (int) q("SELECT COUNT(*) FROM ma_submissions WHERE series_edit = 1 AND series_nft = 'minted'")->fetchColumn()
         + (sol_helius_key() !== '' ? (int) q("SELECT COUNT(*) FROM ma_frames WHERE nft_xfer IN ('pending','retry') AND nft_next <= ?", [now_ms()])->fetchColumn()
                                    + (int) q("SELECT COUNT(*) FROM ma_submissions WHERE series_xfer IN ('pending','retry') AND series_next <= ?", [now_ms()])->fetchColumn() : 0)
         + (int) q("SELECT COUNT(*) FROM ma_submissions WHERE mail_status = 'pending' AND mail_next <= ?", [now_ms()])->fetchColumn()
         + (int) q("SELECT COUNT(*) FROM ma_frames WHERE nft_status = 'minted' AND mint IS NULL AND nft_id IS NOT NULL AND status = 'live' AND mint_try <= ?", [now_ms()])->fetchColumn()
         + (function_exists('ig_due') ? ig_due() : 0);
}
function run_nft(int $max = 12): int {
    remint_into_new_collection();
    if (!nft_on()) return 0;
    if (!preg_match('#^https://#', public_url()) && !cfg('crossmint.base_url')) { log_line('NFT en attente : public_url doit être l\'adresse https publique du site.'); return 0; }
    $now = now_ms();
    if (q("UPDATE ma_meta SET v = ? WHERE k = 'nft_lock' AND v < ?", [$now + 120000, $now])->rowCount() !== 1) return 0;
    $done = 0;
    try {
        $jobs = q("SELECT * FROM ma_frames WHERE nft_status IN ('pending','retry') AND nft_next <= ? ORDER BY seq LIMIT " . (int) $max, [$now])->fetchAll();
        foreach ($jobs as $f) {
            if (now_ms() - $now > 80000) break;   // on garde de la marge sur le verrou (chaque NFT créé par le site attend sa confirmation)
            if ($f['status'] === 'removed') { q("UPDATE ma_frames SET nft_status = 'cancelled' WHERE id = ?", [$f['id']]); continue; }
            if ($f['status'] === 'hidden') continue;   // en attente de la modération
            $who = q('SELECT email, wallet, claim_until FROM ma_submissions WHERE id = ?', [$f['submission_id']])->fetch();
            $email = (string) ($who['email'] ?? ''); $wallet = (string) ($who['wallet'] ?? '');
            if (!$email && !$wallet && !str_starts_with(nft_chain(), 'solana')) { q("UPDATE ma_frames SET nft_status = 'none', nft_error = 'e-mail introuvable' WHERE id = ?", [$f['id']]); continue; }
            $slot = (int) $f['slot']; $meta = frame_meta($f);
            try {
                if (nft_site()) {   // créé par le site : chez l'auteur s'il a donné son adresse, sinon gardé dans le portefeuille du site
                    $site = site_custody();
                    $j = sol_mint_job((string) $f['nft_tx'], $wallet !== '' ? $wallet : $site, $meta['name'], public_url() . "/api/nftmeta/{$f['id']}.json");
                    if (isset($j['wait'])) { q('UPDATE ma_frames SET nft_tx = ?, nft_next = ? WHERE id = ?', [$j['wait'], now_ms() + 30000, $f['id']]); continue; }
                    [$held, $xfer] = sol_after_mint((string) $j['owner'], $site, $wallet, $who['claim_until'] ?? null);
                    q("UPDATE ma_frames SET nft_status = 'minted', nft_error = NULL, nft_id = ?, mint = ?, nft_tx = NULL, nft_owner = ?, held = ?, nft_xfer = ?, nft_attempts = 0, nft_next = 0 WHERE id = ?",
                        ['sol:' . $j['asset'], $j['asset'], $j['owner'], $held, $xfer, $f['id']]);
                    log_line("NFT créé par le site pour le pas n°$slot ({$j['asset']})" . ($held ? ', gardé en attendant la réclamation' : '')); $done++;
                    continue;
                }
                $r = crossmint_mint($email, $meta, $wallet);
                q("UPDATE ma_frames SET nft_status = 'minted', nft_error = NULL, nft_id = ? WHERE id = ?", [(string) ($r['id'] ?? $r['actionId'] ?? ''), $f['id']]);
                log_line("NFT créé pour le pas n°$slot ({$f['id']})"); $done++;
            } catch (Throwable $e) {
                $att = (int) $f['nft_attempts'] + 1; $msg = substr($e->getMessage(), 0, 380);
                if ($att >= count(MA_BACKOFF)) q("UPDATE ma_frames SET nft_status = 'failed', nft_attempts = ?, nft_error = ? WHERE id = ?", [$att, $msg, $f['id']]);
                else q("UPDATE ma_frames SET nft_status = 'retry', nft_attempts = ?, nft_next = ?, nft_error = ? WHERE id = ?", [$att, now_ms() + MA_BACKOFF[$att - 1], $msg, $f['id']]);
                log_line("Échec NFT pour le pas n°$slot : " . $e->getMessage());
            }
        }
        $done += run_series_nft($max);
        $done += run_xfers($max);
        $done += run_nft_edits($max);
        run_mails($max);
        fetch_mints($max);
        if (function_exists('run_ig')) run_ig($max);
    } finally {
        q("UPDATE ma_meta SET v = 0 WHERE k = 'nft_lock'");
    }
    return $done;
}

/** Nouvelle collection propre (déc. 2026) : les pas créés dans l'ancienne collection, coincés dans des portefeuilles e-mail
 *  Crossmint, y sont recréés une seule fois, dans le portefeuille de garde (réclamables 1 an) ou celui de l'acheteur. */
function remint_into_new_collection(): void {
    if (nft_collection() !== 'c101adbd-8e76-455c-81e8-e7fbda467d49' || meta_get('remint_c101')) return;
    q("INSERT INTO ma_meta (k, v) VALUES ('remint_c101', 1)");
    $n = q("UPDATE ma_frames SET nft_status = 'pending', nft_attempts = 0, nft_next = 0, nft_error = NULL, nft_id = NULL WHERE status = 'live' AND nft_status IN ('minted','retry','failed')")->rowCount();
    q("UPDATE ma_submissions SET series_nft = 'pending', series_attempts = 0, series_next = 0, series_error = NULL, series_nft_id = NULL WHERE series_nft IN ('minted','retry','failed')");
    log_line("Nouvelle collection : $n pas à recréer.");
}

/** Métadonnées du NFT d'un pas. L'adresse de l'image porte une empreinte du dessin : après une correction,
 *  Crossmint voit une nouvelle adresse et recopie bien la nouvelle image (au lieu d'une version en cache). */
function frame_meta(array $f): array {
    $slot = (int) $f['slot']; $name = $f['name'] !== '' ? $f['name'] : 'anonyme';
    return [
        'name' => "mosaic.army — Pas n°$slot",
        'image' => public_url() . '/frames/' . $f['id'] . '.png?v=' . substr(md5((string) $f['px']), 0, 8),
        'external_url' => public_url() . '/pas/' . $slot,
        'description' => "Un pas de mosaic.army, l'œuvre interactive qui ne sera jamais finie. Dessiné par $name. Chaque pas appartient à la personne qui l'a dessiné : pour posséder l'œuvre entière, il faudrait réunir tous ses pas.",
        'attributes' => [
            ['display_type' => 'number', 'trait_type' => 'Pas', 'value' => $slot],
            ['trait_type' => 'Artiste', 'value' => $name],
            ['trait_type' => 'Pose', 'value' => pose_of($slot) . '/8'],
            ['trait_type' => 'Date', 'value' => gmdate('Y-m-d', intdiv((int) $f['t'], 1000))],
        ] + (($f['country'] ?? '') !== '' ? [4 => ['trait_type' => 'Pays', 'value' => $f['country']]] : []),
    ];
}

/* ---------- bêta : correction d'un pas par son auteur ---------- */
const MA_FIX_DAYS = 7, MA_FIX_MAX = 20;
/** Jeton d'un lien de correction ouvert depuis l'admin (pour corriger depuis un autre appareil). */
function fix_token(string $fid, int $until): string {
    return substr(hash_hmac('sha256', "fix:$fid:$until", 'mosaic-fix|' . (string) cfg('admin_password') . '|' . (string) cfg('crossmint.api_key')), 0, 24);
}
/** Ce pas peut-il être corrigé par ce visiteur ? Renvoie [pas, soumission, date limite] ou un message d'erreur. */
function fix_check(string $fid, string $clientId, string $token) {
    $f = q("SELECT * FROM ma_frames WHERE id = ?", [$fid])->fetch();
    if (!$f || !in_array($f['status'], ['live', 'hidden'], true)) return "Ce pas n'existe pas ou n'est plus dans la marche.";
    $s = q("SELECT id, client_id, paid_at, fix_until, series_nft FROM ma_submissions WHERE id = ?", [$f['submission_id']])->fetch();
    if (!$s) return "Ce pas n'existe pas.";
    $until = (int) $s['fix_until'];   // une correction n'est possible que si l'éditeur l'a autorisée (7 jours)
    $mine = ($clientId !== '' && hash_equals((string) $s['client_id'], $clientId))
         || ($token !== '' && (int) $s['fix_until'] > 0 && hash_equals(fix_token($fid, (int) $s['fix_until']), $token));
    if (!$mine) return "Seul l'auteur de ce pas peut le corriger, depuis l'appareil qui a servi à payer.";
    if ($f['status'] === 'hidden' && $token === '') return "Ce pas est en cours de vérification : utilise le lien de correction reçu par e-mail.";
    if ($until <= 0) return "Pour modifier ton pas, demande-le à " . mail_from() . " : l'éditeur t'enverra un lien de correction.";
    if (now_ms() > $until) return "Le délai de correction de ce pas est passé.";
    if ((int) $f['fix_count'] >= MA_FIX_MAX) return "Ce pas a déjà été corrigé trop de fois.";
    return [$f, $s, $until];
}
/** Enregistre la correction : nouveau dessin dans la marche, et NFT à mettre à jour s'il est déjà créé. */
function fix_apply(array $f, array $s, string $rle, $hist = ''): void {
    // timelapse : la correction s'ajoute à la suite de l'historique du dessin
    try {
        $prev = rle_decode($f['px']); $new = rle_decode($rle); $file = hist_file($f['id']);
        if ($prev && $new) {
            hist_dir();
            $old = hist_clean(is_file($file) ? (string) file_get_contents($file) : '', array_fill(0, MA_N, 0), $prev);
            $add = hist_clean($hist, $prev, $new);
            $all = $old === '' ? $add : ($add === '' ? $old : "$old;$add");
            if (strlen($all) <= 2 * MA_HIST_MAX) file_put_contents($file, $all);
        }
    } catch (Throwable $e) { log_line('Timelapse de la correction non enregistré : ' . $e->getMessage()); }
    q("UPDATE ma_frames SET px = ?, avg = ?, fix_count = fix_count + 1, nft_edit = CASE WHEN nft_status = 'minted' THEN 'pending' ELSE nft_edit END WHERE id = ?", [$rle, avg_color($rle), $f['id']]);
    if ($s['series_nft'] === 'minted') q('UPDATE ma_submissions SET series_edit = 1 WHERE id = ?', [$s['id']]);
    foreach (glob(data_dir() . "/png/{$f['id']}*.png") ?: [] as $old) @unlink($old);
    chunk_touch((int) $f['slot']); cache_clear();
    log_line("Pas n°{$f['slot']} corrigé par son auteur ({$f['id']})");
}
/** Met à jour l'image des NFT déjà créés après une correction (ou un retrait par la modération). Sous le verrou de run_nft. */
function run_nft_edits(int $max): int {
    $done = 0;
    foreach (q("SELECT * FROM ma_frames WHERE nft_edit IN ('pending','retry') AND nft_status = 'minted' AND status = 'live' AND nft_id IS NOT NULL AND nft_next <= ? LIMIT " . (int) $max, [now_ms()])->fetchAll() as $f) {
        // NFT créé par le site : ses informations sont servies par le site, l'image est déjà à jour
        if (str_starts_with((string) $f['nft_id'], 'sol:')) { q("UPDATE ma_frames SET nft_edit = 'done', nft_error = NULL WHERE id = ?", [$f['id']]); continue; }
        try { crossmint_edit((string) $f['nft_id'], frame_meta($f)); q("UPDATE ma_frames SET nft_edit = 'done', nft_error = NULL WHERE id = ?", [$f['id']]); log_line("NFT du pas n°{$f['slot']} mis à jour"); $done++; }
        catch (Throwable $e) { q("UPDATE ma_frames SET nft_edit = 'retry', nft_next = ?, nft_error = ? WHERE id = ?", [now_ms() + 600000, substr($e->getMessage(), 0, 380), $f['id']]); log_line("Échec de mise à jour du NFT du pas n°{$f['slot']} : " . $e->getMessage()); }
    }
    foreach (q("SELECT * FROM ma_submissions WHERE series_edit = 1 AND series_nft = 'minted' AND series_nft_id IS NOT NULL LIMIT " . (int) $max)->fetchAll() as $s) {
        $fr = series_frames($s['id']); if (count($fr) < 2 || str_starts_with((string) $s['series_nft_id'], 'sol:')) { q('UPDATE ma_submissions SET series_edit = 0 WHERE id = ?', [$s['id']]); continue; }
        try { crossmint_edit((string) $s['series_nft_id'], series_meta($s, $fr)); q('UPDATE ma_submissions SET series_edit = 0 WHERE id = ?', [$s['id']]); $done++; }
        catch (Throwable $e) { log_line("Échec de mise à jour du NFT animé ({$s['id']}) : " . $e->getMessage()); }
    }
    return $done;
}

/** Métadonnées du NFT animé d'une série. */
function series_meta(array $s, array $fr): array {
    $a = (int) $fr[0]['slot']; $z = (int) end($fr)['slot']; $name = $s['name'] !== '' ? $s['name'] : 'anonyme';
    return [
        'name' => "mosaic.army — Série n°$a à $z",
        'image' => public_url() . '/series/' . $s['id'] . '.gif?v=' . substr(md5(implode(',', array_column($fr, 'px'))), 0, 8),
        'external_url' => public_url() . '/pas/' . $a,
        'description' => "Une série de " . count($fr) . " pas de mosaic.army, l'œuvre interactive qui ne sera jamais finie, en boucle. Dessinée par $name. Chaque pas de la série a aussi son propre NFT.",
        'attributes' => [
            ['trait_type' => 'Type', 'value' => 'Série animée'],
            ['display_type' => 'number', 'trait_type' => 'Premier pas', 'value' => $a],
            ['display_type' => 'number', 'trait_type' => 'Dernier pas', 'value' => $z],
            ['display_type' => 'number', 'trait_type' => 'Nombre de pas', 'value' => count($fr)],
            ['trait_type' => 'Artiste', 'value' => $name],
            ['trait_type' => 'Date', 'value' => gmdate('Y-m-d', intdiv((int) $s['paid_at'], 1000))],
        ] + (($s['country'] ?? '') !== '' ? [6 => ['trait_type' => 'Pays', 'value' => $s['country']]] : []),
    ];
}

/** Pas visibles d'une série, dans l'ordre de la marche. */
function series_frames(string $subId): array {
    return q("SELECT id, slot, px FROM ma_frames WHERE submission_id = ? AND status = 'live' ORDER BY slot", [$subId])->fetchAll();
}
/** NFT animé (GIF de la série en boucle), offert pour chaque série d'au moins 2 pas. Appelé par run_nft, sous son verrou. */
function run_series_nft(int $max): int {
    $done = 0; $now = now_ms();
    $subs = q("SELECT * FROM ma_submissions WHERE series_nft IN ('pending','retry') AND series_next <= ? ORDER BY paid_at LIMIT " . (int) $max, [$now])->fetchAll();
    foreach ($subs as $s) {
        // on attend que les NFT de chaque pas soient partis (ou en modération)
        if ((int) q("SELECT COUNT(*) FROM ma_frames WHERE submission_id = ? AND (nft_status IN ('pending','retry') OR status = 'hidden')", [$s['id']])->fetchColumn()) continue;
        $fr = series_frames($s['id']);
        if (count($fr) < 2) { q("UPDATE ma_submissions SET series_nft = 'cancelled' WHERE id = ?", [$s['id']]); continue; }
        $a = (int) $fr[0]['slot']; $z = (int) end($fr)['slot']; $meta = series_meta($s, $fr);
        try {
            if (nft_site()) {
                $site = site_custody(); $wallet = trim((string) ($s['wallet'] ?? ''));
                $j = sol_mint_job((string) $s['series_tx'], $wallet !== '' ? $wallet : $site, $meta['name'], public_url() . "/api/nftmeta/s-{$s['id']}.json");
                if (isset($j['wait'])) { q('UPDATE ma_submissions SET series_tx = ?, series_next = ? WHERE id = ?', [$j['wait'], now_ms() + 30000, $s['id']]); continue; }
                [$held, $xfer] = sol_after_mint((string) $j['owner'], $site, $wallet, $s['claim_until']);
                q("UPDATE ma_submissions SET series_nft = 'minted', series_error = NULL, series_nft_id = ?, series_tx = NULL, series_owner = ?, series_held = ?, series_xfer = ?, series_attempts = 0, series_next = 0 WHERE id = ?",
                    ['sol:' . $j['asset'], $j['owner'], $held, $xfer, $s['id']]);
                log_line("NFT animé créé par le site pour la série n°$a à $z ({$j['asset']})"); $done++;
                continue;
            }
            $r = crossmint_mint((string) $s['email'], $meta, (string) ($s['wallet'] ?? ''));
            q("UPDATE ma_submissions SET series_nft = 'minted', series_error = NULL, series_nft_id = ? WHERE id = ?", [(string) ($r['id'] ?? $r['actionId'] ?? ''), $s['id']]);
            log_line("NFT animé créé pour la série n°$a à $z ({$s['id']})"); $done++;
        } catch (Throwable $e) {
            $att = (int) $s['series_attempts'] + 1; $msg = substr($e->getMessage(), 0, 380);
            if ($att >= count(MA_BACKOFF)) q("UPDATE ma_submissions SET series_nft = 'failed', series_attempts = ?, series_error = ? WHERE id = ?", [$att, $msg, $s['id']]);
            else q("UPDATE ma_submissions SET series_nft = 'retry', series_attempts = ?, series_next = ?, series_error = ? WHERE id = ?", [$att, now_ms() + MA_BACKOFF[$att - 1], $msg, $s['id']]);
            log_line("Échec NFT animé pour la série n°$a à $z : " . $e->getMessage());
        }
    }
    return $done;
}

/** Après la création d'un NFT par le site : [gardé pour l'auteur ?, transfert à faire ?].
 *  Si l'auteur a donné son adresse pendant que le NFT était en cours de création dans le portefeuille du site, on le lui transfère. */
function sol_after_mint(string $owner, string $site, string $wallet, $claimUntil): array {
    if ($owner !== $site) return [0, 'none'];
    if ($wallet !== '' && $wallet !== $site) return [0, 'pending'];
    return [($claimUntil !== null && (int) $claimUntil > now_ms()) ? 1 : 0, 'none'];
}
/** Transferts vers les auteurs qui ont réclamé leurs NFT gardés par le site. Sous le verrou de run_nft. */
function run_xfers(int $max): int {
    if (!nft_site() || sol_helius_key() === '') return 0;   // sans clé Helius, les transferts attendent
    $done = 0; $t0 = now_ms();
    $jobs = array_merge(
        array_map(fn($r) => $r + ['kind' => 'f'], q("SELECT f.id, f.slot, f.mint AS asset, f.nft_tx AS tx, f.nft_attempts AS att, s.wallet FROM ma_frames f JOIN ma_submissions s ON s.id = f.submission_id
            WHERE f.nft_xfer IN ('pending','retry') AND f.nft_status = 'minted' AND f.nft_next <= ? ORDER BY f.seq LIMIT " . (int) $max, [$t0])->fetchAll()),
        array_map(fn($r) => $r + ['kind' => 's'], q("SELECT id, slot, series_nft_id AS asset, series_tx AS tx, series_attempts AS att, wallet FROM ma_submissions
            WHERE series_xfer IN ('pending','retry') AND series_nft = 'minted' AND series_next <= ? LIMIT " . (int) $max, [$t0])->fetchAll()));
    foreach ($jobs as $x) {
        if (now_ms() - $t0 > 60000) break;
        $f = $x['kind'] === 'f';
        [$tbl, $cx, $ctx, $cn, $ca, $ce, $co] = $f ? ['ma_frames', 'nft_xfer', 'nft_tx', 'nft_next', 'nft_attempts', 'nft_error', 'nft_owner'] : ['ma_submissions', 'series_xfer', 'series_tx', 'series_next', 'series_attempts', 'series_error', 'series_owner'];
        $what = $f ? "du pas n°{$x['slot']}" : "animé ({$x['id']})";
        $to = trim((string) $x['wallet']); $asset = preg_replace('/^sol:/', '', (string) $x['asset']);
        if ($to === '' || $asset === '') { q("UPDATE $tbl SET $cx = 'none' WHERE id = ?", [$x['id']]); continue; }
        try {
            $j = sol_xfer_job($asset, (string) $x['tx'], $to);
            if (isset($j['wait'])) { q("UPDATE $tbl SET $ctx = ?, $cn = ? WHERE id = ?", [$j['wait'], now_ms() + 30000, $x['id']]); continue; }
            q("UPDATE $tbl SET $cx = 'done', $ctx = NULL, $co = ?, $ce = NULL, $ca = 0 WHERE id = ?", [$to, $x['id']]);
            log_line("NFT $what transféré à son auteur (" . substr($to, 0, 6) . '…)'); $done++;
        } catch (Throwable $e) {
            $att = (int) $x['att'] + 1; $msg = substr('transfert : ' . $e->getMessage(), 0, 380);
            q("UPDATE $tbl SET $cx = ?, $ca = ?, $cn = ?, $ce = ? WHERE id = ?", [$att >= count(MA_BACKOFF) ? 'failed' : 'retry', $att, now_ms() + MA_BACKOFF[min($att, count(MA_BACKOFF)) - 1], $msg, $x['id']]);
            log_line("Échec du transfert du NFT $what : " . $e->getMessage());
        }
    }
    return $done;
}
/** Passage à la collection du site : les pas créés par Crossmint, et ceux qui attendaient d'être réclamés, sont (re)créés
 *  dans la collection du site — chez l'auteur s'il a déjà donné son adresse, sinon gardés par le site (réclamables 1 an). */
function sol_remint_legacy(): int {
    if (!nft_site()) throw new RuntimeException("Il faut d'abord passer à la création par le site.");
    $subs = q("SELECT DISTINCT submission_id FROM ma_frames WHERE status IN ('live','hidden') AND (nft_status = 'claim' OR (nft_status IN ('minted','retry','failed') AND (nft_id IS NULL OR nft_id NOT LIKE 'sol:%')))")->fetchAll(PDO::FETCH_COLUMN);
    $n = q("UPDATE ma_frames SET nft_old = CASE WHEN nft_status = 'minted' THEN nft_id ELSE nft_old END, nft_status = 'pending', nft_id = NULL, mint = NULL, mint_try = 0, nft_tx = NULL, nft_owner = NULL, held = 0, nft_xfer = 'none',
            nft_attempts = 0, nft_next = 0, nft_error = NULL, nft_edit = 'none' WHERE status IN ('live','hidden') AND (nft_status = 'claim' OR (nft_status IN ('minted','retry','failed') AND (nft_id IS NULL OR nft_id NOT LIKE 'sol:%')))")->rowCount();
    q("UPDATE ma_submissions SET series_old = CASE WHEN series_nft = 'minted' THEN series_nft_id ELSE series_old END, series_nft = 'pending', series_nft_id = NULL, series_tx = NULL, series_owner = NULL, series_held = 0, series_xfer = 'none',
            series_attempts = 0, series_next = 0, series_error = NULL, series_edit = 0 WHERE series_nft = 'claim' OR (series_nft IN ('minted','retry','failed') AND (series_nft_id IS NULL OR series_nft_id NOT LIKE 'sol:%'))");
    // les tout premiers achats n'avaient pas de délai de réclamation : leurs auteurs peuvent maintenant réclamer la nouvelle version
    foreach ($subs as $id) q("UPDATE ma_submissions SET claim_until = paid_at + ? WHERE id = ? AND claim_until IS NULL AND gift = 0 AND (wallet IS NULL OR wallet = '')", [MA_CLAIM_DAYS * 86400000, $id]);
    log_line("Collection du site : $n pas à (re)créer.");
    return $n;
}

/* ---------- alertes par e-mail à l'éditeur (au plus une par sujet et par jour) ---------- */
const MA_ALERT_LOW_SOL = 0.03;    // SOL : en dessous, il faut recharger le portefeuille du site
const MA_ALERT_TREE = 0.9;        // registre rempli à 90 % : il faudra en créer un nouveau
function alert_email(): string { $e = trim((string) cfg('alert_email', 'contact@mosaic.army')); return is_email($e) ? $e : ''; }
function send_alert(string $key, string $subject, array $lines): bool {
    $to = alert_email(); if ($to === '') return false;
    $last = meta_get("alert_$key"); if ($last > now_ms() - 86400000) return false;   // déjà prévenu aujourd'hui
    meta_put("alert_$key", now_ms());
    $admin = public_url() . '/admin';
    $h = fn($v) => htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');
    $html = '<!doctype html><html><body style="margin:0;background:#f4efe6"><div style="max-width:560px;margin:0 auto;padding:28px 22px;font:15px/1.55 Arial,sans-serif;color:#14111a">'
          . '<div style="font:700 22px monospace;letter-spacing:1px;margin-bottom:18px">mosaic.army · alerte</div>'
          . implode('', array_map(fn($l) => '<p>' . $h($l) . '</p>', $lines))
          . '<p><a href="' . $h($admin) . '" style="display:inline-block;padding:12px 18px;background:#ffc825;color:#14111a;font-weight:600;text-decoration:none;border-radius:4px">Ouvrir l\'admin</a></p>'
          . '<p style="color:#777;font-size:12px">Alerte automatique du site, envoyée au plus une fois par jour tant que le problème dure.</p></div></body></html>';
    $ok = send_mail($to, "mosaic.army · $subject", $html, implode("\n\n", $lines) . "\n\nAdmin : $admin");
    log_line("Alerte « $subject » " . ($ok ? "envoyée à $to" : "non envoyée"));
    return $ok;
}
/** Vérifie la santé du site (solde Solana, registre, NFT bloqués) et prévient l'éditeur si besoin. Appelé par cleanup(). */
function site_alerts(): void {
    if (meta_get('alert_check') > now_ms() - 3600000) return;   // une vérification par heure suffit
    meta_put('alert_check', now_ms());
    if (function_exists('nft_site') && nft_site()) {
        $w = sol_wallet(); $st = sol_state();
        if ($w) {
            $bal = sol_balance($w['pub']) / 1e9;
            if ($bal < MA_ALERT_LOW_SOL) send_alert('sol', 'solde Solana bas', [
                sprintf("Le portefeuille du site n'a plus que %.4f SOL. Sous ce niveau, les NFT risquent de ne plus pouvoir être créés ni envoyés aux auteurs.", $bal),
                "Envoie environ 0,1 SOL depuis ton Phantom vers l'adresse du portefeuille du site : {$w['pub']}",
                "Vérifie bien l'adresse avant d'envoyer : un envoi sur la blockchain ne peut pas être annulé."]);
        }
        $cap = (int) ($st['tree_capacity'] ?? 0);
        if ($cap > 0) {
            $used = (int) q("SELECT COUNT(*) FROM ma_frames WHERE nft_id LIKE 'sol:%'")->fetchColumn() + (int) q("SELECT COUNT(*) FROM ma_submissions WHERE series_nft_id LIKE 'sol:%'")->fetchColumn();
            if ($used >= $cap * MA_ALERT_TREE) send_alert('tree', 'registre des NFT presque plein', [
                "Le registre des NFT est rempli à " . round(100 * $used / $cap) . " % ($used NFT sur $cap).",
                "Quand il sera plein, les nouveaux NFT attendront qu'un nouveau registre soit créé (environ 0,06 SOL). Préviens Claude pour qu'il ajoute le passage à un nouveau registre."]);
        }
    }
    $stuck = (int) q("SELECT COUNT(*) FROM ma_frames WHERE status <> 'removed' AND (nft_status = 'failed' OR nft_xfer = 'failed')")->fetchColumn()
           + (int) q("SELECT COUNT(*) FROM ma_submissions WHERE series_nft = 'failed' OR series_xfer = 'failed'")->fetchColumn();
    if ($stuck) {
        $err = (string) (q("SELECT nft_error FROM ma_frames WHERE nft_status = 'failed' OR nft_xfer = 'failed' ORDER BY seq DESC LIMIT 1")->fetchColumn() ?: '');
        send_alert('nft', "$stuck NFT en échec", [
            "$stuck NFT n'ont pas pu être créés ou envoyés après plusieurs essais.",
            $err !== '' ? "Dernière erreur : $err" : "Le détail est dans la liste des pas de l'admin (filtre « NFT à surveiller »).",
            "Dans l'admin, tu peux les relancer d'un clic une fois le problème réglé."]);
    }
}

/* ---------- ménage ---------- */
/** Filet de sécurité : demande directement à Stripe si des paiements en attente ont abouti (au cas où le webhook n'arrive pas). */
/* ---------- pays de l'auteur : l'IP (via l'hébergeur), sinon le pays connu de Stripe (carte / facturation) ---------- */
function stripe_country(array $session): string {
    $c = strtoupper((string) ($session['customer_details']['address']['country'] ?? ''));
    return preg_match('/^[A-Z]{2}$/', $c) ? $c : '';
}
/** Complète le pays d'un achat (et de ses pas) s'il manque. Renvoie vrai si quelque chose a changé. */
function fill_country(string $subId, string $country): bool {
    if ($country === '') return false;
    if (!q("UPDATE ma_submissions SET country = ? WHERE id = ? AND country = ''", [$country, $subId])->rowCount()) return false;
    $n = q("UPDATE ma_frames SET country = ?, nft_edit = CASE WHEN nft_status = 'minted' THEN 'pending' ELSE nft_edit END WHERE submission_id = ? AND country = ''", [$country, $subId])->rowCount();
    q("UPDATE ma_submissions SET series_edit = CASE WHEN series_nft = 'minted' THEN 1 ELSE series_edit END WHERE id = ?", [$subId]);
    if ($n) { foreach (q('SELECT DISTINCT slot FROM ma_frames WHERE submission_id = ?', [$subId])->fetchAll() as $x) chunk_touch((int) $x['slot']); cache_clear(); }
    return true;
}
/** Une seule fois : retrouve chez Stripe le pays des achats déjà payés qui n'en ont pas (le NFT est complété au passage). */
function backfill_countries(): void {
    if (payment_mode() !== 'stripe' || meta_get('country_bf')) return;
    q("INSERT INTO ma_meta (k, v) VALUES ('country_bf', 1)");
    foreach (q("SELECT id, stripe_session FROM ma_submissions WHERE status IN ('paid','paid_orphan') AND country = '' AND stripe_session IS NOT NULL AND stripe_session <> '' LIMIT 200")->fetchAll() as $r) {
        try { if (fill_country($r['id'], stripe_country(stripe_session($r['stripe_session'])))) log_line("Pays retrouvé chez Stripe pour {$r['id']}"); }
        catch (Throwable $e) { log_line('Pays Stripe ' . $r['id'] . ' : ' . $e->getMessage()); }
    }
}

function reconcile_stripe(int $max = 10, ?string $only = null): int {
    if (payment_mode() !== 'stripe') return 0;
    $rows = $only !== null
        ? q("SELECT id, stripe_session, client_id FROM ma_submissions WHERE id = ? AND status = 'awaiting_payment' AND stripe_session IS NOT NULL AND stripe_session <> ''", [$only])->fetchAll()
        : q("SELECT id, stripe_session, client_id FROM ma_submissions WHERE status = 'awaiting_payment' AND stripe_session IS NOT NULL AND stripe_session <> '' AND created_at > ? ORDER BY created_at LIMIT " . (int) $max, [now_ms() - 48 * 3600 * 1000])->fetchAll();
    $done = 0;
    foreach ($rows as $r) {
        try {
            $s = stripe_session($r['stripe_session']);
            if (($s['payment_status'] ?? '') === 'paid' || ($s['payment_status'] ?? '') === 'no_payment_required') { fill_country($r['id'], stripe_country($s)); if (finalize($r['id'], 'stripe-check')) $done++; }
            elseif (($s['status'] ?? '') === 'expired') { q("UPDATE ma_submissions SET status = 'expired', frames = NULL, email = NULL WHERE id = ? AND status = 'awaiting_payment'", [$r['id']]); release($r['client_id']); }
        } catch (Throwable $e) { log_line('Vérification Stripe ' . $r['id'] . ' : ' . $e->getMessage()); }
    }
    return $done;
}
function cleanup(): void {
    $now = now_ms();
    // sans paiement Stripe ouvert : abandon après 2 h ; avec une session Stripe : on attend 48 h, le temps que reconcile_stripe vérifie
    q("UPDATE ma_submissions SET status = 'expired', frames = NULL, email = NULL WHERE status = 'awaiting_payment' AND created_at < ? AND (stripe_session IS NULL OR stripe_session = '')", [$now - 2 * 3600 * 1000]);
    q("UPDATE ma_submissions SET status = 'expired', frames = NULL, email = NULL WHERE status = 'awaiting_payment' AND created_at < ?", [$now - 48 * 3600 * 1000]);
    q('DELETE FROM ma_resv WHERE until_ms <= ?', [$now - 60000]);
    q('DELETE FROM ma_limits WHERE reset_ms < ?', [$now]);
    claim_expire();
    try { site_alerts(); } catch (Throwable $e) { log_line('Alertes : ' . $e->getMessage()); }
    if (function_exists('ig_scan')) { try { ig_refresh_token(); ig_scan(); } catch (Throwable $e) { log_line('Instagram : ' . $e->getMessage()); } }
    foreach (glob(data_dir() . '/hist/sub-*.json') ?: [] as $f) if (@filemtime($f) < time() - 3 * 86400) @unlink($f);   // achats jamais payés
}

/* ---------- images servies : planches de 64 pas et mosaïque ---------- */
/** Planche d'une tranche : 8 × 8 dessins de 54 × 96 (432 × 768 px), cases vides transparentes. */
function sheet_png(int $k): string {
    $w = MA_SHEET_COLS * MA_W; $h = intdiv(MA_CHUNK, MA_SHEET_COLS) * MA_H;
    $rows = array_fill(0, $h, str_repeat("\0\0\0\0", $w));
    $pal = palette(); $rgba = array_map(fn($c) => chr($c[0]) . chr($c[1]) . chr($c[2]) . "\xff", $pal);
    $a = $k * MA_CHUNK + 1; $b = $a + MA_CHUNK - 1;
    foreach (q("SELECT slot, px FROM ma_frames WHERE status = 'live' AND slot BETWEEN ? AND ?", [$a, $b])->fetchAll() as $f) {
        $px = rle_decode($f['px']); if (!$px) continue;
        $i = (int) $f['slot'] - $a; $ox = ($i % MA_SHEET_COLS) * MA_W; $oy = intdiv($i, MA_SHEET_COLS) * MA_H;
        for ($y = 0; $y < MA_H; $y++) {
            $line = '';
            for ($x = 0; $x < MA_W; $x++) $line .= $rgba[$px[$y * MA_W + $x]];
            $rows[$oy + $y] = substr_replace($rows[$oy + $y], $line, $ox * 4, MA_W * 4);
        }
    }
    return png_rgba($w, $h, $rows);
}
/** Calcule la couleur moyenne des pas qui n'en ont pas encore (anciens pas), dans la limite d'un temps donné. */
function backfill_avg(int $budgetMs): int {
    $end = now_ms() + $budgetMs; $done = 0;
    do {
        $rows = q('SELECT id, px FROM ma_frames WHERE avg = -1 LIMIT 2000')->fetchAll(); if (!$rows) break;
        db()->beginTransaction();
        foreach ($rows as $f) q('UPDATE ma_frames SET avg = ? WHERE id = ?', [avg_color($f['px']), $f['id']]);
        db()->commit(); $done += count($rows);
    } while (now_ms() < $end);
    return $done;
}
/** Mosaïque : un pixel par pas (sa couleur moyenne), rangés par tranches de 8 × 8, 32 tranches par ligne. */
function mosaic_png(): string {
    backfill_avg(20000);
    $max = max_slot(); $chunks = max(1, chunk_of(max(1, $max)) + 1);
    $w = MA_MOSAIC_COLS * MA_SHEET_COLS; $h = (int) ceil($chunks / MA_MOSAIC_COLS) * intdiv(MA_CHUNK, MA_SHEET_COLS);
    $rows = array_fill(0, $h, str_repeat("\0\0\0\0", $w));
    $st = q("SELECT slot, avg FROM ma_frames WHERE status = 'live'");
    while ($f = $st->fetch()) {
        $s = (int) $f['slot']; $k = chunk_of($s); $i = ($s - 1) % MA_CHUNK; $c = (int) $f['avg'];
        $x = ($k % MA_MOSAIC_COLS) * MA_SHEET_COLS + $i % MA_SHEET_COLS;
        $y = intdiv($k, MA_MOSAIC_COLS) * intdiv(MA_CHUNK, MA_SHEET_COLS) + intdiv($i, MA_SHEET_COLS);
        if ($c < 0) $c = 0xC8C8C8; // pas encore calculé : gris
        $rows[$y] = substr_replace($rows[$y], chr(($c >> 16) & 255) . chr(($c >> 8) & 255) . chr($c & 255) . "\xff", $x * 4, 4);
    }
    return png_rgba($w, $h, $rows);
}
