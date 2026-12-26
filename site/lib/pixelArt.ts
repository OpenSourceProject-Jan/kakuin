"use client";

/** Deterministic PRNG (mulberry32) so procedural torn paper & pixel textures are consistent */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

/** 64x64 warm Japanese washi paper fiber texture */
export function createWashiDataUri(): string {
  const [c, ctx] = makeCanvas(64, 64);
  const rand = mulberry32(1337);
  ctx.fillStyle = "#f4f0e7";
  ctx.fillRect(0, 0, 64, 64);

  for (let i = 0; i < 420; i++) {
    const x = Math.floor(rand() * 64);
    const y = Math.floor(rand() * 64);
    ctx.fillStyle = rand() > 0.5 ? "rgba(255,255,255,0.45)" : "rgba(128,104,72,0.055)";
    ctx.fillRect(x, y, 1, 1);
  }
  for (let i = 0; i < 44; i++) {
    const x = Math.floor(rand() * 60);
    const y = Math.floor(rand() * 64);
    const len = 2 + Math.floor(rand() * 7);
    const horiz = rand() > 0.35;
    ctx.fillStyle = rand() > 0.45 ? "rgba(140,115,80,0.075)" : "rgba(255,252,245,0.5)";
    ctx.fillRect(x, y, horiz ? len : 1, horiz ? 1 : len);
  }
  return c.toDataURL("image/png");
}

/** 24x12 traditional seigaiha wave arcs behind the Field Guide shelf */
export function createSeigaihaDataUri(): string {
  const [c, ctx] = makeCanvas(24, 12);
  ctx.clearRect(0, 0, 24, 12);
  const strokeArc = (cx: number, cy: number, r: number, color: string) => {
    ctx.fillStyle = color;
    for (let deg = 180; deg <= 360; deg += 4) {
      const rad = (deg * Math.PI) / 180;
      const x = Math.round(cx + Math.cos(rad) * r);
      const y = Math.round(cy + Math.sin(rad) * r);
      if (x >= 0 && x < 24 && y >= 0 && y < 12) ctx.fillRect(x, y, 1, 1);
    }
  };
  const col = "rgba(96,74,44,0.11)";
  for (const r of [4, 7, 10]) {
    strokeArc(12, 12, r, col);
    strokeArc(0, 6, r, col);
    strokeArc(24, 6, r, col);
  }
  return c.toDataURL("image/png");
}

/** 16x16 crisp broken pixel ink bottom rule for scrolled sticky navbar */
export function createNavDashRuleDataUri(): string {
  const [c, ctx] = makeCanvas(96, 3);
  const rand = mulberry32(420);
  ctx.clearRect(0, 0, 96, 3);
  for (let x = 0; x < 96; x++) {
    const gap = (x % 16 === 0 && rand() > 0.35) || (x % 23 === 0 && rand() > 0.5);
    if (gap) continue;
    const y = rand() > 0.85 ? 0 : 1;
    ctx.fillStyle = rand() > 0.2 ? "rgba(38,35,35,0.2)" : "rgba(38,35,35,0.1)";
    ctx.fillRect(x, y, 1, 1);
  }
  return c.toDataURL("image/png");
}

/** Torn-edge procedural paper card (low-res 1/3 sprite scaled pixelated via CSS) */
export function createTornCardDataUri(
  gridW: number,
  gridH: number,
  fill: string,
  edgeShade: string,
  seed: number,
): string {
  const [c, ctx] = makeCanvas(gridW, gridH);
  const rand = mulberry32(seed);
  ctx.clearRect(0, 0, gridW, gridH);

  // Determine jagged tear depth along each edge (0 or 1 px)
  const top: number[] = [];
  const bot: number[] = [];
  const left: number[] = [];
  const right: number[] = [];
  for (let x = 0; x < gridW; x++) {
    const endDip = x < 2 || x >= gridW - 2 ? 1 : 0;
    top[x] = endDip || (rand() > 0.76 ? 1 : 0);
    bot[x] = endDip || (rand() > 0.76 ? 1 : 0);
  }
  for (let y = 0; y < gridH; y++) {
    const endDip = y < 2 || y >= gridH - 2 ? 1 : 0;
    left[y] = endDip || (rand() > 0.78 ? 1 : 0);
    right[y] = endDip || (rand() > 0.78 ? 1 : 0);
  }

  for (let y = 0; y < gridH; y++) {
    for (let x = 0; x < gridW; x++) {
      if (y < top[x] || y >= gridH - bot[x] || x < left[y] || x >= gridW - right[y]) {
        continue;
      }
      const isEdge =
        y === top[x] || y === gridH - bot[x] - 1 || x === left[y] || x === gridW - right[y] - 1;
      ctx.fillStyle = isEdge ? edgeShade : fill;
      ctx.fillRect(x, y, 1, 1);
      if (!isEdge && rand() > 0.94) {
        ctx.fillStyle = edgeShade;
        ctx.globalAlpha = 0.25;
        ctx.fillRect(x, y, 1, 1);
        ctx.globalAlpha = 1;
      }
    }
  }
  return c.toDataURL("image/png");
}

/** 16x16 Bayer ordered-dither dissolve mask (used in .pxr scroll reveal) */
export function createBayerMaskDataUri(threshold = 0.5): string {
  const bayer4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
  ];
  const [c, ctx] = makeCanvas(16, 16);
  ctx.clearRect(0, 0, 16, 16);
  ctx.fillStyle = "#000";
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const v = bayer4[y % 4][x % 4] / 16;
      if (v <= threshold) ctx.fillRect(x, y, 1, 1);
    }
  }
  return c.toDataURL("image/png");
}

/** Pixel-art sumi-e ink ornaments (bamboo, splatter, cloud, enso) */
export function createSumieOrnamentDataUri(
  kind: "bamboo" | "splatter" | "cloud" | "enso",
): string {
  if (kind === "bamboo") {
    const [c, ctx] = makeCanvas(72, 28);
    ctx.clearRect(0, 0, 72, 28);
    // Main stalk
    const drawPx = (x: number, y: number, w: number, h: number, col: string) => {
      ctx.fillStyle = col;
      ctx.fillRect(Math.round(x), Math.round(y), w, h);
    };
    const dark = "rgba(32,29,28,0.82)";
    const mid = "rgba(32,29,28,0.45)";
    for (let x = 2; x < 68; x++) {
      const y = 18 - x * 0.14 + Math.sin(x * 0.11) * 0.8;
      drawPx(x, y, 1, x % 17 === 0 ? 3 : 2, dark);
    }
    // Leaves
    const leaves = [
      [14, 15, -1, -1, 10],
      [26, 13, 1, -1, 11],
      [38, 12, -1, 1, 9],
      [48, 11, 1, -1, 12],
      [56, 10, 1, 1, 8],
    ];
    for (const [lx, ly, dx, dy, len] of leaves) {
      for (let i = 0; i < len; i++) {
        drawPx(lx + i * dx, ly + Math.floor(i * 0.45) * dy, 2, i < 3 ? 2 : 1, i < 5 ? dark : mid);
      }
    }
    return c.toDataURL("image/png");
  }

  if (kind === "splatter") {
    const [c, ctx] = makeCanvas(36, 36);
    const rand = mulberry32(911);
    ctx.clearRect(0, 0, 36, 36);
    for (let i = 0; i < 65; i++) {
      const ang = rand() * Math.PI * 2;
      const dist = rand() * 14;
      const x = Math.round(18 + Math.cos(ang) * dist);
      const y = Math.round(18 + Math.sin(ang) * dist);
      const sz = dist < 4 ? 2 : 1;
      ctx.fillStyle = dist < 7 ? "rgba(30,28,28,0.68)" : "rgba(30,28,28,0.32)";
      ctx.fillRect(x, y, sz, sz);
    }
    return c.toDataURL("image/png");
  }

  if (kind === "cloud") {
    const [c, ctx] = makeCanvas(56, 20);
    ctx.clearRect(0, 0, 56, 20);
    ctx.fillStyle = "rgba(34,32,30,0.28)";
    const rects = [
      [10, 12, 36, 2],
      [14, 10, 28, 2],
      [18, 7, 14, 3],
      [26, 5, 10, 3],
      [6, 14, 44, 1],
      [16, 16, 20, 1],
    ];
    for (const [x, y, w, h] of rects) ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "rgba(216,65,47,0.16)";
    ctx.fillRect(22, 9, 12, 1);
    return c.toDataURL("image/png");
  }

  // Enso brush circle
  const [c, ctx] = makeCanvas(72, 72);
  const rand = mulberry32(2026);
  ctx.clearRect(0, 0, 72, 72);
  for (let deg = 22; deg < 342; deg += 1.4) {
    const rad = (deg * Math.PI) / 180;
    const thickness = 2.6 + Math.sin((deg / 340) * Math.PI) * 3.4;
    for (let rOff = -thickness / 2; rOff <= thickness / 2; rOff += 0.8) {
      if (rand() > 0.92 && deg > 280) continue; // dry brush tail
      const r = 27 + rOff + Math.sin(deg * 0.08) * 0.7;
      const x = Math.round(36 + Math.cos(rad) * r);
      const y = Math.round(36 + Math.sin(rad) * r);
      ctx.fillStyle = deg > 290 ? "rgba(34,32,30,0.22)" : "rgba(34,32,30,0.34)";
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return c.toDataURL("image/png");
}

/** Draw the 4 original 16-bit Japanese pixel paintings for Field Guide chapters */
export function drawChapterPainting(canvas: HTMLCanvasElement, index: 0 | 1 | 2 | 3) {
  const W = 128;
  const H = 152;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const rand = mulberry32(500 + index * 97);

  if (index === 0) {
    // Chapter I: Dawn lake, rowboat, torii gate & Mount Fuji
    const sky = ["#1e3252", "#35537c", "#5e7ea5", "#9db4c8", "#d8c7be", "#f2cbb0"];
    sky.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.fillRect(0, i * 14, W, 15);
    });
    // Rising sun
    ctx.fillStyle = "#fff1d6";
    ctx.fillRect(52, 42, 24, 24);
    ctx.fillStyle = "#fce0b8";
    ctx.fillRect(48, 46, 32, 16);
    // Mount Fuji
    for (let y = 38; y < 86; y++) {
      const half = Math.floor((y - 34) * 0.92);
      ctx.fillStyle = y < 56 ? "#f7f3ec" : y < 62 ? "#c7cfd9" : "#384b6b";
      ctx.fillRect(64 - half, y, half * 2, 1);
    }
    // Snow zig-zag edge
    ctx.fillStyle = "#f7f3ec";
    for (let x = 50; x < 78; x += 6) ctx.fillRect(x, 55, 3, 3);
    // Distant hills
    ctx.fillStyle = "#2b3b52";
    ctx.fillRect(0, 82, W, 8);
    // Lake water
    for (let y = 86; y < H; y++) {
      ctx.fillStyle = y % 3 === 0 ? "#4c6d91" : "#355376";
      ctx.fillRect(0, y, W, 1);
      if (y % 4 === 0) {
        ctx.fillStyle = "rgba(248,214,174,0.4)";
        ctx.fillRect(54 + Math.floor(rand() * 14 - 7), y, 16 + Math.floor(rand() * 12), 1);
      }
    }
    // Vermilion Torii in water
    ctx.fillStyle = "#c83b2b";
    ctx.fillRect(88, 66, 3, 24);
    ctx.fillRect(106, 66, 3, 24);
    ctx.fillRect(83, 63, 31, 4);
    ctx.fillRect(86, 70, 25, 2);
    ctx.fillStyle = "#1f1d1f";
    ctx.fillRect(82, 62, 33, 2);
    // Wooden rowboat
    ctx.fillStyle = "#5c3d2e";
    ctx.fillRect(28, 108, 36, 6);
    ctx.fillRect(24, 105, 44, 4);
    ctx.fillStyle = "#8c6144";
    ctx.fillRect(30, 105, 32, 2);
    // Lantern bow glow
    ctx.fillStyle = "#ffd98a";
    ctx.fillRect(62, 99, 4, 4);
    ctx.fillStyle = "#e8983a";
    ctx.fillRect(63, 100, 2, 2);
  } else if (index === 1) {
    // Chapter II: Temple carpentry hall & drafting lanterns
    ctx.fillStyle = "#2b2421";
    ctx.fillRect(0, 0, W, H);
    // Warm paper shoji panels
    ctx.fillStyle = "#e9d4ad";
    ctx.fillRect(14, 24, 44, 72);
    ctx.fillRect(70, 24, 44, 72);
    ctx.fillStyle = "#f7e6c4";
    ctx.fillRect(18, 28, 36, 64);
    ctx.fillRect(74, 28, 36, 64);
    // Shoji lattice
    ctx.fillStyle = "#4d3527";
    for (let x = 14; x <= 114; x += 14) ctx.fillRect(x, 24, 2, 72);
    for (let y = 24; y <= 96; y += 16) ctx.fillRect(14, y, 100, 2);
    // Timber roof beams
    ctx.fillStyle = "#3a261c";
    ctx.fillRect(0, 0, W, 24);
    ctx.fillStyle = "#61412f";
    ctx.fillRect(0, 20, W, 6);
    // Drafting workbench
    ctx.fillStyle = "#7a5337";
    ctx.fillRect(0, 96, W, 56);
    ctx.fillStyle = "#543723";
    ctx.fillRect(0, 108, W, 44);
    // Blueprint scroll
    ctx.fillStyle = "#f4f0e7";
    ctx.fillRect(26, 98, 76, 18);
    ctx.fillStyle = "#2f5d8a";
    ctx.fillRect(32, 102, 28, 1);
    ctx.fillRect(32, 106, 40, 1);
    ctx.fillRect(32, 110, 22, 1);
    ctx.fillStyle = "#d8412f";
    ctx.fillRect(86, 102, 9, 9);
    // Hanging warm lantern
    ctx.fillStyle = "#1f1816";
    ctx.fillRect(63, 24, 2, 18);
    ctx.fillStyle = "#ffbc57";
    ctx.fillRect(54, 42, 20, 24);
    ctx.fillStyle = "#ffe6a8";
    ctx.fillRect(58, 46, 12, 16);
    ctx.fillStyle = "#33221a";
    ctx.fillRect(56, 40, 16, 3);
    ctx.fillRect(56, 65, 16, 3);
  } else if (index === 2) {
    // Chapter III: Evening lantern-lit village street
    ctx.fillStyle = "#151a2e";
    ctx.fillRect(0, 0, W, 76);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = rand() > 0.3 ? "#ffffff" : "#9db8f2";
      ctx.fillRect(Math.floor(rand() * W), Math.floor(rand() * 54), 1, 1);
    }
    // Crescent moon
    ctx.fillStyle = "#fce9b0";
    ctx.fillRect(94, 14, 12, 12);
    ctx.fillStyle = "#151a2e";
    ctx.fillRect(99, 13, 9, 9);
    // Left & right village buildings
    ctx.fillStyle = "#222433";
    ctx.fillRect(0, 42, 38, 110);
    ctx.fillRect(90, 42, 38, 110);
    // Roof eaves
    ctx.fillStyle = "#38354a";
    ctx.fillRect(0, 38, 44, 6);
    ctx.fillRect(84, 38, 44, 6);
    // Glowing windows
    ctx.fillStyle = "#ffb952";
    ctx.fillRect(8, 56, 18, 20);
    ctx.fillRect(102, 56, 18, 20);
    ctx.fillStyle = "#ffe6a8";
    ctx.fillRect(12, 60, 10, 12);
    ctx.fillRect(106, 60, 10, 12);
    // Central stone street receding
    for (let y = 76; y < H; y++) {
      const shade = y % 6 === 0 ? "#2e3142" : "#3b3e52";
      ctx.fillStyle = shade;
      ctx.fillRect(38 - Math.floor((y - 76) * 0.1), y, 52 + Math.floor((y - 76) * 0.2), 1);
    }
    // Hanging red festival lanterns
    for (let i = 0; i < 4; i++) {
      const lx = 34 + i * 20;
      const ly = 54 + (i === 1 || i === 2 ? 4 : 0);
      ctx.fillStyle = "#d8412f";
      ctx.fillRect(lx, ly, 8, 10);
      ctx.fillStyle = "#ffcf75";
      ctx.fillRect(lx + 2, ly + 2, 4, 6);
    }
  } else {
    // Chapter IV: Terraced hillside paddies & clear sky
    const skyCols = ["#4a86c8", "#6aa2d9", "#94c0e8", "#c2ddf2"];
    skyCols.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.fillRect(0, i * 16, W, 17);
    });
    // Fluffy pixel clouds
    ctx.fillStyle = "#fff";
    ctx.fillRect(18, 18, 30, 8);
    ctx.fillRect(24, 13, 18, 6);
    ctx.fillRect(82, 26, 26, 7);
    ctx.fillRect(88, 22, 14, 5);
    // Distant mountains
    ctx.fillStyle = "#527894";
    for (let y = 46; y < 74; y++) {
      ctx.fillRect(0, y, W, 1);
    }
    ctx.fillStyle = "#4a86c8";
    ctx.fillRect(0, 46, 30, 10);
    ctx.fillRect(84, 46, 44, 12);
    // Sunlit green terraced rice paddies
    const tiers = [
      { y: 66, col: "#4c8a47", rim: "#366634" },
      { y: 80, col: "#5da14f", rim: "#3c7034" },
      { y: 96, col: "#6eb558", rim: "#468239" },
      { y: 114, col: "#85c762", rim: "#4f8d3b" },
      { y: 132, col: "#9ad16d", rim: "#5b9a43" },
    ];
    for (const t of tiers) {
      ctx.fillStyle = t.col;
      ctx.fillRect(0, t.y, W, H - t.y);
      ctx.fillStyle = t.rim;
      for (let x = 0; x < W; x++) {
        const wave = Math.round(Math.sin(x * 0.08 + t.y) * 2);
        ctx.fillRect(x, t.y + wave, 1, 2);
      }
      // Sky reflection stripes in paddy water
      ctx.fillStyle = "rgba(195,228,250,0.45)";
      ctx.fillRect(16 + Math.floor(rand() * 24), t.y + 6, 32, 2);
      ctx.fillRect(68 + Math.floor(rand() * 18), t.y + 8, 28, 2);
    }
    // Small vermilion shrine marker
    ctx.fillStyle = "#d8412f";
    ctx.fillRect(60, 58, 8, 8);
    ctx.fillStyle = "#2b2829";
    ctx.fillRect(58, 56, 12, 3);
  }
}

/** Vertical 16-bit painting of white-eye bird (mejiro) on sakura branch above Fuji */
export function drawMejiroFooterPainting(canvas: HTMLCanvasElement) {
  const W = 152;
  const H = 200;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const rand = mulberry32(808);

  // Soft twilight-to-cream sky
  const bands = ["#7ca7d1", "#98bce0", "#bfd4e8", "#e3ddd4", "#f2cbb8"];
  bands.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(0, i * 40, W, 41);
  });

  // Pixel clouds
  ctx.fillStyle = "rgba(255,252,248,0.85)";
  ctx.fillRect(14, 24, 34, 8);
  ctx.fillRect(20, 19, 20, 6);
  ctx.fillRect(94, 48, 38, 8);
  ctx.fillRect(102, 43, 22, 6);

  // Distant Mount Fuji
  for (let y = 104; y < 176; y++) {
    const half = Math.floor((y - 98) * 1.15);
    ctx.fillStyle = y < 126 ? "#faf5ee" : y < 134 ? "#cdd4de" : "#516582";
    ctx.fillRect(76 - half, y, half * 2, 1);
  }
  ctx.fillStyle = "#3c506b";
  ctx.fillRect(0, 174, W, 26);

  // Sakura branch diagonal from top-right
  ctx.fillStyle = "#4d362d";
  for (let x = 32; x < 152; x++) {
    const y = Math.round(92 - (x - 32) * 0.25 + Math.sin(x * 0.08) * 2);
    ctx.fillRect(x, y, 2, x > 100 ? 5 : 4);
  }
  // Sub-branch
  for (let x = 78; x < 116; x++) {
    const y = Math.round(80 + (x - 78) * 0.35);
    ctx.fillRect(x, y, 2, 2);
  }

  // Blooming pink sakura clusters
  const clusters = [
    [42, 86], [56, 78], [72, 68], [108, 62], [128, 56], [116, 88], [94, 72], [138, 70],
  ];
  for (const [cx, cy] of clusters) {
    for (let i = 0; i < 16; i++) {
      const px = cx + Math.floor((rand() - 0.5) * 20);
      const py = cy + Math.floor((rand() - 0.5) * 16);
      ctx.fillStyle = rand() > 0.45 ? "#f7b2c7" : rand() > 0.2 ? "#fce2ec" : "#e37e9e";
      ctx.fillRect(px, py, 3, 3);
    }
  }

  // White-eye bird (mejiro) perched at (66, 74)
  ctx.fillStyle = "#6c9e47";
  ctx.fillRect(62, 68, 18, 11);
  ctx.fillRect(66, 62, 13, 8);
  ctx.fillStyle = "#d9e0cc"; // belly
  ctx.fillRect(64, 74, 12, 5);
  ctx.fillStyle = "#486b2f"; // wing
  ctx.fillRect(69, 70, 11, 5);
  ctx.fillRect(79, 68, 6, 3); // tail
  ctx.fillStyle = "#fff"; // iconic white eye ring
  ctx.fillRect(67, 64, 4, 4);
  ctx.fillStyle = "#1d1c1d"; // pupil
  ctx.fillRect(68, 65, 2, 2);
  ctx.fillStyle = "#d89c41"; // beak
  ctx.fillRect(62, 66, 4, 2);
  // Falling petals
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = "#f9c6d6";
    ctx.fillRect(Math.floor(rand() * W), Math.floor(rand() * H), 2, 2);
  }
}

/** Repeatable pixel meadow grass & fallen cherry petals footer border */
export function createGrassStripDataUri(): string {
  const [c, ctx] = makeCanvas(160, 28);
  const rand = mulberry32(314);
  ctx.clearRect(0, 0, 160, 28);

  for (let x = 0; x < 160; x++) {
    const h = 10 + Math.floor(rand() * 14);
    ctx.fillStyle = rand() > 0.5 ? "#4a7f3a" : "#3a6b2e";
    ctx.fillRect(x, 28 - h, 1, h);
    if (h > 16) {
      ctx.fillStyle = "#6ca651";
      ctx.fillRect(x, 28 - h, 1, 3);
    }
    if (x % 3 === 0) {
      ctx.fillStyle = "#2d5224";
      ctx.fillRect(x, 24, 2, 4);
    }
  }
  // Wildflowers & fallen sakura petals
  for (let i = 0; i < 18; i++) {
    const x = Math.floor(rand() * 156);
    const y = 14 + Math.floor(rand() * 10);
    ctx.fillStyle = i % 3 === 0 ? "#f7b2c7" : i % 3 === 1 ? "#fff4cc" : "#d8412f";
    ctx.fillRect(x, y, 2, 2);
  }
  return c.toDataURL("image/png");
}

/** Organic randomized pixel-scatter dissolve melting the hero into #f4f0e7 washi */
export function createHeroDissolveDataUri(): string {
  const W = 240;
  const H = 20;
  const [c, ctx] = makeCanvas(W, H);
  const rand = mulberry32(9901);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#f4f0e7";

  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const density = Math.pow(t, 1.55);
    for (let x = 0; x < W; x++) {
      if (y >= H - 2 || rand() < density) {
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return c.toDataURL("image/png");
}
