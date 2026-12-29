"use client";

import React from "react";
import { Check, CloudRain, Snowflake, Sparkles, Leaf, Flower2, TrainFront, Trees, Waves } from "lucide-react";
import { ThemeSwatch } from "@/components/ThemeSwatch";
import {
  DUO_THEMES,
  LOFI_THEMES,
  STUDIO_THEMES,
  type ThemeDefinition,
  type ThemeEffect,
  type ThemeId,
} from "@/lib/themes";

interface ThemePickerProps {
  theme: ThemeId;
  onSelectTheme: (theme: ThemeDefinition, applyDefaultAccent: boolean) => void;
}

const EFFECT_ICON: Record<ThemeEffect, React.FC<{ className?: string }>> = {
  rain: CloudRain,
  snow: Snowflake,
  space: Sparkles,
  nature: Leaf,
  sakura: Flower2,
  train: TrainFront,
  autumn: Trees,
  ocean: Waves,
};

function MiniAtmosphereArt({ effect, accent }: { effect: ThemeEffect; accent: string }) {
  if (effect === "rain") {
    return (
      <svg viewBox="0 0 120 56" className="w-full h-full" aria-hidden="true">
        <circle cx="96" cy="14" r="18" fill={accent} opacity="0.34" />
        <circle cx="28" cy="36" r="14" fill="#7EB6E8" opacity="0.28" />
        <g stroke="#CDE2FA" strokeLinecap="round" opacity="0.72">
          <line x1="18" y1="2" x2="12" y2="16" strokeWidth="1.2" />
          <line x1="38" y1="8" x2="31" y2="24" strokeWidth="1.1" />
          <line x1="60" y1="1" x2="54" y2="14" strokeWidth="1.2" />
          <line x1="82" y1="10" x2="76" y2="24" strokeWidth="1.2" />
          <line x1="104" y1="4" x2="98" y2="18" strokeWidth="1.1" />
          <line x1="26" y1="28" x2="20" y2="42" strokeWidth="1.2" />
          <line x1="50" y1="24" x2="43" y2="40" strokeWidth="1.2" />
          <line x1="72" y1="30" x2="66" y2="44" strokeWidth="1.1" />
          <line x1="94" y1="28" x2="88" y2="42" strokeWidth="1.2" />
        </g>
      </svg>
    );
  }
  if (effect === "snow") {
    return (
      <svg viewBox="0 0 120 56" className="w-full h-full" aria-hidden="true">
        <path d="M0 49 Q30 42 60 47 T120 44 L120 56 L0 56 Z" fill="#FFFFFF" opacity="0.94" />
        <g fill="#FFFFFF" opacity="0.95">
          <circle cx="14" cy="12" r="2.4" />
          <circle cx="34" cy="22" r="1.8" />
          <circle cx="52" cy="10" r="2.8" />
          <circle cx="74" cy="18" r="2" />
          <circle cx="94" cy="9" r="2.4" />
          <circle cx="108" cy="24" r="1.8" />
          <circle cx="24" cy="34" r="2" />
          <circle cx="64" cy="31" r="2.6" />
          <circle cx="88" cy="35" r="1.7" />
          <circle cx="44" cy="38" r="1.6" />
        </g>
      </svg>
    );
  }
  if (effect === "space") {
    return (
      <svg viewBox="0 0 120 56" className="w-full h-full" aria-hidden="true">
        <circle cx="28" cy="22" r="24" fill="#9B76FF" opacity="0.30" />
        <circle cx="92" cy="36" r="22" fill="#F48EC8" opacity="0.24" />
        <line x1="16" y1="9" x2="50" y2="27" stroke="#F4EAFF" strokeWidth="1.6" strokeLinecap="round" opacity="0.92" />
        <circle cx="50" cy="27" r="1.8" fill="#FFFFFF" />
        <g fill="#FFFFFF" opacity="0.9">
          <circle cx="16" cy="36" r="1.2" />
          <circle cx="36" cy="40" r="1.4" />
          <circle cx="68" cy="14" r="1.5" />
          <circle cx="82" cy="26" r="1.0" />
          <circle cx="98" cy="12" r="1.3" />
          <circle cx="108" cy="34" r="1.4" />
          <circle cx="60" cy="42" r="1.1" />
        </g>
        <line x1="68" y1="14" x2="82" y2="26" stroke="#D2C2FF" strokeWidth="0.7" opacity="0.55" />
        <line x1="82" y1="26" x2="98" y2="12" stroke="#D2C2FF" strokeWidth="0.7" opacity="0.55" />
      </svg>
    );
  }
  if (effect === "sakura") {
    return (
      <svg viewBox="0 0 120 56" className="w-full h-full" aria-hidden="true">
        <circle cx="92" cy="16" r="24" fill="#FF9EB8" opacity="0.24" />
        <circle cx="24" cy="38" r="18" fill="#C074C8" opacity="0.20" />
        <path d="M0 10 Q28 14 54 4" fill="none" stroke="#361E31" strokeWidth="2.4" strokeLinecap="round" />
        <g fill="#FFC2D4" opacity="0.92">
          <ellipse cx="18" cy="16" rx="4.2" ry="2.2" transform="rotate(-24 18 16)" />
          <ellipse cx="44" cy="20" rx="3.4" ry="1.9" transform="rotate(32 44 20)" />
          <ellipse cx="70" cy="12" rx="3.8" ry="2" transform="rotate(-18 70 12)" />
          <ellipse cx="88" cy="28" rx="4" ry="2.1" transform="rotate(42 88 28)" />
          <ellipse cx="106" cy="16" rx="3.2" ry="1.8" transform="rotate(-35 106 16)" />
          <ellipse cx="32" cy="38" rx="3.8" ry="2" transform="rotate(18 32 38)" />
          <ellipse cx="64" cy="38" rx="3.4" ry="1.8" transform="rotate(-28 64 38)" />
        </g>
        <g fill="#FFE4EE" opacity="0.9">
          <circle cx="14" cy="11" r="3" />
          <circle cx="28" cy="12" r="2.6" />
          <circle cx="42" cy="7" r="2.4" />
        </g>
      </svg>
    );
  }
  if (effect === "train") {
    return (
      <svg viewBox="0 0 120 56" className="w-full h-full" aria-hidden="true">
        <defs>
          <linearGradient id="trainSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#121D36" />
            <stop offset="68%" stopColor="#2E3654" />
            <stop offset="100%" stopColor="#C97F52" stopOpacity="0.55" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="120" height="56" fill="url(#trainSky)" />
        <circle cx="96" cy="13" r="4.5" fill="#FDE7C2" opacity="0.9" />
        <path d="M0 36 L22 24 L42 32 L68 20 L92 31 L120 22 L120 56 L0 56 Z" fill="#171E30" opacity="0.88" />
        <path d="M0 42 L34 34 L62 40 L94 33 L120 39 L120 56 L0 56 Z" fill="#0F1422" />
        <path d="M0 12 Q60 22 120 12" fill="none" stroke="#9EB0CA" strokeWidth="0.8" opacity="0.55" />
        <line x1="36" y1="10" x2="36" y2="56" stroke="#0C101B" strokeWidth="1.6" />
        <line x1="88" y1="10" x2="88" y2="56" stroke="#0C101B" strokeWidth="1.6" />
        <g fill="#F5B971" opacity="0.9">
          <rect x="14" y="38" width="2.2" height="2" />
          <rect x="20" y="39" width="2" height="1.6" />
          <rect x="52" y="36" width="2.4" height="2" />
          <rect x="74" y="37" width="2" height="1.6" />
          <rect x="104" y="36" width="2.4" height="2" />
        </g>
        <rect x="2" y="2" width="116" height="52" rx="6" fill="none" stroke="#090D16" strokeWidth="4" opacity="0.65" />
      </svg>
    );
  }
  if (effect === "autumn") {
    return (
      <svg viewBox="0 0 120 56" className="w-full h-full" aria-hidden="true">
        <circle cx="24" cy="14" r="28" fill="#F28B50" opacity="0.26" />
        <circle cx="96" cy="40" r="22" fill="#C9452C" opacity="0.20" />
        <path d="M-4 32 Q28 20 60 30 T124 22" fill="none" stroke="#F8BA6A" strokeWidth="1.1" opacity="0.34" />
        <g>
          <path d="M18 14 Q25 10 28 18 Q21 21 18 14 Z" fill="#F28B50" opacity="0.9" />
          <path d="M52 10 Q60 6 62 15 Q55 18 52 10 Z" fill="#E05236" opacity="0.88" />
          <path d="M84 18 Q92 14 94 23 Q86 25 84 18 Z" fill="#F4C257" opacity="0.9" />
          <path d="M36 32 Q44 27 46 36 Q39 39 36 32 Z" fill="#D9532F" opacity="0.86" />
          <path d="M72 34 Q80 30 82 39 Q74 41 72 34 Z" fill="#F09B4B" opacity="0.88" />
          <path d="M104 28 Q112 24 114 33 Q106 35 104 28 Z" fill="#C83E2B" opacity="0.85" />
        </g>
      </svg>
    );
  }
  if (effect === "ocean") {
    return (
      <svg viewBox="0 0 120 56" className="w-full h-full" aria-hidden="true">
        <circle cx="62" cy="14" r="10" fill="#DDF9F4" opacity="0.22" />
        <circle cx="62" cy="14" r="5" fill="#F2FFFD" opacity="0.92" />
        <g fill="#E6FFFC" opacity="0.8">
          <circle cx="16" cy="10" r="1" />
          <circle cx="34" cy="16" r="0.9" />
          <circle cx="92" cy="9" r="1.1" />
          <circle cx="108" cy="18" r="0.9" />
        </g>
        <path d="M0 32 Q18 27 36 32 T72 32 T108 32 T144 32 L120 56 L0 56 Z" fill="#0F485E" opacity="0.85" />
        <path d="M0 40 Q20 34 40 40 T80 40 T120 40 L120 56 L0 56 Z" fill="#136073" opacity="0.9" />
        <path d="M0 47 Q22 42 44 47 T88 47 T120 47 L120 56 L0 56 Z" fill="#0B3B4B" />
        <g stroke={accent} strokeLinecap="round" opacity="0.7">
          <line x1="56" y1="31" x2="68" y2="31" strokeWidth="1.2" />
          <line x1="52" y1="36" x2="72" y2="36" strokeWidth="1.4" />
          <line x1="55" y1="42" x2="69" y2="42" strokeWidth="1.3" />
          <line x1="58" y1="48" x2="66" y2="48" strokeWidth="1.2" />
        </g>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 120 56" className="w-full h-full" aria-hidden="true">
      <circle cx="16" cy="8" r="30" fill="#E6C15A" opacity="0.26" />
      <g fill={accent}>
        <circle cx="28" cy="24" r="6" opacity="0.34" />
        <circle cx="28" cy="24" r="1.8" opacity="0.98" />
        <circle cx="78" cy="16" r="7" opacity="0.32" />
        <circle cx="78" cy="16" r="2" opacity="0.98" />
        <circle cx="98" cy="34" r="6" opacity="0.28" />
        <circle cx="98" cy="34" r="1.7" opacity="0.96" />
        <circle cx="52" cy="38" r="5" opacity="0.28" />
        <circle cx="52" cy="38" r="1.6" opacity="0.96" />
      </g>
      <path d="M56 12 Q64 8 68 16 Q60 18 56 12 Z" fill="#9ECA86" opacity="0.82" />
      <path d="M16 38 Q23 33 26 41 Q19 43 16 38 Z" fill="#C9BC6D" opacity="0.78" />
    </svg>
  );
}

/** The three two-tone scenes in miniature: grid and glow, sky and clouds, beams. */
function MiniSceneArt({ id }: { id: ThemeId }) {
  if (id === "cherry") {
    return (
      <svg viewBox="0 0 120 56" preserveAspectRatio="xMidYMid slice" className="w-full h-full" aria-hidden="true">
        <defs>
          <radialGradient id="miniCherry" cx="0.56" cy="0.86" r="0.5">
            <stop offset="0" stopColor="#FF0A7F" />
            <stop offset="0.5" stopColor="#C4005F" stopOpacity="0.7" />
            <stop offset="1" stopColor="#47031C" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="120" height="56" fill="#3C0313" />
        <rect width="120" height="56" fill="url(#miniCherry)" />
        <g stroke="#FFEFEF" strokeOpacity="0.42" strokeWidth="0.5">
          <path d="M6 0V56M44 0V56M88 0V56M106 0V56M0 12H120M0 30H120M0 48H120" />
        </g>
        <g fill="#FFFFFF">
          {[6, 44, 88, 106].flatMap((x) => [12, 30, 48].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="0.9" />))}
        </g>
        <rect x="12" y="35" width="20" height="8" rx="1.6" fill="#FECD00" />
        <rect x="56" y="17" width="21" height="21" rx="1" fill="#16040B" transform="rotate(-7 66 27)" />
      </svg>
    );
  }
  if (id === "sky") {
    return (
      <svg viewBox="0 0 120 56" preserveAspectRatio="xMidYMid slice" className="w-full h-full" aria-hidden="true">
        <defs>
          <linearGradient id="miniSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0A66A9" />
            <stop offset="0.6" stopColor="#0E7BC1" />
            <stop offset="1" stopColor="#6FB9E5" />
          </linearGradient>
        </defs>
        <rect width="120" height="56" fill="url(#miniSky)" />
        <g fill="#FFFFFF">
          <path d="M8 15h5v13H8zM16 15h9v13h-9zM28 15h4v13h-4zM35 15h9v13h-9zM47 15h8v13h-8zM58 15h4v13h-4zM65 15h9v13h-9z" />
          <path d="M0 56V48q6-5 13-2q4-8 13-5q8-7 17 0q9-4 15 3q8-6 16-1q5-9 16-5q8-6 16 1q8-3 14 4V56Z" />
        </g>
        <rect x="8" y="32" width="11" height="1.4" fill="#F23B42" />
        <rect x="80" y="17" width="19" height="19" rx="1" fill="#0B1620" transform="rotate(8 89 26)" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 120 56" preserveAspectRatio="xMidYMid slice" className="w-full h-full" aria-hidden="true">
      <defs>
        <linearGradient id="miniBeam" x1="0" y1="0" x2="1" y2="0.7">
          <stop offset="0" stopColor="#8F70FF" stopOpacity="0" />
          <stop offset="0.45" stopColor="#F64763" />
          <stop offset="1" stopColor="#A58BFF" stopOpacity="0.2" />
        </linearGradient>
        <radialGradient id="miniGlow">
          <stop offset="0" stopColor="#F64763" stopOpacity="0.9" />
          <stop offset="1" stopColor="#F64763" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="120" height="56" fill="#2A1057" />
      <path d="M0 12Q34 12 62 27T108 48V0H0Z" fill="#896EDE" opacity="0.34" />
      <path d="M52 0Q76 22 104 40" fill="none" stroke="#B49DFF" strokeWidth="1.3" />
      <path d="M0 12Q34 12 62 27T108 48" fill="none" stroke="url(#miniBeam)" strokeWidth="2.6" />
      <circle cx="54" cy="42" r="15" fill="url(#miniGlow)" />
      <rect x="84" y="8" width="29" height="25" rx="3.4" fill="#7E62CC" fillOpacity="0.72" />
      <path d="M88 28v3M92 29v2M96 28v3M100 29v2M104 28v3M108 29v2" stroke="#F7F2FF" strokeWidth="0.7" />
      <rect x="95" y="17" width="8" height="4" rx="2" fill="#F64763" />
    </svg>
  );
}

const ThemeCard: React.FC<{
  item: ThemeDefinition;
  isSelected: boolean;
  onSelect: (theme: ThemeDefinition) => void;
}> = ({ item, isSelected, onSelect }) => {
  const { preview } = item;
  const Icon = item.effect ? EFFECT_ICON[item.effect] : null;
  const isDuo = item.group === "duo";

  return (
    <button
      key={item.id}
      type="button"
      role="radio"
      aria-checked={isSelected}
      onClick={() => onSelect(item)}
      className={`group text-left p-2 border motion-hover cursor-pointer focus-ring bg-[#141413] ${
        isSelected ? "border-music-accent" : "border-[#26261F] hover:border-[#3A3A32]"
      }`}
      style={{ borderRadius: "var(--theme-radius)" }}
    >
      {/* Mini theme preview canvas */}
      <div
        className={`relative w-full ${item.effect ? "h-[50px]" : "h-[56px]"} p-1.5 mb-1.5 border flex flex-col justify-between overflow-hidden`}
        style={{
          backgroundColor: preview.bg,
          borderColor: preview.border,
          borderRadius: preview.radius,
        }}
      >
        {(item.effect || isDuo) && (
          <div className="absolute inset-0 pointer-events-none">
            {item.effect ? <MiniAtmosphereArt effect={item.effect} accent={preview.accent} /> : <MiniSceneArt id={item.id} />}
          </div>
        )}

        <div className="relative z-10 flex items-center justify-between gap-1">
          <div className={isDuo ? "invisible" : "flex items-center gap-1"}>
            <span
              className="w-1.5 h-1.5 rounded-full inline-block"
              style={{ backgroundColor: preview.accent }}
            />
            <span
              className="h-1.5 w-8 rounded-full inline-block"
              style={{ backgroundColor: preview.text, opacity: 0.85 }}
            />
          </div>
          {isSelected ? (
            <span
              className={`inline-flex shrink-0 ${isDuo ? "rounded-full bg-black/60 p-0.5" : ""}`}
              style={{ color: isDuo ? "#FFFFFF" : preview.accent }}
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          ) : (
            Icon && (
              <span
                className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded-full text-[10px] font-medium"
                style={{
                  backgroundColor: preview.isLight
                    ? "rgba(255,255,255,0.68)"
                    : "rgba(0,0,0,0.42)",
                  color: preview.text,
                }}
              >
                <Icon className="w-2.5 h-2.5" aria-hidden="true" />
              </span>
            )
          )}
        </div>

        {!isDuo && <div
          className="relative z-10 w-full h-[18px] border px-1.5 flex items-end gap-1 pb-0.5"
          style={{
            backgroundColor: item.effect
              ? preview.isLight
                ? "rgba(255,255,255,0.42)"
                : "rgba(12,16,24,0.34)"
              : preview.surface,
            borderColor: item.effect
              ? preview.isLight
                ? "rgba(255,255,255,0.72)"
                : "rgba(255,255,255,0.22)"
              : preview.border,
            borderRadius: item.effect ? "6px" : preview.radius,
            WebkitBackdropFilter: item.effect ? "blur(3px)" : undefined,
            backdropFilter: item.effect ? "blur(3px)" : undefined,
          }}
        >
          {[38, 68, 52, 92, 60, 44, 78].map((pct, i) => (
            <span
              key={i}
              className="flex-1 rounded-[1px]"
              style={{
                height: `${pct}%`,
                backgroundColor: i === 3 ? preview.accent : preview.muted,
                opacity: i === 3 ? 1 : 0.55,
              }}
            />
          ))}
        </div>}
      </div>

      <div className="flex items-center justify-between gap-1">
        <span
          className={`font-mono text-[11px] truncate ${
            isSelected ? "text-music-accent" : "text-[#EDEDE8]"
          }`}
        >
          {item.name}
        </span>
        <ThemeSwatch theme={item} />
      </div>
      <p className="font-mono text-[10px] text-[#6A6A64] leading-tight mt-0.5 line-clamp-1">
        {item.description}
      </p>
    </button>
  );
};

export const ThemePicker: React.FC<ThemePickerProps> = ({ theme, onSelectTheme }) => {
  const handleSelect = (item: ThemeDefinition) => onSelectTheme(item, true);

  return (
    <div className="space-y-4" role="radiogroup" aria-label="Interface theme">
      {/* Two mood colours, one accent */}
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-mono text-[11px] font-medium text-[#EDEDE8]">Two-tone</span>
          <span className="font-mono text-[10px] text-[#6A6A64]">Two colors set the mood, one accent leads</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-sm:[&>:last-child]:col-span-2">
          {DUO_THEMES.map((item) => (
            <ThemeCard
              key={item.id}
              item={item}
              isSelected={theme === item.id}
              onSelect={handleSelect}
            />
          ))}
        </div>
      </div>

      {/* Transformative animated lo-fi themes */}
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-mono text-[11px] font-medium text-[#EDEDE8]">
            Lo-fi atmospheres
          </span>
          <span className="font-mono text-[10px] text-[#6A6A64]">
            Live canvas · sheer glass · soft type
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {LOFI_THEMES.map((item) => (
            <ThemeCard
              key={item.id}
              item={item}
              isSelected={theme === item.id}
              onSelect={handleSelect}
            />
          ))}
        </div>
      </div>

      {/* Original studio / crypto console themes */}
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-mono text-[11px] font-medium text-[#EDEDE8]">
            Studio &amp; console
          </span>
          <span className="font-mono text-[10px] text-[#6A6A64]">
            Minimal &amp; cipher-ready
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {STUDIO_THEMES.map((item) => (
            <ThemeCard
              key={item.id}
              item={item}
              isSelected={theme === item.id}
              onSelect={handleSelect}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
