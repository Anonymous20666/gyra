"use client";

import { useRouter } from "next/navigation";
import { DesignLabShell } from "../design-lab/components/DesignLabShell";

export default function CodingLivePage() {
  const router = useRouter();
  return <DesignLabShell onViewCurrentSite={() => router.push("/")} />;
}
