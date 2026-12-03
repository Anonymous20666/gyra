"use client";

import type { GenUiBlock } from "@/src/lib/demoTypes";
import { PlanCard } from "./PlanCard";
import { ToolCallTimeline } from "./ToolCallTimeline";
import { InlineDiffCard } from "./InlineDiffCard";
import { DataTableCard } from "./DataTableCard";
import { LiveChartCard } from "./LiveChartCard";
import { ArenaVoteCard } from "./ArenaVoteCard";
import { QaVerificationCard } from "./QaVerificationCard";
import { ApprovalGateCard } from "./ApprovalGateCard";
import { PrStatusCard } from "./PrStatusCard";
import { CheckpointPills } from "./CheckpointPills";
import { McpToolCard } from "./McpToolCard";
import { GenerativeFormCard } from "./GenerativeFormCard";
import { DeployCard } from "./DeployCard";
import { InlineArenaPreview } from "../antigravity/InlineArenaPreview";
import { InlineArenaDuel } from "../workspace/ArenaDualPane";

export function GenUiRenderer({
  messageId,
  blocks,
}: {
  messageId: string;
  blocks: GenUiBlock[];
}) {
  return (
    <div className="space-y-2.5">
      {blocks.map((block) => {
        switch (block.type) {
          case "status_note": {
            const toneClass =
              block.tone === "success"
                ? "text-emerald-300"
                : block.tone === "warn"
                  ? "text-amber-300"
                  : block.tone === "error"
                    ? "text-rose-300"
                    : block.tone === "accent"
                      ? "text-sky-300"
                      : "text-zinc-300";
            return (
              <p
                key={block.id}
                className={`text-[12.5px] leading-relaxed ${toneClass}`}
              >
                {block.text}
              </p>
            );
          }
          case "inline_preview":
            return <InlineArenaPreview key={block.id} block={block} />;
          case "inline_arena":
            return <InlineArenaDuel key={block.id} title={block.title} />;
          case "plan_card":
            return <PlanCard key={block.id} messageId={messageId} block={block} />;
          case "tool_timeline":
            return <ToolCallTimeline key={block.id} block={block} />;
          case "inline_diff":
            return <InlineDiffCard key={block.id} block={block} />;
          case "data_table":
            return <DataTableCard key={block.id} block={block} />;
          case "live_chart":
            return <LiveChartCard key={block.id} block={block} />;
          case "arena_vote":
            return <ArenaVoteCard key={block.id} messageId={messageId} block={block} />;
          case "qa_verification":
            return <QaVerificationCard key={block.id} block={block} />;
          case "approval_gate":
            return <ApprovalGateCard key={block.id} messageId={messageId} block={block} />;
          case "pr_status":
            return <PrStatusCard key={block.id} block={block} />;
          case "checkpoint_pills":
            return <CheckpointPills key={block.id} messageId={messageId} block={block} />;
          case "mcp_tool_card":
            return <McpToolCard key={block.id} block={block} />;
          case "generative_form":
            return <GenerativeFormCard key={block.id} messageId={messageId} block={block} />;
          case "deploy_card":
            return <DeployCard key={block.id} block={block} />;
          default:
            return null;
        }
      })}
    </div>
  );
}
