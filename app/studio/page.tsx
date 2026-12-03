import type { Metadata } from "next";
import ConceptACinematic from "./redesign/ConceptACinematic";

export const metadata: Metadata = {
  title: "Gyra Studio — Imagine",
  description:
    "Create 720p cinematic video from text prompts, animate your photos, and direct motion with curated Studio templates on Gyra.",
};

export default function StudioPage() {
  return <ConceptACinematic />;
}