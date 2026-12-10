"use client";

import { useRouter } from "next/navigation";
import { DesignLabShell } from "./components/DesignLabShell";

export default function DesignLabPage() {
  const router = useRouter();
  return <DesignLabShell onViewCurrentSite={() => router.push("/")} />;
}
