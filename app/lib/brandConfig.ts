export type GyraLogoVariant = "holiday" | "standard";

/**
 * Active site-wide Vinsin brand emblem.
 * Supports "standard" and "holiday" variants (preview via ?logo=standard / ?logo=holiday).
 */
export const ACTIVE_LOGO_VARIANT: GyraLogoVariant = "standard";

export const GYRA_LOGO_ASSETS: Record<GyraLogoVariant, string> = {
  holiday: "/vinsin-logo-holiday.jpg",
  standard: "/vinsin-logo-standard.jpg",
};

export interface ConstellationNode {
  id: string;
  x: number;
  y: number;
  r: number;
  delaySec: number;
}

export interface ConstellationLink {
  id: string;
  from: string;
  to: string;
  durationSec: number;
  delaySec: number;
}

export interface LogoConstellationMap {
  nodes: readonly ConstellationNode[];
  links: readonly ConstellationLink[];
}

/**
 * Precision 0..100 coordinates mapped directly onto the geometric constellation inside
 * the inner recess of the Vinsin "V" emblem.
 */
const VINSIN_CONSTELLATION: LogoConstellationMap = {
  nodes: [
    { id: "n0", x: 50.0, y: 20.5, r: 1.5, delaySec: 0.0 },
    { id: "n1", x: 41.8, y: 29.8, r: 1.4, delaySec: 0.5 },
    { id: "n2", x: 58.2, y: 33.4, r: 1.45, delaySec: 1.1 },
    { id: "n3", x: 50.0, y: 42.8, r: 1.5, delaySec: 1.7 },
    { id: "n4", x: 50.0, y: 31.6, r: 1.1, delaySec: 2.2 },
  ],
  links: [
    { id: "l0", from: "n0", to: "n1", durationSec: 3.8, delaySec: 0.0 },
    { id: "l1", from: "n0", to: "n2", durationSec: 4.1, delaySec: 0.6 },
    { id: "l2", from: "n1", to: "n2", durationSec: 3.6, delaySec: 1.1 },
    { id: "l3", from: "n1", to: "n3", durationSec: 4.0, delaySec: 1.5 },
    { id: "l4", from: "n2", to: "n3", durationSec: 3.9, delaySec: 2.0 },
    { id: "l5", from: "n0", to: "n4", durationSec: 4.3, delaySec: 0.9 },
    { id: "l6", from: "n4", to: "n3", durationSec: 4.2, delaySec: 1.8 },
  ],
};

const HOLIDAY_CONSTELLATION: LogoConstellationMap = VINSIN_CONSTELLATION;
const STANDARD_CONSTELLATION: LogoConstellationMap = VINSIN_CONSTELLATION;

export function resolveActiveLogoVariant(search?: string): GyraLogoVariant {
  const query =
    search !== undefined
      ? search
      : typeof window !== "undefined"
        ? window.location.search
        : "";
  if (query) {
    const params = new URLSearchParams(query);
    const override = params.get("logo");
    if (override === "standard" || override === "holiday") {
      return override;
    }
  }
  return ACTIVE_LOGO_VARIANT;
}

export function getGyraLogoSrc(variant: GyraLogoVariant): string {
  return GYRA_LOGO_ASSETS[variant];
}

export function getLogoConstellation(variant: GyraLogoVariant): LogoConstellationMap {
  return variant === "standard" ? STANDARD_CONSTELLATION : HOLIDAY_CONSTELLATION;
}
