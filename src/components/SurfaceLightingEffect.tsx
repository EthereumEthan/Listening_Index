"use client";

import { useEffect } from "react";

const TARGET_SELECTOR = [
  "section[aria-label='Metric ribbon summary'] > div",
  "[data-cipher-section]",
  "nav[aria-label='Listening index view modes']",
  "[role='dialog'] > div",
].join(", ");

interface SurfaceLightingEffectProps {
  /** Root container ID to attach delegated pointer tracking to. */
  containerId?: string;
}

/**
 * Delegated cursor-tracked specular lighting controller.
 * Writes --spot-x / --spot-y CSS custom properties onto the hovered card so
 * CSS radial spotlights and 1px mask-composited border rims follow the pointer
 * with zero React re-renders.
 */
export const SurfaceLightingEffect: React.FC<SurfaceLightingEffectProps> = ({
  containerId = "music-page-root",
}) => {
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const reducedMotionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const coarsePointerQuery = window.matchMedia?.("(pointer: coarse)");

    if (reducedMotionQuery?.matches || coarsePointerQuery?.matches) {
      return;
    }

    const root = document.getElementById(containerId) ?? document.body;
    let rafId: number | null = null;
    let pendingTarget: HTMLElement | null = null;
    let pendingClientX = 0;
    let pendingClientY = 0;
    let lastActive: HTMLElement | null = null;

    const clearActive = () => {
      if (lastActive) {
        lastActive.removeAttribute("data-spot-active");
        lastActive = null;
      }
    };

    const flush = () => {
      rafId = null;
      const el = pendingTarget;
      if (!el || !el.isConnected) {
        clearActive();
        return;
      }

      if (lastActive && lastActive !== el) {
        lastActive.removeAttribute("data-spot-active");
      }

      const rect = el.getBoundingClientRect();
      const x = pendingClientX - rect.left;
      const y = pendingClientY - rect.top;
      el.style.setProperty("--spot-x", `${x.toFixed(1)}px`);
      el.style.setProperty("--spot-y", `${y.toFixed(1)}px`);
      el.setAttribute("data-spot-active", "true");
      lastActive = el;
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      if (reducedMotionQuery?.matches) {
        clearActive();
        return;
      }

      const target = event.target instanceof Element
        ? event.target.closest<HTMLElement>(TARGET_SELECTOR)
        : null;

      if (!target) {
        clearActive();
        pendingTarget = null;
        return;
      }

      pendingTarget = target;
      pendingClientX = event.clientX;
      pendingClientY = event.clientY;
      if (rafId === null) {
        rafId = window.requestAnimationFrame(flush);
      }
    };

    const handlePointerLeave = () => {
      pendingTarget = null;
      clearActive();
    };

    const handleMotionChange = () => {
      if (reducedMotionQuery?.matches) {
        pendingTarget = null;
        clearActive();
      }
    };

    root.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("pointerleave", handlePointerLeave, { passive: true });
    window.addEventListener("blur", handlePointerLeave);
    reducedMotionQuery?.addEventListener?.("change", handleMotionChange);

    return () => {
      root.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerleave", handlePointerLeave);
      window.removeEventListener("blur", handlePointerLeave);
      reducedMotionQuery?.removeEventListener?.("change", handleMotionChange);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      clearActive();
    };
  }, [containerId]);

  return null;
};
