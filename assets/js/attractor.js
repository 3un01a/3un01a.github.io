/*
Lorenz attractor as dense ASCII, drawn by the gradient field's WebGL pass.

  Shape     A long Lorenz orbit (σ, ρ, β = 10, 28, 8/3) integrated once and
            cached, re-centred on its own centroid so it tumbles in place.
  Motion    Free tumble: a rotation matrix integrated from an angular velocity
            that wanders smoothly on all three axes (incommensurate sines),
            with an occasional faster spin. Mild perspective makes the near
            side swell as it turns toward you.
  Glyphs    Each frame, points are projected and binned into a monospace grid;
            cell density picks a char from a ramp and mean depth is kept too.
            That grid (one byte pair per cell) is handed to the gradient
            renderer (window.GradientField.updateOverlay), which stamps the
            glyphs on the GPU in the same pass as the backdrop. Drawing ~10k
            glyphs from JS each frame cost ~17ms; this costs ~1–2ms.
  Colour    Done in the shader (gradient-field.js, complementInk): each glyph
            takes the complementary hue of the exact backdrop colour behind it,
            lightness flipped against the backdrop's; far glyphs step toward
            the backdrop's tone so depth reads.

Runs when the page has an element with id="attractor".
*/

(function () {
  "use strict";

  // ---------------------------------------------------------------------
  // Tuning
  // ---------------------------------------------------------------------
  const FONT_PX = 9;           // glyph size (CSS px)
  const LINE = 1.25;           // line height multiple
  const N_POINTS = 40000;      // orbit samples — more = denser figure (scale with FILL²)
  const FILL = 1.6;            // orbit bounding sphere vs half the viewport's short side.
                               // > 1 on purpose: the figure's on-screen height is ~¾ of
                               // that sphere, so 1.6 bleeds slightly past top and bottom.
  const PERSPECTIVE = 7;       // camera distance in orbit radii (lower = stronger)
  const RAMP = " .:-=+*#%@";   // index 0 = empty cell

  // ---------------------------------------------------------------------
  // Orbit
  // ---------------------------------------------------------------------
  function buildOrbit() {
    const SIGMA = 10, RHO = 28, BETA = 8 / 3, DT = 0.005;
    const pts = new Float32Array(N_POINTS * 3);
    let x = 0.1, y = 0, z = 0;
    const stepOnce = function () {
      const dx = SIGMA * (y - x), dy = x * (RHO - z) - y, dz = x * y - BETA * z;
      x += dx * DT; y += dy * DT; z += dz * DT;
    };
    for (let s = 0; s < 3000; s++) stepOnce(); // settle onto the attractor
    const c = [0, 0, 0];
    for (let s = 0; s < N_POINTS; s++) {
      stepOnce();
      pts[s * 3] = x; pts[s * 3 + 1] = y; pts[s * 3 + 2] = z;
      c[0] += x / N_POINTS; c[1] += y / N_POINTS; c[2] += z / N_POINTS;
    }
    let r2 = 0;
    for (let s = 0; s < N_POINTS; s++) {
      const px = (pts[s * 3] -= c[0]), py = (pts[s * 3 + 1] -= c[1]), pz = (pts[s * 3 + 2] -= c[2]);
      r2 = Math.max(r2, px * px + py * py + pz * pz);
    }
    return { pts: pts, radius: Math.sqrt(r2) };
  }

  // ---------------------------------------------------------------------
  // Rotation (row-major 3×3)
  // ---------------------------------------------------------------------
  function mul(a, b) {
    const o = new Array(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    }
    return o;
  }
  function axisAngle(ax, ay, az, ang) {
    const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
    return [
      t * ax * ax + c,      t * ax * ay - s * az, t * ax * az + s * ay,
      t * ax * ay + s * az, t * ay * ay + c,      t * ay * az - s * ax,
      t * ax * az - s * ay, t * ay * az + s * ax, t * az * az + c,
    ];
  }
  function orthonormalize(m) {
    // Gram–Schmidt on the rows, so float drift never skews the figure.
    const r0 = [m[0], m[1], m[2]], r1 = [m[3], m[4], m[5]];
    const n0 = Math.hypot(r0[0], r0[1], r0[2]);
    r0[0] /= n0; r0[1] /= n0; r0[2] /= n0;
    const d = r0[0] * r1[0] + r0[1] * r1[1] + r0[2] * r1[2];
    r1[0] -= d * r0[0]; r1[1] -= d * r0[1]; r1[2] -= d * r0[2];
    const n1 = Math.hypot(r1[0], r1[1], r1[2]);
    r1[0] /= n1; r1[1] /= n1; r1[2] /= n1;
    const r2 = [r0[1] * r1[2] - r0[2] * r1[1], r0[2] * r1[0] - r0[0] * r1[2], r0[0] * r1[1] - r0[1] * r1[0]];
    return r0.concat(r1, r2);
  }

  // Angular velocity (rad/s, screen axes: x right, y up, z toward viewer).
  // Each axis is a sum of sines at unrelated frequencies, so the tumble
  // never repeats; the pow(…) term fires a brief faster spin every ~2 min.
  function omega(t) {
    const burst = 0.9 * Math.pow(Math.max(0, Math.sin(t * 0.052 + 0.8)), 14);
    return [
      0.20 * Math.sin(t * 0.110 + 0.5) + 0.10 * Math.sin(t * 0.370) + burst * 0.6,
      0.32 + 0.20 * Math.sin(t * 0.070 + 1.3) + 0.09 * Math.sin(t * 0.290 + 2.0) + burst,
      0.14 * Math.sin(t * 0.130 + 2.2) + 0.07 * Math.sin(t * 0.430 + 0.7),
    ];
  }

  // ---------------------------------------------------------------------
  // Mount
  // ---------------------------------------------------------------------
  function mount(GF) {
    const orbit = buildOrbit();
    const family =
      getComputedStyle(document.body).getPropertyValue("--font-family-mono").trim() || "monospace";
    const font = "700 " + FONT_PX + "px " + family;

    // Start at a random angle each visit, from a front-ish view of the
    // butterfly (Lorenz z → screen up) spun a random amount about vertical.
    let R = mul(axisAngle(0, 1, 0, Math.random() * Math.PI * 2), [1, 0, 0, 0, 0, 1, 0, -1, 0]);

    let cols = 0, rows = 0, cw = 0, ch = 0;
    let density, depthSum, out;

    function layout() {
      const m = document.createElement("canvas").getContext("2d");
      m.font = font;
      cw = m.measureText("M").width;
      ch = FONT_PX * LINE;
      cols = Math.ceil(window.innerWidth / cw);
      rows = Math.ceil(window.innerHeight / ch);
      density = new Float32Array(cols * rows);
      depthSum = new Float32Array(cols * rows);
      out = new Uint8Array(cols * rows * 4);
      GF.configureOverlay({ cols: cols, rows: rows, cellW: cw, cellH: ch, glyphs: RAMP, font: font });
    }
    layout();

    let last = performance.now(), sinceOrtho = 0, raf = 0;
    const t0 = last - Math.random() * 120000;

    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - t0) / 1000;

      // integrate the tumble: R ← Δ(ω dt) · R
      const w = omega(t);
      const speed = Math.hypot(w[0], w[1], w[2]);
      if (speed > 1e-6) R = mul(axisAngle(w[0] / speed, w[1] / speed, w[2] / speed, speed * dt), R);
      if (++sinceOrtho > 120) { R = orthonormalize(R); sinceOrtho = 0; }

      // project + bin
      density.fill(0);
      depthSum.fill(0);
      const pts = orbit.pts, rad = orbit.radius;
      const halfRows = Math.min(rows, (cols * cw) / ch) / 2 * FILL;
      const sy = halfRows / rad, sx = sy * (ch / cw);
      const D = PERSPECTIVE * rad;
      const cx = cols / 2, cy = rows / 2;
      for (let s = 0; s < N_POINTS; s++) {
        const px = pts[s * 3], py = pts[s * 3 + 1], pz = pts[s * 3 + 2];
        const X = R[0] * px + R[1] * py + R[2] * pz;
        const Y = R[3] * px + R[4] * py + R[5] * pz;
        const Z = R[6] * px + R[7] * py + R[8] * pz;
        const k = D / (D - Z); // perspective: Z toward viewer → larger
        const gx = (cx + X * k * sx) | 0, gy = (cy - Y * k * sy) | 0;
        if (gx >= 0 && gx < cols && gy >= 0 && gy < rows) {
          const i = gy * cols + gx;
          density[i] += 1;
          depthSum[i] += Z;
        }
      }

      // pack: R = glyph index (0 empty), G = nearness 0..255
      const maxRamp = RAMP.length - 1;
      for (let i = 0, o = 0; i < density.length; i++, o += 4) {
        const d = density[i];
        if (!d) { out[o] = 0; continue; }
        out[o] = Math.min(maxRamp, Math.max(1, (Math.min(1, Math.log(1 + d) / 3.2) * maxRamp) | 0));
        out[o + 1] = Math.max(0, Math.min(255, ((depthSum[i] / d / rad + 1) / 2) * 255)) | 0;
      }
      GF.updateOverlay(out);
    }

    function loop(now) {
      raf = requestAnimationFrame(loop);
      frame(now);
    }

    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let pending = 0;
    window.addEventListener("resize", function () {
      clearTimeout(pending);
      pending = setTimeout(function () { layout(); frame(performance.now()); }, 150);
    });

    if (reduce) {
      frame(performance.now());
      return;
    }
    raf = requestAnimationFrame(loop);
    document.addEventListener("visibilitychange", function () {
      cancelAnimationFrame(raf);
      if (!document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop); }
    });
  }

  function start() {
    if (!document.getElementById("attractor")) return;
    // The overlay is drawn by gradient-field.js; wait for its API (it may
    // initialise a moment later). No WebGL → no backdrop → no attractor.
    let tries = 0;
    (function wait() {
      if (window.GradientField) return mount(window.GradientField);
      if (document.documentElement.classList.contains("no-webgl") || ++tries > 300) return;
      requestAnimationFrame(wait);
    })();
  }
  // after the mono webfont loads, so the glyph atlas uses it
  const ready = function () {
    const f = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    f.then(start, start);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready);
  else ready();
})();
