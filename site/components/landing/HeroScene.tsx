"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { TimeOfDay } from "@/lib/content/landing";

const TEX_MAP: Record<TimeOfDay, string> = {
  sunset: "/hero/sunset.jpg",
  morning: "/hero/morning.jpg",
  // Uses morning base with live GLSL crisp midday cobalt-azure color grade (quota-safe & pixel-locked!)
  day: "/hero/morning.jpg",
  night: "/hero/night.jpg",
};

const MODE_META: Record<
  TimeOfDay,
  {
    dayGrade: number;
    nightAmt: number;
    warmGlow: number;
    firefly: number;
    petalCol: number;
    cloudCol: number;
    cloudOpacity: number;
  }
> = {
  sunset: { dayGrade: 0.0, nightAmt: 0.0, warmGlow: 0.85, firefly: 0.35, petalCol: 0xffbfd3, cloudCol: 0xffc6a8, cloudOpacity: 0.60 },
  morning: { dayGrade: 0.0, nightAmt: 0.0, warmGlow: 0.0, firefly: 0.0, petalCol: 0xffd6e4, cloudCol: 0xfff1dc, cloudOpacity: 0.66 },
  day: { dayGrade: 1.0, nightAmt: 0.0, warmGlow: 0.0, firefly: 0.0, petalCol: 0xffe0ec, cloudCol: 0xffffff, cloudOpacity: 0.74 },
  night: { dayGrade: 0.0, nightAmt: 1.0, warmGlow: 1.0, firefly: 0.96, petalCol: 0xc9a3c9, cloudCol: 0x7e7aa8, cloudOpacity: 0.36 },
};

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAG_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uTexA;
uniform sampler2D uTexB;
uniform float uBlend;
uniform float uTime;
uniform vec2 uMouse;
uniform vec2 uResolution;
uniform float uImgAspect;
uniform float uDayGradeA;
uniform float uDayGradeB;
uniform float uWarmGlow;
uniform float uNightAmt;

varying vec2 vUv;

float bayer4(vec2 p) {
  vec2 c = mod(floor(p), 4.0);
  int x = int(c.x);
  int y = int(c.y);
  int idx = x + y * 4;
  float val = 0.0;
  if (idx == 0) val = 0.0;
  else if (idx == 1) val = 8.0;
  else if (idx == 2) val = 2.0;
  else if (idx == 3) val = 10.0;
  else if (idx == 4) val = 12.0;
  else if (idx == 5) val = 4.0;
  else if (idx == 6) val = 14.0;
  else if (idx == 7) val = 6.0;
  else if (idx == 8) val = 3.0;
  else if (idx == 9) val = 11.0;
  else if (idx == 10) val = 1.0;
  else if (idx == 11) val = 9.0;
  else if (idx == 12) val = 15.0;
  else if (idx == 13) val = 7.0;
  else if (idx == 14) val = 13.0;
  else val = 5.0;
  return (val + 0.5) / 16.0;
}

vec2 coverUv(vec2 uv, float screenAspect, float imgAspect) {
  vec2 s = uv - 0.5;
  if (screenAspect > imgAspect) {
    s.y *= imgAspect / screenAspect;
  } else {
    s.x *= screenAspect / imgAspect;
  }
  // Anchor slightly lower (0.025) so bottom foreground Kakuin seal, ink pad & notebook shine cleanly
  s *= 0.96;
  return s + vec2(0.5, 0.482);
}

vec2 quadUv(vec2 p, vec2 origin, vec2 axisU, vec2 axisV) {
  vec2 d = p - origin;
  float det = axisU.x * axisV.y - axisU.y * axisV.x;
  float u = (d.x * axisV.y - d.y * axisV.x) / det;
  float v = (axisU.x * d.y - axisU.y * d.x) / det;
  return vec2(u, v);
}

float quadMask(vec2 q, float edge) {
  return smoothstep(0.0, edge, q.x) * smoothstep(1.0, 1.0 - edge, q.x)
       * smoothstep(0.0, edge, q.y) * smoothstep(1.0, 1.0 - edge, q.y);
}

vec3 applyDayGrade(vec3 col, vec2 uv) {
  // Crisp unmistakable midday cobalt-azure sky shift (cools warm peach morning horizon too!)
  float skyMask = smoothstep(0.32, 0.72, uv.y) * smoothstep(-0.05, 0.35, col.b + (col.r - col.g) * 0.25);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 middaySky = mix(
    vec3(0.16, 0.54, 0.92),
    vec3(0.86, 0.95, 1.0),
    smoothstep(0.55, 0.98, lum)
  );
  // Keep vivid pink blossoms untouched
  float pinkMask = smoothstep(0.12, 0.28, col.r - col.g) * smoothstep(0.35, 0.65, uv.x);
  col = mix(col, mix(col, middaySky, 0.62), skyMask * (1.0 - pinkMask * 0.85));

  // Lift fresh sunlit emerald meadow
  float grassMask = smoothstep(0.42, 0.10, uv.y) * step(col.r, col.g * 1.12);
  vec3 vividGrass = vec3(col.r * 0.90, min(1.0, col.g * 1.12 + 0.03), col.b * 0.94);
  col = mix(col, vividGrass, grassMask * 0.58);

  return clamp(pow(col, vec3(0.95)) * 1.05, 0.0, 1.0);
}

void main() {
  float screenAspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 uv = coverUv(vUv, screenAspect, uImgAspect);

  // Gentle mouse parallax pan
  uv += uMouse * vec2(0.014, 0.008);

  // Living Wind Sway — subtle pixel-quantized breeze through sakura canopy & meadow grass
  float canopyMask = smoothstep(0.46, 0.72, uv.x) * smoothstep(0.48, 0.82, uv.y);
  float leftTreeMask = smoothstep(0.24, 0.06, uv.x) * smoothstep(0.32, 0.66, uv.y);
  float swayWave =
    sin(uTime * 1.45 + uv.y * 12.0 + uv.x * 7.0) * 0.0018 +
    sin(uTime * 0.75 + uv.x * 16.0) * 0.001;
  // Quantize displacement lightly for crisp 16-bit motion feel
  float swayX = floor((swayWave * (canopyMask + leftTreeMask * 0.7)) * 640.0 + 0.5) / 640.0;
  float swayY = floor((cos(uTime * 1.15 + uv.x * 10.0) * 0.0009 * canopyMask) * 360.0 + 0.5) / 360.0;

  // Grass wind ripple across foreground meadow
  float grassMask = smoothstep(0.28, 0.02, uv.y) * smoothstep(0.55, 0.05, abs(uv.x - 0.5) + 0.08);
  float grassSway = sin(uTime * 2.1 + uv.x * 24.0 + uv.y * 14.0) * 0.0011 * grassMask;

  // Baked sky cloud subtle billow & drift (pocket at uv.x [0.075..0.265], uv.y [0.71..0.82])
  float cloudMask =
    smoothstep(0.065, 0.105, uv.x) * smoothstep(0.285, 0.235, uv.x) *
    smoothstep(0.70, 0.735, uv.y) * smoothstep(0.835, 0.80, uv.y);
  float cloudShiftX = floor((sin(uTime * 0.55) * 0.0055 + sin(uTime * 0.28 + uv.y * 18.0) * 0.0022) * 640.0 + 0.5) / 640.0 * cloudMask;
  float cloudShiftY = floor((cos(uTime * 0.45 + uv.x * 16.0) * 0.0014) * 360.0 + 0.5) / 360.0 * cloudMask;

  vec2 sampleUv = clamp(uv + vec2(swayX + grassSway + cloudShiftX, swayY + cloudShiftY), vec2(0.002), vec2(0.998));

  vec3 colA = texture2D(uTexA, sampleUv).rgb;
  vec3 colB = texture2D(uTexB, sampleUv).rgb;
  if (uDayGradeA > 0.01) colA = mix(colA, applyDayGrade(colA, sampleUv), uDayGradeA);
  if (uDayGradeB > 0.01) colB = mix(colB, applyDayGrade(colB, sampleUv), uDayGradeB);

  // Ordered Bayer 4x4 dither cross-fade between Time-of-Day scenes!
  float dither = bayer4(gl_FragCoord.xy / 3.0);
  float mixMask = step(dither, uBlend);
  vec3 color = mix(colA, colB, mixMask);

  // Breathing warm lantern candlelight glow (foreground stone lantern at ~0.38, 0.25)
  if (uWarmGlow > 0.01) {
    float breath = 0.85 + 0.15 * sin(uTime * 3.8) + 0.07 * sin(uTime * 7.3 + 1.2);
    float dLantern = length((uv - vec2(0.382, 0.215)) * vec2(1.4, 1.0));
    float lanternGlow = exp(-dLantern * dLantern * 48.0) * 0.26 * breath * uWarmGlow;
    color += vec3(1.0, 0.72, 0.34) * lanternGlow;

    // Subtle soft village shoji glow along midground houses
    float dVillage = length((uv - vec2(0.47, 0.33)) * vec2(0.9, 2.8));
    float vGlow = exp(-dVillage * dVillage * 28.0) * 0.08 * breath * uWarmGlow;
    color += vec3(1.0, 0.76, 0.42) * vGlow;
  }

  // Laptop screen live dashboard animation (affine quad pixel-locked across all 3 textures)
  vec2 luv = quadUv(uv, vec2(0.586, 0.230), vec2(0.178, -0.015), vec2(0.020, 0.212));
  float lMask = quadMask(luv, 0.035);
  if (lMask > 0.001) {
    vec2 lp = floor(luv * vec2(72.0, 44.0)) / vec2(72.0, 44.0);
    vec3 lapFx = vec3(0.0);

    // A. Cycling active agent card across 3x3 grid
    float cardSlot = mod(floor(uTime / 1.6), 9.0);
    float cCol = mod(cardSlot, 3.0);
    float cRow = floor(cardSlot / 3.0);
    float cardPhase = fract(uTime / 1.6);
    float inGridX = step(0.18, lp.x) * step(lp.x, 0.84);
    float inGridY = step(0.26, lp.y) * step(lp.y, 0.82);
    if (inGridX * inGridY > 0.5) {
      vec2 g = vec2((lp.x - 0.18) / 0.22, (0.82 - lp.y) / 0.185);
      float gc = floor(g.x);
      float gr = floor(g.y);
      vec2 gf = fract(g);
      float isActive = step(abs(gc - cCol), 0.2) * step(abs(gr - cRow), 0.2);
      float inCard = step(0.08, gf.x) * step(gf.x, 0.92) * step(0.12, gf.y) * step(gf.y, 0.88);
      if (isActive * inCard > 0.5) {
        float cardPulse = 0.65 + 0.35 * sin(cardPhase * 3.14159);
        lapFx += vec3(0.22, 0.72, 0.88) * 0.16 * cardPulse;
        float barMask = step(gf.y, 0.26) * step(gf.x, 0.08 + 0.84 * cardPhase);
        lapFx += vec3(0.35, 0.96, 0.72) * 0.28 * barMask;
      }
    }

    // B. Blinking sidebar status dots
    if (lp.x >= 0.06 && lp.x <= 0.11) {
      for (int i = 0; i < 5; i++) {
        float fi = float(i);
        float rowY = 0.78 - fi * 0.10;
        float onDot = step(abs(lp.y - rowY), 0.022);
        float blink = step(0.45, sin(uTime * 3.2 + fi * 1.7));
        vec3 dotCol = mix(vec3(0.26, 0.92, 0.84), vec3(0.36, 0.98, 0.56), mod(fi, 2.0));
        lapFx += dotCol * onDot * blink * 0.34;
      }
    }

    // C. Animated bottom telemetry / gate progress bar
    if (lp.x >= 0.22 && lp.x <= 0.74 && lp.y >= 0.065 && lp.y <= 0.115) {
      float barU = (lp.x - 0.22) / 0.52;
      float waveX = fract(uTime * 0.42);
      float pulse = exp(-abs(barU - waveX) * 10.0);
      vec3 barCol = mix(vec3(0.20, 0.85, 0.95), vec3(0.32, 0.95, 0.58), barU);
      lapFx += barCol * (0.08 + 0.42 * pulse);
    }

    // D. Kakuin seal subtle ember pulse
    float sealMask = step(0.83, lp.x) * step(lp.x, 0.93) * step(0.10, lp.y) * step(lp.y, 0.23);
    lapFx += vec3(0.95, 0.28, 0.18) * sealMask * (0.06 + 0.08 * (0.5 + 0.5 * sin(uTime * 2.4)));

    // E. Subtle downward display scanline shimmer
    float scanY = fract(-uTime * 0.22);
    lapFx += vec3(0.55, 0.85, 1.0) * exp(-abs(lp.y - scanY) * 28.0) * 0.07;

    color += lapFx * lMask * (0.85 + 0.35 * uNightAmt);
  }

  // Gentle laptop screen alive glow pulse
  float dLaptop = length((uv - vec2(0.67, 0.34)) * vec2(1.4, 1.2));
  float lapPulse = 0.055 * (0.68 + 0.32 * sin(uTime * 1.9));
  color += vec3(0.38, 0.80, 0.90) * exp(-dLaptop * dLaptop * 30.0) * lapPulse * (0.45 + uNightAmt * 0.85);

  // Phone screen live notification & typing animation (tilted affine quad)
  float phonePh = fract(uTime / 2.6);
  vec2 puv = quadUv(uv, vec2(0.4360, 0.0754), vec2(0.0268, 0.0106), vec2(-0.0134, 0.1111));
  float pMask =
    smoothstep(0.08, 0.14, puv.x) * smoothstep(0.92, 0.86, puv.x) *
    smoothstep(0.10, 0.16, puv.y) * smoothstep(0.92, 0.86, puv.y);
  if (pMask > 0.001) {
    vec2 pp = floor(puv * vec2(18.0, 40.0)) / vec2(18.0, 40.0);
    vec3 phoneFx = vec3(0.0);

    // A. Incoming notification flash & bubble cascade
    float inBubX = step(0.14, pp.x) * step(pp.x, 0.86);
    float inBub1 = inBubX * step(0.64, pp.y) * step(pp.y, 0.84);
    float flash1 = step(phonePh, 0.35) * sin(clamp(phonePh / 0.35, 0.0, 1.0) * 3.14159);
    phoneFx += vec3(0.24, 0.92, 0.72) * inBub1 * flash1 * 0.24;

    float inBub2 = inBubX * step(0.34, pp.y) * step(pp.y, 0.54);
    float t2 = clamp((phonePh - 0.28) / 0.40, 0.0, 1.0);
    float flash2 = step(0.28, phonePh) * step(phonePh, 0.68) * sin(t2 * 3.14159);
    phoneFx += vec3(0.38, 0.84, 0.98) * inBub2 * flash2 * 0.20;

    // B. Pulsing emerald/amber unread status dots
    float dot1 = step(length((pp - vec2(0.22, 0.76)) * vec2(1.0, 1.9)), 0.075);
    float dot2 = step(length((pp - vec2(0.22, 0.44)) * vec2(1.0, 1.9)), 0.075);
    phoneFx += vec3(0.32, 0.96, 0.56) * dot1 * (0.28 + 0.32 * (0.5 + 0.5 * sin(uTime * 3.6)));
    phoneFx += vec3(1.0, 0.82, 0.34) * dot2 * (0.24 + 0.30 * (0.5 + 0.5 * sin(uTime * 3.6 + 1.8)));

    // C. Animated 3-dot typing indicator in lower reply row
    if (pp.y >= 0.14 && pp.y <= 0.265) {
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float hop = 0.5 + 0.5 * sin(uTime * 5.2 - fi * 1.2);
        float dotX = 0.28 + fi * 0.16;
        float dotY = 0.175 + floor(hop * 2.0) * 0.025;
        float hit = step(abs(pp.x - dotX), 0.055) * step(abs(pp.y - dotY), 0.026);
        phoneFx += vec3(0.76, 0.96, 1.0) * hit * (0.22 + 0.36 * hop);
      }
    }

    // D. Subtle screen glass shimmer
    phoneFx += vec3(0.60, 0.90, 1.0) * exp(-abs(pp.y - fract(-uTime * 0.31)) * 18.0) * 0.08;

    color += phoneFx * pMask;
  }

  // E. Reactive phone ambient spill glow on notification ping
  float dPhone = length((uv - vec2(0.448, 0.138)) * vec2(1.6, 1.1));
  float pingBoost = step(phonePh, 0.35) * sin(clamp(phonePh / 0.35, 0.0, 1.0) * 3.14159);
  float phoneGlowAmt = (0.045 + 0.055 * pingBoost) * (0.35 + uNightAmt * 0.9 + uWarmGlow * 0.35);
  color += vec3(0.28, 0.88, 0.78) * exp(-dPhone * dPhone * 140.0) * phoneGlowAmt;

  // Twinkling sky shimmer during Night
  if (uNightAmt > 0.01 && uv.y > 0.56) {
    vec2 cell = floor(uv * vec2(160.0, 90.0));
    float rnd = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
    if (rnd > 0.992) {
      float twinkle = pow(0.5 + 0.5 * sin(uTime * 3.5 + rnd * 120.0), 4.0);
      color += vec3(0.95, 0.94, 1.0) * twinkle * 0.65 * uNightAmt;
    }
  }

  gl_FragColor = vec4(color, 1.0);
}
`;

export default function HeroScene({ timeOfDay }: { timeOfDay: TimeOfDay }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const todRef = useRef<TimeOfDay>(timeOfDay);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    todRef.current = timeOfDay;
  }, [timeOfDay]);

  useEffect(() => {
    const mount = containerRef.current;
    if (!mount) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      setFallback(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    mount.innerHTML = "";
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const loader = new THREE.TextureLoader();
    const loaded: Partial<Record<TimeOfDay, THREE.Texture>> = {};

    const makeFallbackTex = () => {
      const c = document.createElement("canvas");
      c.width = 4;
      c.height = 4;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#584a88";
      ctx.fillRect(0, 0, 4, 4);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const placeholder = makeFallbackTex();

    const uniforms: {
      uTexA: { value: THREE.Texture };
      uTexB: { value: THREE.Texture };
      uBlend: { value: number };
      uTime: { value: number };
      uMouse: { value: THREE.Vector2 };
      uResolution: { value: THREE.Vector2 };
      uImgAspect: { value: number };
      uDayGradeA: { value: number };
      uDayGradeB: { value: number };
      uWarmGlow: { value: number };
      uNightAmt: { value: number };
    } = {
      uTexA: { value: placeholder },
      uTexB: { value: placeholder },
      uBlend: { value: 1.0 },
      uTime: { value: 0 },
      uMouse: { value: new THREE.Vector2(0, 0) },
      uResolution: { value: new THREE.Vector2(mount.clientWidth || 1280, mount.clientHeight || 720) },
      uImgAspect: { value: 16 / 9 },
      uDayGradeA: { value: MODE_META[todRef.current].dayGrade },
      uDayGradeB: { value: MODE_META[todRef.current].dayGrade },
      uWarmGlow: { value: MODE_META[todRef.current].warmGlow },
      uNightAmt: { value: MODE_META[todRef.current].nightAmt },
    };

    const shaderMat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERT_SHADER,
      fragmentShader: FRAG_SHADER,
      depthWrite: false,
      depthTest: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), shaderMat);
    scene.add(quad);

    // Load all 3 master pixel-art textures (Day uses Morning + GLSL midday grade!)
    const uniqueUrls: [TimeOfDay[], string][] = [
      [["sunset"], TEX_MAP.sunset],
      [["morning", "day"], TEX_MAP.morning],
      [["night"], TEX_MAP.night],
    ];

    uniqueUrls.forEach(([keys, url]) => {
      loader.load(url, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.NearestFilter;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        if (tex.image?.width && tex.image?.height) {
          uniforms.uImgAspect.value = tex.image.width / tex.image.height;
        }
        for (const k of keys) {
          loaded[k] = tex;
          if (k === todRef.current) {
            uniforms.uTexA.value = tex;
            uniforms.uTexB.value = tex;
            uniforms.uBlend.value = 1.0;
          }
        }
      });
    });

    // Separate particle scene rendered crisply on top of the shader diorama
    const fxScene = new THREE.Scene();
    const fxCam = new THREE.PerspectiveCamera(42, 16 / 9, 0.5, 40);
    fxCam.position.set(0, 0, 10);

    // Crisp square pixel-art petal texture
    const makeSqTex = (glow: boolean) => {
      const c = document.createElement("canvas");
      c.width = 16;
      c.height = 16;
      const ctx = c.getContext("2d")!;
      if (glow) {
        const g = ctx.createRadialGradient(8, 8, 1, 8, 8, 8);
        g.addColorStop(0, "rgba(255,244,180,1)");
        g.addColorStop(0.45, "rgba(255,212,96,0.65)");
        g.addColorStop(1, "rgba(255,212,96,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 16, 16);
      } else {
        ctx.fillStyle = "#fff";
        ctx.fillRect(4, 5, 8, 6);
        ctx.fillRect(5, 4, 6, 8);
      }
      const tex = new THREE.CanvasTexture(c);
      if (!glow) {
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.NearestFilter;
      }
      return tex;
    };

    // 90 tumbling pixel sakura petals blowing from top-right canopy
    const petalTex = makeSqTex(false);
    const petalCount = 90;
    const petalGeo = new THREE.BufferGeometry();
    const petalPos = new Float32Array(petalCount * 3);
    const petalSpeed = new Float32Array(petalCount);
    const petalPhase = new Float32Array(petalCount);
    for (let i = 0; i < petalCount; i++) {
      petalPos[i * 3] = (Math.random() - 0.35) * 18;
      petalPos[i * 3 + 1] = (Math.random() - 0.5) * 10;
      petalPos[i * 3 + 2] = -2 + Math.random() * 4.5;
      petalSpeed[i] = 0.65 + Math.random() * 1.15;
      petalPhase[i] = Math.random() * Math.PI * 2;
    }
    petalGeo.setAttribute("position", new THREE.BufferAttribute(petalPos, 3));
    const petalMat = new THREE.PointsMaterial({
      map: petalTex,
      color: MODE_META[todRef.current].petalCol,
      size: 0.17,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    fxScene.add(new THREE.Points(petalGeo, petalMat));

    // 38 glowing golden fireflies hovering above the meadow
    const flyTex = makeSqTex(true);
    const flyCount = 38;
    const flyGeo = new THREE.BufferGeometry();
    const flyPos = new Float32Array(flyCount * 3);
    const flyBaseY = new Float32Array(flyCount);
    for (let i = 0; i < flyCount; i++) {
      flyPos[i * 3] = (Math.random() - 0.5) * 13;
      const y = -3.4 + Math.random() * 2.5;
      flyPos[i * 3 + 1] = y;
      flyBaseY[i] = y;
      flyPos[i * 3 + 2] = Math.random() * 2;
    }
    flyGeo.setAttribute("position", new THREE.BufferAttribute(flyPos, 3));
    const flyMat = new THREE.PointsMaterial({
      map: flyTex,
      color: 0xffe885,
      size: 0.36,
      transparent: true,
      opacity: MODE_META[todRef.current].firefly,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    fxScene.add(new THREE.Points(flyGeo, flyMat));

    // Subtle rising matcha cup steam wisps (right meadow ~x: 5.5, y: -1.9)
    const steamCount = 12;
    const steamGeo = new THREE.BufferGeometry();
    const steamPos = new Float32Array(steamCount * 3);
    for (let i = 0; i < steamCount; i++) {
      steamPos[i * 3] = 5.45 + (Math.random() - 0.5) * 0.22;
      steamPos[i * 3 + 1] = -2.1 + Math.random() * 1.1;
      steamPos[i * 3 + 2] = 0.5;
    }
    steamGeo.setAttribute("position", new THREE.BufferAttribute(steamPos, 3));
    const steamMat = new THREE.PointsMaterial({
      map: flyTex,
      color: 0xf6f3ec,
      size: 0.28,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    });
    fxScene.add(new THREE.Points(steamGeo, steamMat));

    // 5 layered drifting 16-bit pixel-art clouds across the upper sky
    const makeCloudTex = (variant: number): THREE.CanvasTexture => {
      const c = document.createElement("canvas");
      c.width = 64;
      c.height = 24;
      const ctx = c.getContext("2d")!;

      const shapes: Array<Array<[number, number, number, number]>> = [
        // Wide layered cumulus
        [
          [6, 15, 52, 5],
          [10, 11, 40, 6],
          [16, 7, 22, 6],
          [32, 9, 14, 5],
          [22, 4, 10, 4],
        ],
        // Compact puffed cloud
        [
          [10, 15, 44, 5],
          [14, 11, 34, 5],
          [20, 7, 18, 5],
          [24, 5, 10, 3],
        ],
        // Twin-peak breeze cloud
        [
          [4, 16, 56, 4],
          [8, 12, 22, 5],
          [34, 12, 22, 5],
          [12, 8, 12, 5],
          [38, 9, 12, 4],
          [24, 13, 14, 4],
        ],
      ];

      const rects = shapes[variant % shapes.length];
      // Base fill
      ctx.fillStyle = "#e6e6e6";
      for (const [x, y, w, h] of rects) ctx.fillRect(x, y, w, h);
      // Crisp bright top highlight rows
      ctx.fillStyle = "#ffffff";
      for (const [x, y, w] of rects) ctx.fillRect(x + 1, y, Math.max(1, w - 2), 2);
      // Soft flat shadow base row
      ctx.fillStyle = "#b8b8c4";
      const [bx, by, bw, bh] = rects[0];
      ctx.fillRect(bx + 1, by + bh - 2, Math.max(1, bw - 2), 2);
      ctx.fillStyle = "#a3a3b2";
      ctx.fillRect(bx + 2, by + bh - 1, Math.max(1, bw - 4), 1);

      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      return tex;
    };

    const cloudSpecs = [
      { variant: 0, x: -7.2, y: 2.85, z: -2.6, width: 2.8, speed: 0.16, depthOpacity: 0.85 },
      { variant: 1, x: -2.1, y: 3.30, z: -3.1, width: 2.1, speed: 0.14, depthOpacity: 0.72 },
      { variant: 2, x: 1.8, y: 2.25, z: -1.9, width: 2.6, speed: 0.24, depthOpacity: 0.90 },
      { variant: 1, x: 6.4, y: 2.95, z: -1.3, width: 1.7, speed: 0.28, depthOpacity: 0.78 },
      { variant: 0, x: 9.2, y: 1.92, z: -2.2, width: 2.3, speed: 0.20, depthOpacity: 0.68 },
    ];
    const cloudTextures = [makeCloudTex(0), makeCloudTex(1), makeCloudTex(2)];
    const cloudGeo = new THREE.PlaneGeometry(1, 24 / 64);
    const cloudObjects = cloudSpecs.map((spec) => {
      const mat = new THREE.MeshBasicMaterial({
        map: cloudTextures[spec.variant],
        color: MODE_META[todRef.current].cloudCol,
        transparent: true,
        opacity: MODE_META[todRef.current].cloudOpacity * spec.depthOpacity,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(cloudGeo, mat);
      mesh.position.set(spec.x, spec.y, spec.z);
      mesh.scale.set(spec.width, spec.width, 1);
      fxScene.add(mesh);
      return { mesh, mat, speed: spec.speed, depthOpacity: spec.depthOpacity };
    });
    let cloudBaseOpacity = MODE_META[todRef.current].cloudOpacity;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      renderer.setSize(w, h, false);
      uniforms.uResolution.value.set(w, h);
      fxCam.aspect = w / h;
      fxCam.updateProjectionMatrix();
    };
    resize();
    window.addEventListener("resize", resize);

    let targetMx = 0;
    let targetMy = 0;
    const onMove = (e: MouseEvent) => {
      targetMx = (e.clientX / window.innerWidth - 0.5) * 2;
      targetMy = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener("mousemove", onMove, { passive: true });

    let raf = 0;
    let prevTod = todRef.current;
    let blendStart = 0;
    const start = performance.now();
    let prevNow = start;
    const tmpCol = new THREE.Color();

    renderer.autoClear = false;

    const animate = (now: number) => {
      raf = requestAnimationFrame(animate);
      const t = (now - start) * 0.001;
      const dt = Math.min(0.05, Math.max(0, (now - prevNow) * 0.001));
      prevNow = now;
      const tod = todRef.current;
      const meta = MODE_META[tod];

      if (tod !== prevTod) {
        const nextTex = loaded[tod];
        if (nextTex) {
          uniforms.uTexA.value = uniforms.uTexB.value;
          uniforms.uDayGradeA.value = uniforms.uDayGradeB.value;
          uniforms.uTexB.value = nextTex;
          uniforms.uDayGradeB.value = meta.dayGrade;
          uniforms.uBlend.value = 0.0;
          blendStart = t;
          prevTod = tod;
        }
      }

      if (uniforms.uBlend.value < 1.0) {
        uniforms.uBlend.value = Math.min(1.0, (t - blendStart) / 0.62);
      }

      uniforms.uTime.value = reducedMotion ? 0 : t;
      uniforms.uMouse.value.x += (targetMx - uniforms.uMouse.value.x) * 0.05;
      uniforms.uMouse.value.y += (-targetMy - uniforms.uMouse.value.y) * 0.05;
      uniforms.uWarmGlow.value += (meta.warmGlow - uniforms.uWarmGlow.value) * 0.05;
      uniforms.uNightAmt.value += (meta.nightAmt - uniforms.uNightAmt.value) * 0.05;

      // Update particles & drifting sky clouds
      petalMat.color.lerp(tmpCol.setHex(meta.petalCol), 0.05);
      flyMat.opacity += (meta.firefly - flyMat.opacity) * 0.05;
      cloudBaseOpacity += (meta.cloudOpacity - cloudBaseOpacity) * 0.05;

      if (!reducedMotion) {
        const pa = petalGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < petalCount; i++) {
          const sp = petalSpeed[i];
          const ph = petalPhase[i];
          let px = pa.getX(i) - 0.022 * sp + Math.sin(t * 1.4 + ph) * 0.014;
          let py = pa.getY(i) - 0.018 * sp + Math.cos(t * 1.1 + ph) * 0.005;
          if (py < -4.8 || px < -9.5) {
            py = 4.2 + Math.random() * 1.8;
            px = 1.2 + Math.random() * 9.5;
          }
          pa.setXYZ(i, px, py, pa.getZ(i));
        }
        pa.needsUpdate = true;

        const fa = flyGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < flyCount; i++) {
          const fx = fa.getX(i) + Math.sin(t * 0.8 + i * 2.1) * 0.005;
          const fy = flyBaseY[i] + Math.sin(t * 1.8 + i * 1.4) * 0.25;
          fa.setXYZ(i, fx, fy, fa.getZ(i));
        }
        fa.needsUpdate = true;

        const sa = steamGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < steamCount; i++) {
          let sx = sa.getX(i) + Math.sin(t * 2.2 + i) * 0.004;
          let sy = sa.getY(i) + 0.008;
          if (sy > -0.95) {
            sy = -2.15;
            sx = 5.45 + (Math.random() - 0.5) * 0.18;
          }
          sa.setXYZ(i, sx, sy, sa.getZ(i));
        }
        sa.needsUpdate = true;
      }

      tmpCol.setHex(meta.cloudCol);
      for (const cloud of cloudObjects) {
        if (!reducedMotion) {
          cloud.mesh.position.x -= cloud.speed * dt;
          if (cloud.mesh.position.x < -11.5) {
            cloud.mesh.position.x = 11.5;
          }
        }
        const cx = cloud.mesh.position.x;
        const leftFade = Math.min(1, Math.max(0, (cx + 11.2) / 2.7));
        const rightFade = Math.min(1, Math.max(0, (11.2 - cx) / 2.7));
        const canopySoft = cx > 3.2 ? Math.max(0.42, 1 - (cx - 3.2) * 0.11) : 1;
        cloud.mat.color.lerp(tmpCol, 0.05);
        cloud.mat.opacity = cloudBaseOpacity * cloud.depthOpacity * leftFade * rightFade * canopySoft;
      }

      fxCam.position.x = -uniforms.uMouse.value.x * 0.28;
      fxCam.position.y = -uniforms.uMouse.value.y * 0.14;

      renderer.clear();
      renderer.render(scene, orthoCam);
      renderer.clearDepth();
      renderer.render(fxScene, fxCam);
    };
    raf = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("resize", resize);
      Object.values(loaded).forEach((tx) => tx?.dispose());
      placeholder.dispose();
      petalTex.dispose();
      flyTex.dispose();
      petalGeo.dispose();
      petalMat.dispose();
      flyGeo.dispose();
      flyMat.dispose();
      steamGeo.dispose();
      steamMat.dispose();
      cloudTextures.forEach((tx) => tx.dispose());
      cloudGeo.dispose();
      cloudObjects.forEach((c) => c.mat.dispose());
      shaderMat.dispose();
      renderer.dispose();
    };
  }, []);

  if (fallback) {
    return (
      <div
        className="hero-canvas-wrap"
        style={{
          backgroundImage: `url("${TEX_MAP[timeOfDay]}")`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
      />
    );
  }

  return <div ref={containerRef} className="hero-canvas-wrap" aria-hidden="true" />;
}
