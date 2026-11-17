<?php
// La marche : cases fixes, réservations par fenêtre de 8, file d'attente, paiements validés, NFT, signalements, ménage.
declare(strict_types=1);

const MA_RESV_MS = 5 * 60 * 1000;   // une case reste réservée 5 min après la dernière activité
const MA_QUEUE_MS = 60 * 1000;      // une place dans la file tient 1 min sans nouvelles du navigateur

/** Pose d'une case : 1 à 8, fixe pour toujours. */
function pose_of(int $slot): int { return ($slot - 1) % 8 + 1; }

function live_slots(): array {
    $out = [];
    foreach (q("SELECT slot FROM ma_frames WHERE status = 'live'")->fetchAll(PDO::FETCH_COLUMN) as $s) $out[(int) $s] = true;
    return $out;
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
function find_start(int $n, array $live, array $occ): ?int {
    $cands = [];
    for ($s = 1; count($cands) < window_size(); $s++) if (!isset($live[$s])) $cands[] = $s;
    foreach ($cands as $c) {
        $ok = true;
        for ($k = 0; $k < $n; $k++) { $s = $c + $k; if (isset($live[$s]) || isset($occ[$s])) { $ok = false; break; } }
        if ($ok) return $c;
    }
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
function reserve_or_queue(string $cid, int $n, string $ip, int $minUntil = 0): array {
    $pdo = db(); $pdo->beginTransaction();
    try {
        q("UPDATE ma_meta SET v = v + 1 WHERE k = 'slot_lock'");          // verrou
        $now = now_ms();
        q('DELETE FROM ma_resv WHERE until_ms <= ? AND queued = 1', [$now]);
        $rows = active_rows(); $mine = null;
        foreach ($rows as $r) if ($r['client_id'] === $cid) $mine = $r;
        $live = live_slots(); $occ = occupied_by_others($cid, $rows);
        $extra = [];
        if ($mine && !(int) $mine['queued']) {
            $start = (int) $mine['start_slot']; $have = (int) $mine['n']; $newN = $n;
            if ($n > $have) for ($s = $start + $have; $s < $start + $n; $s++) if (isset($live[$s]) || isset($occ[$s])) { $newN = $have; $extra['extendFailed'] = true; break; }
            upsert_resv($cid, ['start' => $start, 'n' => $newN, 'at' => (int) $mine['at'], 'until' => max((int) $mine['until_ms'], $now + MA_RESV_MS, $minUntil), 'queued' => false, 'qat' => 0, 'ip' => $ip]);
        } else {
            $myQat = ($mine && (int) $mine['queued']) ? (int) $mine['qat'] : $now;
            $ahead = 0;
            foreach ($rows as $r) if ((int) $r['queued'] && $r['client_id'] !== $cid && ((int) $r['qat'] < $myQat || ((int) $r['qat'] === $myQat && $r['client_id'] < $cid))) $ahead++;
            $start = $ahead ? null : find_start($n, $live, $occ);
            if ($start !== null) upsert_resv($cid, ['start' => $start, 'n' => $n, 'at' => $now, 'until' => max($now + MA_RESV_MS, $minUntil), 'queued' => false, 'qat' => 0, 'ip' => $ip]);
            else upsert_resv($cid, ['start' => 0, 'n' => $n, 'at' => $now, 'until' => $now + MA_QUEUE_MS, 'queued' => true, 'qat' => $myQat, 'ip' => $ip]);
        }
        $pdo->commit();
    } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
    return me_of($cid) + $extra;
}
function release(string $cid): void { q('DELETE FROM ma_resv WHERE client_id = ?', [$cid]); }

/* ---------- paiement validé : les pas prennent leurs cases ---------- */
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
        $n = count($frames); $start = (int) $sub['slot']; $live = live_slots();
        $clash = false; for ($k = 0; $k < $n; $k++) if (isset($live[$start + $k])) $clash = true;
        if ($clash) {   // la case a été reprise entre-temps (réservation expirée pendant le paiement) : on place les pas au bout de la marche
            $rows = active_rows(); $occ = occupied_by_others($sub['client_id'], $rows);
            $s = $live ? max(array_keys($live)) + 1 : 1;
            while (true) { $ok = true; for ($k = 0; $k < $n; $k++) if (isset($live[$s + $k]) || isset($occ[$s + $k])) { $ok = false; break; } if ($ok) break; $s++; }
            log_line("Paiement $subId : cases $start+ déjà prises, pas placés à partir de la case $s.");
            $start = $s;
            q('UPDATE ma_submissions SET slot = ? WHERE id = ?', [$start, $subId]);
        }
        $now = now_ms(); $nft = nft_on() && $sub['email'] ? 'pending' : 'none';
        foreach ($frames as $k => $px) {
            q('INSERT INTO ma_frames (id, seq, submission_id, slot, t, name, px, status, nft_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [rid(6), next_seq(), $subId, $start + $k, $now, $sub['name'], $px, 'live', $nft]);
        }
        q("UPDATE ma_submissions SET status = 'paid', paid_at = ?, via = ?, frames = NULL WHERE id = ?", [$now, $via, $subId]);
        release($sub['client_id']);
        $pdo->commit();
        cache_clear();
        log_line("Paiement $subId validé ($via) : $n pas, cases $start à " . ($start + $n - 1));
        return $n;
    } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
}

/* ---------- signalements ---------- */
function report_frame(string $fid, string $reporter): array {
    try { q('INSERT INTO ma_reports (frame_id, reporter, t) VALUES (?, ?, ?)', [$fid, $reporter, now_ms()]); } catch (PDOException $e) { /* déjà signalé */ }
    $n = (int) q('SELECT COUNT(*) FROM ma_reports WHERE frame_id = ?', [$fid])->fetchColumn();
    $hidden = false;
    if ($n >= report_hide() && q("UPDATE ma_frames SET status = 'hidden' WHERE id = ? AND status = 'live'", [$fid])->rowCount()) {
        bump_epoch(); $hidden = true; log_line("Pas $fid masqué après $n signalements");
    }
    return ['count' => $n, 'hidden' => $hidden || q('SELECT status FROM ma_frames WHERE id = ?', [$fid])->fetchColumn() === 'hidden'];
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
    if (q("UPDATE ma_meta SET v = ? WHERE k = 'nft_lock' AND v < ?", [$now + 120000, $now])->rowCount() !== 1) return 0;
    $done = 0;
    try {
        $jobs = q("SELECT * FROM ma_frames WHERE nft_status IN ('pending','retry') AND nft_next <= ? ORDER BY seq LIMIT " . (int) $max, [$now])->fetchAll();
        foreach ($jobs as $f) {
            if ($f['status'] === 'removed') { q("UPDATE ma_frames SET nft_status = 'cancelled' WHERE id = ?", [$f['id']]); continue; }
            if ($f['status'] === 'hidden') continue;   // en attente de la modération
            $email = q('SELECT email FROM ma_submissions WHERE id = ?', [$f['submission_id']])->fetchColumn();
            if (!$email) { q("UPDATE ma_frames SET nft_status = 'none', nft_error = 'e-mail introuvable' WHERE id = ?", [$f['id']]); continue; }
            $slot = (int) $f['slot']; $name = $f['name'] !== '' ? $f['name'] : 'anonyme';
            $meta = [
                'name' => "Mosaic Army — Pas n°$slot",
                'image' => public_url() . '/frames/' . $f['id'] . '.png',
                'external_url' => public_url() . '/pas/' . $slot,
                'description' => "Un pas de Mosaic Army, l'œuvre interactive qui ne sera jamais finie. Dessiné par $name. Chaque pas appartient à la personne qui l'a dessiné : pour posséder l'œuvre entière, il faudrait réunir tous ses pas.",
                'attributes' => [
                    ['display_type' => 'number', 'trait_type' => 'Pas', 'value' => $slot],
                    ['trait_type' => 'Artiste', 'value' => $name],
                    ['trait_type' => 'Pose', 'value' => pose_of($slot) . '/8'],
                    ['trait_type' => 'Date', 'value' => gmdate('Y-m-d', intdiv((int) $f['t'], 1000))],
                ],
            ];
            try {
                $r = crossmint_mint($email, $meta);
                q("UPDATE ma_frames SET nft_status = 'minted', nft_error = NULL, nft_id = ? WHERE id = ?", [(string) ($r['id'] ?? $r['actionId'] ?? ''), $f['id']]);
                log_line("NFT créé pour le pas n°$slot ({$f['id']})"); $done++;
            } catch (Throwable $e) {
                $att = (int) $f['nft_attempts'] + 1; $msg = substr($e->getMessage(), 0, 380);
                if ($att >= count(MA_BACKOFF)) q("UPDATE ma_frames SET nft_status = 'failed', nft_attempts = ?, nft_error = ? WHERE id = ?", [$att, $msg, $f['id']]);
                else q("UPDATE ma_frames SET nft_status = 'retry', nft_attempts = ?, nft_next = ?, nft_error = ? WHERE id = ?", [$att, now_ms() + MA_BACKOFF[$att - 1], $msg, $f['id']]);
                log_line("Échec NFT pour le pas n°$slot : " . $e->getMessage());
            }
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
    q('DELETE FROM ma_resv WHERE until_ms <= ?', [$now - 60000]);
    q('DELETE FROM ma_limits WHERE reset_ms < ?', [$now]);
}
