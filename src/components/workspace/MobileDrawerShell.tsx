"use client";

import { Drawer } from "vaul";
import { X } from "lucide-react";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { WorkspaceTabs } from "./WorkspaceTabs";
import { ReplayScrubber } from "./ReplayScrubber";

/**
 * Clean Mobile Workspace Slide-Up Sheet (matching Antigravity Screenshot 6).
 * Opened cleanly via the attached Mini Preview tile, any clicked file link,
 * or the top-right workspace toggle — zero overlapping floating buttons.
 */
export function MobileDrawerShell() {
  const open = useCodingStore((s) => s.mobileDrawerOpen);
  const setOpen = useCodingStore((s) => s.setMobileDrawerOpen);
  const activeFilePath = useCodingStore((s) => s.live.activeFilePath);
  const showScrubber = useCodingStore((s) => s.showScrubber);

  return (
    <Drawer.Root
      open={open}
      onOpenChange={setOpen}
      repositionInputs={false}
      handleOnly={true}
    >
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/75" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 flex h-[92dvh] max-h-[92dvh] flex-col rounded-t-2xl border-t border-white/12 bg-[#0B0B0D] outline-none">
          {/* Drag Handle & Breadcrumb Header (only this handle drags the sheet so touch-scroll inside Browser/Code never fights the drawer) */}
          <div className="flex shrink-0 flex-col items-center border-b border-white/[0.06] pt-2 pb-1.5">
            <Drawer.Handle className="h-1.5 w-10 rounded-full bg-zinc-700" />
            <div className="mt-1.5 flex w-full items-center justify-between px-3.5">
              <Drawer.Title className="truncate font-mono text-[11px] text-zinc-400">
                {activeFilePath
                  ? activeFilePath.split("/").join(" › ")
                  : "Vinsin Workspace"}
              </Drawer.Title>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close workspace sheet"
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
            <WorkspaceTabs />
          </div>

          {showScrubber && <ReplayScrubber />}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
