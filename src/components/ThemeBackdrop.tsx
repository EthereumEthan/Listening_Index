"use client";

import React, { useEffect, useRef, useState } from "react";
import { getThemeEffect, type ThemeEffect } from "@/lib/themes";

/**
 * Full-viewport ambient Canvas 2D backdrop rendered only on lo-fi themes.
 * Effects are adapted from open-source MIT-licensed GitHub repositories:
 *  - rain:   greywen/web-weather (SoA Float32Array streaks + splash object pool)
 *  - snow:   greywen/web-weather & cahilfoley/react-snowfall (swaying depth flakes + snowbank)
 *  - space:  UsmanDevCraft/grok-shooting-stars (rotating polar starfield + shooting stars)
 *  - nature: travishorn/Fireflies & NishikantaRay/seasonalfx (bioluminescent fireflies + drifting leaves)
 *  - sakura: notched 3D-tumbling cherry blossom petals + twilight blossom branches
 *  - train:  sleeper-car window parallax twilight ridges, skyline & catenary wires
 *  - autumn: swirling crimson/gold maple & oak leaves + dusk wind ribbons
 *  - ocean:  moonlit layered rolling waves + shimmering reflection & bioluminescent foam
 */

function readCurrentDomEffect(): ThemeEffect | null {
  if (typeof document === "undefined") return null;
  const theme = document.documentElement.getAttribute("data-theme");
  return getThemeEffect(theme);
}

interface Renderer {
  resize: (width: number, height: number) => void;
  frame: (ctx: CanvasRenderingContext2D, width: number, height: number, dt: number, nowSec: number) => void;
}

// ---------------------------------------------------------------------------
// 1. Rainy window — highrise after midnight with lavender humidifier mist
//    (SoA Float32Array streaks adapted from greywen/web-weather)
// ---------------------------------------------------------------------------
function buildHighriseSkylineCanvas(w: number, h: number): HTMLCanvasElement {
  const off = document.createElement("canvas");
  off.width = Math.max(1, Math.round(w));
  off.height = Math.max(1, Math.round(h));
  const ctx = off.getContext("2d");
  if (!ctx) return off;

  const baseY = h;
  const horizonTop = h * 0.62;
  let x = -12;
  let seed = 417;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Back haze towers (very soft distant layer)
  while (x < w + 40) {
    const bw = 38 + Math.floor(rand() * 76);
    const bh = h * (0.14 + rand() * 0.24);
    const topY = baseY - bh;
    ctx.fillStyle = "rgba(8, 13, 24, 0.42)";
    ctx.fillRect(x, topY, bw, bh);
    x += bw + Math.floor(rand() * 14) - 6;
  }

  // Closer silhouette skyscrapers + warm distant apartment pinprick lights
  x = -18;
  while (x < w + 50) {
    const bw = 44 + Math.floor(rand() * 88);
    const bh = h * (0.10 + rand() * 0.22);
    const topY = baseY - bh;
    ctx.fillStyle = "rgba(6, 10, 20, 0.66)";
    ctx.fillRect(x, topY, bw, bh);

    // Subtle rooftop beacon / spire on tallest towers
    if (bh > h * 0.25 && rand() > 0.45) {
      const spireX = x + bw * 0.5;
      ctx.fillStyle = "rgba(255, 166, 136, 0.34)";
      ctx.beginPath();
      ctx.arc(spireX, topY - 4, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Scattered out-of-focus warm & silver-lavender window specks
    const cols = Math.floor((bw - 10) / 10);
    const rows = Math.floor((bh - 14) / 11);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rand() > 0.24) continue;
        const wx = x + 6 + c * 10 + (rand() - 0.5) * 1.4;
        const wy = topY + 8 + r * 11;
        const warm = rand() > 0.28;
        const a = 0.09 + rand() * 0.22;
        ctx.fillStyle = warm
          ? `rgba(255, 198, 136, ${a.toFixed(3)})`
          : `rgba(196, 190, 240, ${(a * 0.85).toFixed(3)})`;
        ctx.fillRect(wx, wy, 2.6, 1.9);
      }
    }
    x += bw + Math.floor(rand() * 18) - 4;
  }

  // Dissolve base gently into midnight fog below the apartment window
  const fog = ctx.createLinearGradient(0, horizonTop, 0, baseY);
  fog.addColorStop(0, "rgba(13, 19, 34, 0)");
  fog.addColorStop(0.65, "rgba(11, 16, 30, 0.26)");
  fog.addColorStop(1, "rgba(7, 10, 20, 0.72)");
  ctx.fillStyle = fog;
  ctx.fillRect(0, horizonTop, w, baseY - horizonTop);

  return off;
}

function buildMistPuffCanvas(size: number): HTMLCanvasElement {
  const off = document.createElement("canvas");
  off.width = size;
  off.height = size;
  const ctx = off.getContext("2d");
  if (!ctx) return off;
  const r = size * 0.5;
  const g = ctx.createRadialGradient(r, r, r * 0.05, r, r, r);
  g.addColorStop(0, "rgba(198, 184, 238, 0.28)");
  g.addColorStop(0.45, "rgba(168, 152, 218, 0.13)");
  g.addColorStop(1, "rgba(148, 134, 204, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return off;
}

function createRainRenderer(initialW: number, initialH: number): Renderer {
  let width = initialW;
  let height = initialH;
  const wind = -1.65;

  let skylineCache = buildHighriseSkylineCanvas(width, height);
  const mistPuff = buildMistPuffCanvas(220);

  const MAX_DROPS = 300;
  const BIN_COUNT = 3;
  const binStyles = [
    "rgba(182, 206, 240, 0.22)",
    "rgba(202, 218, 248, 0.36)",
    "rgba(226, 236, 255, 0.54)",
  ];
  const binWidths = [0.85, 1.25, 1.7];

  const dropX = new Float32Array(MAX_DROPS);
  const dropY = new Float32Array(MAX_DROPS);
  const dropSpeed = new Float32Array(MAX_DROPS);
  const dropLen = new Float32Array(MAX_DROPS);
  const dropBin = new Uint8Array(MAX_DROPS);

  const initDrop = (i: number, scatterY: boolean) => {
    const bin = i % BIN_COUNT;
    dropBin[i] = bin;
    dropX[i] = Math.random() * (width + 260) - 80;
    dropY[i] = scatterY ? Math.random() * height : -Math.random() * 140 - 20;
    const depth = bin + 1;
    dropSpeed[i] = (6.2 + Math.random() * 4.8) * (0.68 + depth * 0.26);
    dropLen[i] = (17 + Math.random() * 21) * (0.7 + depth * 0.32);
  };

  for (let i = 0; i < MAX_DROPS; i++) initDrop(i, true);

  // Subtle window-sill mist drips (much calmer than ground-floor street splashes)
  const MAX_SPLASH = 60;
  const spX = new Float32Array(MAX_SPLASH);
  const spY = new Float32Array(MAX_SPLASH);
  const spVx = new Float32Array(MAX_SPLASH);
  const spVy = new Float32Array(MAX_SPLASH);
  const spLife = new Float32Array(MAX_SPLASH);
  let spCount = 0;

  const spawnSplash = (x: number, y: number) => {
    if (spCount >= MAX_SPLASH) return;
    const idx = spCount++;
    spX[idx] = x;
    spY[idx] = y;
    spVx[idx] = (Math.random() - 0.5) * 1.6;
    spVy[idx] = -(0.8 + Math.random() * 1.6);
    spLife[idx] = 1;
  };

  // Out-of-focus distant high-rise city lights behind wet glass
  const bokeh = Array.from({ length: 20 }, (_, i) => ({
    x: Math.random() * width,
    y: height * (0.34 + Math.random() * 0.58),
    r: 28 + Math.random() * 68,
    phase: Math.random() * Math.PI * 2,
    speed: 0.18 + Math.random() * 0.28,
    tint: i % 4 === 0 ? "lavender" : i % 3 === 0 ? "silver" : "warm",
    alpha: 0.055 + Math.random() * 0.065,
  }));

  // Slow beads sliding lazily down the highrise glass pane
  const beads = Array.from({ length: 28 }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    r: 1.9 + Math.random() * 2.6,
    speed: 0.28 + Math.random() * 0.72,
    wobble: Math.random() * Math.PI * 2,
    tail: 34 + Math.random() * 58,
  }));

  // Slow-rising ultrasonic humidifier lavender mist plumes (lower-left corner)
  const mistPlumes = [
    { offset: 0.0, period: 11.5, driftX: 0.05, scale: 1.05, maxAlpha: 0.34 },
    { offset: 3.8, period: 13.0, driftX: 0.09, scale: 1.38, maxAlpha: 0.26 },
    { offset: 7.4, period: 10.8, driftX: 0.03, scale: 0.92, maxAlpha: 0.28 },
    { offset: 9.2, period: 14.2, driftX: 0.12, scale: 1.55, maxAlpha: 0.20 },
  ];

  return {
    resize(w, h) {
      width = w;
      height = h;
      skylineCache = buildHighriseSkylineCanvas(w, h);
      for (const b of bokeh) {
        b.x = Math.min(w, Math.max(0, b.x));
        b.y = Math.min(h, Math.max(h * 0.28, b.y));
      }
      for (const bd of beads) {
        bd.x = Math.random() * w;
      }
    },
    frame(ctx, w, h, dt, nowSec) {
      const scale = dt * 60;
      ctx.clearRect(0, 0, w, h);

      // Deep after-midnight highrise rain sky
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#0C1220");
      bg.addColorStop(0.52, "#141D32");
      bg.addColorStop(1, "#090D18");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Warm dim bedside lamp bounce reflecting gently off upper-right interior glass
      const lamp = ctx.createRadialGradient(w * 0.86, h * 0.12, 10, w * 0.86, h * 0.12, Math.max(w, h) * 0.50);
      lamp.addColorStop(0, "rgba(248, 178, 114, 0.24)");
      lamp.addColorStop(0.45, "rgba(240, 168, 104, 0.08)");
      lamp.addColorStop(1, "rgba(240, 168, 104, 0)");
      ctx.fillStyle = lamp;
      ctx.fillRect(0, 0, w, h);

      // Soft lavender ultrasonic humidifier halo from lower-left ledge
      const lav = ctx.createRadialGradient(w * 0.12, h * 0.92, 10, w * 0.12, h * 0.92, Math.max(w, h) * 0.48);
      lav.addColorStop(0, "rgba(176, 154, 224, 0.24)");
      lav.addColorStop(0.48, "rgba(146, 128, 200, 0.09)");
      lav.addColorStop(1, "rgba(130, 116, 186, 0)");
      ctx.fillStyle = lav;
      ctx.fillRect(0, 0, w, h);

      // Distant blurred highrise skyline below eye level
      ctx.drawImage(skylineCache, 0, 0, w, h);

      // Out-of-focus skyscraper city bokeh lights
      for (const b of bokeh) {
        const pulse = 0.86 + Math.sin(nowSec * b.speed + b.phase) * 0.14;
        const grad = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
        const rgb =
          b.tint === "lavender"
            ? "196, 180, 240"
            : b.tint === "silver"
              ? "166, 206, 244"
              : "255, 192, 128";
        grad.addColorStop(0, `rgba(${rgb}, ${(b.alpha * pulse * 1.45).toFixed(3)})`);
        grad.addColorStop(0.6, `rgba(${rgb}, ${(b.alpha * pulse * 0.5).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Bin-grouped SoA rain streaks with subtle gust breathing
      const gust = Math.sin(nowSec * 0.22) * 0.28;
      const groundY = h - 2;
      const dxFactor = (wind + gust) * 2.1;
      for (let i = 0; i < MAX_DROPS; i++) {
        const spd = dropSpeed[i] * scale;
        dropY[i] += spd;
        dropX[i] += (wind + gust) * scale;

        if (dropY[i] >= groundY) {
          if (Math.random() < 0.12 && spCount < MAX_SPLASH - 1) {
            spawnSplash(dropX[i], groundY);
          }
          initDrop(i, false);
        } else if (dropX[i] < -120 || dropX[i] > w + 220) {
          initDrop(i, false);
        }
      }

      ctx.lineCap = "round";
      for (let b = 0; b < BIN_COUNT; b++) {
        ctx.strokeStyle = binStyles[b];
        ctx.lineWidth = binWidths[b];
        ctx.beginPath();
        for (let i = 0; i < MAX_DROPS; i++) {
          if (dropBin[i] !== b) continue;
          const x = dropX[i];
          const y = dropY[i];
          const len = dropLen[i];
          ctx.moveTo(x, y);
          ctx.lineTo(x + dxFactor, y + len);
        }
        ctx.stroke();
      }

      // Slow condensation beads running lazily down the highrise glass
      for (const bd of beads) {
        bd.y += bd.speed * scale;
        const wx = bd.x + Math.sin(bd.y * 0.025 + bd.wobble) * 1.6;
        if (bd.y - bd.tail > h) {
          bd.y = -Math.random() * 120;
          bd.x = Math.random() * w;
        }
        const trail = ctx.createLinearGradient(wx, bd.y - bd.tail, wx, bd.y);
        trail.addColorStop(0, "rgba(212, 206, 240, 0)");
        trail.addColorStop(1, "rgba(212, 206, 240, 0.28)");
        ctx.strokeStyle = trail;
        ctx.lineWidth = bd.r * 0.68;
        ctx.beginPath();
        ctx.moveTo(wx, bd.y - bd.tail);
        ctx.lineTo(wx, bd.y);
        ctx.stroke();

        ctx.fillStyle = "rgba(232, 228, 250, 0.52)";
        ctx.beginPath();
        ctx.arc(wx, bd.y, bd.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Slow-rising ultrasonic humidifier lavender mist plumes
      ctx.save();
      for (const p of mistPlumes) {
        const progress = ((nowSec + p.offset) % p.period) / p.period;
        const fadeIn = Math.min(1, progress / 0.22);
        const fadeOut = Math.max(0, 1 - (progress - 0.35) / 0.65);
        const alpha = fadeIn * fadeOut * p.maxAlpha;
        if (alpha <= 0.005) continue;

        const size = (160 + progress * 240) * p.scale;
        const mx = w * (0.09 + p.driftX * progress) + Math.sin(nowSec * 0.38 + p.offset) * 18;
        const my = h * (0.98 - progress * 0.42);
        ctx.globalAlpha = alpha;
        ctx.drawImage(mistPuff, mx - size * 0.5, my - size * 0.5, size, size);
      }
      ctx.restore();

      // Subtle window-sill bead drips
      let i = 0;
      ctx.fillStyle = "rgba(218, 214, 242, 0.46)";
      ctx.beginPath();
      while (i < spCount) {
        spVy[i] += 0.14 * scale;
        spX[i] += spVx[i] * scale;
        spY[i] += spVy[i] * scale;
        spLife[i] -= 0.052 * scale;
        if (spLife[i] <= 0) {
          const last = --spCount;
          spX[i] = spX[last];
          spY[i] = spY[last];
          spVx[i] = spVx[last];
          spVy[i] = spVy[last];
          spLife[i] = spLife[last];
        } else {
          const r = 1.0 + spLife[i] * 0.9;
          ctx.moveTo(spX[i] + r, spY[i]);
          ctx.arc(spX[i], spY[i], r, 0, Math.PI * 2);
          i++;
        }
      }
      ctx.fill();
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Snowy cabin — adapted from greywen/web-weather & cahilfoley/react-snowfall
// ---------------------------------------------------------------------------
function createSnowRenderer(initialW: number, initialH: number): Renderer {
  let width = initialW;
  let height = initialH;

  const FLAKE_COUNT = 210;
  const flakes = Array.from({ length: FLAKE_COUNT }, (_, i) => {
    const layer = i % 3; // 0 = far, 1 = mid, 2 = near bokeh
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      radius: layer === 0 ? 1.4 + Math.random() * 1.4 : layer === 1 ? 2.5 + Math.random() * 2.4 : 4.8 + Math.random() * 4.2,
      speed: layer === 0 ? 0.48 + Math.random() * 0.48 : layer === 1 ? 0.95 + Math.random() * 0.8 : 1.4 + Math.random() * 1.05,
      drift: (Math.random() - 0.5) * 0.45,
      phase: Math.random() * Math.PI * 2,
      swayAmp: layer === 0 ? 0.25 : layer === 1 ? 0.55 : 0.85,
      swayRate: 0.015 + Math.random() * 0.025,
      opacity: layer === 0 ? 0.65 + Math.random() * 0.25 : layer === 1 ? 0.84 + Math.random() * 0.16 : 0.55 + Math.random() * 0.28,
      layer,
    };
  });

  // Gentle 1D heightmap snowdrift along the bottom edge
  const PILE_SEGMENTS = 64;
  const pileHeights = new Float32Array(PILE_SEGMENTS);
  for (let i = 0; i < PILE_SEGMENTS; i++) {
    const t = i / (PILE_SEGMENTS - 1);
    pileHeights[i] = 14 + Math.sin(t * Math.PI * 2.6 + 0.5) * 7 + Math.sin(t * Math.PI * 5.2) * 3;
  }

  return {
    resize(w, h) {
      width = w;
      height = h;
    },
    frame(ctx, w, h, dt, nowSec) {
      const scale = dt * 60;
      ctx.clearRect(0, 0, w, h);

      // Rich winter-dusk blue-lavender sky with soft rose horizon blush
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#AEC5E0");
      sky.addColorStop(0.5, "#C9DAEC");
      sky.addColorStop(1, "#E2ECF6");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      const blush = ctx.createRadialGradient(w * 0.78, h * 0.16, 20, w * 0.78, h * 0.16, Math.max(w, h) * 0.56);
      blush.addColorStop(0, "rgba(242, 186, 202, 0.44)");
      blush.addColorStop(1, "rgba(242, 186, 202, 0)");
      ctx.fillStyle = blush;
      ctx.fillRect(0, 0, w, h);

      // Distant soft pine ridge silhouette so the winter cabin scene feels unmistakably alive
      ctx.fillStyle = "rgba(128, 154, 186, 0.24)";
      ctx.beginPath();
      ctx.moveTo(0, h);
      const ridgeSteps = 28;
      for (let i = 0; i <= ridgeSteps; i++) {
        const rx = (i / ridgeSteps) * w;
        const ry = h * 0.84 - Math.sin(i * 0.65) * 26 - Math.cos(i * 1.45) * 14;
        ctx.lineTo(rx, ry);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      const windGust = Math.sin(nowSec * 0.28) * 0.45 + 0.18;

      for (const f of flakes) {
        f.phase += f.swayRate * scale;
        f.y += f.speed * scale;
        f.x += (f.drift + windGust + Math.sin(f.phase) * f.swayAmp) * scale;

        if (f.y > h + f.radius + 4) {
          // Gently build up snowdrift where flakes land
          const idx = Math.max(0, Math.min(PILE_SEGMENTS - 1, Math.floor((f.x / Math.max(1, w)) * PILE_SEGMENTS)));
          pileHeights[idx] = Math.min(38, pileHeights[idx] + 0.12);
          f.y = -f.radius - Math.random() * 20;
          f.x = Math.random() * w;
        }
        if (f.x > w + 16) f.x = -16;
        if (f.x < -16) f.x = w + 16;

        if (f.layer === 2) {
          // Soft out-of-focus bokeh flake
          const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.radius);
          g.addColorStop(0, `rgba(255, 255, 255, ${(f.opacity * 1.15).toFixed(3)})`);
          g.addColorStop(0.55, `rgba(232, 240, 252, ${(f.opacity * 0.65).toFixed(3)})`);
          g.addColorStop(1, "rgba(255, 255, 255, 0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Crisp snowflake with slate-blue halo so it pops against winter sky & glass
          ctx.fillStyle = `rgba(112, 142, 178, ${(f.opacity * 0.42).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(f.x, f.y + 0.9, f.radius + 0.8, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = `rgba(255, 255, 255, ${f.opacity.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Soft bottom snowdrift curve
      ctx.beginPath();
      ctx.moveTo(0, h);
      const step = w / (PILE_SEGMENTS - 1);
      for (let i = 0; i < PILE_SEGMENTS; i++) {
        const px = i * step;
        const py = h - pileHeights[i];
        if (i === 0) {
          ctx.lineTo(px, py);
        } else {
          const prevX = (i - 1) * step;
          const prevY = h - pileHeights[i - 1];
          const cx = (prevX + px) / 2;
          ctx.quadraticCurveTo(prevX, prevY, cx, (prevY + py) / 2);
        }
      }
      ctx.lineTo(w, h - pileHeights[PILE_SEGMENTS - 1]);
      ctx.lineTo(w, h);
      ctx.closePath();
      const driftGrad = ctx.createLinearGradient(0, h - 38, 0, h);
      driftGrad.addColorStop(0, "rgba(255, 255, 255, 0.92)");
      driftGrad.addColorStop(1, "rgba(222, 234, 246, 0.96)");
      ctx.fillStyle = driftGrad;
      ctx.fill();
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Lo-fi cosmos — adapted from UsmanDevCraft/grok-shooting-stars
// ---------------------------------------------------------------------------
function createSpaceRenderer(initialW: number, initialH: number): Renderer {
  let width = initialW;
  let height = initialH;

  const STAR_COUNT = 260;
  const starPalette = ["#FFFFFF", "#E6DCFF", "#C9E4FF", "#FFD7EC", "#FFE9C8"];
  const initStars = () =>
    Array.from({ length: STAR_COUNT }, (_, i) => ({
      angle: Math.random() * Math.PI * 2,
      radius: Math.random() * Math.hypot(width, height) * 0.95,
      speed: 0.00014 + Math.random() * 0.00024,
      size: Math.random() < 0.14 ? 1.7 + Math.random() * 1.4 : 0.65 + Math.random() * 1.0,
      phase: i * 0.71,
      color: starPalette[i % starPalette.length],
      bright: i % 16 === 0,
    }));

  let stars = initStars();

  interface ShootingStar {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
    maxLife: number;
    hue: string;
  }

  const shootingStars: ShootingStar[] = [];
  let meteorCooldown = 0.75; // First meteor appears swiftly for visual charm

  const spawnMeteor = () => {
    const startX = Math.random() * width * 0.68;
    const startY = Math.random() * height * 0.42;
    const speed = 4.6 + Math.random() * 2.8;
    const angle = 0.34 + Math.random() * 0.25;
    const hues = ["240, 224, 255", "200, 228, 255", "255, 198, 232"];
    shootingStars.push({
      x: startX,
      y: startY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 72,
      maxLife: 72,
      hue: hues[Math.floor(Math.random() * hues.length)],
    });
  };

  // Pre-rendered transparent crescent moon sprite (zero per-frame allocations)
  const moonOff = document.createElement("canvas");
  moonOff.width = 48;
  moonOff.height = 48;
  const mctx = moonOff.getContext("2d");
  if (mctx) {
    mctx.fillStyle = "rgba(250, 244, 255, 0.95)";
    mctx.beginPath();
    mctx.arc(24, 24, 16, 0, Math.PI * 2);
    mctx.fill();
    mctx.globalCompositeOperation = "destination-out";
    mctx.beginPath();
    mctx.arc(31, 19, 14, 0, Math.PI * 2);
    mctx.fill();
  }

  return {
    resize(w, h) {
      width = w;
      height = h;
      stars = initStars();
    },
    frame(ctx, w, h, dt, nowSec) {
      const scale = dt * 60;
      ctx.clearRect(0, 0, w, h);

      // Deep velvety indigo cosmos backdrop
      const sky = ctx.createLinearGradient(0, 0, w, h);
      sky.addColorStop(0, "#090819");
      sky.addColorStop(0.55, "#110E2A");
      sky.addColorStop(1, "#0B0A1F");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Soft luminous drifting nebula clouds
      const neb1X = w * 0.22 + Math.sin(nowSec * 0.14) * 28;
      const neb1Y = h * 0.24 + Math.cos(nowSec * 0.12) * 18;
      const neb1 = ctx.createRadialGradient(neb1X, neb1Y, 10, neb1X, neb1Y, Math.max(w, h) * 0.50);
      neb1.addColorStop(0, "rgba(176, 130, 255, 0.38)");
      neb1.addColorStop(0.48, "rgba(116, 82, 224, 0.18)");
      neb1.addColorStop(1, "rgba(104, 72, 196, 0)");
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, w, h);

      const neb2X = w * 0.78 + Math.cos(nowSec * 0.11) * 26;
      const neb2Y = h * 0.72 + Math.sin(nowSec * 0.13) * 20;
      const neb2 = ctx.createRadialGradient(neb2X, neb2Y, 10, neb2X, neb2Y, Math.max(w, h) * 0.50);
      neb2.addColorStop(0, "rgba(255, 142, 210, 0.32)");
      neb2.addColorStop(0.46, "rgba(88, 192, 255, 0.15)");
      neb2.addColorStop(1, "rgba(92, 178, 240, 0)");
      ctx.fillStyle = neb2;
      ctx.fillRect(0, 0, w, h);

      // Rotating starfield (grok-shooting-stars polar orbit)
      const cx = w * 0.72;
      const cy = h * 0.88;
      const brightCoords: Array<{ x: number; y: number }> = [];

      for (const s of stars) {
        s.angle += s.speed * scale;
        const x = cx + s.radius * Math.cos(s.angle);
        const y = cy + s.radius * Math.sin(s.angle);
        if (x < -10 || x > w + 10 || y < -10 || y > h + 10) continue;

        const flicker = 0.52 + Math.abs(Math.sin(nowSec * 1.45 + s.phase)) * 0.48;
        if (s.bright) {
          brightCoords.push({ x, y });
          const glow = ctx.createRadialGradient(x, y, 0, x, y, s.size * 5.2);
          glow.addColorStop(0, `rgba(224, 208, 255, ${(flicker * 0.60).toFixed(3)})`);
          glow.addColorStop(1, "rgba(214, 198, 255, 0)");
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(x, y, s.size * 5.2, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.globalAlpha = flicker;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(x, y, s.size * 1.08, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Subtle constellation hairlines connecting nearby bright stars
      ctx.strokeStyle = "rgba(212, 196, 255, 0.22)";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let i = 0; i < brightCoords.length; i++) {
        for (let j = i + 1; j < brightCoords.length; j++) {
          const a = brightCoords[i];
          const b = brightCoords[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 185) {
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          }
        }
      }
      ctx.stroke();

      // Luminous crescent moon in clear upper-right observatory sky (true transparent cutout)
      const moonX = w * 0.94;
      const moonY = h * 0.095;
      const moonGlow = ctx.createRadialGradient(moonX, moonY, 6, moonX, moonY, 80);
      moonGlow.addColorStop(0, "rgba(244, 232, 255, 0.34)");
      moonGlow.addColorStop(0.45, "rgba(196, 172, 255, 0.12)");
      moonGlow.addColorStop(1, "rgba(244, 232, 255, 0)");
      ctx.fillStyle = moonGlow;
      ctx.beginPath();
      ctx.arc(moonX, moonY, 80, 0, Math.PI * 2);
      ctx.fill();

      ctx.drawImage(moonOff, moonX - 24, moonY - 24);

      // Shooting stars
      meteorCooldown -= dt;
      if (meteorCooldown <= 0 && shootingStars.length < 3) {
        spawnMeteor();
        meteorCooldown = 0.85 + Math.random() * 1.2;
      }

      for (let i = shootingStars.length - 1; i >= 0; i--) {
        const m = shootingStars[i];
        const opacity = Math.sin((m.life / m.maxLife) * Math.PI);
        const tailX = m.x - m.vx * 28;
        const tailY = m.y - m.vy * 28;

        const grad = ctx.createLinearGradient(m.x, m.y, tailX, tailY);
        grad.addColorStop(0, `rgba(${m.hue}, ${Math.min(1, opacity * 1.2).toFixed(3)})`);
        grad.addColorStop(0.35, `rgba(${m.hue}, ${(opacity * 0.58).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${m.hue}, 0)`);

        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();

        ctx.fillStyle = `rgba(255, 255, 255, ${opacity.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, 2.2, 0, Math.PI * 2);
        ctx.fill();

        m.x += m.vx * scale;
        m.y += m.vy * scale;
        m.life -= scale;
        if (m.life <= 0) shootingStars.splice(i, 1);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Forest canopy — adapted from travishorn/Fireflies + drifting leaves
// ---------------------------------------------------------------------------
function createNatureRenderer(initialW: number, initialH: number): Renderer {
  let width = initialW;
  let height = initialH;

  // Fireflies (travishorn/Fireflies smooth fade-in / fade-out lifecycle)
  const MAX_FLIES = 46;
  interface Firefly {
    x: number;
    y: number;
    vx: number;
    vy: number;
    size: number;
    age: number;
    lifeSpan: number;
    phase: number;
    hue: string;
  }

  const spawnFly = (randomAge: boolean): Firefly => {
    const lifeSpan = 160 + Math.random() * 180;
    const hues = ["244, 232, 120", "202, 248, 128", "255, 206, 108"];
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.72,
      vy: (Math.random() - 0.5) * 0.42,
      size: 2.1 + Math.random() * 3.0,
      age: randomAge ? Math.random() * lifeSpan : 0,
      lifeSpan,
      phase: Math.random() * Math.PI * 2,
      hue: hues[Math.floor(Math.random() * hues.length)],
    };
  };

  const flies: Firefly[] = Array.from({ length: MAX_FLIES }, () => spawnFly(true));

  // Tumbling botanical leaves & warm blossom petals (seasonalfx style)
  const LEAF_COUNT = 34;
  const leafColors = [
    "rgba(142, 204, 128, 0.58)",
    "rgba(178, 224, 142, 0.52)",
    "rgba(240, 208, 114, 0.48)",
    "rgba(110, 174, 112, 0.56)",
  ];
  const leaves = Array.from({ length: LEAF_COUNT }, (_, i) => ({
    x: Math.random() * width,
    y: Math.random() * height,
    size: 5.5 + Math.random() * 8.5,
    speedY: 0.45 + Math.random() * 0.65,
    speedX: 0.25 + Math.random() * 0.45,
    rot: Math.random() * Math.PI * 2,
    rotSpeed: (Math.random() - 0.5) * 0.025,
    swayPhase: Math.random() * Math.PI * 2,
    swayRate: 0.016 + Math.random() * 0.018,
    color: leafColors[i % leafColors.length],
  }));

  return {
    resize(w, h) {
      width = w;
      height = h;
    },
    frame(ctx, w, h, dt, nowSec) {
      const scale = dt * 60;
      ctx.clearRect(0, 0, w, h);

      // Rich mossy twilight garden gradient
      const bg = ctx.createLinearGradient(0, 0, w * 0.4, h);
      bg.addColorStop(0, "#1E3625");
      bg.addColorStop(0.55, "#13261A");
      bg.addColorStop(1, "#0C1811");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Warm dappled golden-hour sunlight shafts from upper-left canopy
      const sun = ctx.createRadialGradient(w * 0.14, h * 0.08, 20, w * 0.14, h * 0.08, Math.max(w, h) * 0.72);
      sun.addColorStop(0, "rgba(244, 214, 116, 0.32)");
      sun.addColorStop(0.45, "rgba(128, 196, 118, 0.14)");
      sun.addColorStop(1, "rgba(128, 196, 118, 0)");
      ctx.fillStyle = sun;
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      for (let i = 0; i < 4; i++) {
        const sway = Math.sin(nowSec * 0.22 + i * 1.4) * 28;
        const bx = w * (0.04 + i * 0.15) + sway;
        const beam = ctx.createLinearGradient(bx, 0, bx + 240, h * 0.88);
        beam.addColorStop(0, "rgba(250, 224, 140, 0.11)");
        beam.addColorStop(0.55, "rgba(196, 232, 152, 0.045)");
        beam.addColorStop(1, "rgba(196, 232, 152, 0)");
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(bx - 40, 0);
        ctx.lineTo(bx + 80, 0);
        ctx.lineTo(bx + 340, h);
        ctx.lineTo(bx + 120, h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Soft layered forest silhouette along bottom horizon for depth
      ctx.fillStyle = "rgba(8, 20, 12, 0.48)";
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= 24; i++) {
        const x = (i / 24) * w;
        const y = h * 0.86 - Math.sin(i * 0.8 + 0.5) * 22 - Math.cos(i * 1.7) * 14;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Gentle drifting botanical leaves
      for (const leaf of leaves) {
        leaf.swayPhase += leaf.swayRate * scale;
        leaf.y += leaf.speedY * scale;
        leaf.x += (leaf.speedX + Math.sin(leaf.swayPhase) * 0.65) * scale;
        leaf.rot += leaf.rotSpeed * scale;

        if (leaf.y > h + 24) {
          leaf.y = -20;
          leaf.x = Math.random() * w;
        }
        if (leaf.x > w + 24) leaf.x = -24;

        const flip = 0.55 + Math.abs(Math.cos(leaf.swayPhase)) * 0.45;
        ctx.save();
        ctx.translate(leaf.x, leaf.y);
        ctx.rotate(leaf.rot);
        ctx.scale(1, flip);
        ctx.fillStyle = leaf.color;
        ctx.beginPath();
        ctx.moveTo(-leaf.size, 0);
        ctx.quadraticCurveTo(0, -leaf.size * 0.65, leaf.size, 0);
        ctx.quadraticCurveTo(0, leaf.size * 0.65, -leaf.size, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Glowing fireflies (travishorn/Fireflies fade lifecycle + warm halo)
      for (let i = 0; i < flies.length; i++) {
        const f = flies[i];
        f.age += scale;
        f.phase += 0.025 * scale;
        f.x += (f.vx + Math.sin(f.phase) * 0.25) * scale;
        f.y += (f.vy + Math.cos(f.phase * 0.85) * 0.18) * scale;

        if (f.age >= f.lifeSpan || f.x < -30 || f.x > w + 30 || f.y < -30 || f.y > h + 30) {
          flies[i] = spawnFly(false);
          continue;
        }

        const half = f.lifeSpan * 0.5;
        const alpha = f.age < half ? f.age / half : Math.max(0, 1 - (f.age - half) / half);
        const haloR = f.size * 8.5;

        const glow = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, haloR);
        glow.addColorStop(0, `rgba(${f.hue}, ${(alpha * 0.86).toFixed(3)})`);
        glow.addColorStop(0.28, `rgba(${f.hue}, ${(alpha * 0.34).toFixed(3)})`);
        glow.addColorStop(1, `rgba(${f.hue}, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(f.x, f.y, haloR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(255, 252, 224, ${(alpha * 0.98).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.size * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 5. Sakura breeze — notched 3D-tumbling cherry petals + twilight branches
// ---------------------------------------------------------------------------
function createSakuraRenderer(initialW: number, initialH: number): Renderer {
  let width = initialW;
  let height = initialH;

  const petalPalette = [
    "255, 206, 222",
    "255, 174, 198",
    "255, 228, 238",
    "244, 152, 184",
  ];

  const PETAL_COUNT = 68;
  const petals = Array.from({ length: PETAL_COUNT }, (_, i) => {
    const depth = (i % 3) + 1;
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      size: (4.5 + Math.random() * 5.5) * (0.72 + depth * 0.22),
      speedX: (0.7 + Math.random() * 0.95) * (0.65 + depth * 0.25),
      speedY: (0.55 + Math.random() * 0.72) * (0.65 + depth * 0.25),
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.032,
      tiltPhase: Math.random() * Math.PI * 2,
      tiltRate: 0.02 + Math.random() * 0.025,
      swayPhase: Math.random() * Math.PI * 2,
      rgb: petalPalette[i % petalPalette.length],
      alpha: 0.48 + depth * 0.14 + Math.random() * 0.12,
    };
  });

  // Soft distant lantern bokeh glowing through spring dusk mist
  const lanterns = Array.from({ length: 12 }, (_, i) => ({
    x: Math.random() * width,
    y: height * (0.18 + Math.random() * 0.72),
    r: 36 + Math.random() * 68,
    phase: Math.random() * Math.PI * 2,
    speed: 0.2 + Math.random() * 0.25,
    warm: i % 2 === 0,
  }));

  // Small helper to draw a stylized sakura blossom cluster on branches
  const drawBlossomCluster = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    scale: number,
    alpha: number
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    for (let p = 0; p < 5; p++) {
      ctx.save();
      ctx.rotate((p * Math.PI * 2) / 5);
      ctx.fillStyle = `rgba(255, 206, 224, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-5, -9, -1.5, -13);
      ctx.lineTo(0, -10.5);
      ctx.lineTo(1.5, -13);
      ctx.quadraticCurveTo(5, -9, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = `rgba(255, 130, 168, ${(alpha * 0.85).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  return {
    resize(w, h) {
      width = w;
      height = h;
      for (const l of lanterns) {
        l.x = Math.random() * w;
        l.y = h * (0.18 + Math.random() * 0.72);
      }
    },
    frame(ctx, w, h, dt, nowSec) {
      const scale = dt * 60;
      ctx.clearRect(0, 0, w, h);

      // Dreamy indigo-plum-to-rose twilight sky
      const sky = ctx.createLinearGradient(0, 0, w * 0.35, h);
      sky.addColorStop(0, "#1B122C");
      sky.addColorStop(0.45, "#2F1D3A");
      sky.addColorStop(0.82, "#462542");
      sky.addColorStop(1, "#2B182E");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Luminous moonlit blush glow upper right
      const glow = ctx.createRadialGradient(w * 0.78, h * 0.16, 12, w * 0.78, h * 0.16, Math.max(w, h) * 0.56);
      glow.addColorStop(0, "rgba(255, 178, 206, 0.34)");
      glow.addColorStop(0.42, "rgba(232, 138, 192, 0.14)");
      glow.addColorStop(1, "rgba(232, 138, 192, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      // Soft warm paper-lantern bokeh orbs
      for (const l of lanterns) {
        const pulse = 0.8 + Math.sin(nowSec * l.speed + l.phase) * 0.2;
        const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
        const rgb = l.warm ? "255, 186, 168" : "255, 164, 212";
        g.addColorStop(0, `rgba(${rgb}, ${(0.14 * pulse).toFixed(3)})`);
        g.addColorStop(0.6, `rgba(${rgb}, ${(0.05 * pulse).toFixed(3)})`);
        g.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Stylized cherry blossom branches sweeping in from upper corners
      const branchSway = Math.sin(nowSec * 0.55) * 4;
      ctx.save();
      ctx.strokeStyle = "rgba(30, 14, 28, 0.72)";
      ctx.lineCap = "round";

      // Left upper branch
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-20, h * 0.11);
      ctx.quadraticCurveTo(w * 0.12, h * 0.09 + branchSway * 0.4, w * 0.26, h * 0.02 + branchSway);
      ctx.stroke();

      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(w * 0.11, h * 0.08 + branchSway * 0.4);
      ctx.quadraticCurveTo(w * 0.17, h * 0.14 + branchSway * 0.6, w * 0.23, h * 0.16 + branchSway);
      ctx.stroke();

      drawBlossomCluster(ctx, w * 0.06, h * 0.09 + branchSway * 0.2, 1.05, 0.68);
      drawBlossomCluster(ctx, w * 0.12, h * 0.075 + branchSway * 0.4, 0.9, 0.74);
      drawBlossomCluster(ctx, w * 0.18, h * 0.055 + branchSway * 0.6, 1.15, 0.72);
      drawBlossomCluster(ctx, w * 0.24, h * 0.03 + branchSway * 0.9, 0.85, 0.66);
      drawBlossomCluster(ctx, w * 0.17, h * 0.13 + branchSway * 0.6, 0.92, 0.72);
      drawBlossomCluster(ctx, w * 0.22, h * 0.155 + branchSway * 0.9, 0.78, 0.64);

      // Right upper branch
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(w + 20, h * 0.18);
      ctx.quadraticCurveTo(w * 0.88, h * 0.14 - branchSway * 0.4, w * 0.74, h * 0.05 - branchSway);
      ctx.stroke();

      drawBlossomCluster(ctx, w * 0.93, h * 0.15 - branchSway * 0.2, 1.1, 0.7);
      drawBlossomCluster(ctx, w * 0.86, h * 0.12 - branchSway * 0.4, 0.95, 0.74);
      drawBlossomCluster(ctx, w * 0.79, h * 0.08 - branchSway * 0.7, 1.05, 0.68);
      drawBlossomCluster(ctx, w * 0.75, h * 0.055 - branchSway * 0.9, 0.82, 0.64);
      ctx.restore();

      // Gentle breeze gusts carrying notched sakura petals
      const gust = Math.sin(nowSec * 0.38) * 0.48 + 0.28;
      for (const p of petals) {
        p.tiltPhase += p.tiltRate * scale;
        p.swayPhase += 0.018 * scale;
        p.x += (p.speedX + gust + Math.sin(p.swayPhase) * 0.45) * scale;
        p.y += (p.speedY + Math.cos(p.swayPhase * 0.8) * 0.2) * scale;
        p.rot += p.rotSpeed * scale;

        if (p.y > h + 20) {
          p.y = -16;
          p.x = Math.random() * width - 40;
        }
        if (p.x > w + 24) {
          p.x = -20;
          p.y = Math.random() * h * 0.85;
        }

        const flipY = 0.35 + Math.abs(Math.cos(p.tiltPhase)) * 0.65;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, flipY);
        ctx.fillStyle = `rgba(${p.rgb}, ${p.alpha.toFixed(3)})`;
        ctx.beginPath();
        // Notched cherry petal silhouette
        ctx.moveTo(0, p.size * 0.75);
        ctx.bezierCurveTo(-p.size * 0.95, p.size * 0.25, -p.size * 0.8, -p.size * 0.9, -p.size * 0.2, -p.size * 0.85);
        ctx.lineTo(0, -p.size * 0.48);
        ctx.lineTo(p.size * 0.2, -p.size * 0.85);
        ctx.bezierCurveTo(p.size * 0.8, -p.size * 0.9, p.size * 0.95, p.size * 0.25, 0, p.size * 0.75);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 6. Night train — sleeper-car window parallax twilight ridges & catenary
// ---------------------------------------------------------------------------
function createTrainRenderer(initialW: number, initialH: number): Renderer {
  let width = initialW;
  let height = initialH;
  let scrollFar = 0;
  let scrollMid = 0;
  let scrollNear = 0;
  let wireScroll = 0;

  const stars = Array.from({ length: 110 }, (_, i) => ({
    x: Math.random() * width,
    y: Math.random() * height * 0.56,
    r: 0.7 + Math.random() * 1.25,
    phase: i * 0.83,
  }));

  // Repeating distant city skyline block heights + lit window offsets
  const buildingCount = 34;
  const buildings = Array.from({ length: buildingCount }, (_, i) => ({
    w: 26 + ((i * 37) % 34),
    h: 18 + ((i * 53) % 52),
    gap: 6 + ((i * 19) % 18),
    lit: i % 3 !== 0,
    seed: (i * 13) % 7,
  }));
  const cityLoopW = buildings.reduce((acc, b) => acc + b.w + b.gap, 0);

  // Periodic warm passing station / street light streaks
  let flashTimer = 2.6;
  let flashX = -200;
  let flashActive = false;

  return {
    resize(w, h) {
      width = w;
      height = h;
      for (const s of stars) {
        s.x = Math.random() * w;
        s.y = Math.random() * h * 0.56;
      }
    },
    frame(ctx, w, h, dt, nowSec) {
      const scale = dt * 60;
      scrollFar += 0.22 * scale;
      scrollMid += 0.78 * scale;
      scrollNear += 2.6 * scale;
      wireScroll += 7.4 * scale;

      ctx.clearRect(0, 0, w, h);

      // Deep indigo twilight fading to warm amber sleeper-train horizon
      const sky = ctx.createLinearGradient(0, 0, 0, h * 0.78);
      sky.addColorStop(0, "#0E1529");
      sky.addColorStop(0.46, "#1D2644");
      sky.addColorStop(0.76, "#4A3A58");
      sky.addColorStop(1, "#C47D54");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Faint upper-sky stars
      for (const s of stars) {
        const tw = 0.35 + Math.abs(Math.sin(nowSec * 1.1 + s.phase)) * 0.55;
        ctx.fillStyle = `rgba(245, 240, 255, ${tw.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft warm moon in clear upper twilight sky
      const mx = w * 0.64;
      const my = h * 0.08;
      const moonHalo = ctx.createRadialGradient(mx, my, 8, mx, my, 82);
      moonHalo.addColorStop(0, "rgba(255, 234, 194, 0.42)");
      moonHalo.addColorStop(0.5, "rgba(245, 185, 113, 0.12)");
      moonHalo.addColorStop(1, "rgba(245, 185, 113, 0)");
      ctx.fillStyle = moonHalo;
      ctx.beginPath();
      ctx.arc(mx, my, 82, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(255, 244, 222, 0.94)";
      ctx.beginPath();
      ctx.arc(mx, my, 17, 0, Math.PI * 2);
      ctx.fill();

      // Far parallax mountain range
      ctx.fillStyle = "#1B2239";
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 24; x += 24) {
        const sx = x + scrollFar;
        const y = h * 0.62 - Math.sin(sx * 0.0038) * 42 - Math.cos(sx * 0.0085) * 20;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Midground rolling foothills
      ctx.fillStyle = "#141A2C";
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 20; x += 20) {
        const sx = x + scrollMid;
        const y = h * 0.72 - Math.sin(sx * 0.0055 + 1.2) * 28 - Math.cos(sx * 0.013) * 12;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Distant city skyline silhouette with warm glowing windows
      const baseCityY = h * 0.84;
      const offsetCity = -(scrollMid * 1.45) % cityLoopW;
      for (let rep = -1; rep <= Math.ceil(w / cityLoopW) + 1; rep++) {
        let bx = offsetCity + rep * cityLoopW;
        for (const b of buildings) {
          if (bx + b.w >= -20 && bx <= w + 20) {
            ctx.fillStyle = "#0F1423";
            ctx.fillRect(bx, baseCityY - b.h, b.w, b.h + h * 0.2);

            if (b.lit) {
              ctx.fillStyle = "rgba(245, 195, 118, 0.62)";
              for (let wy = baseCityY - b.h + 6; wy < baseCityY - 6; wy += 9) {
                for (let wx = bx + 5; wx < bx + b.w - 6; wx += 8) {
                  if (((wx + wy + b.seed) % 5) === 0) {
                    ctx.fillRect(wx, wy, 3.2, 4);
                  }
                }
              }
            }
          }
          bx += b.w + b.gap;
        }
      }

      // Near trackbed embankment & dark passing trees/fence rhythm
      ctx.fillStyle = "#0A0E18";
      ctx.fillRect(0, h * 0.86, w, h * 0.14);

      const postSpacing = 120;
      const postOffset = -(scrollNear % postSpacing);
      ctx.fillStyle = "rgba(18, 24, 40, 0.9)";
      for (let px = postOffset; px < w + postSpacing; px += postSpacing) {
        ctx.fillRect(px, h * 0.82, 4, h * 0.08);
      }

      // Fast-scrolling overhead catenary power lines & poles
      const poleSpan = 420;
      const poleOffset = -(wireScroll % poleSpan);
      ctx.strokeStyle = "rgba(198, 212, 232, 0.36)";
      ctx.lineWidth = 1.1;
      for (let px = poleOffset - poleSpan; px < w + poleSpan; px += poleSpan) {
        const yTop = h * 0.24;
        ctx.beginPath();
        ctx.moveTo(px, yTop);
        ctx.quadraticCurveTo(px + poleSpan * 0.5, yTop + 34, px + poleSpan, yTop);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(px, yTop + 14);
        ctx.quadraticCurveTo(px + poleSpan * 0.5, yTop + 26, px + poleSpan, yTop + 14);
        ctx.stroke();

        // Pole silhouette sweeping past
        ctx.fillStyle = "rgba(8, 12, 22, 0.72)";
        ctx.fillRect(px - 3, 0, 6, h);
        ctx.fillRect(px - 18, yTop - 3, 36, 4);
      }

      // Periodic warm passing station/crossing light streak
      flashTimer -= dt;
      if (flashTimer <= 0 && !flashActive) {
        flashActive = true;
        flashX = w + 120;
        flashTimer = 3.2 + Math.random() * 2.5;
      }
      if (flashActive) {
        flashX -= 22 * scale;
        const streak = ctx.createRadialGradient(flashX, h * 0.56, 4, flashX, h * 0.56, 150);
        streak.addColorStop(0, "rgba(255, 204, 126, 0.42)");
        streak.addColorStop(0.5, "rgba(245, 168, 92, 0.14)");
        streak.addColorStop(1, "rgba(245, 168, 92, 0)");
        ctx.fillStyle = streak;
        ctx.fillRect(flashX - 160, h * 0.28, 320, h * 0.56);
        if (flashX < -220) flashActive = false;
      }

      // Subtle warm carriage window reflection sheen & soft rounded window frame edge
      const subtleBob = Math.sin(nowSec * 3.8) * 1.2;
      const frame = ctx.createLinearGradient(0, 0, w, 0);
      frame.addColorStop(0, "rgba(7, 10, 18, 0.52)");
      frame.addColorStop(0.035, "rgba(7, 10, 18, 0)");
      frame.addColorStop(0.965, "rgba(7, 10, 18, 0)");
      frame.addColorStop(1, "rgba(7, 10, 18, 0.52)");
      ctx.fillStyle = frame;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = "rgba(255, 232, 198, 0.08)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(w * 0.08, h * 0.14 + subtleBob);
      ctx.lineTo(w * 0.24, -10);
      ctx.stroke();

      // Faint warm interior cabin glow reflecting in bottom corner
      const cabinGlow = ctx.createRadialGradient(w * 0.06, h * 0.94, 8, w * 0.06, h * 0.94, Math.max(w, h) * 0.36);
      cabinGlow.addColorStop(0, "rgba(245, 185, 113, 0.18)");
      cabinGlow.addColorStop(1, "rgba(245, 185, 113, 0)");
      ctx.fillStyle = cabinGlow;
      ctx.fillRect(0, 0, w, h);
    },
  };
}

// ---------------------------------------------------------------------------
// 7. Autumn grove — swirling crimson/amber maple leaves + dusk wind ribbons
// ---------------------------------------------------------------------------
function createAutumnRenderer(initialW: number, initialH: number): Renderer {
  let width = initialW;
  let height = initialH;

  const palette = [
    "rgba(232, 82, 52, 0.78)",
    "rgba(242, 139, 80, 0.80)",
    "rgba(245, 194, 88, 0.76)",
    "rgba(196, 56, 42, 0.76)",
    "rgba(218, 106, 48, 0.78)",
  ];

  const LEAF_COUNT = 54;
  const leaves = Array.from({ length: LEAF_COUNT }, (_, i) => {
    const depth = (i % 3) + 1;
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      size: (5.5 + Math.random() * 6.5) * (0.72 + depth * 0.22),
      speedX: (0.62 + Math.random() * 0.9) * (0.65 + depth * 0.22),
      speedY: (0.52 + Math.random() * 0.75) * (0.65 + depth * 0.22),
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.036,
      flipPhase: Math.random() * Math.PI * 2,
      flipRate: 0.02 + Math.random() * 0.022,
      swayPhase: Math.random() * Math.PI * 2,
      color: palette[i % palette.length],
      isMaple: i % 2 === 0,
    };
  });

  const motes = Array.from({ length: 30 }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    r: 1.5 + Math.random() * 2.5,
    vx: 0.18 + Math.random() * 0.35,
    vy: -0.08 - Math.random() * 0.18,
    phase: Math.random() * Math.PI * 2,
  }));

  const drawMapleLeaf = (ctx: CanvasRenderingContext2D, s: number) => {
    ctx.beginPath();
    ctx.moveTo(0, s);
    ctx.lineTo(-s * 0.22, s * 0.35);
    ctx.lineTo(-s * 0.9, s * 0.45);
    ctx.lineTo(-s * 0.52, s * 0.05);
    ctx.lineTo(-s * 0.95, -s * 0.28);
    ctx.lineTo(-s * 0.38, -s * 0.28);
    ctx.lineTo(0, -s);
    ctx.lineTo(s * 0.38, -s * 0.28);
    ctx.lineTo(s * 0.95, -s * 0.28);
    ctx.lineTo(s * 0.52, s * 0.05);
    ctx.lineTo(s * 0.9, s * 0.45);
    ctx.lineTo(s * 0.22, s * 0.35);
    ctx.closePath();
    ctx.fill();
  };

  return {
    resize(w, h) {
      width = w;
      height = h;
    },
    frame(ctx, w, h, dt, nowSec) {
      const scale = dt * 60;
      ctx.clearRect(0, 0, w, h);

      // Rich burgundy-umber dusk sky fading to glowing amber horizon
      const bg = ctx.createLinearGradient(0, 0, w * 0.25, h);
      bg.addColorStop(0, "#1E110E");
      bg.addColorStop(0.5, "#311912");
      bg.addColorStop(0.84, "#542718");
      bg.addColorStop(1, "#2A150E");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Warm golden dusk light washing in from upper left
      const sun = ctx.createRadialGradient(w * 0.16, h * 0.12, 16, w * 0.16, h * 0.12, Math.max(w, h) * 0.68);
      sun.addColorStop(0, "rgba(255, 174, 88, 0.38)");
      sun.addColorStop(0.45, "rgba(232, 108, 52, 0.16)");
      sun.addColorStop(1, "rgba(232, 108, 52, 0)");
      ctx.fillStyle = sun;
      ctx.fillRect(0, 0, w, h);

      // Diagonal golden breeze ribbons
      ctx.save();
      ctx.strokeStyle = "rgba(255, 212, 146, 0.11)";
      ctx.lineWidth = 1.6;
      ctx.lineCap = "round";
      for (let i = 0; i < 4; i++) {
        const yBase = h * (0.2 + i * 0.19);
        const shift = ((nowSec * 36 + i * 240) % (w + 460)) - 230;
        ctx.beginPath();
        ctx.moveTo(shift - 160, yBase);
        ctx.bezierCurveTo(
          shift - 60,
          yBase - 24 + Math.sin(nowSec + i) * 14,
          shift + 60,
          yBase + 26 + Math.cos(nowSec + i) * 14,
          shift + 180,
          yBase - 8
        );
        ctx.stroke();
      }
      ctx.restore();

      // Layered misty autumn treeline silhouette at bottom
      ctx.fillStyle = "rgba(26, 12, 8, 0.56)";
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= 26; i++) {
        const x = (i / 26) * w;
        const y = h * 0.85 - Math.sin(i * 0.72) * 24 - Math.cos(i * 1.5) * 16;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Floating warm golden dust motes
      for (const m of motes) {
        m.x += m.vx * scale;
        m.y += m.vy * scale;
        if (m.x > w + 10) m.x = -10;
        if (m.y < -10) m.y = h + 10;
        const pulse = 0.25 + Math.abs(Math.sin(nowSec * 1.1 + m.phase)) * 0.5;
        ctx.fillStyle = `rgba(255, 224, 152, ${pulse.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Tumbling maple & oak autumn leaves
      const gust = Math.sin(nowSec * 0.42) * 0.5 + 0.35;
      for (const leaf of leaves) {
        leaf.flipPhase += leaf.flipRate * scale;
        leaf.swayPhase += 0.017 * scale;
        leaf.x += (leaf.speedX + gust + Math.sin(leaf.swayPhase) * 0.45) * scale;
        leaf.y += leaf.speedY * scale;
        leaf.rot += leaf.rotSpeed * scale;

        if (leaf.y > h + 26) {
          leaf.y = -20;
          leaf.x = Math.random() * width - 30;
        }
        if (leaf.x > w + 26) {
          leaf.x = -20;
          leaf.y = Math.random() * h * 0.85;
        }

        const flip = 0.38 + Math.abs(Math.cos(leaf.flipPhase)) * 0.62;
        ctx.save();
        ctx.translate(leaf.x, leaf.y);
        ctx.rotate(leaf.rot);
        ctx.scale(1, flip);
        ctx.fillStyle = leaf.color;
        if (leaf.isMaple) {
          drawMapleLeaf(ctx, leaf.size);
        } else {
          ctx.beginPath();
          ctx.moveTo(-leaf.size, 0);
          ctx.quadraticCurveTo(0, -leaf.size * 0.68, leaf.size, 0);
          ctx.quadraticCurveTo(0, leaf.size * 0.68, -leaf.size, 0);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 8. Midnight tide — moonlit rolling waves + shimmering reflection & foam
// ---------------------------------------------------------------------------
function createOceanRenderer(initialW: number, initialH: number): Renderer {
  let width = initialW;
  let height = initialH;

  const stars = Array.from({ length: 120 }, (_, i) => ({
    x: Math.random() * width,
    y: Math.random() * height * 0.46,
    r: 0.7 + Math.random() * 1.2,
    phase: i * 0.67,
  }));

  const sparkles = Array.from({ length: 42 }, (_, i) => ({
    nx: Math.random(),
    layer: i % 3,
    phase: Math.random() * Math.PI * 2,
    speed: 0.8 + Math.random() * 1.3,
  }));

  return {
    resize(w, h) {
      width = w;
      height = h;
      for (const s of stars) {
        s.x = Math.random() * w;
        s.y = Math.random() * h * 0.46;
      }
    },
    frame(ctx, w, h, _dt, nowSec) {
      ctx.clearRect(0, 0, w, h);

      const horizonY = h * 0.48;

      // Deep midnight ocean sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
      sky.addColorStop(0, "#05121B");
      sky.addColorStop(0.6, "#0B2635");
      sky.addColorStop(1, "#164458");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, horizonY + 12);

      // Twinkling stars
      for (const s of stars) {
        const tw = 0.35 + Math.abs(Math.sin(nowSec * 1.25 + s.phase)) * 0.6;
        ctx.fillStyle = `rgba(226, 250, 248, ${tw.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Luminous full moon shining in clear sky above the center card gutter
      const moonX = w * 0.58;
      const moonY = h * 0.082;
      const moonHalo = ctx.createRadialGradient(moonX, moonY, 10, moonX, moonY, 130);
      moonHalo.addColorStop(0, "rgba(216, 255, 250, 0.46)");
      moonHalo.addColorStop(0.4, "rgba(110, 231, 216, 0.16)");
      moonHalo.addColorStop(1, "rgba(110, 231, 216, 0)");
      ctx.fillStyle = moonHalo;
      ctx.beginPath();
      ctx.arc(moonX, moonY, 130, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(242, 255, 253, 0.96)";
      ctx.beginPath();
      ctx.arc(moonX, moonY, 26, 0, Math.PI * 2);
      ctx.fill();

      // Soft drifting moonlit clouds
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const cx = ((nowSec * (6 + i * 2) + i * w * 0.38) % (w + 360)) - 180;
        const cy = h * (0.14 + i * 0.10);
        const cg = ctx.createRadialGradient(cx, cy, 10, cx, cy, 150);
        cg.addColorStop(0, "rgba(164, 214, 224, 0.10)");
        cg.addColorStop(1, "rgba(164, 214, 224, 0)");
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 160, 32, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Base deep sea water fill
      const sea = ctx.createLinearGradient(0, horizonY, 0, h);
      sea.addColorStop(0, "#0E3C4E");
      sea.addColorStop(0.48, "#0A2A38");
      sea.addColorStop(1, "#051721");
      ctx.fillStyle = sea;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      // Subtle glowing distant horizon reflection column
      const refGlow = ctx.createLinearGradient(moonX, horizonY, moonX, h);
      refGlow.addColorStop(0, "rgba(156, 245, 234, 0.34)");
      refGlow.addColorStop(0.6, "rgba(110, 231, 216, 0.14)");
      refGlow.addColorStop(1, "rgba(110, 231, 216, 0.02)");
      ctx.fillStyle = refGlow;
      ctx.beginPath();
      ctx.moveTo(moonX - 36, horizonY);
      ctx.lineTo(moonX + 36, horizonY);
      ctx.lineTo(moonX + 160, h);
      ctx.lineTo(moonX - 160, h);
      ctx.closePath();
      ctx.fill();

      // Four layered parallax rolling waves with luminous sea-foam crests
      const waveLayers = [
        { y: 0.50, amp: 8, freq: 0.008, speed: 0.55, color: "#11465A", crest: "rgba(164, 238, 232, 0.24)" },
        { y: 0.60, amp: 13, freq: 0.0065, speed: -0.75, color: "#0D394A", crest: "rgba(148, 238, 228, 0.30)" },
        { y: 0.72, amp: 17, freq: 0.0052, speed: 0.95, color: "#092D3C", crest: "rgba(126, 238, 224, 0.36)" },
        { y: 0.85, amp: 21, freq: 0.0044, speed: -1.15, color: "#06212D", crest: "rgba(110, 231, 216, 0.42)" },
      ];

      for (const layer of waveLayers) {
        const baseY = h * layer.y;
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w + 20; x += 20) {
          const y =
            baseY +
            Math.sin(x * layer.freq + nowSec * layer.speed) * layer.amp +
            Math.cos(x * layer.freq * 1.9 - nowSec * layer.speed * 0.7) * (layer.amp * 0.4);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fillStyle = layer.color;
        ctx.fill();

        // Pale moonlight crest highlight
        ctx.beginPath();
        for (let x = 0; x <= w + 20; x += 20) {
          const y =
            baseY +
            Math.sin(x * layer.freq + nowSec * layer.speed) * layer.amp +
            Math.cos(x * layer.freq * 1.9 - nowSec * layer.speed * 0.7) * (layer.amp * 0.4);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = layer.crest;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Shimmering horizontal moonlight ripples across the reflection path
      ctx.lineCap = "round";
      for (let i = 0; i < 22; i++) {
        const t = i / 21;
        const ry = horizonY + 8 + t * (h - horizonY - 22);
        const halfW = 14 + t * 72 + Math.sin(nowSec * 1.8 + i * 1.3) * 14;
        const rx = moonX + Math.sin(nowSec * 1.1 + i * 0.9) * (10 + t * 18);
        const alpha = (0.18 + (1 - t) * 0.34) * (0.65 + Math.sin(nowSec * 2.4 + i) * 0.35);
        ctx.strokeStyle = `rgba(218, 255, 250, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.4 + t * 1.8;
        ctx.beginPath();
        ctx.moveTo(rx - halfW, ry);
        ctx.lineTo(rx + halfW, ry);
        ctx.stroke();
      }

      // Bioluminescent cyan-teal sparkles dancing along the closer wave crests
      for (const sp of sparkles) {
        const wl = waveLayers[sp.layer + 1];
        const x = sp.nx * w;
        const y =
          h * wl.y +
          Math.sin(x * wl.freq + nowSec * wl.speed) * wl.amp +
          Math.cos(x * wl.freq * 1.9 - nowSec * wl.speed * 0.7) * (wl.amp * 0.4);
        const pulse = Math.max(0, Math.sin(nowSec * sp.speed + sp.phase));
        if (pulse < 0.25) continue;
        const r = 1.4 + pulse * 2.2;
        ctx.fillStyle = `rgba(110, 245, 232, ${(pulse * 0.78).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y + 3, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };
}

function createRenderer(effect: ThemeEffect, width: number, height: number): Renderer {
  switch (effect) {
    case "rain":
      return createRainRenderer(width, height);
    case "snow":
      return createSnowRenderer(width, height);
    case "space":
      return createSpaceRenderer(width, height);
    case "nature":
      return createNatureRenderer(width, height);
    case "sakura":
      return createSakuraRenderer(width, height);
    case "train":
      return createTrainRenderer(width, height);
    case "autumn":
      return createAutumnRenderer(width, height);
    case "ocean":
      return createOceanRenderer(width, height);
  }
}

function buildLuxuryColorGradeCanvas(
  effect: ThemeEffect,
  w: number,
  h: number
): HTMLCanvasElement {
  const off = document.createElement("canvas");
  // Downscale gently since radial washes & vignettes are silky smooth gradients
  const scale = 0.5;
  const ow = Math.max(1, Math.round(w * scale));
  const oh = Math.max(1, Math.round(h * scale));
  off.width = ow;
  off.height = oh;
  const ctx = off.getContext("2d");
  if (!ctx) return off;

  if (effect === "rain") {
    const warm = ctx.createRadialGradient(ow * 0.88, oh * 0.08, 0, ow * 0.88, oh * 0.08, ow * 0.58);
    warm.addColorStop(0, "rgba(248, 178, 114, 0.16)");
    warm.addColorStop(1, "rgba(240, 168, 104, 0)");
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, ow, oh);

    const lavender = ctx.createRadialGradient(ow * 0.12, oh * 0.94, 0, ow * 0.12, oh * 0.94, ow * 0.64);
    lavender.addColorStop(0, "rgba(154, 134, 206, 0.20)");
    lavender.addColorStop(1, "rgba(130, 116, 186, 0)");
    ctx.fillStyle = lavender;
    ctx.fillRect(0, 0, ow, oh);

    const vig = ctx.createRadialGradient(ow * 0.5, oh * 0.46, Math.min(ow, oh) * 0.28, ow * 0.5, oh * 0.5, Math.max(ow, oh) * 0.74);
    vig.addColorStop(0, "rgba(4, 6, 16, 0)");
    vig.addColorStop(1, "rgba(4, 6, 16, 0.36)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, ow, oh);
  } else if (effect === "snow") {
    const bloom = ctx.createRadialGradient(ow * 0.5, 0, 0, ow * 0.5, 0, ow * 0.68);
    bloom.addColorStop(0, "rgba(255, 255, 255, 0.26)");
    bloom.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, ow, oh);

    const berry = ctx.createRadialGradient(ow * 0.14, oh * 0.88, 0, ow * 0.14, oh * 0.88, ow * 0.48);
    berry.addColorStop(0, "rgba(184, 74, 94, 0.08)");
    berry.addColorStop(1, "rgba(184, 74, 94, 0)");
    ctx.fillStyle = berry;
    ctx.fillRect(0, 0, ow, oh);

    const vig = ctx.createRadialGradient(ow * 0.5, oh * 0.5, Math.min(ow, oh) * 0.36, ow * 0.5, oh * 0.5, Math.max(ow, oh) * 0.76);
    vig.addColorStop(0, "rgba(120, 152, 188, 0)");
    vig.addColorStop(1, "rgba(120, 152, 188, 0.18)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, ow, oh);
  } else if (effect === "space") {
    const lav = ctx.createRadialGradient(ow * 0.82, oh * 0.12, 0, ow * 0.82, oh * 0.12, ow * 0.56);
    lav.addColorStop(0, "rgba(200, 168, 255, 0.16)");
    lav.addColorStop(1, "rgba(200, 168, 255, 0)");
    ctx.fillStyle = lav;
    ctx.fillRect(0, 0, ow, oh);

    const ind = ctx.createRadialGradient(ow * 0.16, oh * 0.84, 0, ow * 0.16, oh * 0.84, ow * 0.62);
    ind.addColorStop(0, "rgba(99, 102, 241, 0.15)");
    ind.addColorStop(1, "rgba(99, 102, 241, 0)");
    ctx.fillStyle = ind;
    ctx.fillRect(0, 0, ow, oh);

    const vig = ctx.createRadialGradient(ow * 0.5, oh * 0.48, Math.min(ow, oh) * 0.30, ow * 0.5, oh * 0.5, Math.max(ow, oh) * 0.74);
    vig.addColorStop(0, "rgba(4, 2, 14, 0)");
    vig.addColorStop(1, "rgba(4, 2, 14, 0.34)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, ow, oh);
  } else if (effect === "nature") {
    const gold = ctx.createRadialGradient(ow * 0.12, oh * 0.04, 0, ow * 0.12, oh * 0.04, ow * 0.60);
    gold.addColorStop(0, "rgba(238, 202, 98, 0.16)");
    gold.addColorStop(1, "rgba(230, 193, 90, 0)");
    ctx.fillStyle = gold;
    ctx.fillRect(0, 0, ow, oh);

    const moss = ctx.createRadialGradient(ow * 0.88, oh * 0.92, 0, ow * 0.88, oh * 0.92, ow * 0.64);
    moss.addColorStop(0, "rgba(72, 148, 92, 0.18)");
    moss.addColorStop(1, "rgba(72, 128, 86, 0)");
    ctx.fillStyle = moss;
    ctx.fillRect(0, 0, ow, oh);

    const vig = ctx.createRadialGradient(ow * 0.5, oh * 0.48, Math.min(ow, oh) * 0.32, ow * 0.5, oh * 0.5, Math.max(ow, oh) * 0.74);
    vig.addColorStop(0, "rgba(5, 12, 7, 0)");
    vig.addColorStop(1, "rgba(5, 12, 7, 0.32)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, ow, oh);
  } else if (effect === "sakura") {
    const rose = ctx.createRadialGradient(ow * 0.80, oh * 0.10, 0, ow * 0.80, oh * 0.10, ow * 0.58);
    rose.addColorStop(0, "rgba(255, 158, 184, 0.16)");
    rose.addColorStop(1, "rgba(255, 158, 184, 0)");
    ctx.fillStyle = rose;
    ctx.fillRect(0, 0, ow, oh);

    const plum = ctx.createRadialGradient(ow * 0.16, oh * 0.88, 0, ow * 0.16, oh * 0.88, ow * 0.60);
    plum.addColorStop(0, "rgba(176, 98, 182, 0.16)");
    plum.addColorStop(1, "rgba(176, 98, 182, 0)");
    ctx.fillStyle = plum;
    ctx.fillRect(0, 0, ow, oh);

    const vig = ctx.createRadialGradient(ow * 0.5, oh * 0.48, Math.min(ow, oh) * 0.32, ow * 0.5, oh * 0.5, Math.max(ow, oh) * 0.74);
    vig.addColorStop(0, "rgba(16, 6, 20, 0)");
    vig.addColorStop(1, "rgba(16, 6, 20, 0.30)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, ow, oh);
  } else if (effect === "train") {
    const amber = ctx.createRadialGradient(ow * 0.5, oh * 0.88, 0, ow * 0.5, oh * 0.88, ow * 0.68);
    amber.addColorStop(0, "rgba(245, 185, 113, 0.12)");
    amber.addColorStop(1, "rgba(245, 185, 113, 0)");
    ctx.fillStyle = amber;
    ctx.fillRect(0, 0, ow, oh);

    const vig = ctx.createRadialGradient(ow * 0.5, oh * 0.48, Math.min(ow, oh) * 0.34, ow * 0.5, oh * 0.5, Math.max(ow, oh) * 0.74);
    vig.addColorStop(0, "rgba(6, 10, 20, 0)");
    vig.addColorStop(1, "rgba(6, 10, 20, 0.34)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, ow, oh);
  } else if (effect === "autumn") {
    const amber = ctx.createRadialGradient(ow * 0.14, oh * 0.08, 0, ow * 0.14, oh * 0.08, ow * 0.62);
    amber.addColorStop(0, "rgba(242, 139, 80, 0.18)");
    amber.addColorStop(1, "rgba(242, 139, 80, 0)");
    ctx.fillStyle = amber;
    ctx.fillRect(0, 0, ow, oh);

    const crimson = ctx.createRadialGradient(ow * 0.88, oh * 0.88, 0, ow * 0.88, oh * 0.88, ow * 0.58);
    crimson.addColorStop(0, "rgba(182, 52, 34, 0.16)");
    crimson.addColorStop(1, "rgba(182, 52, 34, 0)");
    ctx.fillStyle = crimson;
    ctx.fillRect(0, 0, ow, oh);

    const vig = ctx.createRadialGradient(ow * 0.5, oh * 0.48, Math.min(ow, oh) * 0.32, ow * 0.5, oh * 0.5, Math.max(ow, oh) * 0.74);
    vig.addColorStop(0, "rgba(16, 6, 4, 0)");
    vig.addColorStop(1, "rgba(16, 6, 4, 0.32)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, ow, oh);
  } else if (effect === "ocean") {
    const mint = ctx.createRadialGradient(ow * 0.56, oh * 0.24, 0, ow * 0.56, oh * 0.24, ow * 0.56);
    mint.addColorStop(0, "rgba(110, 231, 216, 0.14)");
    mint.addColorStop(1, "rgba(110, 231, 216, 0)");
    ctx.fillStyle = mint;
    ctx.fillRect(0, 0, ow, oh);

    const vig = ctx.createRadialGradient(ow * 0.5, oh * 0.5, Math.min(ow, oh) * 0.34, ow * 0.5, oh * 0.5, Math.max(ow, oh) * 0.74);
    vig.addColorStop(0, "rgba(2, 12, 18, 0)");
    vig.addColorStop(1, "rgba(2, 12, 18, 0.30)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, ow, oh);
  }

  return off;
}

export const ThemeBackdrop: React.FC = () => {
  const [effect, setEffect] = useState<ThemeEffect | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Stay strictly synced with `data-theme` (covers live draft previews in Appearance modal!)
  useEffect(() => {
    const sync = () => setEffect(readCurrentDomEffect());
    sync();

    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!effect) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const renderer = createRenderer(effect, width, height);
    let gradeCache = buildLuxuryColorGradeCanvas(effect, width, height);

    const applySize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderer.resize(width, height);
      gradeCache = buildLuxuryColorGradeCanvas(effect, width, height);
    };

    const drawFrame = (dt: number, nowSec: number) => {
      renderer.frame(ctx, width, height, dt, nowSec);
      ctx.drawImage(gradeCache, 0, 0, width, height);
    };

    applySize();

    // Render one serene frame immediately (and stay static if reduced motion is preferred)
    drawFrame(0.016, 1.2);
    if (reducedMotion?.matches) {
      window.addEventListener("resize", applySize);
      return () => window.removeEventListener("resize", applySize);
    }

    let rafId: number | null = null;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      drawFrame(dt, now / 1000);
      rafId = window.requestAnimationFrame(loop);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (rafId === null && !reducedMotion?.matches) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(loop);
      }
    };

    rafId = window.requestAnimationFrame(loop);
    window.addEventListener("resize", applySize);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", applySize);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [effect]);

  if (!effect) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-theme-effect={effect}
      data-theme-backdrop="true"
      className="fixed inset-0 w-full h-full pointer-events-none select-none z-0"
    />
  );
};
