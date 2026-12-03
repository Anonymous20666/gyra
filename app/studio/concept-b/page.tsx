import type { Metadata } from "next";
import ConceptBWorkspace from "../redesign/ConceptBWorkspace";

export const metadata: Metadata = {
  title: "Gyra Studio — Concept B: Professional Creator Workspace",
  description:
    "Workflow-first creative workstation concept for Gyra Imagine with a docked creation inspector, transparent model and credit telemetry, and a horizontal high-res template browser.",
};

export default function StudioConceptBPage() {
  return <ConceptBWorkspace />;
}
