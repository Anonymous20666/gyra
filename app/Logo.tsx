"use client";

import { VinsinMark, VinsinWordmark } from "./components/VinsinBrand";

type LogoProps = {
  size?: number;
  showWordmark?: boolean;
  animated?: boolean;
};

export default function Logo({
  size = 96,
  showWordmark = false,
}: LogoProps) {
  return (
    <div className="flex flex-col items-center select-none">
      <VinsinMark size={size} variant="badge" decorative={false} />
      {showWordmark && (
        <div className="mt-5">
          <VinsinWordmark height={Math.max(16, Math.round(size * 0.22))} tone="auto" />
        </div>
      )}
    </div>
  );
}
