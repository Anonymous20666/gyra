"use client";

import { VinsinMark } from "./VinsinBrand";

type Props = {
  size?: number;
  glow?: boolean;
  animated?: boolean;
  className?: string;
};

/**
 * Unified Vinsin brand emblem wrapper (preserves legacy GyraMark import path & props).
 * Uses the precision 60° geometric vector mark:
 *  - Pure borderless vector mark for compact UI chrome (< 40px)
 *  - Machined obsidian badge tile for hero / auth surfaces (>= 40px)
 */
export default function GyraMark({
  size = 48,
  className = "",
}: Props) {
  const variant = size >= 40 ? "badge" : "mark";

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center select-none ${className}`}
      style={{ width: size, height: size }}
    >
      <VinsinMark size={size} variant={variant} decorative={false} />
    </span>
  );
}
