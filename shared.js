/* Mosaic Army — code partagé entre le navigateur et le serveur.
   Format d'une frame : 54 × 96 pixels (portrait 1080 × 1920, 1 pixel = 20 px),
   chaque pixel est un index dans la palette, encodé en "couleur.longueur" séparés par des virgules. */
(function (root) {
  const W = 54, H = 96, N = W * H, SCALE = 20;
  // lecture en flux : la marche est découpée en tranches de 64 pas (une planche de 8 × 8 dessins),
  // et la vue mosaïque range 32 tranches par ligne
  const CHUNK = 64, SHEET_COLS = 8, MOSAIC_COLS = 32;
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

  // Guide : robot en pixels, cycle de marche en 8 poses.
  // Valeur par pixel : 0 = vide, 1 = contour / détail, 2 = remplissage.
  const GUIDE = (() => {
    const deg = Math.PI / 180, poses = [];
    const limb = (x, y, a, L) => [x + L * Math.sin(a), y + L * Math.cos(a)];
    for (let k = 0; k < 8; k++) {
      const t = 2 * Math.PI * k / 8;
      const out = new Uint8Array(N);
      // hauteur du bassin calculée pour que le pied le plus bas touche le sol (y = 87)
      const ankleDy = p => { const th = 26 * Math.sin(p) * deg, flex = (4 + 48 * Math.pow(Math.max(0, Math.cos(p)), 1.5)) * deg; return 13 * Math.cos(th) + 13 * Math.cos(th - flex); };
      const hx = 26, hy = Math.round(87 - 3 - Math.max(ankleDy(t), ankleDy(t + Math.PI)));
      // un calque = une pièce du robot ; on les empile de l'arrière vers l'avant
      function layer(draw) {
        const f = new Uint8Array(N), det = new Uint8Array(N);
        const fill = (x, y) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H) f[y * W + x] = 1; };
        const mark = (x, y) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H) det[y * W + x] = 1; };
        const rect = (x0, y0, x1, y1, fn = fill) => { for (let y = Math.round(y0); y <= Math.round(y1); y++) for (let x = Math.round(x0); x <= Math.round(x1); x++) fn(x, y); };
        const frame = (x0, y0, x1, y1) => { for (let x = x0; x <= x1; x++) { mark(x, y0); mark(x, y1); } for (let y = y0; y <= y1; y++) { mark(x0, y); mark(x1, y); } };
        const bar = (x0, y0, x1, y1, r) => {          // membre épais (segment carré)
          const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
          for (let i = 0; i <= n; i++) rect(x0 + (x1 - x0) * i / n - r, y0 + (y1 - y0) * i / n - r, x0 + (x1 - x0) * i / n + r, y0 + (y1 - y0) * i / n + r);
        };
        draw({ fill, mark, rect, frame, bar });
        for (let i = 0; i < N; i++) {
          if (!f[i] && !det[i]) continue;
          const x = i % W, y = (i / W) | 0;
          const edge = !f[i] || x === 0 || y === 0 || x === W - 1 || y === H - 1 || !f[i - 1] || !f[i + 1] || !f[i - W] || !f[i + W];
          out[i] = edge || det[i] ? 1 : 2;
        }
      }
      const leg = p => layer(({ rect, bar, mark }) => {
        const th = 26 * Math.sin(p) * deg, flex = (4 + 48 * Math.pow(Math.max(0, Math.cos(p)), 1.5)) * deg;
        const [kx, ky] = limb(hx, hy, th, 13), [ax, ay] = limb(kx, ky, th - flex, 13);
        bar(hx, hy, kx, ky, 2); bar(kx, ky, ax, ay, 2);
        rect(ax - 3, ay - 1, ax + 6, ay + 3);                      // pied
        rect(kx - 1, ky - 1, kx + 1, ky + 1, mark);                 // genou
      });
      const arm = p => layer(({ rect, bar, mark }) => {
        const a = -38 * Math.sin(p) * deg;
        const sx = hx, sy = hy - 21;
        const [ex, ey] = limb(sx, sy, a, 10), [wx, wy] = limb(ex, ey, a + 30 * deg, 9);
        rect(sx - 2, sy - 2, sx + 2, sy + 2);                      // épaule
        mark(sx, sy);
        bar(sx, sy, ex, ey, 1.5); bar(ex, ey, wx, wy, 1.5);
        rect(wx - 2, wy - 1, wx + 2, wy + 3);                      // main
        mark(ex, ey);                                                // coude
      });
      const body = () => layer(({ rect, frame, mark }) => {
        rect(hx - 6, hy - 3, hx + 6, hy + 3);                      // bassin
        rect(hx - 9, hy - 24, hx + 9, hy - 3);                     // buste
        frame(hx - 5, hy - 19, hx + 5, hy - 10);                   // panneau
        mark(hx - 2, hy - 15); mark(hx + 2, hy - 15);               // voyants
        for (let x = hx - 9; x <= hx + 9; x++) mark(x, hy - 3);     // ceinture
        rect(hx - 2, hy - 27, hx + 2, hy - 24);                    // cou
        rect(hx - 7, hy - 40, hx + 8, hy - 28);                    // tête
        rect(hx - 9, hy - 36, hx - 8, hy - 32);                    // boulon
        frame(hx - 1, hy - 37, hx + 8, hy - 32);                   // visière
        mark(hx + 5, hy - 35); mark(hx + 6, hy - 35); mark(hx + 5, hy - 34); mark(hx + 6, hy - 34); // œil
        rect(hx, hy - 45, hx, hy - 41, mark);                      // antenne
        rect(hx - 1, hy - 47, hx + 1, hy - 46);
      });
      arm(t + Math.PI); leg(t + Math.PI); body(); leg(t); arm(t);
      for (let x = 0; x < W; x++) out[88 * W + x] = 1;              // sol, sur toute la largeur
      poses.push(out);
    }
    return poses;
  })();

  const api = { W, H, N, SCALE, FMT, PAL, RGB, enc, dec, isBlank, GUIDE, CHUNK, SHEET_COLS, MOSAIC_COLS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Mosaic = api;
})(typeof window !== "undefined" ? window : globalThis);
