import fs from "node:fs";
import path from "node:path";
import { countChanges, unifiedDiff } from "./diff";
import { resolveSafeFile } from "./vpsFs";

export interface MultiEditHunk {
  old_text: string;
  new_text: string;
  expected_replacements?: number;
}

export type MatchTier = "exact" | "line_trimmed" | "fuzzy_block";

export interface AppliedHunkReport {
  hunkIndex: number;
  tier: MatchTier;
  replacements: number;
  startLine: number;
  endLine: number;
}

export interface MultiEditSuccessResult {
  ok: true;
  path: string;
  additions: number;
  deletions: number;
  diff: string;
  appliedHunks: AppliedHunkReport[];
  content: string;
}

export interface MultiEditFailureResult {
  ok: false;
  path: string;
  failedHunkIndex: number;
  reason: string;
  nearestLine: number;
  surroundingContext: string;
}

export type MultiEditResult = MultiEditSuccessResult | MultiEditFailureResult;

function unescapeAccidentalSingleLineCode(text: string): string {
  if (
    !text.includes("\n") &&
    text.includes("\\n") &&
    /\\n\s*(?:function|const|let|var|test|describe|it|if|for|return|export|import|module\.|def\s+|class\s+|<\/?[a-zA-Z]|[{}])/.test(
      text,
    )
  ) {
    return text.replace(/\\n/g, "\n").replace(/\\t/g, "\t");
  }
  return text;
}

function normalizeCollapsedLine(line: string): string {
  return line.trim().replace(/\s+/g, " ");
}

function leadingIndent(line: string): string {
  const m = /^([ \t]*)/.exec(line);
  return m ? m[1] : "";
}

function lineSimilarity(a: string, b: string): number {
  const na = normalizeCollapsedLine(a);
  const nb = normalizeCollapsedLine(b);
  if (na === nb) return 1;
  if (!na || !nb) return 0;
  const maxLen = Math.max(na.length, nb.length);
  if (maxLen === 0) return 1;
  // Bounded Levenshtein distance for lines <= 240 chars
  const sa = na.slice(0, 240);
  const sb = nb.slice(0, 240);
  const m = sa.length;
  const n = sb.length;
  const dp = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = sa[i - 1] === sb[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return Math.max(0, 1 - dp[n] / Math.max(m, n));
}

function buildLineStartOffsets(doc: string): number[] {
  const starts = [0];
  for (let i = 0; i < doc.length; i++) {
    if (doc[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

function offsetToLineNumber(starts: number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= offset) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(1, hi + 1);
}

function findNearestAnchorContext(doc: string, oldText: string, radius = 5): { nearestLine: number; context: string } {
  const docLines = doc.split("\n");
  if (docLines.length === 0) {
    return { nearestLine: 1, context: "(empty file)" };
  }
  const targetLines = oldText
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  let bestLineIdx = 0;
  let bestScore = -1;

  if (targetLines.length > 0) {
    const windowLen = Math.min(targetLines.length, docLines.length);
    for (let i = 0; i <= docLines.length - 1; i++) {
      let score = 0;
      const span = Math.min(windowLen, docLines.length - i);
      for (let k = 0; k < span; k++) {
        score += lineSimilarity(docLines[i + k], targetLines[k]);
      }
      score /= Math.max(1, windowLen);
      if (score > bestScore) {
        bestScore = score;
        bestLineIdx = i;
      }
    }
  }

  const centerLine = bestLineIdx + 1;
  const startLine = Math.max(1, centerLine - radius);
  const endLine = Math.min(docLines.length, centerLine + Math.max(radius, targetLines.length + radius - 1));
  const width = String(endLine).length;
  const formatted = docLines
    .slice(startLine - 1, endLine)
    .map((line, idx) => `${String(startLine + idx).padStart(width, " ")} | ${line}`)
    .join("\n");

  return { nearestLine: centerLine, context: formatted };
}

function reindentReplacementBlock(
  oldLines: string[],
  matchedDocLines: string[],
  newText: string,
): string {
  const firstNonEmptyOld = oldLines.find((l) => l.trim().length > 0);
  const firstNonEmptyDoc = matchedDocLines.find((l) => l.trim().length > 0);
  if (!firstNonEmptyOld || !firstNonEmptyDoc) return newText;

  const oldBaseIndent = leadingIndent(firstNonEmptyOld);
  const docBaseIndent = leadingIndent(firstNonEmptyDoc);
  if (oldBaseIndent === docBaseIndent) return newText;

  return newText
    .split("\n")
    .map((line) => {
      if (!line.trim()) return line;
      if (line.startsWith(oldBaseIndent)) {
        return docBaseIndent + line.slice(oldBaseIndent.length);
      }
      return docBaseIndent + line.trimStart();
    })
    .join("\n");
}

function locateExactOccurrences(haystack: string, needle: string): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = [];
  if (!needle) return spans;
  let pos = 0;
  while (pos <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    spans.push({ start: idx, end: idx + needle.length });
    pos = idx + Math.max(1, needle.length);
  }
  return spans;
}

function applySingleHunk(
  doc: string,
  hunk: MultiEditHunk,
  hunkIndex: number,
):
  | { ok: true; nextDoc: string; report: AppliedHunkReport }
  | { ok: false; reason: string; nearestLine: number; surroundingContext: string } {
  const rawOld = unescapeAccidentalSingleLineCode(hunk.old_text ?? "").replace(/\r\n/g, "\n");
  const rawNew = unescapeAccidentalSingleLineCode(hunk.new_text ?? "").replace(/\r\n/g, "\n");
  const expected = hunk.expected_replacements ?? 1;

  if (!rawOld) {
    const ctx = findNearestAnchorContext(doc, "", 5);
    return {
      ok: false,
      reason: `Hunk #${hunkIndex + 1} has an empty "old_text".`,
      nearestLine: ctx.nearestLine,
      surroundingContext: ctx.context,
    };
  }

  if (expected < 1 || !Number.isInteger(expected)) {
    const ctx = findNearestAnchorContext(doc, rawOld, 5);
    return {
      ok: false,
      reason: `Hunk #${hunkIndex + 1} has invalid expected_replacements=${String(hunk.expected_replacements)} (must be integer >= 1).`,
      nearestLine: ctx.nearestLine,
      surroundingContext: ctx.context,
    };
  }

  const lineStarts = buildLineStartOffsets(doc);

  // --- Tier 1: Exact substring match ---
  const exactSpans = locateExactOccurrences(doc, rawOld);
  if (exactSpans.length > 0) {
    if (exactSpans.length !== expected) {
      const firstLine = offsetToLineNumber(lineStarts, exactSpans[0].start);
      const allLines = exactSpans.map((s) => offsetToLineNumber(lineStarts, s.start)).join(", ");
      const ctx = findNearestAnchorContext(doc, rawOld, 5);
      return {
        ok: false,
        reason: `Hunk #${hunkIndex + 1} matched ${exactSpans.length} occurrence(s) at line(s) [${allLines}], but expected_replacements=${expected}. Include more surrounding context lines or set expected_replacements=${exactSpans.length}.`,
        nearestLine: firstLine,
        surroundingContext: ctx.context,
      };
    }
    let nextDoc = "";
    let cursor = 0;
    for (const sp of exactSpans) {
      nextDoc += doc.slice(cursor, sp.start) + rawNew;
      cursor = sp.end;
    }
    nextDoc += doc.slice(cursor);
    const startLine = offsetToLineNumber(lineStarts, exactSpans[0].start);
    const endLine = offsetToLineNumber(lineStarts, Math.max(exactSpans[0].start, exactSpans[0].end - 1));
    return {
      ok: true,
      nextDoc,
      report: {
        hunkIndex,
        tier: "exact",
        replacements: exactSpans.length,
        startLine,
        endLine,
      },
    };
  }

  // --- Tier 2: Line-trimmed & whitespace-normalized match ---
  const docLines = doc.split("\n");
  const oldLines = rawOld.split("\n");
  // Strip trailing empty line if rawOld ended with \n
  if (oldLines.length > 1 && oldLines[oldLines.length - 1] === "") {
    oldLines.pop();
  }
  const normOld = oldLines.map(normalizeCollapsedLine);

  if (oldLines.length > 0 && oldLines.length <= docLines.length) {
    const lineSpans: Array<{ startIdx: number; endIdx: number }> = [];
    for (let i = 0; i <= docLines.length - oldLines.length; ) {
      let ok = true;
      for (let k = 0; k < oldLines.length; k++) {
        if (normalizeCollapsedLine(docLines[i + k]) !== normOld[k]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        lineSpans.push({ startIdx: i, endIdx: i + oldLines.length });
        i += oldLines.length;
      } else {
        i += 1;
      }
    }

    if (lineSpans.length > 0) {
      if (lineSpans.length !== expected) {
        const linesFound = lineSpans.map((s) => s.startIdx + 1).join(", ");
        const ctx = findNearestAnchorContext(doc, rawOld, 5);
        return {
          ok: false,
          reason: `Hunk #${hunkIndex + 1} (line-trimmed tier) matched ${lineSpans.length} block(s) at line(s) [${linesFound}], expected ${expected}.`,
          nearestLine: lineSpans[0].startIdx + 1,
          surroundingContext: ctx.context,
        };
      }
      const rebuilt: string[] = [];
      let lineCursor = 0;
      for (const sp of lineSpans) {
        rebuilt.push(...docLines.slice(lineCursor, sp.startIdx));
        const matchedSlice = docLines.slice(sp.startIdx, sp.endIdx);
        const reindented = reindentReplacementBlock(oldLines, matchedSlice, rawNew);
        rebuilt.push(reindented);
        lineCursor = sp.endIdx;
      }
      rebuilt.push(...docLines.slice(lineCursor));
      return {
        ok: true,
        nextDoc: rebuilt.join("\n"),
        report: {
          hunkIndex,
          tier: "line_trimmed",
          replacements: lineSpans.length,
          startLine: lineSpans[0].startIdx + 1,
          endLine: lineSpans[0].endIdx,
        },
      };
    }
  }

  // --- Tier 3: Indentation-preserving fuzzy block match (high-confidence >= 0.88, unique winner) ---
  if (expected === 1 && oldLines.length >= 2 && oldLines.length <= docLines.length) {
    const candidates: Array<{ startIdx: number; score: number }> = [];
    for (let i = 0; i <= docLines.length - oldLines.length; i++) {
      let sum = 0;
      let nonEmptyCount = 0;
      for (let k = 0; k < oldLines.length; k++) {
        if (!oldLines[k].trim() && !docLines[i + k].trim()) continue;
        nonEmptyCount += 1;
        sum += lineSimilarity(docLines[i + k], oldLines[k]);
      }
      const avg = nonEmptyCount > 0 ? sum / nonEmptyCount : 0;
      if (avg >= 0.88) {
        candidates.push({ startIdx: i, score: avg });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    if (candidates.length > 0) {
      const best = candidates[0];
      const second = candidates.find((c) => Math.abs(c.startIdx - best.startIdx) >= oldLines.length);
      const isUniqueWinner = !second || best.score - second.score >= 0.06;
      if (isUniqueWinner) {
        const matchedSlice = docLines.slice(best.startIdx, best.startIdx + oldLines.length);
        const reindented = reindentReplacementBlock(oldLines, matchedSlice, rawNew);
        const rebuilt = [
          ...docLines.slice(0, best.startIdx),
          reindented,
          ...docLines.slice(best.startIdx + oldLines.length),
        ].join("\n");
        return {
          ok: true,
          nextDoc: rebuilt,
          report: {
            hunkIndex,
            tier: "fuzzy_block",
            replacements: 1,
            startLine: best.startIdx + 1,
            endLine: best.startIdx + oldLines.length,
          },
        };
      }
    }
  }

  const near = findNearestAnchorContext(doc, rawOld, 5);
  return {
    ok: false,
    reason: `Hunk #${hunkIndex + 1} did not match uniquely across exact, line-trimmed, or fuzzy-block tiers.`,
    nearestLine: near.nearestLine,
    surroundingContext: near.context,
  };
}

export function multiEditWorkspaceFileOnDisk(
  slug: string,
  relPath: string,
  edits: MultiEditHunk[],
): MultiEditResult {
  const { abs, rel } = resolveSafeFile(slug, relPath);
  if (path.basename(rel).startsWith(".env")) {
    throw new Error("Use manage_secrets / request_env_var to modify workspace secrets safely.");
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    throw new Error(`Cannot edit ${rel}: file does not exist. Use write_file to create new files.`);
  }
  if (!Array.isArray(edits) || edits.length === 0) {
    throw new Error(`multi_edit_file on ${rel} requires at least one edit hunk.`);
  }

  const rawBefore = fs.readFileSync(abs, "utf8");
  const hadCrlf = rawBefore.includes("\r\n");
  const before = rawBefore.replace(/\r\n/g, "\n");
  let working = before;
  const appliedHunks: AppliedHunkReport[] = [];

  for (let i = 0; i < edits.length; i++) {
    const res = applySingleHunk(working, edits[i], i);
    if (!res.ok) {
      // Atomic abort: DO NOT write partial changes to disk
      return {
        ok: false,
        path: rel,
        failedHunkIndex: i,
        reason: res.reason,
        nearestLine: res.nearestLine,
        surroundingContext: res.surroundingContext,
      };
    }
    working = res.nextDoc;
    appliedHunks.push(res.report);
  }

  const finalDiskText = hadCrlf ? working.replace(/\n/g, "\r\n") : working;
  fs.writeFileSync(abs, finalDiskText, "utf8");
  const stats = countChanges(before, working);
  const diff = unifiedDiff(before, working, { path: rel, context: 3 });

  return {
    ok: true,
    path: rel,
    additions: stats.additions,
    deletions: stats.deletions,
    diff,
    appliedHunks,
    content: working,
  };
}
