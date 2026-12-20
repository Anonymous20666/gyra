import fs from "node:fs";
import path from "node:path";
import type { ExecutionModeKind } from "./capabilityRegistry";
import { resolveProjectRoot, sanitizeProjectSlug } from "./vpsFs";

export interface SlashCommandDefinition {
  name: string; // without leading slash, e.g. "test"
  trigger: string; // with leading slash, e.g. "/test"
  description: string;
  source: "builtin" | "workspace";
  modeOverride?: ExecutionModeKind;
  filePath?: string;
}

export interface DispatchedSlashCommand {
  matched: boolean;
  command?: SlashCommandDefinition;
  expandedPrompt: string;
  modeOverride?: ExecutionModeKind;
  rawArgs: string;
}

const BUILTIN_COMMANDS: Array<
  SlashCommandDefinition & { expand: (args: string) => string }
> = [
  {
    name: "test",
    trigger: "/test",
    description: "Run static diagnostics & workspace tests, diagnose any failures, and repair them.",
    source: "builtin",
    modeOverride: "build",
    expand: (args) =>
      `Run \`run_diagnostics\` and \`run_tests\` on the active workspace${args ? ` (focus: ${args})` : ""}. If any check or test fails, inspect the exact error trace, fix the root cause cleanly, and re-run until green. Report verified exit codes and test counts.`,
  },
  {
    name: "review",
    trigger: "/review",
    description: "Perform a read-only senior code review for bugs, regressions, types, and edge cases.",
    source: "builtin",
    modeOverride: "review",
    expand: (args) =>
      `Perform a thorough, read-only senior code review of the workspace${args ? ` focusing on: ${args}` : " (inspect recent git diff and key source files)"}. Report concrete bugs, type/security issues, and regression risks with exact \`file:line\` references. Do not modify files.`,
  },
  {
    name: "audit",
    trigger: "/audit",
    description: "Run a security, secret-hygiene, dependency, and architecture audit.",
    source: "builtin",
    modeOverride: "review",
    expand: (args) =>
      `Audit the workspace${args ? ` (${args})` : ""} for security boundaries, input validation, hardcoded secrets, broken contracts, dead UI controls, and failing diagnostics. Cite exact \`file:line\` evidence for every finding.`,
  },
  {
    name: "explain",
    trigger: "/explain",
    description: "Explain how a file, symbol, or architecture flow works in plain English.",
    source: "builtin",
    modeOverride: "review",
    expand: (args) =>
      `Inspect the relevant files in the workspace and explain ${args || "the overall architecture, entry points, and data flow"} clearly in plain English with clickable \`file:line\` references. Do not edit files.`,
  },
  {
    name: "plan",
    trigger: "/plan",
    description: "Inspect the codebase and propose an editable step-by-step plan before editing.",
    source: "builtin",
    modeOverride: "plan",
    expand: (args) =>
      `Inspect the relevant workspace files first, then call \`propose_plan\` with a crisp, concrete implementation plan for: ${args || "the requested changes"}. Do not edit files until approved.`,
  },
  {
    name: "diff",
    trigger: "/diff",
    description: "Inspect current Git diff and summarize every changed file cleanly.",
    source: "builtin",
    modeOverride: "review",
    expand: (args) =>
      `Run \`github_workflow({ action: "diff" })\` and summarize every modified, added, or deleted file${args ? ` (${args})` : ""}, highlighting behavior changes and any potential risks.`,
  },
  {
    name: "deploy",
    trigger: "/deploy",
    description: "Verify build/diagnostics and prepare or run deployment (preview, Vercel, Cloudflare, or Docker export).",
    source: "builtin",
    modeOverride: "build",
    expand: (args) =>
      `Verify \`run_diagnostics\` and production build readiness first, then ${args ? `deploy according to: ${args}` : "start/verify the live workspace preview or run `deploy_project` (using configured cloud credentials or exporting a production Dockerfile bundle)"}. Report live URLs or exact setup requirements.`,
  },
  {
    name: "qa",
    trigger: "/qa",
    description: "Start preview, capture screenshots in Cloud Browser, and fix visual or console defects.",
    source: "builtin",
    modeOverride: "build",
    expand: (args) =>
      `Run end-to-end visual & functional QA${args ? ` (${args})` : ""}: ensure preview is running via \`manage_preview\`, inspect desktop and mobile layouts via \`browser_screenshot\` / \`browser_inspect\`, verify zero console/network errors, fix any defects found, and re-verify.`,
  },
  {
    name: "ask",
    trigger: "/ask",
    description: "Clarify scope or options with a compact interactive choice dock before building.",
    source: "builtin",
    expand: (args) =>
      `Before editing files, inspect the workspace briefly and call \`ask_clarification\` with 2–3 crisp multiple-choice questions to align on design, architecture, or scope for: ${args || "the next feature"}.`,
  },
];

function loadWorkspaceCustomCommands(rawSlug: string): Array<SlashCommandDefinition & { template: string }> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const cmdDir = path.join(root, ".gyra", "commands");
  if (!fs.existsSync(cmdDir)) return [];

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(cmdDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const out: Array<SlashCommandDefinition & { template: string }> = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const name = entry.name.replace(/\.md$/i, "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (!name) continue;
    const abs = path.join(cmdDir, entry.name);
    try {
      const raw = fs.readFileSync(abs, "utf8").trim();
      if (!raw) continue;
      let description = `Custom project command /${name}`;
      let body = raw;
      // Optional YAML frontmatter description
      const fm = /^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/.exec(raw);
      if (fm) {
        const descMatch = /^description:\s*(.+)$/m.exec(fm[1]);
        if (descMatch) description = descMatch[1].trim().replace(/^["']|["']$/g, "");
        body = fm[2].trim();
      } else {
        const firstLine = raw.split("\n")[0]?.replace(/^#+\s*/, "").trim();
        if (firstLine) description = firstLine.slice(0, 120);
      }
      out.push({
        name,
        trigger: `/${name}`,
        description,
        source: "workspace",
        filePath: `.gyra/commands/${entry.name}`,
        template: body.slice(0, 6_000),
      });
    } catch {
      // ignore unreadable command file
    }
  }
  return out;
}

export function listAvailableSlashCommands(rawSlug: string): SlashCommandDefinition[] {
  const custom = loadWorkspaceCustomCommands(rawSlug);
  const customNames = new Set(custom.map((c) => c.name));
  const builtins = BUILTIN_COMMANDS.filter((b) => !customNames.has(b.name)).map(
    ({ expand: _e, ...meta }) => meta,
  );
  return [
    ...builtins,
    ...custom.map(({ template: _t, ...meta }) => meta),
  ];
}

export function dispatchSlashCommand(
  rawSlug: string,
  rawPrompt: string,
): DispatchedSlashCommand {
  const trimmed = rawPrompt.trim();
  const match = /^\/([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (!match) {
    return { matched: false, expandedPrompt: rawPrompt, rawArgs: "" };
  }

  const cmdName = match[1].toLowerCase();
  const rawArgs = (match[2] ?? "").trim();

  // Workspace custom command overrides built-in if same name exists
  const custom = loadWorkspaceCustomCommands(rawSlug).find((c) => c.name === cmdName);
  if (custom) {
    const expanded = custom.template.includes("$ARGUMENTS")
      ? custom.template.replace(/\$ARGUMENTS/g, rawArgs || "(no additional arguments)")
      : rawArgs
        ? `${custom.template}\n\nUser arguments: ${rawArgs}`
        : custom.template;
    const { template: _t, ...meta } = custom;
    return {
      matched: true,
      command: meta,
      expandedPrompt: `[Custom Command /${cmdName} from ${meta.filePath}]\n${expanded}`,
      rawArgs,
    };
  }

  const builtin = BUILTIN_COMMANDS.find((b) => b.name === cmdName);
  if (builtin) {
    const { expand, ...meta } = builtin;
    return {
      matched: true,
      command: meta,
      expandedPrompt: expand(rawArgs),
      modeOverride: meta.modeOverride,
      rawArgs,
    };
  }

  return { matched: false, expandedPrompt: rawPrompt, rawArgs };
}
