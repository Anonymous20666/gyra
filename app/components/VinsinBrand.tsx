"use client";

import React, { useId } from "react";

export type VinsinBrandTone = "auto" | "dark" | "light";
export type VinsinMarkVariant = "mark" | "badge";

export interface VinsinMarkProps {
  /** Pixel dimension of the square emblem */
  size?: number;
  /**
   * "mark" renders the tight-cropped brushed-titanium V + neural constellation cleanly on dark surfaces
   * (or inside a sleek dark tile automatically in light mode so the titanium bevel stays radiant).
   * "badge" mounts the emblem inside a machined obsidian rounded tile with a subtle hairline border.
   */
  variant?: VinsinMarkVariant;
  /** Explicit surface tone override; "auto" adapts via Tailwind dark: classes */
  tone?: VinsinBrandTone;
  className?: string;
  decorative?: boolean;
}

/**
 * Official Vinsin brushed-titanium V + 4-node neural constellation emblem.
 * Uses the tightly cropped, high-clarity transparent emblem (/vinsin-mark.png)
 * so the titanium bevels and ice-blue constellation stay sharp even at 20px.
 */
export function VinsinMark({
  size = 22,
  variant = "mark",
  tone = "auto",
  className = "",
  decorative = true,
}: VinsinMarkProps) {
  const radius = Math.max(5, Math.round(size * 0.24));

  if (variant === "badge") {
    const pad = Math.max(3, Math.round(size * 0.12));
    return (
      <span
        className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden select-none bg-[#07080B] ring-1 ring-inset ring-white/[0.12] ${className}`}
        style={{ width: size, height: size, borderRadius: radius, padding: pad }}
        aria-hidden={decorative ? true : undefined}
      >
        <img
          src="/vinsin-mark.png"
          alt={decorative ? "" : "Vinsin"}
          width={size - pad * 2}
          height={size - pad * 2}
          decoding="async"
          draggable={false}
          className="h-full w-full object-contain pointer-events-none select-none"
        />
      </span>
    );
  }

  // On light surfaces, mount inside a compact obsidian tile so the brushed-titanium + ice-blue mark pops cleanly.
  const tileClasses =
    tone === "dark"
      ? "bg-transparent"
      : tone === "light"
        ? "bg-[#08090D] p-[2.5px] ring-1 ring-inset ring-black/15"
        : "bg-[#08090D] p-[2.5px] ring-1 ring-inset ring-black/15 dark:bg-transparent dark:p-0 dark:ring-0";

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden select-none ${tileClasses} ${className}`}
      style={{
        width: size,
        height: size,
        borderRadius: tone === "dark" ? undefined : Math.max(5, Math.round(size * 0.24)),
      }}
      aria-hidden={decorative ? true : undefined}
    >
      <img
        src="/vinsin-mark.png"
        alt={decorative ? "" : "Vinsin"}
        width={size}
        height={size}
        decoding="async"
        draggable={false}
        className="h-full w-full object-contain pointer-events-none select-none"
      />
    </span>
  );
}

export interface VinsinWordmarkProps {
  /** Pixel height of the bespoke SVG logotype */
  height?: number;
  tone?: VinsinBrandTone;
  className?: string;
}

/**
 * Bespoke architectural SVG logotype for VINSIN.
 * Engineered custom geometric letterforms (chiseled V apex matching the titanium emblem,
 * mitered wide N joins, machined horizontal aerospace S, optical kerning) with a subtle
 * brushed-platinum finish on dark surfaces and deep obsidian-slate finish on light surfaces.
 */
export function VinsinWordmark({
  height = 13,
  tone = "auto",
  className = "",
}: VinsinWordmarkProps) {
  const uid = useId().replace(/:/g, "");
  const gradDark = `vinsin-wm-dark-${uid}`;
  const gradLight = `vinsin-wm-light-${uid}`;

  const renderPaths = (fillUrl: string) => (
    <>
      {/* V — chiseled flat apex matching the sculpted titanium V emblem */}
      <path
        d="M0.4 1.6H3.45L9.0 15.8L14.55 1.6H17.6L10.35 18.6H7.65L0.4 1.6Z"
        fill={fillUrl}
      />
      {/* I */}
      <path d="M22.6 1.6H25.35V18.6H22.6V1.6Z" fill={fillUrl} />
      {/* N */}
      <path
        d="M32.6 18.6V1.6H35.5L46.3 14.35V1.6H49.0V18.6H46.1L35.3 5.85V18.6H32.6Z"
        fill={fillUrl}
      />
      {/* S — wide machined aerospace geometry */}
      <path
        d="M70.9 5.45C70.5 3.75 68.5 2.9 64.2 2.9C59.9 2.9 57.6 3.95 57.6 6.2C57.6 8.2 59.4 9.05 64.2 9.45C69.3 9.85 71.9 10.95 71.9 13.75C71.9 16.65 69.2 17.55 64.3 17.55C59.6 17.55 57.2 16.55 56.6 14.55"
        stroke={fillUrl}
        strokeWidth="2.65"
        strokeLinecap="butt"
      />
      {/* I */}
      <path d="M79.2 1.6H81.95V18.6H79.2V1.6Z" fill={fillUrl} />
      {/* N */}
      <path
        d="M89.2 18.6V1.6H92.1L102.9 14.35V1.6H105.6V18.6H102.7L91.9 5.85V18.6H89.2Z"
        fill={fillUrl}
      />
    </>
  );

  const width = Math.round((height * 106.4) / 20);

  if (tone === "dark" || tone === "light") {
    const gradId = tone === "dark" ? gradDark : gradLight;
    return (
      <svg
        width={width}
        height={height}
        viewBox="0 0 106.4 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Vinsin"
        className={`block shrink-0 select-none ${className}`}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="20" gradientUnits="userSpaceOnUse">
            {tone === "dark" ? (
              <>
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="52%" stopColor="#DDE3EE" />
                <stop offset="100%" stopColor="#AEB8C9" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#0A0C10" />
                <stop offset="55%" stopColor="#1A202C" />
                <stop offset="100%" stopColor="#3B4454" />
              </>
            )}
          </linearGradient>
        </defs>
        {renderPaths(`url(#${gradId})`)}
      </svg>
    );
  }

  return (
    <span className={`inline-flex shrink-0 items-center select-none ${className}`}>
      <svg
        width={width}
        height={height}
        viewBox="0 0 106.4 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Vinsin"
        className="block dark:hidden shrink-0"
      >
        <defs>
          <linearGradient id={gradLight} x1="0" y1="0" x2="0" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0A0C10" />
            <stop offset="55%" stopColor="#1A202C" />
            <stop offset="100%" stopColor="#3B4454" />
          </linearGradient>
        </defs>
        {renderPaths(`url(#${gradLight})`)}
      </svg>
      <svg
        width={width}
        height={height}
        viewBox="0 0 106.4 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Vinsin"
        className="hidden dark:block shrink-0"
      >
        <defs>
          <linearGradient id={gradDark} x1="0" y1="0" x2="0" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="52%" stopColor="#DDE3EE" />
            <stop offset="100%" stopColor="#AEB8C9" />
          </linearGradient>
        </defs>
        {renderPaths(`url(#${gradDark})`)}
      </svg>
    </span>
  );
}

export interface VinsinLockupProps {
  /** Emblem pixel size */
  markSize?: number;
  /** Size preset for lockup balance */
  size?: "sm" | "md" | "lg";
  /** Explicit dark/light tone */
  tone?: VinsinBrandTone;
  /** Optional subtle surface tag beside wordmark */
  subtitle?: string;
  className?: string;
}

/**
 * Official Vinsin horizontal lockup: sculpted brushed-titanium V emblem paired with
 * the bespoke geometric VINSIN vector logotype.
 */
export function VinsinLockup({
  markSize,
  size = "sm",
  tone = "auto",
  subtitle,
  className = "",
}: VinsinLockupProps) {
  const resolvedMarkSize =
    markSize ?? (size === "lg" ? 32 : size === "md" ? 26 : 22);
  const wordmarkHeight =
    size === "lg" ? 18 : size === "md" ? 14 : 11.5;

  const subTone =
    tone === "dark"
      ? "text-[#7A8291]"
      : tone === "light"
        ? "text-[#6B7280]"
        : "text-[#6B7280] dark:text-[#7A8291]";

  const gapClass =
    size === "lg" ? "gap-3" : size === "md" ? "gap-2.5" : "gap-2";

  return (
    <span className={`inline-flex shrink-0 items-center select-none ${gapClass} ${className}`}>
      <VinsinMark size={resolvedMarkSize} variant="mark" tone={tone} decorative />
      <VinsinWordmark height={wordmarkHeight} tone={tone} />
      {subtitle && (
        <span
          className={`font-mono text-[10px] font-medium tracking-[0.08em] uppercase leading-none ${subTone}`}
        >
          {subtitle}
        </span>
      )}
    </span>
  );
}

export default VinsinMark;
