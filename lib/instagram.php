<?php
/* ---------- Instagram : publications préparées par le site, validées par l'éditeur dans l'admin ----------
   Trois sortes de publications :
   - « pas »    : chaque nouveau pas, une image ;
   - « cycle »  : chaque boucle de 8 pas complète, un carrousel des 8 dessins avec leurs auteurs ;
   - « palier » : pas n°100, 250, 500, 1000… une image, ou un reel si l'éditeur y joint la vidéo de la marche.
   Rien ne part sans validation dans l'admin. API Instagram (connexion Instagram) : graph.instagram.com. */

const MA_IG_PALIERS = [100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];

function ig_on(): bool { return (string) cfg('instagram.user_id', '') !== '' && ig_token() !== ''; }
function ig_base(): string {
    $b = rtrim((string) cfg('instagram.base_url', 'https://graph.instagram.com'), '/');
    $v = trim((string) cfg('instagram.api_version', ''), '/');
    return $v !== '' ? "$b/$v" : $b;
}
function ig_dir(): string { $d = data_dir() . '/ig'; if (!is_dir($d)) @mkdir($d, 0750, true); return $d; }

/* Jeton : valable 60 jours, renouvelé automatiquement tous les 20 jours (gardé dans data/, jamais servi). */
function ig_token(): string {
    static $t = null; if ($t !== null) return $t;
    $f = data_dir() . '/ig_token.json'; $j = is_file($f) ? json_decode((string) file_get_contents($f), true) : null;
    $cfgTok = (string) cfg('instagram.token', '');
    // un nouveau jeton collé dans config.php remplace l'ancien
    if (!is_array($j) || ($j['from'] ?? '') !== substr(hash('sha256', $cfgTok), 0, 16)) $j = ['token' => $cfgTok, 'refreshed' => time(), 'from' => substr(hash('sha256', $cfgTok), 0, 16)];
    return $t = (string) $j['token'];
}
function ig_refresh_token(): void {
    if (!ig_on()) return;
    $f = data_dir() . '/ig_token.json'; $j = is_file($f) ? json_decode((string) file_get_contents($f), true) : null;
    $cfgTok = (string) cfg('instagram.token', ''); $from = substr(hash('sha256', $cfgTok), 0, 16);
    if (!is_array($j) || ($j['from'] ?? '') !== $from) $j = ['token' => $cfgTok, 'refreshed' => 0, 'from' => $from];
    if (time() - (int) $j['refreshed'] < 20 * 86400) return;
    try {
        [$code, $body] = http_call('GET', rtrim((string) cfg('instagram.base_url', 'https://graph.instagram.com'), '/') . '/refresh_access_token?grant_type=ig_refresh_token&access_token=' . rawurlencode($j['token']), null, []);
        if ($code === 200 && !empty($body['access_token'])) {
            $j['token'] = (string) $body['access_token']; $j['refreshed'] = time();
            file_put_contents($f, json_encode($j), LOCK_EX); @chmod($f, 0600);
            log_line('Instagram : jeton renouvelé');
        } else log_line('Instagram : renouvellement du jeton refusé (' . $code . ')');
    } catch (Throwable $e) { log_line('Instagram : renouvellement du jeton impossible : ' . $e->getMessage()); }
}

function ig_api(string $method, string $path, array $params = []): array {
    $params['access_token'] = ig_token();
    $url = ig_base() . '/' . ltrim($path, '/');
    if ($method === 'GET') [$code, $body] = http_call('GET', $url . '?' . http_build_query($params), null, []);
    else [$code, $body] = http_call('POST', $url, http_build_query($params), ['Content-Type: application/x-www-form-urlencoded']);
    if ($code < 200 || $code >= 300 || !is_array($body)) {
        $msg = is_array($body) ? ($body['error']['error_user_msg'] ?? $body['error']['message'] ?? '') : '';
        throw new RuntimeException("Instagram $code" . ($msg !== '' ? " : $msg" : ''));
    }
    return $body;
}

/* ---------- images au format d'Instagram (JPEG 4:5, 1080 × 1350) ---------- */
function ig_jpeg(array $px): string {
    if (!function_exists('imagecreatetruecolor')) throw new RuntimeException("la bibliothèque d'images GD n'est pas disponible sur l'hébergement");
    $W = 1080; $H = 1350; $s = intdiv($H - 6, MA_H); $w = MA_W * $s; $h = MA_H * $s;   // 14 : 756 × 1344
    $im = imagecreatetruecolor($W, $H);
    $pal = palette(); imagefill($im, 0, 0, imagecolorallocate($im, $pal[0][0], $pal[0][1], $pal[0][2]));   // même fond que le dessin $cols = []; foreach ($pal as $i => $c) $cols[$i] = imagecolorallocate($im, $c[0], $c[1], $c[2]);
    $x0 = intdiv($W - $w, 2); $y0 = intdiv($H - $h, 2);
    for ($y = 0; $y < MA_H; $y++) for ($x = 0; $x < MA_W; $x++)
        imagefilledrectangle($im, $x0 + $x * $s, $y0 + $y * $s, $x0 + ($x + 1) * $s - 1, $y0 + ($y + 1) * $s - 1, $cols[$px[$y * MA_W + $x]] ?? $cols[0]);
    ob_start(); imagejpeg($im, null, 92); imagedestroy($im);
    return (string) ob_get_clean();
}
function ig_img_url(string $fid, string $px): string { return public_url() . "/api/igimg/$fid.jpg?v=" . substr(md5($px), 0, 8); }

/* ---------- textes ---------- */
function ig_flag(?string $c): string {
    $c = strtoupper((string) $c); if (!preg_match('/^[A-Z]{2}$/', $c)) return '';
    return mb_chr(0x1F1E6 + ord($c[0]) - 65) . mb_chr(0x1F1E6 + ord($c[1]) - 65);
}
function ig_who(array $f): string { $n = trim((string) $f['name']); return ($n !== '' ? $n : 'un·e anonyme') . (ig_flag($f['country']) !== '' ? ' ' . ig_flag($f['country']) : ''); }
const MA_IG_TAGS = "#mosaicarmy #pixelart #cadavreexquis #exquisitecorpse #walkcycle #collaborativeart #pixelartist";
function ig_caption_pas(array $f): string {
    return "Pas n°{$f['slot']} de la marche infinie, dessiné par " . ig_who($f) . ".\n\n"
        . "Chaque pas est dessiné par un inconnu différent, en suivant la pose du robot. Dessine le tien : lien en bio → mosaic.army\n\n" . MA_IG_TAGS;
}
function ig_caption_cycle(int $k, array $frs): string {
    $a = $k * 8 + 1; $z = $a + 7; $lines = [];
    foreach ($frs as $i => $f) $lines[] = ($i + 1) . '. ' . ig_who($f);
    return "Une boucle de marche complète : les pas n°$a à $z, par 8 mains différentes.\n\n" . implode("\n", $lines)
        . "\n\nmosaic.army, l'œuvre qui ne sera jamais finie. Ajoute ton pas : lien en bio.\n\n" . MA_IG_TAGS;
}
function ig_caption_palier(int $n, array $f): string {
    return "$n pas ! La marche infinie de mosaic.army vient de franchir le pas n°$n, dessiné par " . ig_who($f) . ".\n\n"
        . "Merci aux $n mains qui la font avancer. Ajoute la tienne : lien en bio → mosaic.army\n\n" . MA_IG_TAGS;
}

/* ---------- les publications à préparer ---------- */
function ig_live_frames(int $a, int $z): array {
    $rows = q("SELECT id, slot, name, country, px FROM ma_frames WHERE status = 'live' AND slot BETWEEN ? AND ? ORDER BY slot", [$a, $z])->fetchAll();
    $out = []; foreach ($rows as $r) $out[(int) $r['slot']] = $r; return $out;
}
function ig_draft(string $kind, string $ref, string $caption, array $media): void {
    try { q('INSERT INTO ma_ig (id, kind, ref, status, caption, media, created) VALUES (?, ?, ?, ?, ?, ?, ?)', [rid(8), $kind, $ref, 'draft', $caption, json_encode($media), now_ms()]); }
    catch (PDOException $e) { /* déjà préparée */ }
}
function ig_scan(): void {
    if (!ig_on()) return;
    $max = (int) q("SELECT COALESCE(MAX(slot), 0) FROM ma_frames WHERE status = 'live'")->fetchColumn();
    $known = array_flip(q("SELECT ref FROM ma_ig")->fetchAll(PDO::FETCH_COLUMN));
    foreach (q("SELECT id, slot, name, country FROM ma_frames WHERE status = 'live' ORDER BY slot")->fetchAll() as $f) {
        if (!isset($known["pas:{$f['id']}"])) ig_draft('pas', "pas:{$f['id']}", ig_caption_pas($f), [$f['id']]);
    }
    for ($k = 0; ($k + 1) * 8 <= $max; $k++) {
        if (isset($known["cycle:$k"])) continue;
        $fr = ig_live_frames($k * 8 + 1, $k * 8 + 8);
        if (count($fr) === 8) ig_draft('cycle', "cycle:$k", ig_caption_cycle($k, array_values($fr)), array_column(array_values($fr), 'id'));
    }
    foreach (MA_IG_PALIERS as $n) {
        if ($n > $max || isset($known["palier:$n"])) continue;
        $f = ig_live_frames($n, $n)[$n] ?? null;
        if ($f) ig_draft('palier', "palier:$n", ig_caption_palier($n, $f), [$f['id']]);
    }
}

/* ---------- publication (en plusieurs étapes, reprise à chaque passage) ---------- */
function ig_media_frames(array $it): array {
    $ids = json_decode((string) $it['media'], true) ?: [];
    $out = [];
    foreach ($ids as $fid) {
        $f = q("SELECT id, slot, px, status FROM ma_frames WHERE id = ?", [$fid])->fetch();
        if (!$f || $f['status'] !== 'live') throw new RuntimeException("un des dessins n'est plus dans la marche (retiré ou masqué) : publication annulée");
        $out[] = $f;
    }
    return $out;
}
function ig_fail(array $it, string $msg): void {
    q("UPDATE ma_ig SET status = 'failed', error = ? WHERE id = ?", [$msg, $it['id']]);
    log_line("Instagram : échec de la publication {$it['ref']} : $msg");
}
function run_ig(int $max): int {
    if (!ig_on()) return 0;
    $done = 0; $now = now_ms(); $uid = (string) cfg('instagram.user_id');
    foreach (q("SELECT * FROM ma_ig WHERE status IN ('approved','processing') AND next <= ? ORDER BY created LIMIT " . (int) $max, [$now])->fetchAll() as $it) {
        try {
            if ($it['status'] === 'approved') {
                $frs = ig_media_frames($it);
                $video = (string) $it['video'];
                if ($it['kind'] === 'palier' && $video !== '') {
                    $c = ig_api('POST', "$uid/media", ['media_type' => 'REELS', 'video_url' => public_url() . "/api/igvid/$video", 'caption' => (string) $it['caption'], 'share_to_feed' => 'true']);
                    $step = ['container' => $c['id']];
                } elseif (count($frs) > 1) {
                    $children = [];
                    foreach ($frs as $f) $children[] = ig_api('POST', "$uid/media", ['image_url' => ig_img_url($f['id'], $f['px']), 'is_carousel_item' => 'true'])['id'];
                    $c = ig_api('POST', "$uid/media", ['media_type' => 'CAROUSEL', 'children' => implode(',', $children), 'caption' => (string) $it['caption']]);
                    $step = ['container' => $c['id'], 'children' => $children];
                } else {
                    $c = ig_api('POST', "$uid/media", ['image_url' => ig_img_url($frs[0]['id'], $frs[0]['px']), 'caption' => (string) $it['caption']]);
                    $step = ['container' => $c['id']];
                }
                q("UPDATE ma_ig SET status = 'processing', step = ?, next = ?, attempts = 0, error = NULL WHERE id = ?", [json_encode($step), $now + 5000, $it['id']]);
                continue;
            }
            // processing : on attend qu'Instagram ait préparé le média, puis on publie
            $step = json_decode((string) $it['step'], true) ?: [];
            $st = ig_api('GET', (string) $step['container'], ['fields' => 'status_code,status']);
            $code = (string) ($st['status_code'] ?? '');
            if ($code === 'ERROR' || $code === 'EXPIRED') { ig_fail($it, "Instagram n'a pas pu préparer le média" . (!empty($st['status']) ? ' (' . $st['status'] . ')' : '')); continue; }
            if ($code !== 'FINISHED') {
                $att = (int) $it['attempts'] + 1;
                if ($att > 40) { ig_fail($it, 'Instagram met trop de temps à préparer le média'); continue; }
                q('UPDATE ma_ig SET attempts = ?, next = ? WHERE id = ?', [$att, $now + 30000, $it['id']]); continue;
            }
            $pub = ig_api('POST', "$uid/media_publish", ['creation_id' => (string) $step['container']]);
            $link = '';
            try { $link = (string) (ig_api('GET', (string) $pub['id'], ['fields' => 'permalink'])['permalink'] ?? ''); } catch (Throwable $e) {}
            q("UPDATE ma_ig SET status = 'published', ig_id = ?, permalink = ?, published = ?, error = NULL WHERE id = ?", [(string) $pub['id'], $link ?: null, $now, $it['id']]);
            log_line("Instagram : publication {$it['ref']} en ligne" . ($link ? " ($link)" : ''));
            $done++;
        } catch (Throwable $e) {
            $att = (int) $it['attempts'] + 1;
            if ($att >= 4 || $it['status'] === 'processing' && str_contains($e->getMessage(), 'Instagram 4')) ig_fail($it, $e->getMessage());
            else q('UPDATE ma_ig SET attempts = ?, next = ?, error = ? WHERE id = ?', [$att, $now + 120000 * $att, $e->getMessage(), $it['id']]);
        }
    }
    return $done;
}
function ig_due(): int {
    if (!ig_on()) return 0;
    return (int) q("SELECT COUNT(*) FROM ma_ig WHERE status IN ('approved','processing') AND next <= ?", [now_ms()])->fetchColumn();
}
