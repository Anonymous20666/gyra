import fs from "node:fs";
import path from "node:path";
import { publicWorkspacePath, resolveProjectRoot, sanitizeProjectSlug } from "./vpsFs";

export const PROJECT_MEMORY_FILENAME = "GYRA.md";

const DEFAULT_SECTIONS = [
  "Stack & Conventions",
  "Architecture Decisions",
  "Build & Test Commands",
  "User Rules & Notes",
] as const;

function buildInitialMemoryTemplate(slug: string): string {
  return [
    `# GYRA.md — Project Memory (${slug})`,
    "",
    "## Stack & Conventions",
    "- Document framework, code style, directory layout, and naming conventions here.",
    "",
    "## Architecture Decisions",
    "- Record key technical tradeoffs, database schemas, and service ports here.",
    "",
    "## Build & Test Commands",
    "- Record canonical lint, typecheck, test, and preview commands here.",
    "",
    "## User Rules & Notes",
    "- Record user preferences and non-negotiable constraints here.",
    "",
  ].join("\n");
}

export function readProjectMemoryOnDisk(
  rawSlug: string,
  section?: string,
): {
  exists: boolean;
  path: string;
  workspacePath: string;
  sections: string[];
  content: string;
} {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const abs = path.join(root, PROJECT_MEMORY_FILENAME);
  if (!fs.existsSync(abs)) {
    return {
      exists: false,
      path: PROJECT_MEMORY_FILENAME,
      workspacePath: publicWorkspacePath(slug, PROJECT_MEMORY_FILENAME),
      sections: [],
      content: "",
    };
  }

  const raw = fs.readFileSync(abs, "utf8");
  const headings = Array.from(raw.matchAll(/^##\s+(.+)$/gm)).map((m) => m[1].trim());

  if (section && section.trim()) {
    const target = section.trim().toLowerCase();
    const lines = raw.split("\n");
    let capturing = false;
    const extracted: string[] = [];
    for (const line of lines) {
      const hm = /^##\s+(.+)$/.exec(line);
      if (hm) {
        if (capturing) break;
        if (hm[1].trim().toLowerCase() === target || hm[1].trim().toLowerCase().includes(target)) {
          capturing = true;
          extracted.push(line);
        }
        continue;
      }
      if (capturing) extracted.push(line);
    }
    return {
      exists: true,
      path: PROJECT_MEMORY_FILENAME,
      workspacePath: publicWorkspacePath(slug, PROJECT_MEMORY_FILENAME),
      sections: headings,
      content: extracted.join("\n").trim(),
    };
  }

  return {
    exists: true,
    path: PROJECT_MEMORY_FILENAME,
    workspacePath: publicWorkspacePath(slug, PROJECT_MEMORY_FILENAME),
    sections: headings,
    content: raw,
  };
}

export function updateProjectMemoryOnDisk(
  rawSlug: string,
  input: {
    mode?: "upsert_section" | "append" | "replace";
    section?: string;
    content: string;
  },
): {
  path: string;
  workspacePath: string;
  mode: string;
  sections: string[];
  byteSize: number;
  content: string;
} {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  fs.mkdirSync(root, { recursive: true });
  const abs = path.join(root, PROJECT_MEMORY_FILENAME);
  const mode = input.mode ?? (input.section ? "upsert_section" : "append");
  const newBody = (input.content || "").trim();
  if (!newBody) {
    throw new Error("update_project_memory requires non-empty content.");
  }

  let current = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : buildInitialMemoryTemplate(slug);

  if (mode === "replace") {
    current = newBody.startsWith("# ") ? `${newBody}\n` : `# GYRA.md — Project Memory (${slug})\n\n${newBody}\n`;
  } else if (mode === "upsert_section") {
    const secTitle = (input.section || DEFAULT_SECTIONS[1]).trim();
    const lines = current.split("\n");
    const startIdx = lines.findIndex((l) => {
      const m = /^##\s+(.+)$/.exec(l);
      return m ? m[1].trim().toLowerCase() === secTitle.toLowerCase() : false;
    });

    const formattedSectionLines = [`## ${secTitle}`, ...newBody.replace(/^##\s+.+\n?/, "").trim().split("\n"), ""];

    if (startIdx >= 0) {
      let endIdx = lines.length;
      for (let i = startIdx + 1; i < lines.length; i++) {
        if (/^##\s+/.test(lines[i])) {
          endIdx = i;
          break;
        }
      }
      lines.splice(startIdx, endIdx - startIdx, ...formattedSectionLines);
      current = `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
    } else {
      current = `${current.trim()}\n\n${formattedSectionLines.join("\n").trim()}\n`;
    }
  } else {
    // append under matching section or at end of file
    if (input.section && input.section.trim()) {
      const existingSec = readProjectMemoryOnDisk(slug, input.section);
      const prevBody = existingSec.content.replace(/^##\s+.+\n?/, "").trim();
      const merged = prevBody ? `${prevBody}\n${newBody}` : newBody;
      return updateProjectMemoryOnDisk(slug, {
        mode: "upsert_section",
        section: input.section.trim(),
        content: merged,
      });
    }
    current = `${current.trim()}\n\n${newBody}\n`;
  }

  fs.writeFileSync(abs, current, "utf8");
  const headings = Array.from(current.matchAll(/^##\s+(.+)$/gm)).map((m) => m[1].trim());
  return {
    path: PROJECT_MEMORY_FILENAME,
    workspacePath: publicWorkspacePath(slug, PROJECT_MEMORY_FILENAME),
    mode,
    sections: headings,
    byteSize: Buffer.byteLength(current, "utf8"),
    content: current,
  };
}
