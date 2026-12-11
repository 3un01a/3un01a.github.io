/*
ASCII canvas — vanilla port of SRCL's animation framework.

Renders a grid of monospace characters into a <pre> element, using one <span>
per cell so we can diff frame-to-frame and only touch DOM nodes that changed.
This is the same pattern SRCL uses for ASCIICanvas / MatrixLoader / etc.

  Animation fn signature: (x, y, t, cols, rows) => char | { char, color }
    x, y    — cell coords, top-left origin
    t       — milliseconds since canvas started
    cols, rows — grid dimensions

Usage (see index.html):

  <pre id="ascii"></pre>
  <script src="/assets/js/ascii-canvas.js" defer></script>
  <script>
    document.addEventListener("DOMContentLoaded", () => {
      ASCIICanvas.mount(document.getElementById("ascii"), ASCIICanvas.donut, {
        cols: 60, rows: 22, fps: 30,
      });
    });
  </script>
*/

(function (global) {
  "use strict";

  function mount(target, animationFn, opts) {
    opts = opts || {};
    const cols = opts.cols || 60;
    const rows = opts.rows || 22;
    const fps = opts.fps || 30;
    const minFrameMs = 1000 / fps;

    // Build one span per cell once; we'll mutate textContent on each frame.
    target.textContent = "";
    target.setAttribute("aria-hidden", "true");
    const cells = new Array(cols * rows);
    const prev = new Array(cols * rows);
    // Last colour written per cell. (Comparing against style.color doesn't
    // work: the browser normalises it to rgb(), so it never matches the
    // string we wrote and every cell would be restyled every frame.)
    const prevColor = new Array(cols * rows);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const span = document.createElement("span");
        span.textContent = " ";
        cells[y * cols + x] = span;
        prev[y * cols + x] = " ";
        target.appendChild(span);
      }
      // Newline BETWEEN rows only — skipping after the last row eliminates
      // the phantom blank line some browsers render for a trailing \n in
      // a <pre>, which would add ~1 line of dead whitespace below the canvas.
      if (y < rows - 1) {
        target.appendChild(document.createTextNode("\n"));
      }
    }

    let raf = 0;
    let start = 0;
    let lastFrame = 0;
    let running = false;

    function frame(now) {
      if (!running) return;
      if (!start) start = now;
      // 2ms slack: rAF timestamps jitter, and a strict check would drop
      // every other frame when fps equals the display's refresh rate.
      if (now - lastFrame < minFrameMs - 2) {
        raf = requestAnimationFrame(frame);
        return;
      }
      lastFrame = now;
      const t = now - start;

      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const out = animationFn(x, y, t, cols, rows);
          const ch = typeof out === "string" ? out : out.char;
          const color = typeof out === "string" ? null : out.color;
          const i = y * cols + x;
          if (ch !== prev[i]) {
            cells[i].textContent = ch;
            prev[i] = ch;
          }
          if (color !== null && prevColor[i] !== color) {
            cells[i].style.color = color;
            prevColor[i] = color;
          }
        }
      }

      raf = requestAnimationFrame(frame);
    }

    function play() {
      if (running) return;
      running = true;
      raf = requestAnimationFrame(frame);
    }

    function pause() {
      running = false;
      cancelAnimationFrame(raf);
    }

    // Pause while offscreen so we don't burn CPU when the user has scrolled away.
    let io = null;
    if ("IntersectionObserver" in global) {
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) e.isIntersecting ? play() : pause();
        },
        { threshold: 0.01 }
      );
      io.observe(target);
    } else {
      play();
    }

    // Respect prefers-reduced-motion — render one frame and stop.
    if (
      global.matchMedia &&
      global.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      frame(performance.now());
      pause();
    }

    // Stop for good (e.g. before re-mounting at a new size on resize).
    function destroy() {
      pause();
      if (io) io.disconnect();
    }

    return { play, pause, destroy };
  }

  // -----------------------------------------------------------------
  // Animation presets
  // -----------------------------------------------------------------

  // Lorenz strange attractor.
  //   dx/dt = σ(y − x)
  //   dy/dt = x(ρ − z) − y
  //   dz/dt = xy − βz
  // with the canonical (σ, ρ, β) = (10, 28, 8/3) that produces the butterfly.
  //
  // Strategy: pre-integrate a long trajectory (~6000 points) ONCE on first
  // call and cache it. Each frame just re-projects every cached point using a
  // rotation matrix that advances with time — so the entire attractor is
  // visible from frame 0 and rotates smoothly. This avoids the "starts blank,
  // slowly fills in" failure mode of accumulating density per frame.
  const lorenz = (function () {
    const SIGMA = 10;
    const RHO = 28;
    const BETA = 8 / 3;
    const DT = 0.005;
    const WARMUP = 3000;
    const N_POINTS = 6000;
    const RAMP = " .:-=+*#%@";

    // Looping gradient — zeroten.jp's gradient-text stops (ink → blue →
    // pink → peach → sky → ink), deepened so every stop stays legible on the
    // vivid backdrop. First and last stop match, so the loop has no seam.
    const STOPS = [
      [27, 31, 107],   // deep indigo ink
      [42, 79, 214],   // blue
      [194, 24, 122],  // magenta-pink
      [226, 87, 43],   // warm orange (deepened peach)
      [11, 134, 196],  // deep sky
      [27, 31, 107],
    ];
    const U_STEPS = 96, P_STEPS = 4;            // quantised → cheap string reuse
    const PALETTE = [];
    for (let pi = 0; pi < P_STEPS; pi++) {
      const fade = 0.22 * (1 - pi / (P_STEPS - 1)); // far → mixed toward white
      for (let ui = 0; ui < U_STEPS; ui++) {
        const f = (ui / U_STEPS) * (STOPS.length - 1);
        const k = Math.floor(f), w = f - k;
        const a = STOPS[k], b = STOPS[k + 1];
        const rgb = [0, 1, 2].map(function (j) {
          const c = a[j] + (b[j] - a[j]) * w;
          return Math.round(c + (255 - c) * fade);
        });
        PALETTE.push("rgb(" + rgb.join(",") + ")");
      }
    }
    function paletteColor(u, proximity) {
      const pi = Math.min(P_STEPS - 1, (proximity * P_STEPS) | 0);
      const ui = Math.min(U_STEPS - 1, (u * U_STEPS) | 0);
      return PALETTE[pi * U_STEPS + ui];
    }

    let lastT = -1;
    let radCols = 1, radRows = 1;
    let cols = 0, rows = 0;
    let chars = null;
    let colors = null;
    let density = null;
    let depthSum = null;
    let traj = null; // [x0,y0,z0, x1,y1,z1, ...]
    let trajMaxP = 0; // empirical max distance from the orbit's centroid
    const centroid = [0, 0, 0];

    // Set by the page: cellAspect = line height / char width (so the figure
    // keeps its proportions on non-square cells), fill = fraction of the
    // grid's shorter pixel side the orbit's bounding sphere spans.
    const config = { cellAspect: 2, fill: 0.96 };

    function buildTrajectory() {
      traj = new Float32Array(N_POINTS * 3);
      let x = 0.1, y = 0, z = 0;
      // Warm up onto the attractor (discard transient).
      for (let s = 0; s < WARMUP; s++) {
        const dx = SIGMA * (y - x);
        const dy = x * (RHO - z) - y;
        const dz = x * y - BETA * z;
        x += dx * DT; y += dy * DT; z += dz * DT;
      }
      // Record N points along the orbit, tracking the actual max
      // |p_centered| so we can scale to that exact value rather than
      // a conservative theoretical bound. The Lorenz orbit's true
      // bound is well below the naive bounding-box sphere (~33 vs 41),
      // and this measurement frees up that headroom for visible size.
      for (let s = 0; s < N_POINTS; s++) {
        const dx = SIGMA * (y - x);
        const dy = x * (RHO - z) - y;
        const dz = x * y - BETA * z;
        x += dx * DT; y += dy * DT; z += dz * DT;
        traj[s * 3]     = x;
        traj[s * 3 + 1] = y;
        traj[s * 3 + 2] = z;
      }
      // Rotate about the orbit's true centroid (not a guessed z = 25), so
      // the figure stays centred however it tumbles. Re-centre the cached
      // points once, then measure the bounding-sphere radius from there.
      for (let s = 0; s < N_POINTS * 3; s++) centroid[s % 3] += traj[s] / N_POINTS;
      let maxPSq = 0;
      for (let s = 0; s < N_POINTS; s++) {
        traj[s * 3]     -= centroid[0];
        traj[s * 3 + 1] -= centroid[1];
        traj[s * 3 + 2] -= centroid[2];
        const pSq = traj[s * 3] ** 2 + traj[s * 3 + 1] ** 2 + traj[s * 3 + 2] ** 2;
        if (pSq > maxPSq) maxPSq = pSq;
      }
      trajMaxP = Math.sqrt(maxPSq);
    }

    function step(t, c, r) {
      if (!traj) buildTrajectory();
      if (!chars || cols !== c || rows !== r) {
        cols = c;
        rows = r;
        chars = new Array(c * r);
        colors = new Array(c * r);
        density = new Float32Array(c * r);
        depthSum = new Float32Array(c * r);
      } else {
        density.fill(0);
        depthSum.fill(0);
      }

      // Three-axis Euler rotation (yaw → pitch → roll), each driven at
      // its own incommensurate frequency. Because the three periods
      // share no common multiple, the figure's orientation traces a
      // dense path through the rotation manifold — it tumbles freely
      // and never quite returns to the same view.
      //   yaw   — constant drift around the vertical
      //   pitch — sinusoidal nod, exposes top / bottom
      //   roll  — sinusoidal tilt around the view axis, breaks symmetry
      const yaw   = t * 0.00026;
      const pitch = Math.sin(t * 0.00017)  * 0.42;
      const roll  = Math.sin(t * 0.000115) * 0.30;
      const cY = Math.cos(yaw),   sY = Math.sin(yaw);
      const cP = Math.cos(pitch), sP = Math.sin(pitch);
      const cR = Math.cos(roll),  sR = Math.sin(roll);

      // Size in *pixels*, not cells: the orbit's bounding sphere spans
      // `fill` of the grid's shorter pixel side, so it can never clip at
      // any rotation, and x is scaled by the cell aspect so the butterfly
      // keeps its true proportions on tall monospace cells.
      const a = config.cellAspect;
      const halfRows = Math.min(rows, cols / a) / 2 * config.fill;
      const yScale = halfRows / trajMaxP;
      const xScale = yScale * a;
      const xCenter = cols / 2;
      const yCenter = rows / 2;
      radCols = halfRows * a;
      radRows = halfRows;

      for (let s = 0; s < N_POINTS; s++) {
        const px = traj[s * 3];
        const py = traj[s * 3 + 1];
        const pz = traj[s * 3 + 2];

        // Yaw around z
        const ax = px * cY - py * sY;
        const ay = px * sY + py * cY;
        const az = pz;
        // Pitch around x
        const dxp = ax;
        const dyp = ay * cP - az * sP;
        const dzp = ay * sP + az * cP;
        // Roll around y
        const bx =  dxp * cR + dzp * sR;
        const by =  dyp;
        const bz = -dxp * sR + dzp * cR;

        // Project (bx, bz) to screen; by is depth into the screen.
        const sx = (xCenter + bx * xScale) | 0;
        const sy = (yCenter - bz * yScale) | 0;
        if (sx >= 0 && sx < cols && sy >= 0 && sy < rows) {
          const i = sy * cols + sx;
          density[i] += 1;
          depthSum[i] += by;
        }
      }

      // Find depth range this frame so the color gradient stays high-contrast.
      let dMin = Infinity, dMax = -Infinity;
      for (let i = 0; i < density.length; i++) {
        if (density[i] === 0) continue;
        const d = depthSum[i] / density[i];
        if (d < dMin) dMin = d;
        if (d > dMax) dMax = d;
      }
      const dRange = (dMax - dMin) || 1;

      // Char from density; colour from a looping gradient palette. Position
      // along the palette = diagonal screen position + depth + slow time
      // drift, so the gradient sweeps through the figure as it tumbles.
      // Far points are washed toward white so depth still reads.
      const maxRamp = RAMP.length - 1;
      const drift = t * 0.00003;
      for (let i = 0; i < chars.length; i++) {
        const d = density[i];
        if (d === 0) {
          chars[i] = " ";
          colors[i] = "inherit";
          continue;
        }
        const v = Math.min(1, Math.log(1 + d) / 3);
        chars[i] = RAMP[Math.min(maxRamp, (v * maxRamp) | 0)];

        const avgDepth = depthSum[i] / d;
        const proximity = 1 - (avgDepth - dMin) / dRange; // 0=far, 1=near
        // position across the figure itself (0..1), not across the screen
        const fx = ((i % cols) - cols / 2) / (2 * radCols) + 0.5;
        const fy = (((i / cols) | 0) - rows / 2) / (2 * radRows) + 0.5;
        let u = 0.55 * fx + 0.3 * fy + 0.35 * proximity + drift;
        u -= Math.floor(u);
        colors[i] = paletteColor(u, proximity);
      }
      lastT = t;
    }

    function lorenzFrame(x, y, t, c, r) {
      if (t !== lastT || c !== cols || r !== rows) step(t, c, r);
      const i = y * c + x;
      return { char: chars[i], color: colors[i] };
    }
    lorenzFrame.configure = function (o) {
      Object.assign(config, o);
      lastT = -1; // force a re-step with the new geometry
    };
    return lorenzFrame;
  })();

  global.ASCIICanvas = { mount, lorenz };
})(window);
