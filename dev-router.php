<?php
// Pour essayer le site sur ton ordinateur, sans Apache :  php -S localhost:8000 dev-router.php
$p = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if (preg_match('#^/(config\.php|config\.example\.php|cron\.php|dev-router\.php|README\.md|lib/|data/|src/|\.git)#', $p)) { http_response_code(403); echo 'Interdit'; return true; }
if (preg_match('#^/api/(.*)$#', $p, $m)) { $_GET['r'] = $m[1]; require __DIR__ . '/api.php'; return true; }
if (preg_match('#^/frames/([a-f0-9]{12})\.png$#', $p, $m)) { $_GET['r'] = 'png/' . $m[1]; require __DIR__ . '/api.php'; return true; }
if (preg_match('#^/series/([a-f0-9]{24})\.gif$#', $p, $m)) { $_GET['r'] = 'gif/' . $m[1]; require __DIR__ . '/api.php'; return true; }
if (preg_match('#^/chunks/([0-9]+)-([0-9]+)\.png$#', $p, $m)) { $_GET['r'] = 'sheet/' . $m[1] . '-' . $m[2]; require __DIR__ . '/api.php'; return true; }
if (preg_match('#^/(en/)?nft/[a-f0-9]{24}\.[a-f0-9]{24}/?$#', $p)) { header('Content-Type: text/html; charset=utf-8'); readfile(__DIR__ . '/claim.html'); return true; }
if (preg_match('#^/admin/?$#', $p)) { header('Content-Type: text/html; charset=utf-8'); readfile(__DIR__ . '/admin.html'); return true; }
if (preg_match('#^/(pas/[0-9]+|galerie(/[0-9]+)?|mentions-legales|cgv|confidentialite)/?$#', $p)) { header('Content-Type: text/html; charset=utf-8'); readfile(__DIR__ . '/index.html'); return true; }
if ($p === '/api.php') { http_response_code(404); return true; }
return false;
