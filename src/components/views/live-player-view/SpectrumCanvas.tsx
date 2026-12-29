import React, { useRef, useEffect } from "react";
import {
  BAND_COUNT,
  SpectrumSource,
  SyntheticSpectrumSource,
  LiveAudioSpectrumSource,
} from "@/lib/spectrum-source";
import { hexToHsv, hsvToHex, normalizeHex } from "@/lib/color-utils";
import type { SpectrumPreset } from "@/lib/qol-prefs";

export function gradientStops(accent: string): [string, string, string] {
  const { h, s, v } = hexToHsv(normalizeHex(accent));
  return [
    hsvToHex(h, Math.min(100, s + 10), Math.max(40, v - 25)),
    hsvToHex(h, s, v),
    hsvToHex((h + 18) % 360, Math.max(0, s - 35), Math.min(100, v + 12)),
  ];
}

export interface SpectrumCanvasProps {
  trackKey: string;
  isLive: boolean;
  accentColor: string;
  sourceMode: "synthetic" | "live";
  onToggleSource: () => void;
  preset?: SpectrumPreset;
  peakHold?: boolean;
  className?: string;
  heightClass?: string;
}

/**
 * Reusable Canvas Visualizer component
 */
export const SpectrumCanvas: React.FC<SpectrumCanvasProps> = ({
  trackKey,
  isLive,
  accentColor,
  sourceMode,
  onToggleSource,
  preset = "bars",
  peakHold = true,
  className = "",
  heightClass = "h-[220px]",
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sourceRef = useRef<SpectrumSource | null>(null);
  const syntheticRef = useRef<SyntheticSpectrumSource | null>(null);
  const liveRef = useRef<LiveAudioSpectrumSource | null>(null);
  const bandsRef = useRef(new Float32Array(BAND_COUNT));
  const peaksRef = useRef(new Float32Array(BAND_COUNT));
  const accentRef = useRef(accentColor);
  accentRef.current = accentColor;
  const presetRef = useRef<SpectrumPreset>(preset);
  presetRef.current = preset;
  const peakHoldRef = useRef<boolean>(peakHold);
  peakHoldRef.current = peakHold;

  const trackRef = useRef({ trackKey, isLive });
  trackRef.current = { trackKey, isLive };

  useEffect(() => {
    syntheticRef.current?.setTrack(trackKey, isLive);
  }, [trackKey, isLive]);

  // Held in a ref so a new callback identity does not restart the capture.
  const onToggleSourceRef = useRef(onToggleSource);
  onToggleSourceRef.current = onToggleSource;
  // The last mode this canvas acted on; null until it has run in synthetic mode.
  const actedModeRef = useRef<"synthetic" | "live" | null>(null);
  const fallbackRequestedRef = useRef(false);

  // Handle switching between synthetic and live audio modes
  useEffect(() => {
    let cancelled = false;

    const startSynthetic = () => {
      sourceRef.current?.stop();
      liveRef.current = null;
      const { trackKey: k, isLive: l } = trackRef.current;
      const synthetic = new SyntheticSpectrumSource(k, l);
      syntheticRef.current = synthetic;
      sourceRef.current = synthetic;
    };

    if (sourceMode === "live" && actedModeRef.current !== "synthetic") {
      // Mounted already in live mode (tab re-entry or a layout switch). The share
      // picker must only follow the owner's click, so fall back instead of capturing.
      startSynthetic();
      if (!fallbackRequestedRef.current) {
        fallbackRequestedRef.current = true;
        onToggleSourceRef.current();
      }
    } else if (sourceMode === "live") {
      actedModeRef.current = "live";
      void (async () => {
        try {
          const live = await LiveAudioSpectrumSource.create();
          if (cancelled) {
            live.stop();
            return;
          }
          live.onEnded(() => {
            onToggleSourceRef.current();
          });
          sourceRef.current?.stop();
          liveRef.current = live;
          sourceRef.current = live;
          syntheticRef.current = null;
        } catch (e) {
          console.warn("[SPECTRUM] Live audio stream declined or unavailable:", e);
          if (!cancelled) onToggleSourceRef.current();
        }
      })();
    } else {
      actedModeRef.current = "synthetic";
      fallbackRequestedRef.current = false;
      startSynthetic();
    }

    return () => {
      cancelled = true;
      sourceRef.current?.stop();
    };
  }, [sourceMode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let last = performance.now();
    let cssWidth = 0;
    let cssHeight = 0;
    let lastAccent = "";
    let stops: [string, string, string] = gradientStops(accentRef.current);

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      cssWidth = canvas.clientWidth;
      cssHeight = canvas.clientHeight;
      if (
        canvas.width !== Math.floor(cssWidth * dpr) ||
        canvas.height !== Math.floor(cssHeight * dpr)
      ) {
        canvas.width = Math.floor(cssWidth * dpr);
        canvas.height = Math.floor(cssHeight * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;

      const source = sourceRef.current;
      const bands = bandsRef.current;
      const peaks = peaksRef.current;
      if (source) source.read(bands, dt);

      // Update peak-hold envelope smoothly regardless of active preset
      for (let i = 0; i < BAND_COUNT; i++) {
        const v = bands[i];
        if (v > peaks[i]) {
          peaks[i] = v;
        } else {
          peaks[i] = Math.max(0, peaks[i] - 0.55 * dt);
        }
      }

      if (accentRef.current !== lastAccent) {
        lastAccent = accentRef.current;
        stops = gradientStops(lastAccent);
      }

      ctx.clearRect(0, 0, cssWidth, cssHeight);
      if (cssWidth <= 0 || cssHeight <= 0) {
        raf = requestAnimationFrame(frame);
        return;
      }

      const mode = presetRef.current;
      const showPeaks = peakHoldRef.current;

      const reflectH = Math.max(8, Math.min(30, cssHeight * 0.12));
      const baseline = cssHeight - reflectH;
      const availableH = baseline - 8;

      const gap = 3;
      const barW = Math.max(2, (cssWidth - gap * (BAND_COUNT - 1)) / BAND_COUNT);

      const grad = ctx.createLinearGradient(0, baseline, 0, 8);
      grad.addColorStop(0, stops[0]);
      grad.addColorStop(0.55, stops[1]);
      grad.addColorStop(1, stops[2]);

      const reflGrad = ctx.createLinearGradient(0, baseline, 0, cssHeight);
      reflGrad.addColorStop(0, stops[0] + "55");
      reflGrad.addColorStop(1, "transparent");

      if (mode === "waveform") {
        const stepX = BAND_COUNT > 1 ? cssWidth / (BAND_COUNT - 1) : cssWidth;
        const midY = cssHeight * 0.52;
        const maxAmp = Math.max(12, cssHeight * 0.42);

        // Subtle center guide line
        ctx.strokeStyle = "#1C1C1A";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, midY + 0.5);
        ctx.lineTo(cssWidth, midY + 0.5);
        ctx.stroke();

        // Filled wave envelope
        const waveGrad = ctx.createLinearGradient(0, midY - maxAmp, 0, midY + maxAmp);
        waveGrad.addColorStop(0, stops[2] + "55");
        waveGrad.addColorStop(0.5, stops[1] + "22");
        waveGrad.addColorStop(1, stops[0] + "55");

        const topPoints: Array<{ x: number; y: number }> = [];
        const botPoints: Array<{ x: number; y: number }> = [];
        for (let i = 0; i < BAND_COUNT; i++) {
          const amp = Math.max(1.5, Math.pow(Math.max(0, bands[i]), 0.85) * maxAmp);
          const x = i * stepX;
          topPoints.push({ x, y: midY - amp });
          botPoints.push({ x, y: midY + amp * 0.72 });
        }

        const traceSmooth = (pts: Array<{ x: number; y: number }>, reverse = false) => {
          if (pts.length === 0) return;
          if (!reverse) {
            for (let i = 1; i < pts.length; i++) {
              const prev = pts[i - 1];
              const curr = pts[i];
              const mx = (prev.x + curr.x) / 2;
              const my = (prev.y + curr.y) / 2;
              ctx.quadraticCurveTo(prev.x, prev.y, mx, my);
            }
            const lastPt = pts[pts.length - 1];
            ctx.lineTo(lastPt.x, lastPt.y);
          } else {
            for (let i = pts.length - 2; i >= 0; i--) {
              const prev = pts[i + 1];
              const curr = pts[i];
              const mx = (prev.x + curr.x) / 2;
              const my = (prev.y + curr.y) / 2;
              ctx.quadraticCurveTo(prev.x, prev.y, mx, my);
            }
            ctx.lineTo(pts[0].x, pts[0].y);
          }
        };

        ctx.beginPath();
        ctx.moveTo(topPoints[0].x, topPoints[0].y);
        traceSmooth(topPoints);
        ctx.lineTo(botPoints[botPoints.length - 1].x, botPoints[botPoints.length - 1].y);
        traceSmooth(botPoints, true);
        ctx.closePath();
        ctx.fillStyle = waveGrad;
        ctx.fill();

        // Crisp upper line
        ctx.beginPath();
        ctx.moveTo(topPoints[0].x, topPoints[0].y);
        traceSmooth(topPoints);
        ctx.strokeStyle = stops[2];
        ctx.lineWidth = 1.75;
        ctx.stroke();

        // Soft mirrored lower line
        ctx.beginPath();
        ctx.moveTo(botPoints[0].x, botPoints[0].y);
        traceSmooth(botPoints);
        ctx.strokeStyle = stops[0] + "AA";
        ctx.lineWidth = 1.1;
        ctx.stroke();

        if (showPeaks) {
          ctx.fillStyle = stops[2] + "CC";
          for (let i = 0; i < BAND_COUNT; i++) {
            const pAmp = Math.max(2, Math.pow(Math.max(0, peaks[i]), 0.85) * maxAmp);
            ctx.fillRect(i * stepX - 1.5, midY - pAmp - 3, 3, 1.5);
          }
        }
      } else if (mode === "dots") {
        const dotSize = Math.max(3, Math.min(barW * 0.72, 9));
        const dotGap = 4;
        const stepY = dotSize + dotGap;
        const maxRows = Math.max(2, Math.floor(availableH / stepY));

        for (let i = 0; i < BAND_COUNT; i++) {
          const x = i * (barW + gap) + (barW - dotSize) / 2;
          const v = Math.max(0, bands[i]);
          const litRows = Math.max(1, Math.round(Math.pow(v, 0.85) * maxRows));

          for (let r = 0; r < litRows; r++) {
            const y = baseline - (r + 1) * stepY + dotGap * 0.5;
            const ratio = maxRows > 1 ? r / (maxRows - 1) : 1;
            ctx.fillStyle = ratio > 0.72 ? stops[2] : ratio > 0.35 ? stops[1] : stops[0];
            ctx.beginPath();
            ctx.arc(x + dotSize / 2, y + dotSize / 2, dotSize / 2, 0, Math.PI * 2);
            ctx.fill();
          }

          if (showPeaks) {
            const peakRow = Math.min(
              maxRows - 1,
              Math.max(0, Math.round(Math.pow(peaks[i], 0.85) * maxRows) - 1)
            );
            const py = baseline - (peakRow + 1) * stepY + dotGap * 0.5;
            ctx.fillStyle = stops[2];
            ctx.beginPath();
            ctx.arc(x + dotSize / 2, py + dotSize / 2, dotSize * 0.45, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Faint reflection dots
        ctx.fillStyle = stops[0] + "44";
        for (let i = 0; i < BAND_COUNT; i++) {
          const x = i * (barW + gap) + (barW - dotSize) / 2;
          const reflRows = Math.max(
            1,
            Math.round((Math.pow(Math.max(0, bands[i]), 0.85) * reflectH) / stepY)
          );
          for (let r = 0; r < reflRows; r++) {
            const y = baseline + r * stepY + 3;
            ctx.beginPath();
            ctx.arc(x + dotSize / 2, y + dotSize / 2, dotSize * 0.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        ctx.strokeStyle = "#1C1C1A";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, baseline + 0.5);
        ctx.lineTo(cssWidth, baseline + 0.5);
        ctx.stroke();
      } else if (mode === "vu") {
        const segH = 4;
        const segGap = 2;
        const stepY = segH + segGap;
        const maxSegs = Math.max(2, Math.floor(availableH / stepY));

        for (let i = 0; i < BAND_COUNT; i++) {
          const x = i * (barW + gap);
          const v = Math.max(0, bands[i]);
          const litSegs = Math.max(1, Math.round(Math.pow(v, 0.85) * maxSegs));

          for (let s = 0; s < maxSegs; s++) {
            const y = baseline - (s + 1) * stepY + segGap;
            if (s < litSegs) {
              const ratio = maxSegs > 1 ? s / (maxSegs - 1) : 1;
              ctx.fillStyle = ratio > 0.78 ? "#FF6B6B" : ratio > 0.55 ? stops[2] : stops[1];
            } else {
              ctx.fillStyle = "#141412";
            }
            ctx.fillRect(x, y, barW, segH);
          }

          if (showPeaks) {
            const peakSeg = Math.min(
              maxSegs - 1,
              Math.max(0, Math.round(Math.pow(peaks[i], 0.85) * maxSegs) - 1)
            );
            const py = baseline - (peakSeg + 1) * stepY + segGap;
            const ratio = maxSegs > 1 ? peakSeg / (maxSegs - 1) : 1;
            ctx.fillStyle = ratio > 0.78 ? "#FF8E8E" : stops[2];
            ctx.fillRect(x, py, barW, segH);
          }
        }

        // Reflection
        ctx.fillStyle = reflGrad;
        for (let i = 0; i < BAND_COUNT; i++) {
          const v = bands[i];
          const h = Math.max(2, Math.pow(Math.max(0, v), 0.85) * reflectH);
          const x = i * (barW + gap);
          ctx.fillRect(x, baseline, barW, h);
        }

        ctx.strokeStyle = "#1C1C1A";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, baseline + 0.5);
        ctx.lineTo(cssWidth, baseline + 0.5);
        ctx.stroke();
      } else {
        // Default "bars" mode
        ctx.fillStyle = grad;
        for (let i = 0; i < BAND_COUNT; i++) {
          const v = bands[i];
          const h = Math.max(2, Math.pow(Math.max(0, v), 0.85) * availableH);
          const x = i * (barW + gap);
          ctx.fillRect(x, baseline - h, barW, h);

          if (showPeaks) {
            const peakY = baseline - Math.max(2, Math.pow(peaks[i], 0.85) * availableH);
            ctx.fillStyle = stops[2];
            ctx.fillRect(x, peakY - 1, barW, 1.5);
            ctx.fillStyle = grad;
          }
        }

        // Reflection
        ctx.fillStyle = reflGrad;
        for (let i = 0; i < BAND_COUNT; i++) {
          const v = bands[i];
          const h = Math.max(2, Math.pow(Math.max(0, v), 0.85) * reflectH);
          const x = i * (barW + gap);
          ctx.fillRect(x, baseline, barW, h);
        }

        // Baseline separator line
        ctx.strokeStyle = "#1C1C1A";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, baseline + 0.5);
        ctx.lineTo(cssWidth, baseline + 0.5);
        ctx.stroke();
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <div
      className={`relative border border-[#1C1C1A] bg-[#0A0A09] ${heightClass} ${className} overflow-hidden select-none`}
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
};
