"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  X,
  Check,
  Copy,
  RotateCcw,
  ExternalLink,
  Menu,
  Download,
  Upload,
  VolumeX,
} from "lucide-react";
import { useConfig, SiteConfigState } from "@/context/ConfigContext";
import { ColorPicker } from "@/components/modals/customization-modal/ColorPicker";
import { ThemePicker } from "@/components/modals/customization-modal/ThemePicker";
import { normalizeHex, applyAccentColorToDom } from "@/lib/color-utils";
import {
  DEFAULT_THEME_ID,
  THEME_LIST,
  applyThemeToDom,
  isLofiTheme,
  isValidThemeId,
  normalizeThemeId,
  type ThemeDefinition,
  type ThemeId,
} from "@/lib/themes";
import { isCipherEnabled, setCipherEnabled } from "@/lib/cipher-scramble";
import { useBodyScrollLock } from "@/lib/hooks/useBodyScrollLock";
import { useDialogFocus } from "@/lib/hooks/useDialogFocus";
import { MODAL_EXIT_MS, modalBackdropClass, modalPanelClass, modalPhase } from "@/lib/modal-motion";
import {
  areSiteConfigsEqual,
  DEFAULT_SITE_CONFIG,
  generateConfigTsCode,
} from "@/lib/config-utils";
import {
  useQolPrefs,
  type FontPairing,
  type QolPrefs,
  type SoundscapeLevels,
  type ThemeScheduleMode,
} from "@/lib/qol-prefs";
import { exportFullBackupJson } from "@/lib/export-utils";

export type CustomizationModalProps = Record<string, never>;

type ModalTab = "appearance" | "atmosphere";

const THEME_SCHEDULE_OPTIONS: Array<{ value: ThemeScheduleMode; label: string; hint: string }> = [
  { value: "manual", label: "Manual", hint: "Keep your selected theme" },
  { value: "system", label: "Follow system", hint: "Match OS light or dark scheme" },
  { value: "time-of-day", label: "Time of day", hint: "Day 06:00–18:00, night after" },
];

const FONT_PAIRING_OPTIONS: Array<{ value: FontPairing; label: string; description: string }> = [
  { value: "mono-editorial", label: "Mono editorial", description: "Balanced display & mono body" },
  { value: "serif-luxury", label: "Serif luxury", description: "Refined editorial serif headings" },
  { value: "clean-grotesk", label: "Clean grotesk", description: "Crisp neutral sans hierarchy" },
  { value: "terminal", label: "Terminal", description: "Strict console monospace" },
];

const SOUNDSCAPE_CHANNELS: Array<{ key: keyof SoundscapeLevels; label: string }> = [
  { key: "rain", label: "Rain" },
  { key: "vinyl", label: "Vinyl crackle" },
  { key: "wind", label: "Wind" },
  { key: "cafe", label: "Cafe murmur" },
];

const clampRange = (value: unknown, min: number, max: number, fallback: number): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
};

export const CustomizationModal: React.FC<CustomizationModalProps> = () => {
  const {
    config,
    deployedConfig,
    markAsDeployed,
    updateConfig,
    resetLocalCustomizations,
    isDbConfigured,
    isModalOpen,
    closeModal,
    isAuthenticated,
    isAdminSpotifyModalOpen,
  } = useConfig();

  // Local draft state while modal is open
  const [draft, setDraft] = useState<SiteConfigState>(config);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [cipherOn, setCipherOn] = useState<boolean>(() => isCipherEnabled());
  const [activeTab, setActiveTab] = useState<ModalTab>("appearance");
  const [prefs, updatePrefs] = useQolPrefs();
  const [prefsStatus, setPrefsStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  // Lock document body scroll while modal is open
  useBodyScrollLock(isModalOpen);

  const panelRef = useRef<HTMLDivElement>(null);

  // Animation transition state for smooth open and close
  const [shouldRender, setShouldRender] = useState<boolean>(isModalOpen);
  const [isVisible, setIsVisible] = useState<boolean>(false);

  useDialogFocus(isModalOpen && shouldRender, panelRef);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let raf1: number | undefined;
    let raf2: number | undefined;

    if (isModalOpen) {
      setShouldRender(true);
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
    } else {
      setIsVisible(false);
      timer = setTimeout(() => {
        setShouldRender(false);
        setDraft(config);
      }, MODAL_EXIT_MS);
    }

    return () => {
      if (timer !== undefined) clearTimeout(timer);
      if (raf1 !== undefined) window.cancelAnimationFrame(raf1);
      if (raf2 !== undefined) window.cancelAnimationFrame(raf2);
    };
  }, [isModalOpen, config]);

  // Sync draft state whenever modal is opened
  const prevIsOpenRef = useRef(isModalOpen);
  useEffect(() => {
    if (isModalOpen && !prevIsOpenRef.current) {
      setDraft(config);
      setCopiedCode(false);
    }
    prevIsOpenRef.current = isModalOpen;
  }, [isModalOpen, config]);

  // Close modal without applying uncommitted changes
  const handleCancel = useCallback(() => {
    applyAccentColorToDom(config.accentColor);
    applyThemeToDom(normalizeThemeId(config.theme, DEFAULT_THEME_ID));
    closeModal();
  }, [closeModal, config]);

  // Keyboard Escape listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isModalOpen || isAdminSpotifyModalOpen) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleCancel();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isModalOpen, isAdminSpotifyModalOpen, handleCancel]);

  // Color picker change handler: updates draft state only (static preview within modal)
  const handleColorChange = (hex: string) => {
    const normalized = normalizeHex(hex);
    setDraft((prev) => ({ ...prev, accentColor: normalized }));
  };

  // Theme picker change handler: previews theme immediately on draft
  const handleThemeSelect = (themeDef: ThemeDefinition, applyDefaultAccent: boolean) => {
    applyThemeToDom(themeDef.id);
    if (applyDefaultAccent) {
      applyAccentColorToDom(themeDef.defaultAccent);
    }
    setDraft((prev) => ({
      ...prev,
      theme: themeDef.id,
      ...(applyDefaultAccent ? { accentColor: normalizeHex(themeDef.defaultAccent) } : {}),
    }));
  };

  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Check if draft differs from current local active config
  const hasLocalEdits = useMemo(() => {
    return !areSiteConfigsEqual(draft, config);
  }, [draft, config]);

  // Check if draft matches what is currently deployed in the database / server
  const isDeployedToDb = useMemo(() => {
    return areSiteConfigsEqual(draft, deployedConfig);
  }, [draft, deployedConfig]);

  // Can the user save or deploy?
  const canSave = useMemo(() => {
    if (saveError) return true;
    if (isAuthenticated) {
      return !isDeployedToDb || hasLocalEdits;
    }
    return hasLocalEdits;
  }, [saveError, isAuthenticated, isDeployedToDb, hasLocalEdits]);

  // Clear save error when new valid changes occur
  useEffect(() => {
    setSaveError(null);
  }, [draft]);

  // Save and apply changes to site (persists to Neon DB if authenticated, or local fallback)
  const handleSave = async () => {
    // For unauthenticated visitors: save accent color & theme locally to DOM & localStorage and close modal
    if (!isAuthenticated) {
      applyAccentColorToDom(draft.accentColor);
      updateConfig({ accentColor: draft.accentColor, theme: draft.theme });
      closeModal();
      return;
    }

    if (!canSave || isSaving) return;

    setSaveError(null);

    const isFactory = areSiteConfigsEqual(draft, DEFAULT_SITE_CONFIG);

    setIsSaving(true);
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isFactory ? { ...DEFAULT_SITE_CONFIG, resetToDefault: true } : draft),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setSaveError(data.error || "Save failed");
      } else {
        const saved = data.config || (isFactory ? DEFAULT_SITE_CONFIG : draft);
        updateConfig(saved);
        markAsDeployed(saved);
        applyAccentColorToDom(saved.accentColor);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Network error";
      setSaveError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  // Reset accent color to site owner's deployed color and clear local visitor override
  const handleResetColor = () => {
    const ownerColor = deployedConfig.accentColor;
    const ownerTheme = normalizeThemeId(deployedConfig.theme, DEFAULT_THEME_ID);
    setDraft((prev) => ({ ...prev, accentColor: ownerColor, theme: ownerTheme }));
    applyAccentColorToDom(ownerColor);
    applyThemeToDom(ownerTheme);
    resetLocalCustomizations();
  };

  // Reset draft form to factory defaults for admin (does not apply to site until Save is clicked)
  const handleReset = () => {
    setDraft({ ...DEFAULT_SITE_CONFIG });
    setSaveError(null);
  };

  // Copy code snippet for src/config.ts
  const handleCopyCode = async () => {
    const snippet = generateConfigTsCode(draft);
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch (e) {
      console.warn("[CLIPBOARD] Failed to copy:", e);
    }
  };

  // Preview scheduled theme immediately when mode/day/night selection changes (#81, #82)
  const applyScheduledThemePreview = (
    mode: ThemeScheduleMode,
    dayTheme: ThemeId,
    nightTheme: ThemeId
  ) => {
    if (mode === "manual" || typeof window === "undefined") return;
    let useNight = false;
    if (mode === "system") {
      useNight = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? true;
    } else if (mode === "time-of-day") {
      const hour = new Date().getHours();
      useNight = hour < 6 || hour >= 18;
    }
    const target = normalizeThemeId(useNight ? nightTheme : dayTheme, DEFAULT_THEME_ID);
    applyThemeToDom(target);
    setDraft((prev) => ({ ...prev, theme: target }));
  };

  const handleScheduleChange = (mode: ThemeScheduleMode) => {
    updatePrefs({ themeSchedule: mode });
    applyScheduledThemePreview(mode, prefs.dayTheme, prefs.nightTheme);
  };

  // Export theme & preferences JSON (#87)
  const handleExportPrefs = () => {
    exportFullBackupJson(
      {
        version: 1,
        theme: draft.theme,
        accentColor: draft.accentColor,
        prefs,
      },
      "listening-index-prefs"
    );
    setPrefsStatus({ kind: "ok", text: "Exported theme & preferences JSON" });
  };

  // Import & validate theme & preferences JSON (#87)
  const handleImportPrefs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Invalid file format: expected a JSON object.");
      }
      const record = parsed as Record<string, unknown>;
      const rawPrefs =
        record.prefs && typeof record.prefs === "object" && !Array.isArray(record.prefs)
          ? (record.prefs as Record<string, unknown>)
          : record;

      const patch: Partial<QolPrefs> = {};
      if (
        rawPrefs.themeSchedule === "manual" ||
        rawPrefs.themeSchedule === "system" ||
        rawPrefs.themeSchedule === "time-of-day"
      ) {
        patch.themeSchedule = rawPrefs.themeSchedule;
      }
      if (isValidThemeId(rawPrefs.dayTheme)) patch.dayTheme = rawPrefs.dayTheme;
      if (isValidThemeId(rawPrefs.nightTheme)) patch.nightTheme = rawPrefs.nightTheme;
      if (rawPrefs.backdropIntensity !== undefined) {
        patch.backdropIntensity = clampRange(rawPrefs.backdropIntensity, 0, 100, prefs.backdropIntensity);
      }
      if (rawPrefs.grainAmount !== undefined) {
        patch.grainAmount = clampRange(rawPrefs.grainAmount, 0, 100, prefs.grainAmount);
      }
      if (rawPrefs.glassBlur !== undefined) {
        patch.glassBlur = clampRange(rawPrefs.glassBlur, 0, 24, prefs.glassBlur);
      }
      if (rawPrefs.soundscape && typeof rawPrefs.soundscape === "object" && !Array.isArray(rawPrefs.soundscape)) {
        const sc = rawPrefs.soundscape as Record<string, unknown>;
        patch.soundscape = {
          rain: clampRange(sc.rain, 0, 100, prefs.soundscape.rain),
          vinyl: clampRange(sc.vinyl, 0, 100, prefs.soundscape.vinyl),
          wind: clampRange(sc.wind, 0, 100, prefs.soundscape.wind),
          cafe: clampRange(sc.cafe, 0, 100, prefs.soundscape.cafe),
        };
      }
      if (typeof rawPrefs.showHeadline === "boolean") patch.showHeadline = rawPrefs.showHeadline;
      if (typeof rawPrefs.oledMode === "boolean") patch.oledMode = rawPrefs.oledMode;
      if (
        rawPrefs.fontPairing === "mono-editorial" ||
        rawPrefs.fontPairing === "serif-luxury" ||
        rawPrefs.fontPairing === "clean-grotesk" ||
        rawPrefs.fontPairing === "terminal"
      ) {
        patch.fontPairing = rawPrefs.fontPairing;
      }
      if (typeof rawPrefs.publicPrivacyMode === "boolean") {
        patch.publicPrivacyMode = rawPrefs.publicPrivacyMode;
      }

      updatePrefs(patch);

      if (isValidThemeId(record.theme)) {
        applyThemeToDom(record.theme);
        setDraft((prev) => ({ ...prev, theme: record.theme as ThemeId }));
      }
      if (typeof record.accentColor === "string" && /^#?[0-9a-fA-F]{6}$/.test(record.accentColor.trim())) {
        const normalized = normalizeHex(record.accentColor);
        applyAccentColorToDom(normalized);
        setDraft((prev) => ({ ...prev, accentColor: normalized }));
      }

      setPrefsStatus({ kind: "ok", text: `Imported preferences from ${file.name}` });
    } catch (err: unknown) {
      setPrefsStatus({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not read preferences JSON.",
      });
    }
  };

  if (!shouldRender) return null;

  const phase = modalPhase(isModalOpen, isVisible);
  const totalSoundscape =
    prefs.soundscape.rain +
    prefs.soundscape.vinyl +
    prefs.soundscape.wind +
    prefs.soundscape.cafe;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="customization-modal-title"
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[#080808]/85 backdrop-blur-sm overscroll-contain ${modalBackdropClass(phase)}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCancel();
      }}
      onTouchMove={(e) => {
        if (e.target === e.currentTarget) e.preventDefault();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`w-full max-w-[620px] max-h-[92vh] bg-[#0E0E0D] border border-[#26261F] text-[#EDEDE8] shadow-2xl flex flex-col overflow-hidden font-sans focus:outline-none ${modalPanelClass(phase)}`}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#26261F] bg-[#121211] select-none">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Menu className="w-4 h-4 text-music-accent" />
            <h2
              id="customization-modal-title"
              className="font-mono text-[13px] text-[#EDEDE8] whitespace-nowrap"
            >
              {isAuthenticated ? "Active configuration" : "Appearance"}
            </h2>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={handleCancel}
              title="Close (Esc)"
              className="text-[#6A6A64] hover:text-[#EDEDE8] p-1 cursor-pointer motion-hover focus-ring"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Compact Section Tabs */}
        <div
          role="tablist"
          aria-label="Customization sections"
          className="flex items-center gap-1 px-5 py-2 border-b border-[#1F1F1C] bg-[#0F0F0E] select-none shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "appearance"}
            onClick={() => setActiveTab("appearance")}
            className={`font-mono text-[11px] px-2.5 py-1 border cursor-pointer motion-hover focus-ring ${
              activeTab === "appearance"
                ? "border-music-accent bg-music-accent/10 text-music-accent"
                : "border-transparent text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#26261F]"
            }`}
          >
            {isAuthenticated ? "Theme & site" : "Theme & color"}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "atmosphere"}
            onClick={() => setActiveTab("atmosphere")}
            className={`font-mono text-[11px] px-2.5 py-1 border cursor-pointer motion-hover focus-ring ${
              activeTab === "atmosphere"
                ? "border-music-accent bg-music-accent/10 text-music-accent"
                : "border-transparent text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#26261F]"
            }`}
          >
            Atmosphere &amp; prefs
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-6 scrollbar-hidden">
          {activeTab === "appearance" ? (
            <>
              {/* Section 1: Identity */}
              {isAuthenticated && (
                <div className="space-y-3">
                  <div className="flex items-baseline justify-between border-b border-[#1F1F1C] pb-1.5">
                <span className="font-mono text-[11px] text-[#8A8A82]">
                  Identity
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="block font-mono text-[11px] text-[#6A6A64]">
                    Site title
                  </label>
                  <input
                    type="text"
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    placeholder="Listening Index"
                    className="w-full bg-[#141413] border border-[#26261F] text-[#EDEDE8] font-sans text-[13px] px-3 py-1.5 focus:border-music-accent focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block font-mono text-[11px] text-[#6A6A64]">
                    Display name
                  </label>
                  <input
                    type="text"
                    value={draft.ownerName}
                    onChange={(e) => setDraft({ ...draft, ownerName: e.target.value })}
                    placeholder="Your name"
                    className="w-full bg-[#141413] border border-[#26261F] text-[#EDEDE8] font-sans text-[13px] px-3 py-1.5 focus:border-music-accent focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Section 2: Interface Theme */}
          <div className="space-y-3">
            <div className="flex items-baseline justify-between border-b border-[#1F1F1C] pb-1.5">
              <span className="font-mono text-[11px] text-[#8A8A82]">
                Theme
              </span>
              <span className="font-mono text-[10px] text-[#6A6A64]">
                Changes palette, surfaces, and typography
              </span>
            </div>

            <ThemePicker
              theme={normalizeThemeId(draft.theme, DEFAULT_THEME_ID)}
              onSelectTheme={handleThemeSelect}
            />

            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="min-w-0">
                <span className="block font-mono text-[11px] text-[#EDEDE8]">
                  Cipher hover
                </span>
                <span className="block font-mono text-[10px] text-[#6A6A64]">
                  {isLofiTheme(draft.theme)
                    ? "Paused automatically on lo-fi themes for a calmer feel"
                    : "Decode section text from cryptographic glyphs on hover"}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={cipherOn}
                aria-label="Toggle cipher hover effect"
                onClick={() => {
                  const next = !cipherOn;
                  setCipherOn(next);
                  setCipherEnabled(next);
                }}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center border cursor-pointer motion-hover focus-ring ${
                  cipherOn
                    ? "bg-music-accent/25 border-music-accent"
                    : "bg-[#141413] border-[#26261F]"
                }`}
                style={{ borderRadius: "9999px" }}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
                    cipherOn
                      ? "translate-x-[18px] bg-music-accent"
                      : "translate-x-[3px] bg-[#6A6A64]"
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Section 3: Accent Color (Photo-App Color Picker) */}
          <div className="space-y-3">
            <div className="flex items-baseline justify-between border-b border-[#1F1F1C] pb-1.5">
              <span className="font-mono text-[11px] text-[#8A8A82]">
                Accent color
              </span>
            </div>

            <ColorPicker color={draft.accentColor} onChange={handleColorChange} />
          </div>

          {/* Section 4: External Links */}
          {isAuthenticated && (
            <div className="space-y-3">
              <div className="flex items-baseline justify-between border-b border-[#1F1F1C] pb-1.5">
                <span className="font-mono text-[11px] text-[#8A8A82]">
                  Links &amp; Atlas
                </span>
              </div>

              <div className="space-y-2.5">
                <div className="space-y-1">
                  <label className="block font-mono text-[11px] text-[#6A6A64]">
                    Spotify or profile URL
                  </label>
                  <div className="flex items-center bg-[#141413] border border-[#26261F] px-2.5 py-1.5 focus-within:border-music-accent">
                    <input
                      type="text"
                      value={draft.siteUrl}
                      onChange={(e) => setDraft({ ...draft, siteUrl: e.target.value })}
                      placeholder="https://open.spotify.com/..."
                      className="w-full bg-transparent border-0 text-[#EDEDE8] font-mono text-[13px] focus:outline-none"
                    />
                    <a
                      href={draft.siteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#6A6A64] hover:text-music-accent ml-2 focus-ring"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block font-mono text-[11px] text-[#6A6A64]">
                    GitHub repository URL
                  </label>
                  <div className="flex items-center bg-[#141413] border border-[#26261F] px-2.5 py-1.5 focus-within:border-music-accent">
                    <input
                      type="text"
                      value={draft.githubUrl}
                      onChange={(e) => setDraft({ ...draft, githubUrl: e.target.value })}
                      placeholder="https://github.com/..."
                      className="w-full bg-transparent border-0 text-[#EDEDE8] font-mono text-[13px] focus:outline-none"
                    />
                    <a
                      href={draft.githubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#6A6A64] hover:text-music-accent ml-2 focus-ring"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block font-mono text-[11px] text-[#6A6A64]">
                    ListenBrainz username (optional, powers Taste neighbors)
                  </label>
                  <input
                    type="text"
                    value={draft.listenbrainzUsername || ""}
                    onChange={(e) => setDraft({ ...draft, listenbrainzUsername: e.target.value })}
                    placeholder="your_username"
                    className="w-full bg-[#141413] border border-[#26261F] text-[#EDEDE8] font-mono text-[13px] px-2.5 py-1.5 focus:border-music-accent focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}
            </>
          ) : (
            <div className="space-y-5">
              {/* #81 & #82: Auto-theme schedule & system light/dark */}
              <div className="space-y-3">
                <div className="flex items-baseline justify-between border-b border-[#1F1F1C] pb-1.5">
                  <span className="font-mono text-[11px] text-[#8A8A82]">
                    Theme schedule
                  </span>
                  <span className="font-mono text-[10px] text-[#6A6A64]">
                    Manual, OS scheme, or daylight cycle
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {THEME_SCHEDULE_OPTIONS.map((opt) => {
                    const active = prefs.themeSchedule === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleScheduleChange(opt.value)}
                        className={`text-left p-2.5 border cursor-pointer motion-hover focus-ring ${
                          active
                            ? "border-music-accent bg-music-accent/10 text-[#EDEDE8]"
                            : "border-[#26261F] bg-[#141413] text-[#8A8A82] hover:border-[#3A3A32] hover:text-[#EDEDE8]"
                        }`}
                      >
                        <span className="block font-mono text-[11px] font-medium">
                          {opt.label}
                        </span>
                        <span className="block font-mono text-[10px] text-[#6A6A64] mt-0.5">
                          {opt.hint}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <label
                      htmlFor="qol-day-theme"
                      className="block font-mono text-[11px] text-[#6A6A64]"
                    >
                      Day theme
                    </label>
                    <select
                      id="qol-day-theme"
                      value={prefs.dayTheme}
                      onChange={(e) => {
                        const next = normalizeThemeId(e.target.value, prefs.dayTheme);
                        updatePrefs({ dayTheme: next });
                        applyScheduledThemePreview(prefs.themeSchedule, next, prefs.nightTheme);
                      }}
                      className="w-full bg-[#141413] border border-[#26261F] text-[#EDEDE8] font-mono text-[12px] px-2.5 py-1.5 focus:border-music-accent focus:outline-none"
                    >
                      {THEME_LIST.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="qol-night-theme"
                      className="block font-mono text-[11px] text-[#6A6A64]"
                    >
                      Night theme
                    </label>
                    <select
                      id="qol-night-theme"
                      value={prefs.nightTheme}
                      onChange={(e) => {
                        const next = normalizeThemeId(e.target.value, prefs.nightTheme);
                        updatePrefs({ nightTheme: next });
                        applyScheduledThemePreview(prefs.themeSchedule, prefs.dayTheme, next);
                      }}
                      className="w-full bg-[#141413] border border-[#26261F] text-[#EDEDE8] font-mono text-[12px] px-2.5 py-1.5 focus:border-music-accent focus:outline-none"
                    >
                      {THEME_LIST.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* #83: Surface & atmosphere sliders */}
              <div className="space-y-3">
                <div className="flex items-baseline justify-between border-b border-[#1F1F1C] pb-1.5">
                  <span className="font-mono text-[11px] text-[#8A8A82]">
                    Backdrop &amp; texture
                  </span>
                  <span className="font-mono text-[10px] text-[#6A6A64]">
                    Applied instantly
                  </span>
                </div>

                <div className="space-y-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <label htmlFor="qol-backdrop-intensity" className="text-[#EDEDE8]">
                        Backdrop intensity
                      </label>
                      <span className="text-[#8A8A82] tabular-nums">{prefs.backdropIntensity}%</span>
                    </div>
                    <input
                      id="qol-backdrop-intensity"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={prefs.backdropIntensity}
                      onChange={(e) => updatePrefs({ backdropIntensity: Number(e.target.value) })}
                      className="w-full accent-[var(--color-music-accent,#76FF49)] cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <label htmlFor="qol-grain-amount" className="text-[#EDEDE8]">
                        Grain amount
                      </label>
                      <span className="text-[#8A8A82] tabular-nums">{prefs.grainAmount}%</span>
                    </div>
                    <input
                      id="qol-grain-amount"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={prefs.grainAmount}
                      onChange={(e) => updatePrefs({ grainAmount: Number(e.target.value) })}
                      className="w-full accent-[var(--color-music-accent,#76FF49)] cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <label htmlFor="qol-glass-blur" className="text-[#EDEDE8]">
                        Glass blur
                      </label>
                      <span className="text-[#8A8A82] tabular-nums">{prefs.glassBlur}px</span>
                    </div>
                    <input
                      id="qol-glass-blur"
                      type="range"
                      min={0}
                      max={24}
                      step={1}
                      value={prefs.glassBlur}
                      onChange={(e) => updatePrefs({ glassBlur: Number(e.target.value) })}
                      className="w-full accent-[var(--color-music-accent,#76FF49)] cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              {/* #84: Ambient soundscape mixer */}
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-[#1F1F1C] pb-1.5">
                  <span className="font-mono text-[11px] text-[#8A8A82]">
                    Ambient soundscape mixer
                  </span>
                  <button
                    type="button"
                    disabled={totalSoundscape === 0}
                    onClick={() => updatePrefs({ soundscape: { rain: 0, vinyl: 0, wind: 0, cafe: 0 } })}
                    className="inline-flex items-center gap-1 font-mono text-[10.5px] px-2 py-0.5 border border-[#26261F] text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#3A3A32] bg-transparent cursor-pointer disabled:opacity-40 disabled:cursor-default motion-hover focus-ring"
                  >
                    <VolumeX className="w-3.5 h-3.5" />
                    <span>Mute all</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
                  {SOUNDSCAPE_CHANNELS.map(({ key, label }) => (
                    <div key={key} className="space-y-1">
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <label htmlFor={`qol-sound-${key}`} className="text-[#EDEDE8]">
                          {label}
                        </label>
                        <span className="text-[#8A8A82] tabular-nums">{prefs.soundscape[key]}%</span>
                      </div>
                      <input
                        id={`qol-sound-${key}`}
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={prefs.soundscape[key]}
                        onChange={(e) =>
                          updatePrefs((prev) => ({
                            ...prev,
                            soundscape: { ...prev.soundscape, [key]: Number(e.target.value) },
                          }))
                        }
                        className="w-full accent-[var(--color-music-accent,#76FF49)] cursor-pointer"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* #86: Font pairing selector */}
              <div className="space-y-3">
                <div className="flex items-baseline justify-between border-b border-[#1F1F1C] pb-1.5">
                  <span className="font-mono text-[11px] text-[#8A8A82]">
                    Font pairing
                  </span>
                  <span className="font-mono text-[10px] text-[#6A6A64]">
                    Typography personality
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {FONT_PAIRING_OPTIONS.map((opt) => {
                    const active = prefs.fontPairing === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => updatePrefs({ fontPairing: opt.value })}
                        className={`text-left p-2.5 border cursor-pointer motion-hover focus-ring ${
                          active
                            ? "border-music-accent bg-music-accent/10 text-[#EDEDE8]"
                            : "border-[#26261F] bg-[#141413] text-[#8A8A82] hover:border-[#3A3A32] hover:text-[#EDEDE8]"
                        }`}
                      >
                        <span className="block font-mono text-[11px] font-medium">
                          {opt.label}
                        </span>
                        <span className="block font-mono text-[10px] text-[#6A6A64] mt-0.5">
                          {opt.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* #85 OLED & #99 Public privacy mode toggles */}
              <div className="space-y-3">
                <div className="flex items-baseline justify-between border-b border-[#1F1F1C] pb-1.5">
                  <span className="font-mono text-[11px] text-[#8A8A82]">
                    Display &amp; privacy
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="block font-mono text-[11px] text-[#EDEDE8]">
                      Big headline
                    </span>
                    <span className="block font-mono text-[10px] text-[#6A6A64]">
                      Opens Overview with your period in one large line
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.showHeadline}
                    aria-label="Toggle big headline"
                    onClick={() => updatePrefs({ showHeadline: !prefs.showHeadline })}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center border cursor-pointer motion-hover focus-ring ${
                      prefs.showHeadline
                        ? "bg-music-accent/25 border-music-accent"
                        : "bg-[#141413] border-[#26261F]"
                    }`}
                    style={{ borderRadius: "9999px" }}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
                        prefs.showHeadline
                          ? "translate-x-[18px] bg-music-accent"
                          : "translate-x-[3px] bg-[#6A6A64]"
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="block font-mono text-[11px] text-[#EDEDE8]">
                      OLED true black
                    </span>
                    <span className="block font-mono text-[10px] text-[#6A6A64]">
                      Deepen dark surfaces to pure black for OLED displays
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.oledMode}
                    aria-label="Toggle OLED true black mode"
                    onClick={() => updatePrefs({ oledMode: !prefs.oledMode })}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center border cursor-pointer motion-hover focus-ring ${
                      prefs.oledMode
                        ? "bg-music-accent/25 border-music-accent"
                        : "bg-[#141413] border-[#26261F]"
                    }`}
                    style={{ borderRadius: "9999px" }}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
                        prefs.oledMode
                          ? "translate-x-[18px] bg-music-accent"
                          : "translate-x-[3px] bg-[#6A6A64]"
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="block font-mono text-[11px] text-[#EDEDE8]">
                      Public privacy mode
                    </span>
                    <span className="block font-mono text-[10px] text-[#6A6A64]">
                      Hides timestamps and locations and blurs private cues while sharing
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.publicPrivacyMode}
                    aria-label="Toggle public privacy mode"
                    onClick={() => updatePrefs({ publicPrivacyMode: !prefs.publicPrivacyMode })}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center border cursor-pointer motion-hover focus-ring ${
                      prefs.publicPrivacyMode
                        ? "bg-music-accent/25 border-music-accent"
                        : "bg-[#141413] border-[#26261F]"
                    }`}
                    style={{ borderRadius: "9999px" }}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
                        prefs.publicPrivacyMode
                          ? "translate-x-[18px] bg-music-accent"
                          : "translate-x-[3px] bg-[#6A6A64]"
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* #87: Export / Import theme & preferences JSON */}
              <div className="space-y-3">
                <div className="flex items-baseline justify-between border-b border-[#1F1F1C] pb-1.5">
                  <span className="font-mono text-[11px] text-[#8A8A82]">
                    Portable preferences
                  </span>
                  <span className="font-mono text-[10px] text-[#6A6A64]">
                    JSON backup &amp; restore
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportPrefs}
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] px-3 py-1.5 border border-[#26261F] bg-[#141413] text-[#EDEDE8] hover:border-music-accent hover:text-music-accent cursor-pointer motion-hover focus-ring"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export preferences JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => importInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] px-3 py-1.5 border border-[#26261F] bg-[#141413] text-[#EDEDE8] hover:border-music-accent hover:text-music-accent cursor-pointer motion-hover focus-ring"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import preferences JSON</span>
                  </button>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportPrefs}
                    className="hidden"
                  />
                </div>

                {prefsStatus && (
                  <p
                    className={`font-mono text-[10.5px] ${
                      prefsStatus.kind === "error" ? "text-[#FF7A7A]" : "text-music-accent"
                    }`}
                  >
                    {prefsStatus.text}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer Controls */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-t border-[#26261F] bg-[#121211] select-none overflow-x-auto scrollbar-hidden">
          {!isAuthenticated ? (
            <>
              <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={handleResetColor}
                  title={`Reset color to deployed default (${deployedConfig.accentColor})`}
                  className="inline-flex items-center gap-1.5 font-mono text-[12px] px-2.5 py-1.5 border border-[#26261F] text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#3A3A32] bg-transparent cursor-pointer motion-hover whitespace-nowrap flex-shrink-0 focus-ring"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Color</span>
                </button>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0 ml-auto">
                <button
                  type="button"
                  onClick={handleSave}
                  className="font-mono text-[12px] px-3.5 py-1.5 border border-music-accent bg-music-accent/10 text-music-accent hover:bg-music-accent/20 cursor-pointer shadow-[0_0_10px_rgba(var(--color-music-accent),0.15)] motion-hover font-medium inline-flex items-center gap-1.5 whitespace-nowrap flex-shrink-0 focus-ring"
                >
                  <span>Save Locally</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={handleReset}
                  title="Revert all settings to defaults from src/config.ts"
                  className="inline-flex items-center gap-1.5 font-mono text-[12px] px-2 sm:px-2.5 py-1.5 border border-[#26261F] text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#3A3A32] bg-transparent cursor-pointer motion-hover whitespace-nowrap flex-shrink-0 focus-ring"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span className="sm:hidden">Reset</span>
                  <span className="hidden sm:inline">Reset Defaults</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyCode}
                  title="Copy code snippet to paste into src/config.ts"
                  className="inline-flex items-center gap-1.5 font-mono text-[12px] px-2 sm:px-2.5 py-1.5 border border-[#26261F] text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#3A3A32] bg-transparent cursor-pointer motion-hover whitespace-nowrap flex-shrink-0 focus-ring"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-music-accent" />
                      <span className="text-music-accent">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span className="sm:hidden">Copy</span>
                      <span className="hidden sm:inline">Copy config.ts</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0 ml-auto">
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving || !canSave}
                  className={`font-mono text-[12px] px-3 sm:px-3.5 py-1.5 border motion-hover font-medium inline-flex items-center gap-1.5 whitespace-nowrap flex-shrink-0 focus-ring ${isSaving
                      ? "border-music-accent/50 bg-music-accent/10 text-music-accent cursor-wait"
                      : saveError
                        ? "border-red-500/50 bg-red-500/10 text-red-400 hover:bg-red-500/20 cursor-pointer"
                        : canSave
                          ? "border-music-accent bg-music-accent/10 text-music-accent hover:bg-music-accent/20 cursor-pointer shadow-[0_0_10px_rgba(var(--color-music-accent),0.15)]"
                          : "border-music-accent/60 bg-music-accent/10 text-music-accent cursor-default select-none"
                    }`}
                >
                  {isSaving ? (
                    <>
                      <span className="w-1.5 h-1.5 rounded-full bg-music-accent animate-pulse" />
                      <span>Deploying...</span>
                    </>
                  ) : saveError ? (
                    <span>Save failed · Retry</span>
                  ) : canSave ? (
                    <span>
                      {hasLocalEdits
                        ? isDbConfigured
                          ? "Save & Deploy"
                          : "Save to config.ts"
                        : isDbConfigured
                          ? "Deploy"
                          : "Save to config.ts"}
                    </span>
                  ) : (
                    <>
                      <Check className="w-4 h-4 text-music-accent" />
                      <span>
                        {isDbConfigured
                          ? "Deployed"
                          : "Saved to config.ts"}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
