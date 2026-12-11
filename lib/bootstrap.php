<?php
// mosaic.army — socle commun : configuration, base de données, outils.
declare(strict_types=1);

const MA_W = 54, MA_H = 96, MA_N = 5184, MA_SCALE = 20, MA_FMT = '9x16-e64';

function cfg(string $key, $default = null) {
    static $c = null;
    if ($c === null) {
        $file = dirname(__DIR__) . '/config.php';
        $c = is_file($file) ? (require $file) : [];
        if (!is_array($c)) $c = [];
    }
    $v = $c;
    foreach (explode('.', $key) as $k) { if (!is_array($v) || !array_key_exists($k, $v)) return $default; $v = $v[$k]; }
    return $v ?? $default;
}

function now_ms(): int { return (int) round(microtime(true) * 1000); }
function rid(int $bytes): string { return bin2hex(random_bytes($bytes)); }
function short_hash(string $s): string { return substr(hash('sha256', $s), 0, 24); }
function is_client_id($s): bool { return is_string($s) && preg_match('/^[a-zA-Z0-9]{16,40}$/', $s) === 1; }
function clean_name($s): string { $s = preg_replace('/[\x00-\x1F\x7F<>]/u', '', (string) $s) ?? ''; return mb_substr(trim($s), 0, 24); }
function is_email($s): bool { return is_string($s) && strlen($s) <= 200 && filter_var($s, FILTER_VALIDATE_EMAIL) !== false; }
function log_line(string $msg): void {
    $dir = data_dir(); @file_put_contents($dir . '/mosaic.log', gmdate('c') . ' ' . $msg . "\n", FILE_APPEND | LOCK_EX);
}
function data_dir(): string {
    $d = cfg('data_dir') ?: dirname(__DIR__) . '/data';
    if (!is_dir($d)) @mkdir($d, 0750, true);
    return $d;
}
// Adresses de Cloudflare (cloudflare.com/ips) : quand le site passe par Cloudflare, l'adresse du visiteur est dans l'en-tête CF-Connecting-IP.
// On ne croit cet en-tête que si la requête vient vraiment de Cloudflare (sinon n'importe qui pourrait se faire passer pour un autre).
const MA_CF_RANGES = ['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20',
    '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
    '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32'];
function ip_in_cidr(string $ip, string $cidr): bool {
    [$net, $bits] = explode('/', $cidr); $a = @inet_pton($ip); $b = @inet_pton($net);
    if ($a === false || $b === false || strlen($a) !== strlen($b)) return false;
    $bits = (int) $bits; $full = intdiv($bits, 8); $rem = $bits % 8;
    if (strncmp($a, $b, $full) !== 0) return false;
    if ($rem === 0) return true;
    $mask = (0xFF << (8 - $rem)) & 0xFF;
    return (ord($a[$full]) & $mask) === (ord($b[$full]) & $mask);
}
function from_cloudflare(): bool {
    $r = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    foreach (MA_CF_RANGES as $c) if (ip_in_cidr($r, $c)) return true;
    return false;
}
function client_ip(): string {
    if (!empty($_SERVER['HTTP_CF_CONNECTING_IP']) && from_cloudflare() && @inet_pton(trim($_SERVER['HTTP_CF_CONNECTING_IP'])) !== false) return trim($_SERVER['HTTP_CF_CONNECTING_IP']);
    if (cfg('trust_proxy') && !empty($_SERVER['HTTP_X_FORWARDED_FOR'])) return trim(explode(',', $_SERVER['HTTP_X_FORWARDED_FOR'])[0]);
    return $_SERVER['REMOTE_ADDR'] ?? '?';
}
function price_cents(): int { return max(50, (int) cfg('price_cents', 200)); }            // le premier pas d'une série
function price_next_cents(): int { return max(0, (int) cfg('price_next_cents', 100)); }     // chaque pas suivant de la même série
function series_cents(int $n): int { return $n < 1 ? 0 : price_cents() + ($n - 1) * price_next_cents(); }
function max_series(): int { return min(24, max(1, (int) cfg('max_series', 12))); }
function payment_mode(): string {
    if (cfg('payment_mode') === 'mock') return 'mock';
    return (cfg('stripe.secret_key') && cfg('stripe.webhook_secret')) ? 'stripe' : 'off';
}
// phase de test : clé Stripe de test (ou paiement simulé) et Crossmint hors production
// informations publiques de l'éditrice pour les pages légales (rubrique « legal » de config.php)
/** Blockchain des NFT : Solana par défaut (environ 0,02 $ par NFT chez Crossmint, contre 0,10 $ sur Polygon). */
function nft_chain(): string { return (string) (cfg('crossmint.chain') ?: 'solana'); }
function nft_collection(): string {
    $c = (string) (cfg('crossmint.collection_id') ?: '');
    $sol = str_starts_with(nft_chain(), 'solana');
    if ($c === '' || ($sol && $c === 'default-polygon') || (!$sol && $c === 'default-solana')) return $sol ? 'default-solana' : 'default-polygon';
    return $c;
}
function stripe_pk(): string { $k = trim((string) cfg('stripe.publishable_key', '')); return preg_match('/^pk_(test|live)_[A-Za-z0-9]+$/', $k) ? $k : ''; }
/** Portefeuille où sont gardés les NFT des auteurs qui n'ont pas donné d'adresse Solana (réclamables pendant 1 an). */
/** Portefeuille où le site garde les NFT non réclamés : le sien quand il crée lui-même les NFT, sinon celui de l'éditeur. */
function site_custody(): string { if (nft_site()) { $w = sol_wallet(); if ($w) return $w['pub']; } return custody_wallet(); }
function custody_wallet(): string { return (string) cfg('custody_wallet', '3Kn7fjXq8eh7fHcsq2PQ5sD7mA7cKsijYTKb4vgVo6My'); }
const MA_CUSTODY_SINCE = 0;   // tous les achats sans adresse Solana sont gardés (les 4 premiers ont été recréés dans la nouvelle collection)
function legal_info(): array {
    $out = [];
    foreach (['name', 'status', 'address', 'siret', 'email', 'mediator'] as $k) { $v = trim((string) cfg("legal.$k", '')); if ($v !== '') $out[$k] = mb_substr($v, 0, 300); }
    $out['vatExempt'] = (bool) cfg('legal.vat_exempt', true);
    $vn = trim((string) cfg('legal.vat_number', '')); if ($vn !== '') $out['vatNumber'] = mb_substr($vn, 0, 40);
    $out['chain'] = str_starts_with(nft_chain(), 'solana') ? 'Solana' : (str_starts_with(nft_chain(), 'base') ? 'Base' : 'Polygon');
    $out['royalty'] = rtrim(rtrim(number_format(max(0, (int) cfg('royalty_bps', 1000)) / 100, 2, ',', ''), '0'), ',');
    return $out;
}
function reset_allowed(): bool {
    $sk = (string) cfg('stripe.secret_key', '');
    return !str_starts_with($sk, 'sk_live_') && !str_starts_with($sk, 'rk_live_') && cfg('crossmint.env', 'staging') !== 'production';
}
function nft_on(): bool { return (bool) cfg('crossmint.api_key') || nft_site(); }
/** Les nouveaux NFT sont-ils créés par le site lui-même (Solana, réseau réel, collection et registre prêts) ? */
function nft_site(): bool { return function_exists('sol_ready') && meta_get('nft_provider') === 1 && meta_get('sol_mainnet') === 1 && sol_ready(); }
function public_url(): string { return rtrim((string) cfg('public_url', ''), '/'); }

/* ---------- palette (lue dans shared.js : une seule source pour le navigateur et le serveur) ---------- */
function palette(): array {
    static $pal = null;
    if ($pal === null) {
        $js = file_get_contents(dirname(__DIR__) . '/shared.js');
        preg_match('/const PAL = \[(.*?)\];/s', $js, $m);
        preg_match_all('/#([0-9a-fA-F]{6})/', $m[1] ?? '', $all);
        $pal = array_map(fn($h) => [hexdec(substr($h, 0, 2)), hexdec(substr($h, 2, 2)), hexdec(substr($h, 4, 2))], $all[1]);
        if (count($pal) < 2) throw new RuntimeException('Palette introuvable dans shared.js');
    }
    return $pal;
}

/* ---------- format d'une frame : "couleur.longueur,couleur.longueur…" ---------- */
function rle_decode($s): ?array {
    if (!is_string($s) || strlen($s) > 80000 || $s === '') return null;
    $n = count(palette()); $px = []; $i = 0;
    foreach (explode(',', $s) as $run) {
        $p = explode('.', $run);
        if (count($p) !== 2 || !ctype_digit($p[0]) || !ctype_digit($p[1])) return null;
        $c = (int) $p[0]; $len = (int) $p[1];
        if ($c >= $n || $len < 1 || $i + $len > MA_N) return null;
        for ($k = 0; $k < $len; $k++) $px[] = $c;
        $i += $len;
    }
    return $i === MA_N ? $px : null;
}
function rle_encode(array $px): string {
    $o = []; $c = $px[0]; $n = 1;
    for ($i = 1; $i < count($px); $i++) { if ($px[$i] === $c) $n++; else { $o[] = "$c.$n"; $c = $px[$i]; $n = 1; } }
    $o[] = "$c.$n"; return implode(',', $o);
}
function is_blank(array $px): bool { foreach ($px as $v) if ($v !== 0) return false; return true; }

/* ---------- base de données (MySQL chez OVH, SQLite pour essayer en local) ---------- */
function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $driver = cfg('db.driver', 'sqlite');
    if ($driver === 'mysql') {
        $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', cfg('db.host', 'localhost'), (int) cfg('db.port', 3306), cfg('db.name'));
        $pdo = new PDO($dsn, (string) cfg('db.user'), (string) cfg('db.password'));
    } else {
        $pdo = new PDO('sqlite:' . (cfg('db.path') ?: data_dir() . '/mosaic.sqlite'));
        $pdo->exec('PRAGMA journal_mode=WAL'); $pdo->exec('PRAGMA busy_timeout=5000');
    }
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    migrate($pdo, $driver);
    return $pdo;
}
function migrate(PDO $pdo, string $driver): void {
    $schema = null;
    try { $schema = (int) $pdo->query("SELECT v FROM ma_meta WHERE k = 'schema'")->fetchColumn(); } catch (Throwable $e) { /* première installation */ }
    if ($schema === 16) return;
    if ($schema === 3) {   // passage à la lecture en flux
        $pdo->exec('ALTER TABLE ma_frames ADD COLUMN avg INT NOT NULL DEFAULT -1');
        $pdo->exec('CREATE TABLE IF NOT EXISTS ma_chunks (k INT PRIMARY KEY, rev BIGINT NOT NULL)' . ($driver === 'mysql' ? ' ENGINE=InnoDB' : ''));
        foreach (['rev' => 1, 'contig' => 0] as $k => $v) $pdo->prepare('INSERT INTO ma_meta (k, v) VALUES (?, ?)')->execute([$k, $v]);
        $pdo->exec("UPDATE ma_meta SET v = 4 WHERE k = 'schema'");
        $schema = 4;
    }
    if ($schema === 4) {   // pays d'origine de chaque pas
        $pdo->exec("ALTER TABLE ma_frames ADD COLUMN country VARCHAR(2) NOT NULL DEFAULT ''");
        $pdo->exec("ALTER TABLE ma_submissions ADD COLUMN country VARCHAR(2) NOT NULL DEFAULT ''");
        try { $pdo->exec('CREATE INDEX ma_frames_status_country ON ma_frames (status, country)'); } catch (Throwable $e) {}
        $pdo->exec("UPDATE ma_meta SET v = 5 WHERE k = 'schema'");
        $schema = 5;
    }
    if ($schema === 5) {   // accord pour recevoir les nouvelles de mosaic.army
        $pdo->exec("ALTER TABLE ma_submissions ADD COLUMN newsletter INT NOT NULL DEFAULT 0");
        $pdo->exec("UPDATE ma_meta SET v = 6 WHERE k = 'schema'");
        $schema = 6;
    }
    if ($schema === 6) {   // portefeuille Solana de l'auteur (facultatif) : le NFT y est envoyé directement
        $pdo->exec("ALTER TABLE ma_submissions ADD COLUMN wallet VARCHAR(64) NULL");
        $pdo->exec("UPDATE ma_meta SET v = 7 WHERE k = 'schema'");
        $schema = 7;
    }
    if ($schema === 7) {   // NFT animé (GIF) offert pour chaque série d'au moins 2 pas
        foreach (["series_nft VARCHAR(12) NOT NULL DEFAULT 'none'", 'series_attempts INT NOT NULL DEFAULT 0', 'series_next BIGINT NOT NULL DEFAULT 0',
                  'series_error VARCHAR(400) NULL', 'series_nft_id VARCHAR(120) NULL'] as $col) $pdo->exec("ALTER TABLE ma_submissions ADD COLUMN $col");
        $pdo->exec("UPDATE ma_meta SET v = 8 WHERE k = 'schema'");
        $schema = 8;
    }
    if ($schema === 8) {   // bêta : correction d'un pas par son auteur (7 jours), et mise à jour de son NFT
        $pdo->exec("ALTER TABLE ma_frames ADD COLUMN fix_count INT NOT NULL DEFAULT 0");
        $pdo->exec("ALTER TABLE ma_frames ADD COLUMN nft_edit VARCHAR(12) NOT NULL DEFAULT 'none'");
        $pdo->exec("ALTER TABLE ma_submissions ADD COLUMN fix_until BIGINT NULL");
        $pdo->exec("ALTER TABLE ma_submissions ADD COLUMN series_edit INT NOT NULL DEFAULT 0");
        $pdo->exec("UPDATE ma_meta SET v = 10 WHERE k = 'schema'");
        $schema = 10;
    }
    if ($schema === 10) {   // NFT réclamé par e-mail (créé directement dans le portefeuille de l'auteur) + e-mail après l'achat
        $pdo->exec("ALTER TABLE ma_submissions ADD COLUMN claim_until BIGINT NULL");
        $pdo->exec("ALTER TABLE ma_submissions ADD COLUMN mail_status VARCHAR(10) NOT NULL DEFAULT 'none'");
        $pdo->exec("ALTER TABLE ma_submissions ADD COLUMN mail_attempts INT NOT NULL DEFAULT 0");
        $pdo->exec("ALTER TABLE ma_submissions ADD COLUMN mail_next BIGINT NOT NULL DEFAULT 0");
        $pdo->exec("ALTER TABLE ma_submissions ADD COLUMN lang VARCHAR(2) NOT NULL DEFAULT 'fr'");
        $pdo->exec("UPDATE ma_meta SET v = 11 WHERE k = 'schema'");
        $schema = 11;
    }
    if ($schema === 11) {   // place de marché : adresse de chaque NFT sur la blockchain + « ça m'intéresse »
        $suffix = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
        $pdo->exec("ALTER TABLE ma_frames ADD COLUMN mint VARCHAR(64) NULL");
        $pdo->exec("ALTER TABLE ma_frames ADD COLUMN mint_try BIGINT NOT NULL DEFAULT 0");
        $pdo->exec("ALTER TABLE ma_frames ADD COLUMN interest INT NOT NULL DEFAULT 0");
        $pdo->exec("ALTER TABLE ma_frames ADD COLUMN interest_mail BIGINT NOT NULL DEFAULT 0");
        $pdo->exec("CREATE TABLE IF NOT EXISTS ma_interest (frame_id VARCHAR(12) NOT NULL, who VARCHAR(24) NOT NULL, t BIGINT NOT NULL, PRIMARY KEY (frame_id, who))$suffix");
        $pdo->exec("UPDATE ma_meta SET v = 12 WHERE k = 'schema'");
        $schema = 12;
    }
    if ($schema === 12) {   // publications Instagram préparées, validées dans l'admin
        $suffix = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
        $pdo->exec("CREATE TABLE IF NOT EXISTS ma_ig (id VARCHAR(16) NOT NULL PRIMARY KEY, kind VARCHAR(10) NOT NULL, ref VARCHAR(64) NOT NULL UNIQUE, status VARCHAR(12) NOT NULL, caption TEXT, media TEXT, video VARCHAR(64) NULL, created BIGINT NOT NULL, next BIGINT NOT NULL DEFAULT 0, attempts INT NOT NULL DEFAULT 0, step TEXT, ig_id VARCHAR(64) NULL, permalink VARCHAR(255) NULL, error TEXT, published BIGINT NULL)$suffix");
        $pdo->exec("UPDATE ma_meta SET v = 13 WHERE k = 'schema'");
        $schema = 13;
    }
    if ($schema === 13) {   // NFT créés par le site (Solana) : transaction en cours, pour ne jamais créer deux fois le même NFT
        $pdo->exec("ALTER TABLE ma_frames ADD COLUMN nft_tx VARCHAR(140) NULL");
        $pdo->exec("ALTER TABLE ma_submissions ADD COLUMN series_tx VARCHAR(140) NULL");
        $pdo->exec("UPDATE ma_meta SET v = 14 WHERE k = 'schema'");
        $schema = 14;
    }
    if ($schema === 14) {   // NFT gardés par le site jusqu'à la réclamation, puis transférés à l'auteur
        foreach (["ma_frames ADD COLUMN nft_owner VARCHAR(64) NULL", "ma_frames ADD COLUMN nft_xfer VARCHAR(12) NOT NULL DEFAULT 'none'", "ma_frames ADD COLUMN held INT NOT NULL DEFAULT 0", "ma_frames ADD COLUMN nft_old VARCHAR(120) NULL",
                  "ma_submissions ADD COLUMN series_owner VARCHAR(64) NULL", "ma_submissions ADD COLUMN series_xfer VARCHAR(12) NOT NULL DEFAULT 'none'", "ma_submissions ADD COLUMN series_held INT NOT NULL DEFAULT 0", "ma_submissions ADD COLUMN series_old VARCHAR(120) NULL"] as $alt)
            $pdo->exec("ALTER TABLE $alt");
        $pdo->exec("UPDATE ma_meta SET v = 15 WHERE k = 'schema'");
        $schema = 15;
    }
    if ($schema === 15) {   // l'acheteur peut laisser son NFT à l'éditeur
        $pdo->exec("ALTER TABLE ma_submissions ADD COLUMN gift INT NOT NULL DEFAULT 0");
        $pdo->exec("UPDATE ma_meta SET v = 16 WHERE k = 'schema'");
        return;
    }
    if ($schema !== null && $schema > 0) throw new RuntimeException("La base contient une ancienne version d'essai de mosaic.army (schéma $schema) : supprime ses tables ma_* puis recharge la page.");
    $suffix = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
    $pdo->exec("CREATE TABLE IF NOT EXISTS ma_frames (id VARCHAR(12) PRIMARY KEY, seq INT NOT NULL, submission_id VARCHAR(24) NOT NULL, slot INT NOT NULL, t BIGINT NOT NULL,
        name VARCHAR(100) NOT NULL DEFAULT '', px MEDIUMTEXT NOT NULL, status VARCHAR(10) NOT NULL, nft_status VARCHAR(12) NOT NULL, nft_attempts INT NOT NULL DEFAULT 0,
        nft_next BIGINT NOT NULL DEFAULT 0, nft_error VARCHAR(400) NULL, nft_id VARCHAR(120) NULL, avg INT NOT NULL DEFAULT -1, country VARCHAR(2) NOT NULL DEFAULT '', fix_count INT NOT NULL DEFAULT 0, nft_edit VARCHAR(12) NOT NULL DEFAULT 'none',
        mint VARCHAR(64) NULL, mint_try BIGINT NOT NULL DEFAULT 0, interest INT NOT NULL DEFAULT 0, interest_mail BIGINT NOT NULL DEFAULT 0, nft_tx VARCHAR(140) NULL,
        nft_owner VARCHAR(64) NULL, nft_xfer VARCHAR(12) NOT NULL DEFAULT 'none', held INT NOT NULL DEFAULT 0, nft_old VARCHAR(120) NULL)$suffix");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ma_interest (frame_id VARCHAR(12) NOT NULL, who VARCHAR(24) NOT NULL, t BIGINT NOT NULL, PRIMARY KEY (frame_id, who))$suffix");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ma_ig (id VARCHAR(16) NOT NULL PRIMARY KEY, kind VARCHAR(10) NOT NULL, ref VARCHAR(64) NOT NULL UNIQUE, status VARCHAR(12) NOT NULL, caption TEXT, media TEXT, video VARCHAR(64) NULL, created BIGINT NOT NULL, next BIGINT NOT NULL DEFAULT 0, attempts INT NOT NULL DEFAULT 0, step TEXT, ig_id VARCHAR(64) NULL, permalink VARCHAR(255) NULL, error TEXT, published BIGINT NULL)$suffix");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ma_chunks (k INT PRIMARY KEY, rev BIGINT NOT NULL)$suffix");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ma_submissions (id VARCHAR(24) PRIMARY KEY, client_id VARCHAR(40) NOT NULL, frames MEDIUMTEXT NULL, name VARCHAR(100) NOT NULL DEFAULT '',
        email VARCHAR(200) NULL, slot INT NOT NULL, created_at BIGINT NOT NULL, status VARCHAR(20) NOT NULL, amount INT NOT NULL, stripe_session VARCHAR(120) NULL,
        paid_at BIGINT NULL, via VARCHAR(10) NULL, country VARCHAR(2) NOT NULL DEFAULT '', newsletter INT NOT NULL DEFAULT 0, wallet VARCHAR(64) NULL,
        series_nft VARCHAR(12) NOT NULL DEFAULT 'none', series_attempts INT NOT NULL DEFAULT 0, series_next BIGINT NOT NULL DEFAULT 0, series_error VARCHAR(400) NULL, series_nft_id VARCHAR(120) NULL, fix_until BIGINT NULL, series_edit INT NOT NULL DEFAULT 0,
        claim_until BIGINT NULL, mail_status VARCHAR(10) NOT NULL DEFAULT 'none', mail_attempts INT NOT NULL DEFAULT 0, mail_next BIGINT NOT NULL DEFAULT 0, lang VARCHAR(2) NOT NULL DEFAULT 'fr', series_tx VARCHAR(140) NULL,
        series_owner VARCHAR(64) NULL, series_xfer VARCHAR(12) NOT NULL DEFAULT 'none', series_held INT NOT NULL DEFAULT 0, series_old VARCHAR(120) NULL, gift INT NOT NULL DEFAULT 0)$suffix");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ma_votes (frame_id VARCHAR(12) NOT NULL, voter VARCHAR(24) NOT NULL, PRIMARY KEY (frame_id, voter))$suffix");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ma_reports (frame_id VARCHAR(12) NOT NULL, reporter VARCHAR(24) NOT NULL, t BIGINT NOT NULL, PRIMARY KEY (frame_id, reporter))$suffix");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ma_resv (client_id VARCHAR(40) PRIMARY KEY, start_slot INT NOT NULL, n INT NOT NULL, at BIGINT NOT NULL, until_ms BIGINT NOT NULL,
        queued INT NOT NULL DEFAULT 0, qat BIGINT NOT NULL DEFAULT 0, ip VARCHAR(64) NOT NULL)$suffix");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ma_meta (k VARCHAR(40) PRIMARY KEY, v BIGINT NOT NULL)$suffix");
    $pdo->exec("CREATE TABLE IF NOT EXISTS ma_limits (k VARCHAR(120) PRIMARY KEY, n INT NOT NULL, reset_ms BIGINT NOT NULL)$suffix");
    foreach (['CREATE INDEX ma_frames_status_slot ON ma_frames (status, slot)', 'CREATE INDEX ma_frames_seq ON ma_frames (seq)',
              'CREATE INDEX ma_frames_sub ON ma_frames (submission_id)', 'CREATE INDEX ma_frames_status_country ON ma_frames (status, country)', 'CREATE INDEX ma_votes_voter ON ma_votes (voter)'] as $sql) {
        try { $pdo->exec($sql); } catch (Throwable $e) { /* index déjà présent */ }
    }
    foreach (['epoch' => 1, 'seq' => 0, 'nft_lock' => 0, 'slot_lock' => 0, 'rev' => 1, 'contig' => 0, 'schema' => 16, 'market_on' => 0, 'nft_provider' => 0, 'sol_mainnet' => 0] as $k => $v) {
        $st = $pdo->prepare('SELECT COUNT(*) FROM ma_meta WHERE k = ?'); $st->execute([$k]);
        if (!(int) $st->fetchColumn()) $pdo->prepare('INSERT INTO ma_meta (k, v) VALUES (?, ?)')->execute([$k, $v]);
    }
}
function q(string $sql, array $args = []): PDOStatement { $st = db()->prepare($sql); $st->execute($args); return $st; }
function meta_get(string $k): int { return (int) q('SELECT v FROM ma_meta WHERE k = ?', [$k])->fetchColumn(); }
function meta_put(string $k, int $v): void { if (!q('UPDATE ma_meta SET v = ? WHERE k = ?', [$v, $k])->rowCount() && !q('SELECT COUNT(*) FROM ma_meta WHERE k = ?', [$k])->fetchColumn()) q('INSERT INTO ma_meta (k, v) VALUES (?, ?)', [$k, $v]); }
function bump_epoch(): void { q("UPDATE ma_meta SET v = v + 1 WHERE k = 'epoch'"); cache_clear(); }
function next_seq(): int { q("UPDATE ma_meta SET v = v + 1 WHERE k = 'seq'"); return meta_get('seq'); }
function window_size(): int { return min(32, max(1, (int) cfg('window', 8))); }
function report_hide(): int { return max(1, (int) cfg('report_hide', 3)); }

/* ---------- petit cache fichier (quelques secondes) pour encaisser beaucoup de visiteurs ---------- */
function cache_get(string $key, int $ttlMs, callable $make) {
    $file = data_dir() . "/cache-$key.json";
    $raw = @file_get_contents($file);
    if ($raw !== false) { $c = json_decode($raw, true); if (is_array($c) && isset($c['at']) && now_ms() - (int) $c['at'] < $ttlMs) return $c['v']; }
    $v = $make();
    @file_put_contents($file, json_encode(['at' => now_ms(), 'v' => $v]), LOCK_EX);
    return $v;
}
/** Affluence : on compte (à peu près) les appels à /api/state par tranche de 10 s, sans écrire à chaque appel.
 *  Renvoie le niveau 0 (calme), 1 (chargé) ou 2 (très chargé), d'après la tranche précédente. */
function load_level(): int {
    $f = data_dir() . '/load.json'; $b = intdiv(now_ms(), 10000);
    $c = json_decode((string) @file_get_contents($f), true); if (!is_array($c)) $c = ['b' => $b, 'n' => 0, 'prev' => 0];
    if (mt_rand(1, 10) === 1) {   // une écriture pour ~10 appels
        if ((int) $c['b'] !== $b) $c = ['b' => $b, 'n' => 0, 'prev' => (int) $c['b'] === $b - 1 ? (int) $c['n'] : 0];
        $c['n'] += 10; @file_put_contents($f, json_encode($c), LOCK_EX);
    }
    $rate = ((int) $c['b'] === $b ? (int) $c['prev'] : ((int) $c['b'] === $b - 1 ? (int) $c['n'] : 0)) / 10;   // appels par seconde
    return $rate > 60 ? 2 : ($rate > 25 ? 1 : 0);
}
/** Vrai au plus une fois par $sec secondes (pour les tâches de ménage). */
function every(string $name, int $sec): bool {
    $f = data_dir() . "/every-$name.stamp"; $t = @filemtime($f);
    if ($t !== false && time() - $t < $sec) return false;
    @touch($f); return true;
}
function cache_clear(): void { foreach (glob(data_dir() . '/cache-*.json') ?: [] as $f) @unlink($f); }

/* ---------- limites de fréquence ---------- */
function limited(string $key, int $max, int $windowMs): bool {
    $now = now_ms();
    $row = q('SELECT n, reset_ms FROM ma_limits WHERE k = ?', [$key])->fetch();
    if (!$row || (int) $row['reset_ms'] < $now) {
        q('DELETE FROM ma_limits WHERE k = ?', [$key]);
        q('INSERT INTO ma_limits (k, n, reset_ms) VALUES (?, 1, ?)', [$key, $now + $windowMs]);
        return false;
    }
    q('UPDATE ma_limits SET n = n + 1 WHERE k = ?', [$key]);
    return (int) $row['n'] + 1 > $max;
}

/* ---------- appels HTTP sortants ---------- */
function http_post(string $url, $body, array $headers): array { return http_call('POST', $url, $body, $headers); }
function http_call(string $method, string $url, $body, array $headers): array {
    $ch = curl_init($url);
    $opt = [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPHEADER => $headers, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 20, CURLOPT_CONNECTTIMEOUT => 8];
    if ($method === 'POST') { $opt[CURLOPT_POST] = true; $opt[CURLOPT_POSTFIELDS] = $body; }
    elseif ($body !== null) $opt[CURLOPT_POSTFIELDS] = $body;   // PATCH, PUT… : le contenu doit aussi partir
    curl_setopt_array($ch, $opt);
    $out = curl_exec($ch);
    $err = curl_error($ch); $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    if ($out === false) throw new RuntimeException('connexion impossible : ' . $err);
    return [$code, json_decode((string) $out, true) ?? []];
}
