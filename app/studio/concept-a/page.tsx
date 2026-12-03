import type { Metadata } from "next";
import ConceptACinematic from "../redesign/ConceptACinematic";

export const metadata: Metadata = {
  title: "Gyra Studio — Concept A: Cinematic Creative Studio",
  description:
    "Media-first cinematic creative studio concept for Gyra Imagine featuring a large interactive template carousel, live before/after inspection, and photo-to-video motion controls.",
};

export default function StudioConceptAPage() {
  return <ConceptACinematic />;
}
