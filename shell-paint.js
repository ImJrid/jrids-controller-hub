// All coordinates are in the original 1536 x 1024 PNGs. Their alpha channel
// supplies the silhouette. Paths below only exclude controls, seams and inserts.
const ShellPaint = (() => {
  const width = 1536, height = 1024;
  const blossomBase = '#FFFFFF';
  const midtones = { ps4: 42, ps5: 216, xbox: 48 };
  // Ellipses measured separately on each original. The well is slightly
  // offset from the rubber cap. Keep the dark clearance between them intact.
  const sticks = {
    ps4: { ringMid: 73, capMid: 69, sides: [
      { ring: [528,560,151,161], well: [528,548,101.8,104.3], cap: [528.4,547.6,91.5,93.2] },
      { ring: [1010,560,151,161], well: [1010,548,101.7,104.3], cap: [1012.2,548,91.6,93] }] },
    ps5: { ringMid: 64, capMid: 74, sides: [
      { ring: [543,524,122,125], well: [543,528,100.5,101], cap: [542.3,527.5,91.2,91.5] },
      { ring: [993,524,122,125], well: [993,528,100.5,101], cap: [994.3,527.5,91.3,91.5] }] },
    xbox: { ringMid: 57, capMid: 63, sides: [
      { ring: [401,317,111,112], well: [401,318,95,98], cap: [399.8,314.5,85.6,85.4] },
      { ring: [954,541,112,113], well: [954,542,97,100], cap: [953.6,539.5,86.9,86.6] }] }
  };

  function mask(ctx, family) {
    ctx.fillStyle = '#fff';
    const path = d => ctx.fill(new Path2D(d));
    const oval = (x, y, rx, ry = rx) => {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    const rotate = (x, y, shape) => {
      ctx.save();
      ctx.translate(x, y);
      for (let i = 0; i < 4; i++) {
        path(shape);
        ctx.rotate(Math.PI / 2);
      }
      ctx.restore();
    };
    const pill = (x, y, w, h, angle = 0) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) / 2);
      ctx.fill();
      ctx.restore();
    };
    const grille = (y, rows, gap, step, radius) => {
      for (const count of rows) {
        for (let i = 0; i < count; i++) oval(768 + (i - (count - 1) / 2) * gap, y, radius);
        y += step;
      }
    };
    ctx.save();
    if (family === 'ps5') {
      // The DualSense has two separate white faceplates around a black chassis.
      path('M0 30 L197 92 L428 69 Q468 63 458 98 C453 122 498 245 504 292 C513 349 476 394 433 454 C347 575 263 743 188 957 Q178 983 156 992 L0 1024Z');
      path('M1536 30 L1339 92 L1108 69 Q1068 63 1078 98 C1083 122 1038 245 1032 292 C1023 349 1060 394 1103 454 C1189 575 1273 743 1348 957 Q1358 983 1380 992 L1536 1024Z');
      ctx.globalCompositeOperation = 'destination-out';
      rotate(313, 319, 'M-51 -97 Q-52 -134 0 -134 Q52 -134 51 -97 L47 -60 Q46 -52 39 -45 L18 -24 Q0 -9 -18 -24 L-39 -45 Q-46 -52 -47 -60Z');
      pill(425, 158, 41, 73, -.25);
      pill(1111, 158, 41, 73, .25);
      for (const [x,y] of [[1225,215],[1122,319],[1330,319],[1225,424]]) oval(x,y,53.5);
    } else if (family === 'xbox') {
      path('M0 342 L239 175 Q359 72 555 71 H981 Q1177 72 1297 175 L1536 342 V1024 H1343 L1100 782 Q1059 736 987 736 H549 Q477 736 433 782 L190 1024 H0Z');
      ctx.globalCompositeOperation = 'destination-out';
      oval(579,554,124,127);
      oval(769,173,60);
      oval(668,311,36);
      oval(871,311,36);
      pill(769,397,88,58);
      for (const [x,y] of [[1140,218],[1045,315],[1235,315],[1140,412]]) oval(x,y,56,57);
    } else if (family === 'ps4') {
      path('M0 120 L207 90 Q320 69 427 83 L535 96 H1005 L1109 83 Q1216 69 1329 90 L1536 120 V772 L1511 772 C1502 878 1231 941 1184 834 L1090 675 H446 L352 834 C305 941 34 878 24 772 L0 772Z');
      ctx.globalCompositeOperation = 'destination-out';
      path('M519 60 H1022 V340 Q1022 388 971 388 H568 Q519 388 519 340Z');
      pill(467.5,184,59,97);
      pill(1075,184,59,97);
      rotate(302,329, 'M-48 -103 Q-48 -135 0 -135 Q48 -135 48 -103 L46 -61 Q45 -50 39 -43 L16 -20 Q0 -5 -16 -20 L-39 -43 Q-45 -50 -46 -61Z');
      for (const [x,y] of [[1242,221],[1134,330],[1351,330],[1244,440]]) oval(x,y,56.5,57);
      oval(770,562,48);
      grille(420,[6,5,4],25.8,22,10);
      pill(770,671,137,26);
    } else {
      throw new Error('Unsupported shell artwork');
    }
    // White marks the original faceplate, red the fixed outer housings and
    // green the moving stick caps. All three retain the source image alpha.
    for (const {ring,well,cap} of sticks[family].sides) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#f00';
      oval(...ring);
      ctx.globalCompositeOperation = 'destination-out';
      oval(...well);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#0f0';
      oval(...cap);
    }
    ctx.restore();
  }

  // Match the material's middle tone to the chosen finish. Retain the original
  // light falloff and neutral specular highlights instead of laying on flat paint.
  function tones(color, mid, shadowPower = .76, shinePower = .85) {
    const rgb = color.match(/[0-9a-f]{2}/gi).map(channel => parseInt(channel, 16));
    const table = new Uint8ClampedArray(256 * 3);
    for (let level = 0; level < 256; level++) {
      const shadow = Math.min(1, level / mid);
      const shine = Math.max(0, (level - mid) / (255 - mid));
      for (let i = 0; i < 3; i++) {
        const base = 12 + rgb[i] * .88;
        table[3 * level + i] = base * Math.pow(shadow, shadowPower)
          + (255 - base) * Math.pow(shine, shinePower);
      }
    }
    return table;
  }

  let layers = null;
  function release() { layers = null; }

  // Blend two finishes with identical silhouettes. Only the active editor
  // keeps the endpoints, so dragging never regenerates the print or internals.
  function mix(ctx, pair, amount) {
    const { solid, clear, frame } = pair;
    if (amount === 0 || amount === 100) {
      ctx.putImageData(amount === 0 ? solid : clear, 0, 0);
      return;
    }
    const p = frame.data, a = solid.data, b = clear.data, t = amount / 100;
    for (let i=0; i<p.length; i+=4) {
      p[i] = a[i] + (b[i]-a[i])*t;
      p[i+1] = a[i+1] + (b[i+1]-a[i+1])*t;
      p[i+2] = a[i+2] + (b[i+2]-a[i+2])*t;
      p[i+3] = a[i+3];
    }
    ctx.putImageData(frame,0,0);
  }

  function paint(canvas, image, family, { color, style, stickColor, transparency }, editing) {
    const blossom = style === 'blossom', translucent = style === 'translucent';
    // Stored color belongs to Solid and Translucent. Apply white even when
    // restoring a Cherry Blossom finish from an older preview.
    if (blossom) color = blossomBase;
    if (image.naturalWidth !== width || image.naturalHeight !== height) return false;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const key = family + color + stickColor;
    if (translucent && layers?.key === key) {
      mix(ctx, layers, transparency);
      return true;
    }
    release();
    ctx.clearRect(0, 0, width, height);
    mask(ctx, family);
    const coverage = ctx.getImageData(0, 0, width, height).data;
    let rim, inside;
    if (translucent) {
      // Scattered light advances into the material at its outer and cut edges.
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(image,0,0);
      ctx.globalCompositeOperation = 'copy';
      ctx.filter = 'blur(14px)';
      ctx.drawImage(canvas,0,0);
      ctx.restore();
      rim = ctx.getImageData(0,0,width,height).data;
      inside = ShellEffects.internals(ctx,family);
    }
    const ink = blossom && ShellEffects.blossom(ctx,family);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0);
    const frame = ctx.getImageData(0, 0, width, height);
    const { ringMid, capMid } = sticks[family];
    const pixels = frame.data, mid = midtones[family];
    const ramp = color && (family === 'ps5' ? tones(color,mid,1.9,1.55) : tones(color,mid));
    const housing = color && tones(color,ringMid,.55);
    const rubber = stickColor !== '#000000' && tones(stickColor,capMid,.8,.72);
    const clear = translucent && new ImageData(pixels.slice(), width, height);
    const ringLight = Float32Array.from({ length: 256 }, (_, i) => Math.pow(Math.min(i / ringMid, 1), .55));
    const light = Float32Array.from({ length: 256 }, (_, i) =>
      Math.pow(Math.min(i / mid, 1), family === 'ps5' ? 1.65 : .66));
    for (let i = 0; i < pixels.length; i += 4) {
      const a = coverage[i + 3];
      if (!a || pixels[i + 3] < 8) continue;
      const level = (54 * pixels[i] + 183 * pixels[i + 1] + 19 * pixels[i + 2] + 128) >> 8;
      const offset = 3 * level, surface = a / 255;
      if (coverage[i] === 0) {
        // The moving cap receives no shell pigment or transmission, even
        // at full transparency. Black is the untouched OEM rubber.
        if (rubber && level >= 12) {
          for (let c = 0; c < 3; c++) {
            pixels[i+c] += (rubber[offset+c] - pixels[i+c]) * surface;
            if (clear) clear.data[i+c] = pixels[i+c];
          }
        }
        continue;
      }
      const ring = coverage[i+1] < 128;
      // Keep printing, deep seams, shoulder edges and the original alpha.
      if (ring ? level < 12 : family === 'ps5' ? level < 143 : level < 7) continue;
      if (family === 'ps4' && level > 140 && (i >> 2) < 140 * width) continue;
      const print = ink ? ink[i+3] / 255 : 0;
      const materialMid = ring ? ringMid : mid;
      const shade = ring ? ringLight[level] : light[level];
      const gloss = Math.max(0, (level-materialMid)/(255-materialMid));
      const edge = rim ? Math.min(1, (255-rim[i+3]) / 134) : 0;
      const depth = inside ? inside[i] / 255 : 0;
      for (let c = 0; c < 3; c++) {
        const original = pixels[i+c];
        const base = ramp ? (ring ? housing : ramp)[offset+c] : original;
        // The surface print catches the same shadows and reflections as the
        // original shell. Its pigment stays on top even at full transparency.
        const pigment = print ? ink[i+c] * shade + (255-ink[i+c])*gloss : 0;
        const solid = base + (pigment - base) * print;
        pixels[i+c] = original + (solid - original) * surface;
        if (clear) {
          const through = base * (.23 + .75*depth) + (9 + 80*depth)*shade;
          const resin = through + (255-through)*Math.min(.96, edge*.49 + gloss*.61);
          const finish = resin + (pigment - resin) * print;
          clear.data[i+c] = original + (finish - original) * surface;
        }
      }
    }
    if (!translucent) ctx.putImageData(frame, 0, 0);
    else {
      const pair = { key, solid: frame, clear, frame: ctx.createImageData(width,height) };
      mix(ctx, pair, transparency);
      if (editing) layers = pair;
    }
    return true;
  }
  return { paint, release, blossomBase };
})();
