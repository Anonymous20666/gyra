"use client";

import { Cpu, Film, Globe, Wrench } from "lucide-react";
import type { ApiCategoryId } from "../../lib/gyraCatalog";
import { VinsinMark } from "../../../components/VinsinBrand";

export function GyraMark({
  size = 28,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <VinsinMark
      size={size}
      variant={size >= 24 ? "badge" : "mark"}
      className={className}
      decorative={false}
    />
  );
}

export function CategoryIcon({
  category,
  className = "w-4 h-4",
}: {
  category: ApiCategoryId;
  className?: string;
}) {
  switch (category) {
    case "ai":
      return <Cpu className={className} strokeWidth={1.75} />;
    case "media":
      return <Film className={className} strokeWidth={1.75} />;
    case "network":
      return <Globe className={className} strokeWidth={1.75} />;
    case "utilities":
      return <Wrench className={className} strokeWidth={1.75} />;
  }
}
