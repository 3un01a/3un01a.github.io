/*
Gradient field — full-viewport animated pastel gradient rendered as living
ASCII, in raw WebGL (no dependencies).

The ASCII technique is adapted from living-ascii by yusen-dev (MIT License,
https://github.com/yusen-dev/living-ascii): hand-drawn 5×7 bitmap glyphs,
and stroke glyphs rasterised at 8 angles × 4 weights (equal ink at every
angle) that turn with the flow beneath them.

  Pass 1  CELLS — one fragment per character cell (a small render target).
          Samples the gradient field at the cell centre and measures the
          field's colour gradient there (structure tensor over R, G, B). Strokes run along the contour
          lines (perpendicular to the gradient), so as the blobs drift the
          glyphs turn with them. Where the field is flat (no clear contour)
          the cell falls back to a density ramp.
  Pass 2  DRAW — full resolution. The cell texture, linearly filtered, is
          the smooth gradient underneath; each cell picks a glyph and draws
          its strokes in a lightened tint of the cell colour.
*/

(function () {
  "use strict";

  // ---------------------------------------------------------------------
  // Tuning
  // ---------------------------------------------------------------------
  const PIXEL = 1.25;     // CSS px per glyph pixel → cells are 6.25×8.75 CSS px (12.5×17.5 device px on retina)
  const TRAIL = 8;        // pointer samples kept for the wake
  const TRAIL_LIFE = 0.9; // seconds for a wake sample to fade (1/e)
  const STRENGTH = 0.5;   // stroke opacity over the gradient (light strokes wash colour out)

  // ---------------------------------------------------------------------
  // Glyphs (5×7, last column + top/bottom row blank as letter spacing)
  // ---------------------------------------------------------------------
  const CELL_W = 5, CELL_H = 7, BINS = 8;
  const RAMP = " .:-+=o*#@";
  const FONT = {
    " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
    ".": [".....", ".....", ".....", ".....", ".....", "..#..", "....."],
    ":": [".....", ".....", "..#..", ".....", ".....", "..#..", "....."],
    "-": [".....", ".....", ".....", ".###.", ".....", ".....", "....."],
    "+": [".....", ".....", "..#..", ".###.", "..#..", ".....", "....."],
    "=": [".....", ".....", ".###.", ".....", ".###.", ".....", "....."],
    "o": [".....", ".....", "..##.", ".#..#", ".#..#", "..##.", "....."],
    "*": [".....", "..#..", "#.#.#", ".###.", "#.#.#", "..#..", "....."],
    "#": [".....", ".#.#.", "#####", ".#.#.", "#####", ".#.#.", "....."],
    "@": ["..##.", ".#..#", ".#.##", ".#.##", ".#...", "..###", "....."],
  };
  // [half length, target lit pixels], light → heavy. living-ascii goes up to
  // 14 lit px, which reads as a line only at 1:1 scale; scaled up to 2 CSS
  // px per glyph pixel, heavy weights turn into blocks, so ours stay thin
  // and grow in length instead.
  const WEIGHTS = [[1.0, 2], [1.6, 3], [2.6, 4], [3.6, 5]];

  function strokeGlyph(theta, halfLen, halfThick) {
    const rows = [];
    const dx = Math.cos(theta), dy = Math.sin(theta);
    const cx = 1.5, cy = 3.5;
    for (let y = 0; y < CELL_H; y++) {
      let row = "";
      for (let x = 0; x < CELL_W; x++) {
        let hit = 0;
        if (x !== CELL_W - 1 && y !== 0) {
          for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
            const px = x + (sx + 0.5) / 4 - cx, py = y + (sy + 0.5) / 4 - cy;
            const along = px * dx + py * dy, across = Math.abs(-px * dy + py * dx);
            if (across <= halfThick && Math.abs(along) <= halfLen) hit++;
          }
        }
        row += hit >= 5 ? "#" : ".";
      }
      rows.push(row); // row 0 = bottom (y up), matching GL texture rows
    }
    return rows;
  }

  const litCount = (rows) => rows.join("").split("#").length - 1;

  // Pick the stroke that lights closest to `target` pixels while still
  // reading as a line, so every angle of a weight carries equal ink.
  function fitStroke(theta, halfLen, target) {
    let best = null, bestCost = Infinity;
    for (let hl = 0.8; hl <= 4.6; hl += 0.1) {
      for (let ht = 0.2; ht <= hl * 0.5; ht += 0.05) {
        const g = strokeGlyph(theta, hl, ht);
        const cost = Math.abs(litCount(g) - target) * 10 + Math.abs(hl - halfLen) + ht * 0.1;
        if (cost < bestCost) { best = g; bestCost = cost; }
      }
    }
    return best;
  }

  // One strip of glyphs; R = glyph mask.
  function buildAtlas() {
    const glyphs = [];
    for (const ch of RAMP) glyphs.push(FONT[ch].slice().reverse()); // font rows are top-down
    for (const [hl, target] of WEIGHTS) {
      for (let b = 0; b < BINS; b++) glyphs.push(fitStroke((b / BINS) * Math.PI, hl, target));
    }
    const W = CELL_W * glyphs.length;
    const data = new Uint8Array(W * CELL_H * 4);
    glyphs.forEach((g, gi) => {
      for (let y = 0; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++) {
        const o = (y * W + gi * CELL_W + x) * 4;
        data[o] = g[y][x] === "#" ? 255 : 0;
        data[o + 3] = 255;
      }
    });
    return { data, width: W, count: glyphs.length };
  }

  // ---------------------------------------------------------------------
  // Shaders
  // ---------------------------------------------------------------------
  const VERT = "attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }";

  const FIELD_GLSL = `
    uniform float uTime;
    uniform vec2  uRes;
    // Pointer interaction, all in field units (viewport heights, y up).
    // uTrail[i] = (x, y, vx, vy) of recent pointer samples, uTrailS[i] their
    // fading strength; uMouse = (x, y, presence) for the resting lens.
    uniform vec4  uTrail[${TRAIL}];
    uniform float uTrailS[${TRAIL}];
    uniform vec3  uMouse;
    // Fluid mode: offset map from the fluid sim (viewport heights), sampled
    // in viewport uv. When off, the procedural interact() is used instead.
    uniform sampler2D uOffset;
    uniform float uFluid;

    // Gradient (Perlin-style) noise: smooth, no value-noise grid grain.
    vec2 hash2(vec2 p) {
      p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
      return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
    }
    float gnoise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);         // quintic fade
      return mix(mix(dot(hash2(i), f),                 dot(hash2(i + vec2(1, 0)), f - vec2(1, 0)), u.x),
                 mix(dot(hash2(i + vec2(0, 1)), f - vec2(0, 1)), dot(hash2(i + vec2(1, 1)), f - vec2(1, 1)), u.x), u.y);
    }
    float fbm(vec2 p) {
      float a = 0.5, s = 0.0;
      for (int i = 0; i < 3; i++) {
        s += a * gnoise(p);
        p = mat2(1.6, 1.2, -1.2, 1.6) * p;                        // rotate + scale each octave
        a *= 0.5;
      }
      return s;
    }
    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

    // Blob weight with a sharpness factor: where blobs meet, the nearer one
    // dominates, so colours stay pure and meet along flowing edges instead
    // of averaging into grey.
    const float SHARP = 2.2;
    vec3 blob(vec2 q, vec2 c, float r, vec3 col, inout float wsum) {
      vec2 d = q - c;
      float w = exp(-SHARP * dot(d, d) / (r * r));
      wsum += w;
      return col * w;
    }

    // Stir the liquid: each recent pointer sample drags the colour along its
    // velocity and spins a vortex on either side of its path (a counter-
    // rotating wake, like a finger through water); both fade as the sample
    // ages. A soft lens under the resting cursor magnifies the colour.
    vec2 interact(vec2 p) {
      for (int i = 0; i < ${TRAIL}; i++) {
        float s = uTrailS[i];
        if (s <= 0.0) continue;
        vec4 tr = uTrail[i];
        vec2 d = p - tr.xy;
        float f = s * exp(-dot(d, d) / (0.18 * 0.18));
        vec2 v = tr.zw;
        p -= v * f * 0.10;                                        // drag
        float side = sign(d.x * v.y - d.y * v.x);                   // which side of the path
        float a = f * min(length(v), 3.0) * 0.55 * side;            // swirl
        float ca = cos(a), sa = sin(a);
        p = tr.xy + mat2(ca, sa, -sa, ca) * (p - tr.xy);
      }
      vec2 dm = p - uMouse.xy;
      float lens = uMouse.z * exp(-dot(dm, dm) / (0.22 * 0.22));
      return uMouse.xy + dm * (1.0 - 0.18 * lens);
    }

    // p is in units of viewport height
    vec3 field(vec2 p) {
      if (uFluid > 0.5) p += texture2D(uOffset, vec2(p.x * uRes.y / uRes.x, p.y)).xy;
      else p = interact(p);
      float t = uTime * 0.06;
      float aspect = uRes.x / uRes.y;

      // Liquid: two-level domain warp (noise bends the coordinates, then
      // noise of the bent coordinates bends them again) — reads as marbled,
      // viscous flow rather than a wobble.
      vec2 s = p * 1.1;
      vec2 q = vec2(fbm(s + vec2(0.0, t)),             fbm(s + vec2(5.2, 1.3) - t * 0.8));
      vec2 r = vec2(fbm(s + 2.4 * q + vec2(1.7, 9.2) + t * 0.6),
                    fbm(s + 2.4 * q + vec2(8.3, 2.8) - t * 0.5));
      vec2 w = p + 0.55 * r;

      float tb = uTime * 0.05;
      float wsum = 0.02;                                           // near-zero neutral base
      vec3 col = vec3(0.92, 0.93, 0.98) * wsum;
      col += blob(w, vec2(aspect * (0.25 + 0.20 * sin(tb * 0.71)),       0.55 + 0.35 * cos(tb * 0.53)),       0.48, vec3(0.04, 0.34, 1.00), wsum); // electric blue
      col += blob(w, vec2(aspect * (0.62 + 0.30 * sin(tb * 0.43 + 1.7)), 0.70 + 0.25 * sin(tb * 0.61 + 0.4)), 0.40, vec3(0.00, 0.86, 1.00), wsum); // cyan
      col += blob(w, vec2(aspect * (0.45 + 0.30 * cos(tb * 0.37 + 2.1)), 0.35 + 0.25 * sin(tb * 0.47 + 2.6)), 0.38, vec3(1.00, 0.16, 0.60), wsum); // hot pink
      col += blob(w, vec2(aspect * (0.85 + 0.15 * sin(tb * 0.29 + 4.0)), 0.20 + 0.20 * cos(tb * 0.33 + 1.1)), 0.32, vec3(1.00, 0.50, 0.12), wsum); // orange
      col += blob(w, vec2(aspect * (0.55 + 0.35 * sin(tb * 0.23 + 3.3)), 0.50 + 0.35 * cos(tb * 0.27 + 5.0)), 0.16, vec3(0.98, 0.97, 1.00), wsum); // white highlight
      col += blob(w, vec2(aspect * (0.10 + 0.15 * cos(tb * 0.41 + 0.9)), 0.10 + 0.20 * sin(tb * 0.39 + 3.9)), 0.36, vec3(0.42, 0.20, 1.00), wsum); // violet
      col /= wsum;
      return clamp(mix(vec3(luma(col)), col, 1.45), 0.0, 1.0);    // saturation lift
    }
  `;

  // 4×4 ordered-dither threshold in [0, 1). Used to spread glyph transitions
  // across neighbouring cells so rotation/weight changes read as gradual,
  // instead of whole bands of cells flipping at once.
  const BAYER_GLSL = `
    float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
    float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
  `;

  const CELLS_FRAG = `
    precision highp float;
    ${FIELD_GLSL}
    ${BAYER_GLSL}
    uniform vec2 uCell;      // cell size, device px

    void main() {
      vec2 centre = gl_FragCoord.xy * uCell;            // gl_FragCoord = cell index + 0.5
      vec2 p = centre / uRes.y;
      vec3 c = field(p);

      // Colour gradient over ±1.5 cells, combined across R, G and B with a
      // structure tensor (doubled-angle sum), so hue changes of similar
      // brightness — blue meeting pink — still register as an edge.
      float e = 1.5 * uCell.x / uRes.y;
      vec3 dx = (field(p + vec2(e, 0.0)) - field(p - vec2(e, 0.0))) / (2.0 * e);
      vec3 dy = (field(p + vec2(0.0, e)) - field(p - vec2(0.0, e))) / (2.0 * e);
      float jxx = dot(dx, dx), jyy = dot(dy, dy), jxy = dot(dx, dy);
      float gradAngle = 0.5 * atan(2.0 * jxy, jxx - jyy);
      float mag = sqrt(jxx + jyy);

      // strokes follow the contour: perpendicular to the gradient, folded to [0, π)
      float theta = mod(gradAngle + 1.5707963, 3.14159265);
      float bin = mod(floor(theta / (3.14159265 / 8.0) + bayer4(gl_FragCoord.xy - 0.5)), 8.0);
      float conf = smoothstep(0.04, 0.25, mag);

      // a: bin in the top 3 bits' worth, confidence in the remainder
      gl_FragColor = vec4(c, (bin + 0.9 * conf) / 8.0);
    }
  `;

  const DRAW_FRAG = `
    precision highp float;
    uniform sampler2D uCells, uAtlas;
    uniform vec2  uCell, uGrid;
    uniform float uCount, uRampLen, uStrength;
    // Overlay layer (e.g. the attractor): its own glyph grid, top-down.
    // R = glyph index into uOvAtlas (0 = empty), G = depth (0 far … 1 near).
    uniform sampler2D uOv, uOvAtlas;
    uniform vec2  uOvCell, uOvGrid;   // overlay cell size (device px), grid size
    uniform float uOvGlyphs, uOvOn, uCanvasH;
    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    ${BAYER_GLSL}

    // Ink for an overlay glyph: the complementary hue of the backdrop behind
    // it, with lightness flipped against the backdrop's — deep ink on bright
    // areas, pale ink on mid-tone saturated ones (complements of equal
    // brightness blur together at glyph size). Far glyphs step toward the
    // backdrop's tone so depth reads.
    vec3 complementInk(vec3 bg, float near) {
      float mx = max(bg.r, max(bg.g, bg.b)), mn = min(bg.r, min(bg.g, bg.b));
      vec3 comp = vec3(mx + mn) - bg;                 // exact hue + 180°, same chroma
      float cmx = max(comp.r, max(comp.g, comp.b)), cmn = min(comp.r, min(comp.g, comp.b));
      vec3 hue = cmx - cmn > 0.04 ? (comp - cmn) / (cmx - cmn) : vec3(0.35, 0.25, 1.0); // greys → indigo
      float step = 2.0 - min(2.0, floor(near * 3.0));  // 0 near … 2 far
      float L = luma(bg) > 0.62 ? 0.26 + 0.08 * step : 0.80 - 0.09 * step;
      float C = (1.0 - abs(2.0 * L - 1.0)) * 0.92;     // HSL chroma at S = 92%
      return clamp(vec3(L) + C * (hue - 0.5), 0.0, 1.0);
    }

    void main() {
      vec2 fc = gl_FragCoord.xy;
      vec2 cell = floor(fc / uCell);
      vec2 local = fract(fc / uCell);

      vec4 texel = texture2D(uCells, (cell + 0.5) / uGrid);   // exact cell value
      vec3 base = texture2D(uCells, fc / (uCell * uGrid)).rgb; // smooth (bilinear) field
      vec3 c = texel.rgb;
      float l = luma(c);

      float pk = texel.a * 8.0;
      float bin = floor(pk + 0.01);
      float conf = clamp(fract(pk + 0.01) / 0.9, 0.0, 1.0);

      // Brighter cells get heavier strokes (strokes are light on a light field,
      // so the white highlights grow into dense texture; saturated colour
      // pools stay finer).
      float v = smoothstep(0.30, 0.95, l);
      float idx;
      if (conf > 0.3) {
        float weight = clamp(floor(v * 3.6 + bayer4(cell)), 0.0, 3.0);
        idx = uRampLen + weight * 8.0 + bin;
      } else {
        // flat areas (blob centres): density ramp from '.' up to 'o' — never
        // blank, and never the heavy '#'/'@' that turn whites into blocks
        idx = 1.0 + floor(pow(v, 1.3) * 5.99);
      }
      float m = texture2D(uAtlas, vec2((idx + local.x) / uCount, local.y)).r;

      // Strokes: the cell's own hue lifted toward white, laid over the
      // smooth gradient. (living-ascii also darkens the gaps so each cell
      // averages back to the source; at this cell size that reads as a
      // mosaic of squares, so the gaps are left as the clean gradient.)
      float mx = max(c.r, max(c.g, c.b));
      vec3 ink = mix(c / max(mx, 1e-4), vec3(1.0), 0.4);
      vec3 col = mix(base, ink, m * uStrength);

      if (uOvOn > 0.5) {
        vec2 tl = vec2(fc.x, uCanvasH - fc.y);           // top-left origin
        vec2 oc = floor(tl / uOvCell);
        vec4 ov = texture2D(uOv, (oc + 0.5) / uOvGrid);
        float g = floor(ov.r * 255.0 + 0.5);
        if (g > 0.5) {
          vec2 ol = fract(tl / uOvCell);
          float a = texture2D(uOvAtlas, vec2((g + ol.x) / uOvGlyphs, ol.y)).a;
          // backdrop colour at the overlay cell's centre, from the cell pass
          vec2 centre = (oc + 0.5) * uOvCell;
          vec3 bg = texture2D(uCells, vec2(centre.x, uCanvasH - centre.y) / (uCell * uGrid)).rgb;
          col = mix(col, complementInk(bg, ov.g), a);
        }
      }
      gl_FragColor = vec4(col, 1.0);
    }
  `;

  // ---------------------------------------------------------------------
  // WebGL plumbing
  // ---------------------------------------------------------------------
  function program(gl, fsSrc) {
    const p = gl.createProgram();
    [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fsSrc]].forEach(function (pair) {
      const s = gl.createShader(pair[0]);
      gl.shaderSource(s, pair[1]);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    });
    gl.bindAttribLocation(p, 0, "aPos");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(p, i).name;
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p: p, u: u };
  }

  function texture(gl, filter) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  // ---------------------------------------------------------------------
  // Fluid simulation (WebGL2) — Jos Stam's "stable fluids" on the GPU.
  //
  // A velocity field on a coarse grid (~128 cells tall) is, every frame:
  // given vorticity confinement (keeps small eddies spinning), made
  // divergence-free with a Jacobi pressure solve (the fluid can't compress,
  // so it pushes aside and curls back around the pointer), and advected by
  // itself (momentum). The pointer injects force as a Gaussian splat.
  //
  // The gradient is made to *move with* that fluid by advecting an offset
  // map: offset(x) says where the colour now at x came from, so the field is
  // drawn at x + offset(x). Each step carries the map along the flow, then
  // relaxes it toward zero so stirred colour slowly settles back.
  //
  // Velocity is in grid cells per second; offsets are in field units
  // (viewport heights).
  // ---------------------------------------------------------------------
  const FLUID = {
    SIM_H: 128,          // grid cells across the viewport height
    PRESSURE_ITERS: 20,  // Jacobi iterations (more = stiffer, less compressible)
    CURL: 28,            // vorticity confinement strength (swirliness)
    VEL_DISSIPATION: 0.9,// velocity decay per second (viscosity-ish)
    RELAX: 2.2,          // seconds for stirred colour to settle back (1/e)
    SPLAT_RADIUS: 0.025, // pointer force radius, in viewport heights
    SPLAT_GAIN: 0.6,     // pointer velocity → injected fluid velocity
  };

  const FLUID_FRAG = {
    curl: `
      precision highp float;
      uniform sampler2D uV; uniform vec2 uT;
      void main() {
        vec2 uv = gl_FragCoord.xy * uT;
        float L = texture2D(uV, uv - vec2(uT.x, 0.0)).y;
        float R = texture2D(uV, uv + vec2(uT.x, 0.0)).y;
        float B = texture2D(uV, uv - vec2(0.0, uT.y)).x;
        float T = texture2D(uV, uv + vec2(0.0, uT.y)).x;
        gl_FragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
      }`,
    vorticity: `
      precision highp float;
      uniform sampler2D uV, uC; uniform vec2 uT; uniform float uCurl, uDt;
      void main() {
        vec2 uv = gl_FragCoord.xy * uT;
        float L = texture2D(uC, uv - vec2(uT.x, 0.0)).x;
        float R = texture2D(uC, uv + vec2(uT.x, 0.0)).x;
        float B = texture2D(uC, uv - vec2(0.0, uT.y)).x;
        float T = texture2D(uC, uv + vec2(0.0, uT.y)).x;
        float C = texture2D(uC, uv).x;
        vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
        force /= length(force) + 1e-4;
        force *= uCurl * C;
        force.y *= -1.0;
        vec2 v = texture2D(uV, uv).xy + force * uDt;
        gl_FragColor = vec4(clamp(v, -1000.0, 1000.0), 0.0, 1.0);
      }`,
    divergence: `
      precision highp float;
      uniform sampler2D uV; uniform vec2 uT;
      void main() {
        vec2 uv = gl_FragCoord.xy * uT;
        vec2 C = texture2D(uV, uv).xy;
        float L = texture2D(uV, uv - vec2(uT.x, 0.0)).x;
        float R = texture2D(uV, uv + vec2(uT.x, 0.0)).x;
        float B = texture2D(uV, uv - vec2(0.0, uT.y)).y;
        float T = texture2D(uV, uv + vec2(0.0, uT.y)).y;
        // solid walls at the viewport edges: reflect the normal component
        if (uv.x - uT.x < 0.0) L = -C.x;
        if (uv.x + uT.x > 1.0) R = -C.x;
        if (uv.y - uT.y < 0.0) B = -C.y;
        if (uv.y + uT.y > 1.0) T = -C.y;
        gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
      }`,
    scale: `
      precision highp float;
      uniform sampler2D uSrc; uniform vec2 uT; uniform float uK;
      void main() { gl_FragColor = uK * texture2D(uSrc, gl_FragCoord.xy * uT); }`,
    pressure: `
      precision highp float;
      uniform sampler2D uP, uD; uniform vec2 uT;
      void main() {
        vec2 uv = gl_FragCoord.xy * uT;
        float L = texture2D(uP, uv - vec2(uT.x, 0.0)).x;
        float R = texture2D(uP, uv + vec2(uT.x, 0.0)).x;
        float B = texture2D(uP, uv - vec2(0.0, uT.y)).x;
        float T = texture2D(uP, uv + vec2(0.0, uT.y)).x;
        float div = texture2D(uD, uv).x;
        gl_FragColor = vec4(0.25 * (L + R + B + T - div), 0.0, 0.0, 1.0);
      }`,
    gradient: `
      precision highp float;
      uniform sampler2D uP, uV; uniform vec2 uT;
      void main() {
        vec2 uv = gl_FragCoord.xy * uT;
        float L = texture2D(uP, uv - vec2(uT.x, 0.0)).x;
        float R = texture2D(uP, uv + vec2(uT.x, 0.0)).x;
        float B = texture2D(uP, uv - vec2(0.0, uT.y)).x;
        float T = texture2D(uP, uv + vec2(0.0, uT.y)).x;
        vec2 v = texture2D(uV, uv).xy - vec2(R - L, T - B);
        gl_FragColor = vec4(v, 0.0, 1.0);
      }`,
    advectVelocity: `
      precision highp float;
      uniform sampler2D uV; uniform vec2 uT; uniform float uDt, uDiss;
      void main() {
        vec2 uv = gl_FragCoord.xy * uT;
        vec2 back = uv - uDt * texture2D(uV, uv).xy * uT;      // semi-Lagrangian
        gl_FragColor = vec4(texture2D(uV, back).xy / (1.0 + uDiss * uDt), 0.0, 1.0);
      }`,
    advectOffset: `
      precision highp float;
      uniform sampler2D uV, uO; uniform vec2 uT; uniform float uDt, uCellH, uKeep;
      void main() {
        vec2 uv = gl_FragCoord.xy * uT;
        vec2 v = texture2D(uV, uv).xy;
        vec2 back = uv - uDt * v * uT;
        // M(x) = x + o(x) is carried by the flow: M'(x) = M(x − v·dt)
        // ⇒ o'(x) = o(x − v·dt) − v·dt  (v converted to viewport heights)
        vec2 o = texture2D(uO, back).xy - uDt * v * uCellH;
        gl_FragColor = vec4(o * uKeep, 0.0, 1.0);
      }`,
    splat: `
      precision highp float;
      uniform sampler2D uSrc; uniform vec2 uT, uPoint, uForce; uniform float uAspect, uRadius;
      void main() {
        vec2 uv = gl_FragCoord.xy * uT;
        vec2 d = uv - uPoint;
        d.x *= uAspect;                                          // round splat
        vec2 add = uForce * exp(-dot(d, d) / (uRadius * uRadius));
        gl_FragColor = vec4(texture2D(uSrc, uv).xy + add, 0.0, 1.0);
      }`,
  };

  function createFluid(gl) {
    if (!(typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext)) return null;
    if (!gl.getExtension("EXT_color_buffer_float")) return null;

    const progs = {};
    for (const k in FLUID_FRAG) progs[k] = program(gl, FLUID_FRAG[k]);

    function target(w, h) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      return ok ? { tex: tex, fbo: fbo } : null;
    }
    function doubleTarget(w, h) {
      const a = target(w, h), b = target(w, h);
      if (!a || !b) return null;
      return { read: a, write: b, swap: function () { const t = this.read; this.read = this.write; this.write = t; } };
    }

    let W = 0, H = 0, vel, offset, pres, div, curl;
    function resize(aspect) {
      const h = FLUID.SIM_H, w = Math.max(8, Math.round(h * aspect));
      if (w === W && h === H) return true;
      W = w; H = h;
      vel = doubleTarget(W, H); offset = doubleTarget(W, H); pres = doubleTarget(W, H);
      div = target(W, H); curl = target(W, H);
      return !!(vel && offset && pres && div && curl);
    }

    // run a fluid program into a target; binds textures to units 0..n
    function run(name, out, tex, uniforms) {
      const pr = progs[name];
      gl.useProgram(pr.p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
      gl.viewport(0, 0, W, H);
      let unit = 0;
      for (const k in tex) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex[k]);
        gl.uniform1i(pr.u[k], unit++);
      }
      gl.uniform2f(pr.u.uT, 1 / W, 1 / H);
      for (const k in uniforms) {
        const v = uniforms[k];
        if (pr.u[k] == null) continue;
        if (typeof v === "number") gl.uniform1f(pr.u[k], v);
        else gl.uniform2f(pr.u[k], v[0], v[1]);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // splat: point in uv (0..1, y up), force in grid cells / second
    function step(dt, splat) {
      if (splat) {
        run("splat", vel.write, { uSrc: vel.read.tex }, {
          uPoint: splat.point, uForce: splat.force, uAspect: W / H, uRadius: FLUID.SPLAT_RADIUS,
        });
        vel.swap();
      }
      run("curl", curl, { uV: vel.read.tex });
      run("vorticity", vel.write, { uV: vel.read.tex, uC: curl.tex }, { uCurl: FLUID.CURL, uDt: dt });
      vel.swap();
      run("divergence", div, { uV: vel.read.tex });
      run("scale", pres.write, { uSrc: pres.read.tex }, { uK: 0.8 }); // warm-start, decayed
      pres.swap();
      for (let i = 0; i < FLUID.PRESSURE_ITERS; i++) {
        run("pressure", pres.write, { uP: pres.read.tex, uD: div.tex });
        pres.swap();
      }
      run("gradient", vel.write, { uP: pres.read.tex, uV: vel.read.tex });
      vel.swap();
      run("advectVelocity", vel.write, { uV: vel.read.tex }, { uDt: dt, uDiss: FLUID.VEL_DISSIPATION });
      vel.swap();
      run("advectOffset", offset.write, { uV: vel.read.tex, uO: offset.read.tex }, {
        uDt: dt, uCellH: 1 / H, uKeep: Math.exp(-dt / FLUID.RELAX),
      });
      offset.swap();
    }

    return {
      resize: resize,
      step: step,
      offsetTex: function () { return offset.read.tex; },
      cellsPerHeight: function () { return H; },
    };
  }

  function start() {
    const canvas = document.createElement("canvas");
    canvas.className = "gradient-field";
    canvas.setAttribute("aria-hidden", "true");
    document.body.prepend(canvas);

    // WebGL2 when available (needed for the fluid sim's float targets);
    // the GLSL ES 1.0 shaders run unchanged on either.
    const glOpts = { antialias: false, alpha: false };
    const gl = canvas.getContext("webgl2", glOpts) || canvas.getContext("webgl", glOpts);
    if (!gl) {
      canvas.remove();
      document.documentElement.classList.add("no-webgl");
      return;
    }

    const cellsProg = program(gl, CELLS_FRAG);
    const drawProg = program(gl, DRAW_FRAG);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const atlas = buildAtlas();
    const atlasTex = texture(gl, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, atlas.width, CELL_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, atlas.data);

    // Cell render target: linear filtering gives the smooth base for free,
    // and sampling exactly at a texel centre still returns the exact cell.
    const cellTex = texture(gl, gl.LINEAR);
    const fbo = gl.createFramebuffer();

    const st = { cols: 0, rows: 0, cw: 0, ch: 0, dpr: 1 };

    // ---- Overlay layer -------------------------------------------------
    // A page script (attractor.js) supplies a glyph grid each frame; it is
    // drawn here, in the same pass, so glyph colours can be derived from the
    // exact backdrop colour on the GPU with no read-back.
    const ov = { on: false, cols: 0, rows: 0, cellW: 0, cellH: 0, glyphs: "", font: "", atlasDpr: 0 };
    const ovTex = texture(gl, gl.NEAREST);
    const ovAtlasTex = texture(gl, gl.LINEAR);

    function buildOverlayAtlas() {
      const gw = Math.ceil(ov.cellW * st.dpr), gh = Math.ceil(ov.cellH * st.dpr);
      const c = document.createElement("canvas");
      c.width = gw * ov.glyphs.length;
      c.height = gh;
      const x = c.getContext("2d");
      x.font = ov.font.replace(/(\d+(?:\.\d+)?)px/, function (_, n) { return n * st.dpr + "px"; });
      x.fillStyle = "#fff";
      x.textAlign = "center";
      x.textBaseline = "middle";
      for (let i = 1; i < ov.glyphs.length; i++) x.fillText(ov.glyphs[i], i * gw + gw / 2, gh / 2);
      gl.bindTexture(gl.TEXTURE_2D, ovAtlasTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      ov.atlasDpr = st.dpr;
    }

    window.GradientField = {
      // cols/rows: overlay grid; cellW/cellH: cell size in CSS px;
      // glyphs: string, index 0 = empty; font: CSS font shorthand in px.
      configureOverlay: function (o) {
        Object.assign(ov, o, { on: true });
        buildOverlayAtlas();
      },
      // data: Uint8Array(cols * rows * 4), rows top-down; R = glyph index, G = depth.
      updateOverlay: function (data) {
        gl.bindTexture(gl.TEXTURE_2D, ovTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ov.cols, ov.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      },
    };
    let fluid = null;  // set up below, once the canvas has its size
    // A 1×1 stand-in for the fluid offset map when the sim is off, so the
    // cell pass's sampler never points at a texture it's rendering into.
    const blankTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, blankTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));

    // Size the drawing buffer from the canvas's *displayed* size, so it
    // always matches what CSS lays out (scrollbars, mobile toolbars, zoom).
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (w === canvas.width && h === canvas.height && st.cols) return false;
      canvas.width = w;
      canvas.height = h;
      // Fractional on purpose: rounding to whole device px would snap 1.25
      // and 1.5 to the same size on retina. Nearest-sampling keeps glyphs
      // crisp; glyph pixels just alternate between neighbouring widths.
      const px = Math.max(1, PIXEL * dpr);
      st.dpr = dpr;
      st.cw = CELL_W * px;
      st.ch = CELL_H * px;
      st.cols = Math.ceil(canvas.width / st.cw);
      st.rows = Math.ceil(canvas.height / st.ch);
      if (ov.on && ov.atlasDpr !== dpr) buildOverlayAtlas();
      gl.bindTexture(gl.TEXTURE_2D, cellTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, st.cols, st.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cellTex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (fluid && !fluid.resize(canvas.width / canvas.height)) fluid = null;
      return true;
    }
    resize();

    // Real fluid when WebGL2 + float render targets are available (and the
    // visitor hasn't asked for reduced motion); else the procedural stir.
    if (!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      fluid = createFluid(gl);
      if (fluid && !fluid.resize(canvas.width / canvas.height)) fluid = null;
    }
    // Which interaction path is live (handy when debugging in devtools).
    document.documentElement.dataset.gradient = fluid ? "fluid" : "procedural";

    const t0 = performance.now() - Math.random() * 600000; // new composition each visit

    // ---- Pointer → liquid ---------------------------------------------
    // Pointer position is smoothed, its velocity measured, and a sample is
    // dropped into a small ring buffer every ~50ms; the shader fades each
    // sample by age, so the stirred liquid relaxes back over ~1s.
    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ptr = { x: 0, y: 0, sx: 0, sy: 0, vx: 0, vy: 0, has: false, presence: 0, lastT: 0, lastDrop: 0 };
    const trail = new Float32Array(TRAIL * 4);
    const trailBorn = new Float64Array(TRAIL).fill(-1e9);
    const trailS = new Float32Array(TRAIL);
    let trailHead = 0;
    function toField(clientX, clientY) {
      // CSS px → field units (viewport heights, origin bottom-left, y up)
      const h = canvas.clientHeight || window.innerHeight;
      return [clientX / h, (h - clientY) / h];
    }
    if (!reduceMotion) {
      window.addEventListener("pointermove", function (e) {
        const f = toField(e.clientX, e.clientY);
        ptr.x = f[0]; ptr.y = f[1];
        if (!ptr.has) { ptr.sx = ptr.x; ptr.sy = ptr.y; ptr.has = true; }
      }, { passive: true });
      document.addEventListener("pointerleave", function () { ptr.has = false; });
      window.addEventListener("blur", function () { ptr.has = false; });
    }
    function updatePointer(now) {
      const dt = ptr.lastT ? Math.min(0.05, (now - ptr.lastT) / 1000) : 0.016;
      ptr.lastT = now;
      // presence eases in on hover, out when the pointer leaves
      ptr.presence += ((ptr.has ? 1 : 0) - ptr.presence) * Math.min(1, dt * 4);
      if (ptr.has) {
        const k = Math.min(1, dt * 18);                 // position smoothing
        const nx = ptr.sx + (ptr.x - ptr.sx) * k, ny = ptr.sy + (ptr.y - ptr.sy) * k;
        const vx = (nx - ptr.sx) / Math.max(dt, 1e-3), vy = (ny - ptr.sy) / Math.max(dt, 1e-3);
        ptr.vx += (vx - ptr.vx) * Math.min(1, dt * 12);  // velocity smoothing
        ptr.vy += (vy - ptr.vy) * Math.min(1, dt * 12);
        ptr.sx = nx; ptr.sy = ny;
        if (now - ptr.lastDrop > 50 && Math.hypot(ptr.vx, ptr.vy) > 0.02) {
          const o = trailHead * 4;
          trail[o] = ptr.sx; trail[o + 1] = ptr.sy; trail[o + 2] = ptr.vx; trail[o + 3] = ptr.vy;
          trailBorn[trailHead] = now;
          trailHead = (trailHead + 1) % TRAIL;
          ptr.lastDrop = now;
        }
      } else {
        ptr.vx *= 0.9; ptr.vy *= 0.9;
      }
      for (let i = 0; i < TRAIL; i++) {
        const age = (now - trailBorn[i]) / 1000;
        trailS[i] = age < TRAIL_LIFE * 4 ? Math.exp(-age / TRAIL_LIFE) : 0;
      }
    }

    let lastDraw = 0;
    function draw(now) {
      const t = (now - t0) / 1000;

      const dtSec = lastDraw ? Math.min(1 / 30, (now - lastDraw) / 1000) : 1 / 60;
      lastDraw = now;
      updatePointer(now);

      if (fluid) {
        let splat = null;
        const speed = Math.hypot(ptr.vx, ptr.vy);
        if (ptr.has && speed > 0.01) {
          const aspect = canvas.width / canvas.height;
          const cells = fluid.cellsPerHeight();
          splat = {
            point: [ptr.sx / aspect, ptr.sy],
            force: [ptr.vx * cells * FLUID.SPLAT_GAIN, ptr.vy * cells * FLUID.SPLAT_GAIN],
          };
        }
        fluid.step(dtSec, splat);
      }

      // pass 1: cells
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, st.cols, st.rows);
      gl.useProgram(cellsProg.p);
      gl.uniform4fv(cellsProg.u["uTrail[0]"], trail);
      gl.uniform1fv(cellsProg.u["uTrailS[0]"], trailS);
      gl.uniform3f(cellsProg.u.uMouse, ptr.sx, ptr.sy, fluid ? 0 : ptr.presence);
      gl.uniform1f(cellsProg.u.uFluid, fluid ? 1 : 0);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, fluid ? fluid.offsetTex() : blankTex);
      gl.uniform1i(cellsProg.u.uOffset, 4);
      gl.uniform1f(cellsProg.u.uTime, t);
      gl.uniform2f(cellsProg.u.uRes, canvas.width, canvas.height);
      gl.uniform2f(cellsProg.u.uCell, st.cw, st.ch);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // pass 2: draw
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(drawProg.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, cellTex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.uniform1i(drawProg.u.uCells, 0);
      gl.uniform1i(drawProg.u.uAtlas, 1);
      gl.uniform2f(drawProg.u.uCell, st.cw, st.ch);
      gl.uniform2f(drawProg.u.uGrid, st.cols, st.rows);
      gl.uniform1f(drawProg.u.uCount, atlas.count);
      gl.uniform1f(drawProg.u.uRampLen, RAMP.length);
      gl.uniform1f(drawProg.u.uStrength, STRENGTH);
      gl.uniform1f(drawProg.u.uCanvasH, canvas.height);
      gl.uniform1f(drawProg.u.uOvOn, ov.on ? 1 : 0);
      if (ov.on) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, ovTex);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, ovAtlasTex);
        gl.uniform1i(drawProg.u.uOv, 2);
        gl.uniform1i(drawProg.u.uOvAtlas, 3);
        gl.uniform2f(drawProg.u.uOvCell, ov.cellW * st.dpr, ov.cellH * st.dpr);
        gl.uniform2f(drawProg.u.uOvGrid, ov.cols, ov.rows);
        gl.uniform1f(drawProg.u.uOvGlyphs, ov.glyphs.length);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function onResize() {
      if (resize()) draw(performance.now()); // repaint now, no blank frame
    }
    if ("ResizeObserver" in window) new ResizeObserver(onResize).observe(canvas);
    window.addEventListener("resize", onResize); // also catches DPR-only changes
    if (reduce) {
      draw(performance.now());
      return;
    }

    // Every display frame (60/120 Hz): time is continuous, so a higher
    // refresh rate is simply smoother motion.
    let raf = 0;
    function loop(now) {
      raf = requestAnimationFrame(loop);
      draw(now);
    }
    raf = requestAnimationFrame(loop);
    document.addEventListener("visibilitychange", function () {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(loop);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
