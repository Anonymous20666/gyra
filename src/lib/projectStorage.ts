"use client";

import JSZip from "jszip";
import type { VirtualFile } from "./demoTypes";
import { supabase } from "@/app/supabase";

/**
 * Trusted one-click ZIP export using JSZip.
 * Bundles every file in the active project into `<projectSlug>.zip`.
 */
export async function downloadProjectAsZip(
  projectSlug: string,
  files: Record<string, VirtualFile>,
): Promise<number> {
  const zip = new JSZip();
  const entries = Object.values(files);
  for (const file of entries) {
    zip.file(file.path.replace(/^\/+/, ""), file.content);
  }
  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${projectSlug || "gyra-app"}.zip`;
  a.click();
  URL.revokeObjectURL(url);
  return entries.length;
}

/**
 * Trusted persistent cloud sync backed by Vinsin's existing Supabase `projects`
 * & `project-files` storage bucket when a user is signed in.
 */
export async function syncProjectToSupabaseCloud(
  projectSlug: string,
  files: Record<string, VirtualFile>,
): Promise<{ synced: boolean; reason: string; publicUrl?: string }> {
  try {
    const { data: authData } = await supabase.auth.getUser();
    const user = authData?.user;
    if (!user) {
      return {
        synced: false,
        reason: "Saved to local VPS workspace (sign in to sync to your Vinsin cloud account).",
      };
    }

    const bundle = JSON.stringify(
      {
        slug: projectSlug,
        savedAt: new Date().toISOString(),
        files: Object.values(files).map((f) => ({
          path: f.path,
          language: f.language,
          content: f.content,
        })),
      },
      null,
      2,
    );

    const storagePath = `coding-workspaces/${user.id}/${projectSlug}/snapshot.json`;
    const blob = new Blob([bundle], { type: "application/json" });
    const { error } = await supabase.storage
      .from("project-files")
      .upload(storagePath, blob, { upsert: true });

    if (error) {
      return {
        synced: false,
        reason: `Local VPS saved (cloud bucket note: ${error.message})`,
      };
    }

    const { data: urlData } = supabase.storage
      .from("project-files")
      .getPublicUrl(storagePath);

    return {
      synced: true,
      reason: "Synced to Vinsin Cloud Storage",
      publicUrl: urlData?.publicUrl,
    };
  } catch (err) {
    return {
      synced: false,
      reason: err instanceof Error ? err.message : "Cloud sync skipped",
    };
  }
}
