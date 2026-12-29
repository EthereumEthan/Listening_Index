"use client";

import React, { useEffect, useRef, useSyncExternalStore } from "react";

// Curved sheets of light behind ribbed glass, for the Violet beam theme. One
// cheap shader pass at reduced size: the picture is all soft gradients, so it
// scales up cleanly. The CSS gradients underneath stand in without WebGL.

const FRAME_MS = 1000 / 30;
const MAX_WIDTH = 1100;

const VERTEX = `attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

const FRAGMENT = `
precision highp float;
uniform vec2 size;
uniform float time;

const vec3 NIGHT = vec3(0.090, 0.028, 0.215);
const vec3 LAVENDER = vec3(0.212, 0.098, 0.408);
const vec3 VIOLET = vec3(0.510, 0.392, 0.925);
const vec3 ROSE = vec3(0.985, 0.262, 0.372);

// A curve that runs level, then falls away: 0 slope on the left, s on the right.
float bend(float x, float x0, float soft, float s) {
  float t = x - x0;
  return 0.5 * s * (sqrt(t * t + soft * soft) + t);
}

// Light that stops dead at its lower edge and fades out above it.
float sheet(float d, float fall) {
  return smoothstep(-0.0025, 0.0025, d) * exp(-max(d, 0.0) * fall);
}

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  vec2 uv = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / size;
  float ratio = size.x / size.y;

  // The picture is composed at 1.55:1. Wider screens crop it top and bottom,
  // narrow ones see the middle, zoomed out a little.
  vec2 p = uv;
  if (ratio > 1.55) p.y = (uv.y - 0.42) * mix(1.0, 1.55 / ratio, 0.55) + 0.42;
  else p.x = (uv.x - 0.5) * mix(1.0, ratio / 1.55, 0.72) + 0.44;

  float sway = sin(time * 0.11) * 0.5 + sin(time * 0.067 + 1.7) * 0.5;
  float drift = sin(time * 0.083 + 0.6);

  vec3 color = mix(LAVENDER, NIGHT, smoothstep(0.35, 1.05, p.x * 0.62 + p.y * 0.45));
  color = mix(color, LAVENDER * 1.42, 0.55 * exp(-pow((p.x - 0.46) / 0.34, 2.0) - pow((p.y - 0.80) / 0.34, 2.0)));

  // Ribbed glass: wide flutes, plus a finer set on the left
  float wide = fract(p.x * 23.0);
  float flute = mix(1.10, 0.62, wide) + 0.10 * smoothstep(0.96, 1.0, wide);
  float fine = fract(p.x * 84.0);
  float fineFlute = 0.5 + 0.5 * cos(fine * 6.2831);
  float left = smoothstep(0.42, 0.0, p.x);

  color += VIOLET * left * (0.20 + 0.34 * fineFlute * left) * smoothstep(-0.1, 0.35, p.y) * smoothstep(0.96, 0.5, p.y);

  // Second sheet, falling from the top edge
  float y2 = 1.62 * (p.x - 0.425 - 0.018 * drift) - 0.34 * pow(max(p.x - 0.425, 0.0), 2.0);
  float d2 = (y2 - p.y) / 1.75;
  float reach2 = smoothstep(0.96, 0.62, p.x) * smoothstep(0.36, 0.46, p.x);
  color += VIOLET * (0.62 * sheet(d2, 8.5) * flute + 0.55 * exp(-abs(d2) * 150.0)) * reach2;
  color += vec3(0.62, 0.55, 1.0) * 0.16 * exp(-abs(d2) * 26.0) * reach2;

  // Main sheet
  float y1 = 0.184 + 0.014 * sway + bend(p.x, 0.25 + 0.012 * drift, 0.20, 0.84);
  float slope = 0.42 + 0.42 * (p.x - 0.25) / sqrt(pow(p.x - 0.25, 2.0) + 0.04);
  float d1 = (y1 - p.y) / sqrt(1.0 + slope * slope);
  float reach1 = smoothstep(0.02, 0.26, p.x) * smoothstep(0.92, 0.58, p.x);
  float warm = exp(-pow((p.x - 0.50 - 0.03 * sway) / 0.155, 2.0));
  float haze = sheet(d1, 6.2) * mix(1.0, flute, 0.9);
  float hot = warm * exp(-max(d1, 0.0) * 9.0);
  color += VIOLET * 0.80 * haze * (1.0 - hot) * reach1;
  color = mix(color, ROSE, min(1.0, 1.12 * haze) * hot * reach1);
  color += mix(vec3(0.72, 0.58, 1.0), vec3(1.0, 0.42, 0.55), warm) * 0.75 * exp(-abs(d1) * 170.0) * reach1;
  color += ROSE * 0.20 * warm * exp(-abs(d1 + 0.012) * 30.0) * reach1;
  // The sheet blocks what is behind it, so its underside goes dark
  color *= 1.0 - 0.50 * smoothstep(0.0, -0.10, d1) * exp(min(d1, 0.0) * 5.0) * reach1;

  // A third, fainter fold below
  float y3 = 0.40 + bend(p.x, 0.30, 0.10, 1.05) - 0.01 * sway;
  float d3 = (y3 - p.y) / 1.3;
  color += VIOLET * (0.26 * sheet(d3, 11.0) + 0.30 * exp(-abs(d3) * 160.0)) * smoothstep(0.24, 0.36, p.x) * smoothstep(0.60, 0.42, p.x);

  // Rose glow behind the end of the headline
  vec2 g = vec2((p.x - 0.468) * 1.55, p.y - 0.70 - 0.012 * drift);
  float glow = exp(-dot(g, g) * 34.0) * mix(0.55, 1.0, smoothstep(0.7, 1.4, ratio));
  color = mix(color, ROSE, 0.80 * glow);

  // Dither, so the dark gradients never band
  color += (hash(gl_FragCoord.xy + fract(time) * 61.0) - 0.5) / 170.0;
  gl_FragColor = vec4(color, 1.0);
}`;

function subscribeToTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}
const isVioletOn = () => document.documentElement.getAttribute("data-theme") === "violet";

function compile(gl: WebGLRenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  if (!program) return null;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

const BeamCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas?.getContext("webgl", { alpha: false, antialias: false, depth: false, powerPreference: "low-power" });
    if (!canvas || !gl) return;
    const program = compile(gl);
    if (!program) return;

    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, "a");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    const sizeAt = gl.getUniformLocation(program, "size");
    const timeAt = gl.getUniformLocation(program, "time");

    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = 0;
    let onScreen = true;

    const draw = (ms: number) => {
      gl.uniform1f(timeAt, ms / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.dataset.ready = "true";
    };
    const loop = (ms: number) => {
      frame = requestAnimationFrame(loop);
      if (ms - last < FRAME_MS - 2) return;
      last = ms;
      draw(ms);
    };
    const update = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (still.matches) draw(0);
      else if (onScreen && !document.hidden) frame = requestAnimationFrame(loop);
    };

    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const scale = Math.min(1, MAX_WIDTH / width);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(sizeAt, canvas.width, canvas.height);
      draw(still.matches ? 0 : performance.now());
    };

    const sizes = new ResizeObserver(resize);
    const views = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      update();
    });
    const onLost = (event: Event) => {
      event.preventDefault();
      cancelAnimationFrame(frame);
      delete canvas.dataset.ready;
    };

    resize();
    sizes.observe(canvas);
    views.observe(canvas);
    still.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    canvas.addEventListener("webglcontextlost", onLost);
    update();

    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      views.disconnect();
      still.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
      canvas.removeEventListener("webglcontextlost", onLost);
    };
  }, []);

  return <canvas ref={canvasRef} className="violet-canvas" />;
};

export const VioletBeams: React.FC = () => {
  const on = useSyncExternalStore(subscribeToTheme, isVioletOn, () => false);
  return on ? <BeamCanvas /> : null;
};
