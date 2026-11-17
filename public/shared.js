/* Mosaic Army — code partagé entre le navigateur et le serveur.
   Format d'une frame : 54 × 96 pixels (portrait 1080 × 1920, 1 pixel = 20 px),
   chaque pixel est un index dans la palette, encodé en "couleur.longueur" séparés par des virgules. */
(function (root) {
  const W = 54, H = 96, N = W * H, SCALE = 20;
  const FMT = "9x16-e64";

  // Palette Endesga 64 de l'ancien Mosaic Army — le blanc d'abord : c'est le fond et la gomme
  const PAL = ["#ffffff",
    "#0e071b","#131313","#1a1932","#1b1b1b","#1c121c","#272727","#2a2f4e","#391f21",
    "#3b1443","#3d3d3d","#424c6e","#5d5d5d","#657392","#858585","#92a1b9","#b4b4b4",
    "#c7cfdd","#fdd2ed","#f9e6cf","#f6ca9f","#e69c69","#edab50","#f68187",
    "#ea323c","#d95763","#c42430","#891e2b","#5d2c28","#571c27","#8a4836","#bf6f4a",
    "#ff0040","#f5555d","#c64524","#8e251d","#ff5000","#ed7614","#e07438","#ffa214",
    "#ffc825","#ffeb57","#d3fc7e","#99e65f","#5ac54f","#33984b","#1e6f50","#134c4c",
    "#0c2e44","#00396d","#0069aa","#0098dc","#00cdf9","#0cf1ff","#94fdff","#03193f",
    "#0c0293","#3003d9","#7a09fa","#db3ffd","#f389f5","#ca52c9","#c85086","#93388f","#622461"];
  const RGB = PAL.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));

  function enc(p) {
    const o = []; let c = p[0], n = 1;
    for (let i = 1; i < p.length; i++) { if (p[i] === c) n++; else { o.push(c + "." + n); c = p[i]; n = 1; } }
    o.push(c + "." + n); return o.join(",");
  }
  function dec(s) {
    if (typeof s !== "string" || s.length > 80000) return null;
    const p = new Uint8Array(N); let i = 0;
    for (const r of s.split(",")) {
      const parts = r.split("."); if (parts.length !== 2) return null;
      const c = +parts[0], n = +parts[1];
      if (!Number.isInteger(c) || c < 0 || c >= PAL.length || !Number.isInteger(n) || n < 1 || i + n > N) return null;
      p.fill(c, i, i + n); i += n;
    }
    return i === N ? p : null;
  }
  const isBlank = p => { for (let i = 0; i < p.length; i++) if (p[i] !== 0) return false; return true; };

  // Guide : bonhomme bâton, cycle de marche en 8 poses
  const GUIDE = (() => {
    const deg = Math.PI / 180, poses = [];
    for (let k = 0; k < 8; k++) {
      const m = new Uint8Array(N), t = 2 * Math.PI * k / 8;
      const plot = (x, y) => { if (x >= 0 && y >= 0 && x < W && y < H) m[y * W + x] = 1; };
      const seg = (x0, y0, x1, y1) => {
        x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
        const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1, dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1; let e = dx + dy;
        for (;;) { plot(x0, y0); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
      };
      const limb = (x, y, a, L) => [x + L * Math.sin(a), y + L * Math.cos(a)];
      const hx = 26, hy = 52 + Math.round(-Math.cos(2 * t) * 2);
      for (const p of [t, t + Math.PI]) {
        const th = 26 * Math.sin(p) * deg, flex = (4 + 48 * Math.pow(Math.max(0, Math.cos(p)), 1.5)) * deg;
        const [kx, ky] = limb(hx, hy, th, 16), [ax, ay] = limb(kx, ky, th - flex, 16);
        seg(hx, hy, kx, ky); seg(kx, ky, ax, ay); seg(ax, ay, ax + 3, ay);
      }
      const sx = hx + 1, sy = hy - 20;
      seg(hx, hy, sx, sy);
      for (let a = 0; a < 360; a += 5) plot(Math.round(sx + 1 + 5 * Math.cos(a * deg)), Math.round(sy - 6 + 5 * Math.sin(a * deg)));
      for (const p of [t, t + Math.PI]) {
        const a = -38 * Math.sin(p) * deg;
        const [ex, ey] = limb(sx, sy + 2, a, 12), [wx, wy] = limb(ex, ey, a + 30 * deg, 10);
        seg(sx, sy + 2, ex, ey); seg(ex, ey, wx, wy);
      }
      seg(6, 86, 48, 86);
      poses.push(m);
    }
    return poses;
  })();

  const api = { W, H, N, SCALE, FMT, PAL, RGB, enc, dec, isBlank, GUIDE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Mosaic = api;
})(typeof window !== "undefined" ? window : globalThis);
