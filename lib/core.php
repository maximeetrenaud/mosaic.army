<?php
// La marche : frames publiées, réservations, paiements validés, NFT, ménage.
declare(strict_types=1);

function live_frames(): array {
    return q("SELECT id, submission_id, slot, s, t, name, px FROM ma_frames WHERE status = 'live' ORDER BY slot, t, s")->fetchAll();
}
function live_count(): int { return (int) q("SELECT COUNT(*) FROM ma_frames WHERE status = 'live'")->fetchColumn(); }

/* ---------- réservations ---------- */
function active_resv(): array {
    q('DELETE FROM ma_resv WHERE until_ms <= ?', [now_ms()]);
    return q('SELECT client_id, at, until_ms, n, ip FROM ma_resv ORDER BY at, client_id')->fetchAll();
}
function ahead_of(?string $cid, ?array $act = null): int {
    $n = 0;
    foreach ($act ?? active_resv() as $r) { if ($r['client_id'] === $cid) break; $n += (int) $r['n']; }
    return $n;
}
function slot_for(?string $cid, ?array $act = null): int { return live_count() + ahead_of($cid, $act) + 1; }
function reservation(string $cid): ?array {
    $r = q('SELECT client_id, at, until_ms, n FROM ma_resv WHERE client_id = ? AND until_ms > ?', [$cid, now_ms()])->fetch();
    return $r ?: null;
}
function reserve(string $cid, int $n, string $ip, int $minUntil = 0): void {
    $now = now_ms(); $cur = reservation($cid);
    $until = max($now + MA_RESV_MS, $minUntil, $cur ? (int) $cur['until_ms'] : 0);
    $at = $cur ? (int) $cur['at'] : $now;
    $pdo = db(); $pdo->beginTransaction();
    q('DELETE FROM ma_resv WHERE client_id = ?', [$cid]);
    q('INSERT INTO ma_resv (client_id, at, until_ms, n, ip) VALUES (?, ?, ?, ?, ?)', [$cid, $at, $until, $n, $ip]);
    $pdo->commit();
}
function release(string $cid): void { q('DELETE FROM ma_resv WHERE client_id = ?', [$cid]); }

/* ---------- paiement validé : les pas entrent dans la marche ---------- */
function finalize(string $subId, string $via): int {
    $pdo = db(); $pdo->beginTransaction();
    try {
        $sub = q('SELECT * FROM ma_submissions WHERE id = ?', [$subId])->fetch();
        if (!$sub || $sub['status'] === 'paid' || $sub['status'] === 'paid_orphan') { $pdo->commit(); return 0; }
        $frames = $sub['frames'] ? json_decode($sub['frames'], true) : null;
        if (!is_array($frames)) {
            q("UPDATE ma_submissions SET status = 'paid_orphan', paid_at = ? WHERE id = ?", [now_ms(), $subId]);
            $pdo->commit();
            log_line("Paiement $subId reçu mais dessins introuvables (statut {$sub['status']}) : à rembourser depuis Stripe.");
            return 0;
        }
        $now = now_ms(); $nft = nft_on() && $sub['email'] ? 'pending' : 'none';
        foreach ($frames as $i => $px) {
            q('INSERT INTO ma_frames (id, submission_id, slot, s, t, name, px, status, nft_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [rid(6), $subId, (int) $sub['slot'], $i, $now, $sub['name'], $px, 'live', $nft]);
        }
        q("UPDATE ma_submissions SET status = 'paid', paid_at = ?, via = ?, frames = NULL WHERE id = ?", [$now, $via, $subId]);
        release($sub['client_id']);
        bump_version();
        $pdo->commit();
        log_line("Paiement $subId validé ($via) : " . count($frames) . ' pas ajoutés');
        return count($frames);
    } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
}

/* ---------- NFT : file d'attente avec relances ---------- */
const MA_BACKOFF = [60000, 300000, 900000, 3600000, 10800000, 43200000];

function nft_due(): int {
    if (!nft_on()) return 0;
    return (int) q("SELECT COUNT(*) FROM ma_frames WHERE nft_status IN ('pending','retry') AND nft_next <= ?", [now_ms()])->fetchColumn();
}
function run_nft(int $max = 12): int {
    if (!nft_on()) return 0;
    if (!preg_match('#^https://#', public_url()) && !cfg('crossmint.base_url')) { log_line('NFT en attente : public_url doit être l\'adresse https publique du site.'); return 0; }
    $now = now_ms();
    // verrou : un seul traitement à la fois
    if (q("UPDATE ma_meta SET v = ? WHERE k = 'nft_lock' AND v < ?", [$now + 120000, $now])->rowCount() !== 1) return 0;
    $done = 0;
    try {
        $jobs = q("SELECT * FROM ma_frames WHERE nft_status IN ('pending','retry') AND nft_next <= ? ORDER BY t, s LIMIT " . (int) $max, [$now])->fetchAll();
        if (!$jobs) return 0;
        $positions = []; foreach (live_frames() as $i => $f) $positions[$f['id']] = $i + 1;
        foreach ($jobs as $f) {
            if ($f['status'] !== 'live') { q("UPDATE ma_frames SET nft_status = 'cancelled' WHERE id = ?", [$f['id']]); continue; }
            $email = q('SELECT email FROM ma_submissions WHERE id = ?', [$f['submission_id']])->fetchColumn();
            if (!$email) { q("UPDATE ma_frames SET nft_status = 'none', nft_error = 'e-mail introuvable' WHERE id = ?", [$f['id']]); continue; }
            $pos = $positions[$f['id']] ?? 0; $name = $f['name'] !== '' ? $f['name'] : 'anonyme';
            $meta = [
                'name' => "Mosaic Army — Pas n°$pos",
                'image' => public_url() . '/frames/' . $f['id'] . '.png',
                'description' => "Un pas de Mosaic Army, l'œuvre interactive qui ne sera jamais finie. Dessiné par $name. Chaque pas appartient à la personne qui l'a dessiné : pour posséder l'œuvre entière, il faudrait réunir tous ses pas.",
                'attributes' => [
                    ['display_type' => 'number', 'trait_type' => 'Pas', 'value' => $pos],
                    ['trait_type' => 'Artiste', 'value' => $name],
                    ['trait_type' => 'Pose', 'value' => (($pos - 1) % 8 + 1) . '/8'],
                    ['trait_type' => 'Date', 'value' => gmdate('Y-m-d', intdiv((int) $f['t'], 1000))],
                ],
            ];
            try {
                $r = crossmint_mint($email, $meta);
                q("UPDATE ma_frames SET nft_status = 'minted', nft_error = NULL, nft_id = ? WHERE id = ?", [(string) ($r['id'] ?? $r['actionId'] ?? ''), $f['id']]);
                log_line("NFT créé pour le pas {$f['id']} (n°$pos)"); $done++;
            } catch (Throwable $e) {
                $att = (int) $f['nft_attempts'] + 1; $msg = substr($e->getMessage(), 0, 380);
                if ($att >= count(MA_BACKOFF)) q("UPDATE ma_frames SET nft_status = 'failed', nft_attempts = ?, nft_error = ? WHERE id = ?", [$att, $msg, $f['id']]);
                else q("UPDATE ma_frames SET nft_status = 'retry', nft_attempts = ?, nft_next = ?, nft_error = ? WHERE id = ?", [$att, now_ms() + MA_BACKOFF[$att - 1], $msg, $f['id']]);
                log_line("Échec NFT pour le pas {$f['id']} : " . $e->getMessage());
            }
            // tous les NFT d'un envoi terminés : on efface l'e-mail
            $left = (int) q("SELECT COUNT(*) FROM ma_frames WHERE submission_id = ? AND nft_status IN ('pending','retry','failed')", [$f['submission_id']])->fetchColumn();
            if (!$left) q('UPDATE ma_submissions SET email = NULL WHERE id = ?', [$f['submission_id']]);
        }
    } finally {
        q("UPDATE ma_meta SET v = 0 WHERE k = 'nft_lock'");
    }
    return $done;
}

/* ---------- ménage ---------- */
function cleanup(): void {
    $now = now_ms();
    q("UPDATE ma_submissions SET status = 'expired', frames = NULL, email = NULL WHERE status = 'awaiting_payment' AND created_at < ?", [$now - 2 * 3600 * 1000]);
    q('DELETE FROM ma_resv WHERE until_ms <= ?', [$now]);
    q('DELETE FROM ma_limits WHERE reset_ms < ?', [$now]);
}
