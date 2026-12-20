"use client";

import { VinsinMark } from "../VinsinBrand";
import type { GyraLogoVariant } from "../../lib/brandConfig";

export interface GyraLogoMarkProps {
  /** Pixel dimension of the square emblem container */
  size?: number;
  /** Preserved for compatibility with existing marketing callers */
  variant?: GyraLogoVariant;
  /** Preserved for compatibility */
  animated?: boolean;
  /** Accessible alt text; defaults to empty string when paired with adjacent "Vinsin" wordmark */
  alt?: string;
  className?: string;
}

/**
 * Landing & marketing Vinsin brand emblem.
 * Renders the canonical Vinsin geometric vector monogram cleanly in both light and dark modes.
 */
export function GyraLogoMark({
  size = 36,
  alt = "",
  className = "",
}: GyraLogoMarkProps) {
  const decorative = !alt;
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center select-none ${className}`}
      style={{ width: size, height: size }}
    >
      <VinsinMark
        size={size}
        variant={size >= 40 ? "badge" : "mark"}
        tone="auto"
        decorative={decorative}
      />
    </span>
  );
}
