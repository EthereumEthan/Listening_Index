"use client";

import React, { useEffect, useRef } from "react";
import type { SoundscapeLevels } from "@/lib/qol-prefs";

interface AudioNodes {
  ctx: AudioContext;
  master: GainNode;
  rain: GainNode;
  vinyl: GainNode;
  wind: GainNode;
  cafe: GainNode;
}

function createNoiseBuffer(ctx: AudioContext, type: "white" | "pink" | "brown"): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = sampleRate * 3;
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let lastOut = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    if (type === "white") {
      data[i] = white * 0.25;
    } else if (type === "pink") {
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.04;
      b6 = white * 0.115926;
    } else {
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 0.85;
    }
  }
  return buffer;
}

/**
 * Pure Web Audio API ambient soundscape synthesizer (#84).
 * Zero external audio assets needed; stays silent until any slider > 0.
 */
export const AmbientSoundscapeEngine: React.FC<{ levels: SoundscapeLevels }> = ({ levels }) => {
  const nodesRef = useRef<AudioNodes | null>(null);
  const anyActive = levels.rain > 0 || levels.vinyl > 0 || levels.wind > 0 || levels.cafe > 0;

  useEffect(() => {
    if (!anyActive) {
      if (nodesRef.current) {
        const { ctx, rain, vinyl, wind, cafe } = nodesRef.current;
        const now = ctx.currentTime;
        rain.gain.setTargetAtTime(0, now, 0.15);
        vinyl.gain.setTargetAtTime(0, now, 0.15);
        wind.gain.setTargetAtTime(0, now, 0.15);
        cafe.gain.setTargetAtTime(0, now, 0.15);
      }
      return;
    }

    if (!nodesRef.current && typeof window !== "undefined") {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = 0.35;
      master.connect(ctx.destination);

      const makeLoop = (buf: AudioBuffer, filterType: BiquadFilterType, freq: number, q: number): GainNode => {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = filterType;
        filter.frequency.value = freq;
        filter.Q.value = q;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        src.connect(filter);
        filter.connect(gain);
        gain.connect(master);
        src.start();
        return gain;
      };

      nodesRef.current = {
        ctx,
        master,
        rain: makeLoop(createNoiseBuffer(ctx, "pink"), "bandpass", 950, 0.45),
        vinyl: makeLoop(createNoiseBuffer(ctx, "white"), "highpass", 4200, 1.2),
        wind: makeLoop(createNoiseBuffer(ctx, "brown"), "lowpass", 360, 0.8),
        cafe: makeLoop(createNoiseBuffer(ctx, "pink"), "lowpass", 520, 0.7),
      };
    }

    const nodes = nodesRef.current;
    if (!nodes) return;
    if (nodes.ctx.state === "suspended") {
      void nodes.ctx.resume().catch(() => {});
    }
    const now = nodes.ctx.currentTime;
    nodes.rain.gain.setTargetAtTime((levels.rain / 100) * 0.42, now, 0.12);
    nodes.vinyl.gain.setTargetAtTime((levels.vinyl / 100) * 0.08, now, 0.12);
    nodes.wind.gain.setTargetAtTime((levels.wind / 100) * 0.48, now, 0.12);
    nodes.cafe.gain.setTargetAtTime((levels.cafe / 100) * 0.25, now, 0.12);
  }, [anyActive, levels.rain, levels.vinyl, levels.wind, levels.cafe]);

  useEffect(() => {
    return () => {
      if (nodesRef.current) {
        void nodesRef.current.ctx.close().catch(() => {});
        nodesRef.current = null;
      }
    };
  }, []);

  return null;
};
