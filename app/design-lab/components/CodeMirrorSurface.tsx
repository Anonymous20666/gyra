"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  MessageSquarePlus,
  MessageSquareText,
  Replace,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { CodeInlineComment } from "../data/prototypeEngine";
import { EditorSelection, EditorState, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
  syntaxTree,
} from "@codemirror/language";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completeAnyWord,
  completionKeymap,
} from "@codemirror/autocomplete";
import { lintGutter, linter, openLintPanel, type Diagnostic } from "@codemirror/lint";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { tags } from "@lezer/highlight";

const setEditedRangeEffect = StateEffect.define<{
  startLine: number;
  endLine: number;
} | null>();

const editedLineDeco = Decoration.line({
  attributes: {
    class: "cm-gyra-edited-line",
    "data-gyra-edited-line": "true",
  },
});

const editedRangeField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decos, tr) {
    let next = decos.map(tr.changes);
    for (const eff of tr.effects) {
      if (eff.is(setEditedRangeEffect)) {
        if (!eff.value) {
          next = Decoration.none;
        } else {
          const doc = tr.state.doc;
          const s = Math.max(1, Math.min(doc.lines, eff.value.startLine));
          const e = Math.max(s, Math.min(doc.lines, eff.value.endLine));
          const builder = new RangeSetBuilder<Decoration>();
          for (let ln = s; ln <= e; ln += 1) {
            const lineInfo = doc.line(ln);
            builder.add(lineInfo.from, lineInfo.from, editedLineDeco);
          }
          next = builder.finish();
        }
      }
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const darkSyntax = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword], color: "#7DD3FC" },
  { tag: [tags.string, tags.special(tags.string)], color: "#6EE7B7" },
  { tag: [tags.number, tags.bool, tags.null], color: "#FCD34D" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "#64748B", fontStyle: "italic" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "#93C5FD" },
  { tag: [tags.typeName, tags.className, tags.tagName], color: "#FDBA74" },
  { tag: [tags.attributeName, tags.propertyName], color: "#E4E4E7" },
  { tag: [tags.operator, tags.punctuation], color: "#A1A1AA" },
]);

const lightSyntax = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword], color: "#0369A1" },
  { tag: [tags.string, tags.special(tags.string)], color: "#047857" },
  { tag: [tags.number, tags.bool, tags.null], color: "#B45309" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "#64748B", fontStyle: "italic" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "#1D4ED8" },
  { tag: [tags.typeName, tags.className, tags.tagName], color: "#C2410C" },
]);

function languageLabelForPath(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "tsx":
      return "TypeScript JSX";
    case "ts":
      return "TypeScript";
    case "jsx":
      return "JavaScript JSX";
    case "js":
    case "mjs":
    case "cjs":
      return "JavaScript";
    case "py":
      return "Python";
    case "html":
    case "htm":
      return "HTML";
    case "css":
      return "CSS";
    case "json":
      return "JSON";
    case "md":
    case "mdx":
      return "Markdown";
    case "sql":
      return "SQL";
    default:
      return ext ? ext.toUpperCase() : "Plain Text";
  }
}

function languageExtensionForPath(filePath: string) {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "ts" || ext === "tsx") return javascript({ typescript: true, jsx: ext === "tsx" });
  if (ext === "js" || ext === "jsx" || ext === "mjs" || ext === "cjs") return javascript({ jsx: ext === "jsx" });
  if (ext === "py") return python();
  if (ext === "html" || ext === "htm") return html();
  if (ext === "css") return css();
  if (ext === "json") return json();
  if (ext === "md" || ext === "mdx") return markdown();
  return javascript({ typescript: true });
}

interface OutlineSymbol {
  name: string;
  kind: "fn" | "class" | "type" | "const" | "route";
  line: number;
}

function extractFileOutline(content: string, filePath: string): OutlineSymbol[] {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  const lines = content.split("\n");
  const out: OutlineSymbol[] = [];
  for (let i = 0; i < lines.length && out.length < 60; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("#") || trimmed.startsWith("*")) continue;

    if (ext === "py") {
      const cls = /^class\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(trimmed);
      if (cls) {
        out.push({ name: cls[1], kind: "class", line: i + 1 });
        continue;
      }
      const fn = /^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(trimmed);
      if (fn) {
        out.push({ name: fn[1], kind: "fn", line: i + 1 });
        continue;
      }
    } else if (ext === "md" || ext === "mdx") {
      const h = /^(#{1,3})\s+(.+)$/.exec(trimmed);
      if (h) {
        out.push({ name: h[2].slice(0, 44), kind: "const", line: i + 1 });
      }
    } else {
      const cls = /^(?:export\s+)?(?:default\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(trimmed);
      if (cls) {
        out.push({ name: cls[1], kind: "class", line: i + 1 });
        continue;
      }
      const iface = /^(?:export\s+)?(?:interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(trimmed);
      if (iface) {
        out.push({ name: iface[1], kind: "type", line: i + 1 });
        continue;
      }
      const fn = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(trimmed);
      if (fn) {
        out.push({ name: fn[1], kind: "fn", line: i + 1 });
        continue;
      }
      const arrowFn =
        /^(?:export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>/.exec(
          trimmed,
        );
      if (arrowFn) {
        out.push({ name: arrowFn[1], kind: "fn", line: i + 1 });
        continue;
      }
      const routeMatch = /\b(?:app|router)\.(get|post|put|patch|delete)\s*\(\s*["'`]([^"'`]+)["'`]/.exec(trimmed);
      if (routeMatch) {
        out.push({
          name: `${routeMatch[1].toUpperCase()} ${routeMatch[2]}`,
          kind: "route",
          line: i + 1,
        });
      }
    }
  }
  return out;
}

function buildBufferDiagnostics(view: EditorView, filePath: string): Diagnostic[] {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  const docText = view.state.doc.toString();
  const diags: Diagnostic[] = [];

  if (ext === "json" && docText.trim().length > 0) {
    try {
      JSON.parse(docText);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid JSON";
      const posMatch = /position\s+(\d+)/i.exec(msg);
      const pos = posMatch ? Math.min(docText.length, Math.max(0, Number(posMatch[1]))) : 0;
      diags.push({
        from: pos,
        to: Math.min(docText.length, pos + 1),
        severity: "error",
        message: msg,
      });
    }
    return diags;
  }

  if (["ts", "tsx", "js", "jsx", "mjs", "cjs", "css", "html", "py"].includes(ext)) {
    const tree = syntaxTree(view.state);
    tree.iterate({
      enter: (node) => {
        if (diags.length >= 25) return false;
        if (node.type.isError) {
          const from = node.from;
          const to = Math.max(from + 1, Math.min(view.state.doc.length, node.to));
          const line = view.state.doc.lineAt(from);
          diags.push({
            from,
            to,
            severity: "error",
            message: `Syntax error near "${line.text.trim().slice(0, 38) || "unexpected token"}"`,
          });
        }
        return undefined;
      },
    });
  }
  return diags;
}

export function CodeMirrorSurface({
  filePath,
  value,
  dark,
  onChange,
  jumpToLine,
  externalFindOpen,
  onToggleFind,
  comments = [],
  allProjectCommentCount = 0,
  onAddComment,
  onResolveComment,
  onDeleteComment,
  onAskAgentSelection,
  onPinSelectionToChat,
  onSendAllCommentsToAgent,
}: {
  filePath: string;
  value: string;
  dark: boolean;
  onChange: (next: string) => void;
  jumpToLine?: { line: number; endLine?: number; column?: number; nonce: number } | null;
  externalFindOpen?: boolean;
  onToggleFind?: (open: boolean) => void;
  comments?: CodeInlineComment[];
  allProjectCommentCount?: number;
  onAddComment?: (comment: Omit<CodeInlineComment, "id" | "createdAt">) => void;
  onResolveComment?: (id: string) => void;
  onDeleteComment?: (id: string) => void;
  onAskAgentSelection?: (payload: {
    filePath: string;
    startLine: number;
    endLine: number;
    selectedText: string;
    instruction: string;
  }) => void;
  onPinSelectionToChat?: (referenceText: string) => void;
  onSendAllCommentsToAgent?: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const onChangeRef = useRef(onChange);

  const [cursorInfo, setCursorInfo] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [highlightedRange, setHighlightedRange] = useState<{ startLine: number; endLine: number } | null>(null);
  const latestJumpRef = useRef<{ line: number; endLine?: number; column?: number; nonce: number } | null>(null);
  latestJumpRef.current = jumpToLine ?? null;
  const [diagCount, setDiagCount] = useState(0);
  const [firstDiagLine, setFirstDiagLine] = useState<number | null>(null);

  const [internalFindOpen, setInternalFindOpen] = useState(false);
  const findOpen = externalFindOpen !== undefined ? externalFindOpen : internalFindOpen;
  const setFindOpen = useCallback(
    (next: boolean) => {
      if (onToggleFind) onToggleFind(next);
      else setInternalFindOpen(next);
    },
    [onToggleFind],
  );

  const [showReplace, setShowReplace] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);
  const [selectionRange, setSelectionRange] = useState<{
    startLine: number;
    endLine: number;
    text: string;
    topPx: number;
    leftPx: number;
  } | null>(null);
  const [selectionComposer, setSelectionComposer] = useState<"ask" | "comment" | null>(null);
  const [selectionDraft, setSelectionDraft] = useState("");
  const selectionInputRef = useRef<HTMLInputElement | null>(null);

  const outlineSymbols = useMemo(() => extractFileOutline(value, filePath), [filePath, value]);

  const matches = useMemo(() => {
    if (!findQuery) return [] as Array<{ from: number; to: number }>;
    const hay = caseSensitive ? value : value.toLowerCase();
    const needle = caseSensitive ? findQuery : findQuery.toLowerCase();
    if (!needle) return [];
    const found: Array<{ from: number; to: number }> = [];
    let idx = 0;
    while (idx <= hay.length - needle.length && found.length < 500) {
      const pos = hay.indexOf(needle, idx);
      if (pos === -1) break;
      found.push({ from: pos, to: pos + needle.length });
      idx = pos + Math.max(1, needle.length);
    }
    return found;
  }, [caseSensitive, findQuery, value]);

  const scrollToLine = useCallback((lineNumber: number, colNumber = 1, endLineNumber?: number) => {
    const view = viewRef.current;
    if (!view) return;
    const clampedStart = Math.max(1, Math.min(view.state.doc.lines, lineNumber));
    const clampedEnd =
      typeof endLineNumber === "number" && endLineNumber >= clampedStart
        ? Math.max(clampedStart, Math.min(view.state.doc.lines, endLineNumber))
        : clampedStart;
    const startObj = view.state.doc.line(clampedStart);
    const pos = Math.min(startObj.to, startObj.from + Math.max(0, colNumber - 1));
    view.dispatch({
      selection: EditorSelection.cursor(pos),
      effects: [
        setEditedRangeEffect.of({ startLine: clampedStart, endLine: clampedEnd }),
        EditorView.scrollIntoView(pos, { y: "center" }),
      ],
    });
    setHighlightedRange({ startLine: clampedStart, endLine: clampedEnd });
    view.focus();
  }, []);

  const selectMatchAtIndex = useCallback(
    (idx: number) => {
      const view = viewRef.current;
      if (!view || matches.length === 0) return;
      const safeIdx = ((idx % matches.length) + matches.length) % matches.length;
      setActiveMatchIdx(safeIdx);
      const m = matches[safeIdx];
      if (m.to <= view.state.doc.length) {
        view.dispatch({
          selection: EditorSelection.single(m.from, m.to),
          effects: EditorView.scrollIntoView(m.from, { y: "center" }),
        });
      }
    },
    [matches],
  );

  const handleReplaceCurrent = () => {
    const view = viewRef.current;
    if (!view || matches.length === 0) return;
    const safeIdx = Math.min(activeMatchIdx, matches.length - 1);
    const m = matches[safeIdx];
    if (!m || m.to > view.state.doc.length) return;
    view.dispatch({
      changes: { from: m.from, to: m.to, insert: replaceText },
    });
  };

  const handleReplaceAll = () => {
    const view = viewRef.current;
    if (!view || matches.length === 0) return;
    view.dispatch({
      changes: matches.map((m) => ({ from: m.from, to: m.to, insert: replaceText })),
    });
  };

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    setSelectionRange(null);
    setSelectionComposer(null);
    setSelectionDraft("");
    setHighlightedRange(null);
  }, [filePath]);

  useEffect(() => {
    if (selectionComposer) {
      window.setTimeout(() => selectionInputRef.current?.focus(), 25);
    }
  }, [selectionComposer]);

  const openComposerForCurrentLineOrSelection = useCallback((kind: "ask" | "comment") => {
    const view = viewRef.current;
    if (!view || !hostRef.current) return;
    const sel = view.state.selection.main;
    const fromLine = view.state.doc.lineAt(sel.from);
    const toLine = view.state.doc.lineAt(sel.to);
    const selectedText =
      sel.from !== sel.to
        ? view.state.sliceDoc(sel.from, Math.min(sel.to, sel.from + 4000))
        : fromLine.text;
    const coords = view.coordsAtPos(sel.from);
    const hostRect = hostRef.current.getBoundingClientRect();
    const topPx = coords ? Math.max(8, Math.min(hostRect.height - 96, coords.top - hostRect.top - 38)) : 16;
    const leftPx = coords ? Math.max(44, Math.min(hostRect.width - 280, coords.left - hostRect.left)) : 56;
    setSelectionRange({
      startLine: fromLine.number,
      endLine: toLine.number,
      text: selectedText,
      topPx,
      leftPx,
    });
    setSelectionComposer(kind);
    setSelectionDraft("");
  }, []);
  useEffect(() => {
    if (findOpen) {
      window.setTimeout(() => findInputRef.current?.focus(), 20);
    }
  }, [findOpen]);

  useEffect(() => {
    if (jumpToLine && jumpToLine.line > 0) {
      scrollToLine(jumpToLine.line, jumpToLine.column ?? 1, jumpToLine.endLine);
    } else if (jumpToLine === null) {
      setHighlightedRange(null);
      const view = viewRef.current;
      if (view) {
        view.dispatch({ effects: setEditedRangeEffect.of(null) });
      }
    }
  }, [jumpToLine, scrollToLine]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const theme = EditorView.theme(
      {
        "&": {
          backgroundColor: dark ? "#0B0B0D" : "#FFFFFF",
          color: dark ? "#E4E4E7" : "#0C0E12",
          fontFamily: 'ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, monospace',
          fontSize: "12.5px",
          height: "100%",
        },
        ".cm-scroller": { overflow: "auto", lineHeight: "1.65" },
        ".cm-content": { padding: "12px 0", caretColor: "#38BDF8" },
        ".cm-gutters": {
          backgroundColor: dark ? "#0D0D10" : "#F8FAFC",
          color: dark ? "#52525B" : "#94A3B8",
          borderRight: dark ? "1px solid rgba(255,255,255,0.06)" : "1px solid rgba(0,0,0,0.06)",
          paddingRight: "4px",
        },
        ".cm-foldGutter .cm-gutterElement": {
          padding: "0 3px",
          cursor: "pointer",
          color: dark ? "#71717A" : "#94A3B8",
        },
        ".cm-activeLine": {
          backgroundColor: dark ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.03)",
        },
        ".cm-gyra-edited-line": {
          backgroundColor: dark ? "rgba(74, 132, 204, 0.17)" : "rgba(37, 99, 235, 0.11)",
          boxShadow: dark
            ? "inset 2px 0 0 rgba(126, 166, 216, 0.78)"
            : "inset 2px 0 0 rgba(30, 79, 133, 0.65)",
        },
        ".cm-activeLineGutter": {
          backgroundColor: "transparent",
          color: dark ? "#E4E4E7" : "#0C0E12",
        },
        ".cm-matchingBracket": {
          backgroundColor: dark ? "rgba(56,189,248,0.22)" : "rgba(37,99,235,0.16)",
          outline: dark ? "1px solid rgba(56,189,248,0.45)" : "1px solid rgba(37,99,235,0.35)",
        },
        ".cm-tooltip": {
          backgroundColor: dark ? "#14151A" : "#FFFFFF",
          border: dark ? "1px solid rgba(255,255,255,0.12)" : "1px solid rgba(0,0,0,0.12)",
          borderRadius: "8px",
        },
      },
      { dark },
    );

    const fileLinter = linter(
      (view) => {
        const diags = buildBufferDiagnostics(view, filePath);
        setDiagCount(diags.length);
        if (diags.length > 0) {
          const line = view.state.doc.lineAt(diags[0].from).number;
          setFirstDiagLine(line);
        } else {
          setFirstDiagLine(null);
        }
        return diags;
      },
      { delay: 380 },
    );

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        foldGutter(),
        lintGutter(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        editedRangeField,
        history(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion({
          activateOnTyping: true,
          override: [completeAnyWord],
        }),
        fileLinter,
        keymap.of([
          {
            key: "Mod-f",
            run: () => {
              setFindOpen(true);
              return true;
            },
          },
          {
            key: "Mod-h",
            run: () => {
              setFindOpen(true);
              setShowReplace(true);
              return true;
            },
          },
          {
            key: "Mod-l",
            run: () => {
              openComposerForCurrentLineOrSelection("ask");
              return true;
            },
          },
          {
            key: "Mod-Shift-m",
            run: () => {
              openComposerForCurrentLineOrSelection("comment");
              return true;
            },
          },
          indentWithTab,
          ...closeBracketsKeymap,
          ...completionKeymap,
          ...foldKeymap,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        languageExtensionForPath(filePath),
        syntaxHighlighting(dark ? darkSyntax : lightSyntax),
        theme,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
          if (update.selectionSet || update.docChanged) {
            const sel = update.state.selection.main;
            const head = sel.head;
            const lineObj = update.state.doc.lineAt(head);
            setCursorInfo({
              line: lineObj.number,
              col: head - lineObj.from + 1,
            });
            if (sel.from !== sel.to && hostRef.current) {
              const fromLine = update.state.doc.lineAt(sel.from);
              const toLine = update.state.doc.lineAt(sel.to);
              const snippet = update.state.sliceDoc(sel.from, Math.min(sel.to, sel.from + 4000));
              if (snippet.trim().length > 0) {
                const coords = update.view.coordsAtPos(sel.from);
                const hostRect = hostRef.current.getBoundingClientRect();
                const topPx = coords
                  ? Math.max(8, Math.min(hostRect.height - 88, coords.top - hostRect.top - 36))
                  : 14;
                const leftPx = coords
                  ? Math.max(44, Math.min(hostRect.width - 280, coords.left - hostRect.left))
                  : 56;
                setSelectionRange({
                  startLine: fromLine.number,
                  endLine: toLine.number,
                  text: snippet,
                  topPx,
                  leftPx,
                });
              }
            } else {
              setSelectionRange((prev) => (prev ? null : prev));
              setSelectionComposer((prev) => (prev ? null : prev));
            }
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    // Apply pending jump/highlight immediately when switching into a freshly mounted file
    const pendingJump = latestJumpRef.current;
    if (pendingJump && pendingJump.line > 0) {
      window.requestAnimationFrame(() => {
        scrollToLine(pendingJump.line, pendingJump.column ?? 1, pendingJump.endLine);
      });
    }

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Recreate editor when file path or dark mode changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath, dark]);

  // Keep external streaming updates in sync without jumping cursor on local typing
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentDoc = view.state.doc.toString();
    if (currentDoc !== value) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: value },
      });
    }
  }, [value]);

  const totalLines = useMemo(() => (value ? value.split("\n").length : 1), [value]);
  const muted = dark ? "text-[#8E939F]" : "text-zinc-500";
  const border = dark ? "border-white/[0.08]" : "border-black/[0.08]";

  return (
    <div className="relative flex h-full min-h-[320px] w-full flex-col overflow-hidden">
      {/* Floating Find & Replace Bar (⌘F / ⌘H) */}
      {findOpen && (
        <div
          role="region"
          aria-label="Find and replace"
          className={`absolute right-3 top-2 z-30 w-80 max-w-[calc(100%-1.5rem)] rounded-xl border p-2 shadow-2xl ${
            dark
              ? "border-white/[0.14] bg-[#13141A] text-white"
              : "border-zinc-200 bg-white text-zinc-900"
          }`}
        >
          <div className="flex items-center gap-1.5">
            <Search className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
            <input
              ref={findInputRef}
              type="text"
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value);
                setActiveMatchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  selectMatchAtIndex(e.shiftKey ? activeMatchIdx - 1 : activeMatchIdx + 1);
                } else if (e.key === "Escape") {
                  setFindOpen(false);
                }
              }}
              placeholder="Find in file…"
              className="min-w-0 flex-1 bg-transparent font-mono text-[11.5px] outline-none"
            />
            <span className={`shrink-0 font-mono text-[10px] tabular-nums ${muted}`}>
              {matches.length > 0 ? `${Math.min(activeMatchIdx + 1, matches.length)}/${matches.length}` : "0/0"}
            </span>
            <button
              type="button"
              onClick={() => setCaseSensitive((v) => !v)}
              title="Match case"
              aria-pressed={caseSensitive}
              className={`rounded px-1 py-0.5 font-mono text-[10px] font-semibold cursor-pointer ${
                caseSensitive
                  ? "bg-sky-500/20 text-sky-300"
                  : dark
                    ? "text-zinc-400 hover:bg-white/10"
                    : "text-zinc-500 hover:bg-black/5"
              }`}
            >
              Aa
            </button>
            <button
              type="button"
              onClick={() => selectMatchAtIndex(activeMatchIdx - 1)}
              aria-label="Previous match"
              className={`rounded p-0.5 cursor-pointer ${dark ? "hover:bg-white/10" : "hover:bg-black/5"}`}
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => selectMatchAtIndex(activeMatchIdx + 1)}
              aria-label="Next match"
              className={`rounded p-0.5 cursor-pointer ${dark ? "hover:bg-white/10" : "hover:bg-black/5"}`}
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowReplace((v) => !v)}
              title="Toggle Replace"
              aria-label="Toggle Replace"
              className={`rounded p-0.5 cursor-pointer ${
                showReplace ? "text-sky-400" : dark ? "text-zinc-400 hover:bg-white/10" : "text-zinc-500 hover:bg-black/5"
              }`}
            >
              <Replace className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFindOpen(false)}
              aria-label="Close find bar"
              className={`rounded p-0.5 cursor-pointer ${dark ? "text-zinc-400 hover:bg-white/10" : "text-zinc-500 hover:bg-black/5"}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {showReplace && (
            <div className={`mt-1.5 flex items-center gap-1.5 border-t pt-1.5 ${border}`}>
              <input
                type="text"
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleReplaceCurrent();
                  }
                }}
                placeholder="Replace with…"
                className="min-w-0 flex-1 bg-transparent font-mono text-[11.5px] outline-none"
              />
              <button
                type="button"
                onClick={handleReplaceCurrent}
                disabled={matches.length === 0}
                className="rounded bg-white/10 px-2 py-0.5 text-[10.5px] font-medium hover:bg-white/15 disabled:opacity-40 cursor-pointer"
              >
                Replace
              </button>
              <button
                type="button"
                onClick={handleReplaceAll}
                disabled={matches.length === 0}
                className="rounded bg-[#2563EB] px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-40 cursor-pointer"
              >
                All
              </button>
            </div>
          )}
        </div>
      )}

      {/* Floating Code Selection Toolbar (Ask Agent / Add Inline Comment / Copy @Ref) */}
      {selectionRange && (
        <div
          style={{ top: `${selectionRange.topPx}px`, left: `${selectionRange.leftPx}px` }}
          className={`absolute z-30 max-w-[360px] rounded-xl border shadow-2xl transition-all ${
            dark
              ? "border-sky-500/35 bg-[#13151C]/98 text-[#F4F4F6]"
              : "border-zinc-300 bg-white/98 text-zinc-900"
          }`}
        >
          {selectionComposer === null ? (
            <div className="flex items-center gap-1 px-1.5 py-1 text-[11px]">
              <span className={`px-1.5 font-mono text-[10px] tabular-nums ${muted}`}>
                L{selectionRange.startLine}
                {selectionRange.endLine !== selectionRange.startLine ? `–${selectionRange.endLine}` : ""}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectionComposer("ask");
                  setSelectionDraft("");
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2 py-1 font-medium text-white hover:bg-sky-500 cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                <span>Ask Agent</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectionComposer("comment");
                  setSelectionDraft("");
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-medium cursor-pointer ${
                  dark
                    ? "border-white/10 bg-white/[0.05] hover:bg-white/[0.1]"
                    : "border-zinc-200 bg-zinc-50 hover:bg-zinc-100"
                }`}
              >
                <MessageSquarePlus className="h-3 w-3" />
                <span>Comment</span>
              </button>
              {onPinSelectionToChat && (
                <button
                  type="button"
                  title="Insert @file:line reference into chat composer"
                  onClick={() => {
                    const lineRef =
                      selectionRange.startLine === selectionRange.endLine
                        ? `L${selectionRange.startLine}`
                        : `L${selectionRange.startLine}-L${selectionRange.endLine}`;
                    onPinSelectionToChat(
                      `@${filePath}:${lineRef}\n\`\`\`\n${selectionRange.text.slice(0, 1200)}\n\`\`\`\n`,
                    );
                    setSelectionRange(null);
                  }}
                  className={`rounded-lg px-2 py-1 font-mono text-[10.5px] cursor-pointer ${
                    dark ? "hover:bg-white/10 text-zinc-300" : "hover:bg-zinc-100 text-zinc-700"
                  }`}
                >
                  @Chat
                </button>
              )}
              <button
                type="button"
                title="Copy @file:line reference"
                onClick={() => {
                  const ref = `@${filePath}:L${selectionRange.startLine}${
                    selectionRange.endLine !== selectionRange.startLine ? `-L${selectionRange.endLine}` : ""
                  }`;
                  void navigator.clipboard?.writeText(ref);
                  setCopiedRef(true);
                  window.setTimeout(() => setCopiedRef(false), 1200);
                }}
                className={`rounded p-1 cursor-pointer ${
                  dark ? "text-zinc-400 hover:bg-white/10" : "text-zinc-500 hover:bg-zinc-100"
                }`}
              >
                {copiedRef ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              </button>
              <button
                type="button"
                aria-label="Dismiss selection toolbar"
                onClick={() => {
                  setSelectionRange(null);
                  setSelectionComposer(null);
                }}
                className={`rounded p-1 cursor-pointer ${
                  dark ? "text-zinc-400 hover:bg-white/10" : "text-zinc-500 hover:bg-zinc-100"
                }`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const body = selectionDraft.trim();
                if (!body) return;
                if (selectionComposer === "ask") {
                  onAskAgentSelection?.({
                    filePath,
                    startLine: selectionRange.startLine,
                    endLine: selectionRange.endLine,
                    selectedText: selectionRange.text,
                    instruction: body,
                  });
                } else {
                  onAddComment?.({
                    filePath,
                    startLine: selectionRange.startLine,
                    endLine: selectionRange.endLine,
                    selectedSnippet: selectionRange.text.slice(0, 800),
                    body,
                    resolved: false,
                  });
                  setCommentsOpen(true);
                }
                setSelectionDraft("");
                setSelectionComposer(null);
                setSelectionRange(null);
              }}
              className="w-[330px] p-2.5 space-y-2 text-[11.5px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-semibold text-sky-400">
                  {selectionComposer === "ask" ? "Call Agent to Selection" : "Add Inline Review Comment"} ·{" "}
                  {filePath}:L{selectionRange.startLine}
                  {selectionRange.endLine !== selectionRange.startLine ? `–${selectionRange.endLine}` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectionComposer(null)}
                  className={`rounded p-0.5 cursor-pointer ${muted}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <input
                ref={selectionInputRef}
                type="text"
                value={selectionDraft}
                onChange={(e) => setSelectionDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setSelectionComposer(null);
                  }
                }}
                placeholder={
                  selectionComposer === "ask"
                    ? "What should Vinsin change or explain here?"
                    : "Write code review comment for these lines…"
                }
                className={`w-full rounded-lg border px-2.5 py-1.5 text-[11.5px] outline-none ${
                  dark
                    ? "border-white/12 bg-[#0B0C10] text-white"
                    : "border-zinc-200 bg-zinc-50 text-zinc-900"
                }`}
              />
              <div className="flex items-center justify-end gap-1.5">
                {selectionComposer === "comment" && onAskAgentSelection && (
                  <button
                    type="button"
                    disabled={!selectionDraft.trim()}
                    onClick={() => {
                      const body = selectionDraft.trim();
                      if (!body) return;
                      onAddComment?.({
                        filePath,
                        startLine: selectionRange.startLine,
                        endLine: selectionRange.endLine,
                        selectedSnippet: selectionRange.text.slice(0, 800),
                        body,
                        resolved: false,
                      });
                      onAskAgentSelection({
                        filePath,
                        startLine: selectionRange.startLine,
                        endLine: selectionRange.endLine,
                        selectedText: selectionRange.text,
                        instruction: `Address inline code comment: ${body}`,
                      });
                      setSelectionDraft("");
                      setSelectionComposer(null);
                      setSelectionRange(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[10.5px] font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-40 cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>Save &amp; Call Agent</span>
                  </button>
                )}
                <button
                  type="submit"
                  disabled={!selectionDraft.trim()}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
                >
                  <Send className="h-3 w-3" />
                  <span>{selectionComposer === "ask" ? "Run Agent" : "Save Comment"}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Main CodeMirror 6 Viewport */}
      <div ref={hostRef} className="min-h-0 flex-1 w-full overflow-hidden" />

      {/* Inline File Review Comments Drawer */}
      {commentsOpen && comments.length > 0 && (
        <div
          className={`max-h-40 shrink-0 overflow-y-auto border-t px-3 py-2 space-y-1.5 text-[11.5px] ${border} ${
            dark ? "bg-[#101218] text-zinc-200" : "bg-zinc-50 text-zinc-800"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-sky-400">
              Inline Comments on {filePath} ({comments.filter((c) => !c.resolved).length} open)
            </span>
            <div className="flex items-center gap-1.5">
              {allProjectCommentCount > 0 && onSendAllCommentsToAgent && (
                <button
                  type="button"
                  onClick={onSendAllCommentsToAgent}
                  className="inline-flex items-center gap-1 rounded bg-sky-600 px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-sky-500 cursor-pointer"
                >
                  <Sparkles className="h-2.5 w-2.5" />
                  <span>Send All Open ({allProjectCommentCount}) to Agent</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setCommentsOpen(false)}
                className={`rounded p-0.5 cursor-pointer ${muted}`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
          {comments.map((c) => (
            <div
              key={c.id}
              className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                c.resolved
                  ? "opacity-55 border-current/10"
                  : dark
                    ? "border-white/10 bg-[#161922]"
                    : "border-zinc-200 bg-white"
              }`}
            >
              <button
                type="button"
                onClick={() => scrollToLine(c.startLine, 1)}
                className="min-w-0 flex-1 text-left cursor-pointer"
              >
                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-sky-500/15 px-1.5 py-0.2 font-mono text-[10px] text-sky-300 tabular-nums">
                    L{c.startLine}
                    {c.endLine !== c.startLine ? `–${c.endLine}` : ""}
                  </span>
                  <span className={`font-medium ${c.resolved ? "line-through" : ""}`}>{c.body}</span>
                </div>
                {c.selectedSnippet && (
                  <div className={`mt-0.5 truncate font-mono text-[10px] ${muted}`}>
                    {c.selectedSnippet.trim().split("\n")[0]}
                  </div>
                )}
              </button>
              <div className="flex shrink-0 items-center gap-1">
                {!c.resolved && onAskAgentSelection && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskAgentSelection({
                        filePath: c.filePath,
                        startLine: c.startLine,
                        endLine: c.endLine,
                        selectedText: c.selectedSnippet,
                        instruction: `Address inline code comment: ${c.body}`,
                      })
                    }
                    className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                  >
                    Run Agent
                  </button>
                )}
                {onResolveComment && (
                  <button
                    type="button"
                    onClick={() => onResolveComment(c.id)}
                    className={`rounded px-1.5 py-0.5 text-[10px] cursor-pointer ${
                      dark ? "hover:bg-white/10 text-zinc-400" : "hover:bg-zinc-100 text-zinc-600"
                    }`}
                  >
                    {c.resolved ? "Reopen" : "Resolve"}
                  </button>
                )}
                {onDeleteComment && (
                  <button
                    type="button"
                    aria-label="Delete inline comment"
                    onClick={() => onDeleteComment(c.id)}
                    className="rounded p-1 text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Crisp IDE Status & Symbol Outline Bar */}
      <div
        className={`relative flex h-7 shrink-0 items-center justify-between gap-3 overflow-x-auto whitespace-nowrap [scrollbar-width:none] border-t px-3 font-mono text-[10.5px] ${border} ${
          dark ? "bg-[#0D0D10] text-[#8E939F]" : "bg-[#F8FAFC] text-zinc-600"
        }`}
      >
        <div className="flex shrink-0 items-center gap-3">
          {/* Diagnostics / Problems indicator */}
          <button
            type="button"
            onClick={() => {
              if (firstDiagLine) {
                scrollToLine(firstDiagLine, 1);
              } else if (viewRef.current) {
                openLintPanel(viewRef.current);
              }
            }}
            title={diagCount > 0 ? "Jump to first syntax diagnostic" : "0 syntax issues in current buffer"}
            className={`inline-flex items-center gap-1 cursor-pointer ${
              diagCount > 0
                ? dark
                  ? "text-amber-300 hover:text-amber-200"
                  : "text-amber-700 hover:text-amber-800"
                : dark
                  ? "text-emerald-400/90"
                  : "text-emerald-700"
            }`}
          >
            {diagCount > 0 ? (
              <AlertTriangle className="h-3 w-3 shrink-0" />
            ) : (
              <CheckCircle2 className="h-3 w-3 shrink-0" />
            )}
            <span className="tabular-nums">
              {diagCount} {diagCount === 1 ? "problem" : "problems"}
            </span>
          </button>

          {/* Symbol Outline Jump Popover Trigger */}
          {outlineSymbols.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setOutlineOpen((v) => !v)}
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 cursor-pointer transition-colors ${
                  outlineOpen
                    ? dark
                      ? "bg-white/10 text-white"
                      : "bg-black/10 text-zinc-950"
                    : "hover:text-current"
                }`}
              >
                <Code2 className="h-3 w-3 shrink-0" />
                <span>Outline ({outlineSymbols.length})</span>
              </button>

              {outlineOpen && (
                <div
                  role="menu"
                  aria-label="Symbol outline"
                  className={`absolute bottom-7 left-0 z-30 max-h-56 w-64 overflow-y-auto rounded-xl border p-1 shadow-2xl ${
                    dark
                      ? "border-white/[0.12] bg-[#14151B] text-[#E4E4E7]"
                      : "border-zinc-200 bg-white text-zinc-900"
                  }`}
                >
                  {outlineSymbols.map((sym, idx) => (
                    <button
                      key={`${sym.name}-${sym.line}-${idx}`}
                      type="button"
                      onClick={() => {
                        scrollToLine(sym.line, 1);
                        setOutlineOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] cursor-pointer ${
                        dark ? "hover:bg-white/[0.07]" : "hover:bg-black/[0.05]"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`rounded px-1 py-0.2 text-[9.5px] uppercase ${
                            sym.kind === "fn"
                              ? "bg-sky-500/15 text-sky-300"
                              : sym.kind === "class"
                                ? "bg-amber-500/15 text-amber-300"
                                : sym.kind === "route"
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : "bg-zinc-500/15 text-zinc-300"
                          }`}
                        >
                          {sym.kind}
                        </span>
                        <span className="truncate">{sym.name}</span>
                      </span>
                      <span className={`shrink-0 tabular-nums text-[10px] ${muted}`}>L{sym.line}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3 tabular-nums">
          {highlightedRange && (
            <span
              data-testid="cm-edited-range-badge"
              className={`inline-flex items-center gap-1 rounded px-1.5 py-px font-mono text-[10px] ${
                dark
                  ? "bg-[#4A84CC]/20 text-[#9CC0E6]"
                  : "bg-[#2563EB]/12 text-[#1E4F85]"
              }`}
            >
              <button
                type="button"
                onClick={() =>
                  scrollToLine(highlightedRange.startLine, 1, highlightedRange.endLine)
                }
                title="Scroll back to highlighted lines"
                className="cursor-pointer hover:underline"
              >
                {highlightedRange.endLine > highlightedRange.startLine
                  ? `Edited L${highlightedRange.startLine}–L${highlightedRange.endLine}`
                  : `Edited L${highlightedRange.startLine}`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setHighlightedRange(null);
                  const view = viewRef.current;
                  if (view) {
                    view.dispatch({ effects: setEditedRangeEffect.of(null) });
                  }
                }}
                title="Clear highlight"
                aria-label="Clear edited line highlight"
                className="inline-flex h-3.5 w-3.5 items-center justify-center rounded opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          )}
          <button
            type="button"
            onClick={() => openComposerForCurrentLineOrSelection("ask")}
            title="Call Vinsin Agent to current line or selection (⌘L)"
            className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 cursor-pointer"
          >
            <Sparkles className="h-3 w-3" />
            <span>Ask Agent (⌘L)</span>
          </button>
          <button
            type="button"
            onClick={() => openComposerForCurrentLineOrSelection("comment")}
            title="Add inline review comment on current line or selection"
            className="inline-flex items-center gap-1 hover:text-current cursor-pointer"
          >
            <MessageSquarePlus className="h-3 w-3" />
            <span className="hidden sm:inline">+ Comment</span>
          </button>
          {comments.length > 0 && (
            <button
              type="button"
              onClick={() => setCommentsOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.2 text-sky-300 cursor-pointer"
            >
              <MessageSquareText className="h-3 w-3" />
              <span>{comments.filter((c) => !c.resolved).length}/{comments.length}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setFindOpen(!findOpen)}
            className="hover:text-current cursor-pointer hidden sm:inline"
          >
            Find (⌘F)
          </button>
          <span>
            Ln {cursorInfo.line}, Col {cursorInfo.col}
          </span>
          <span className="hidden sm:inline">{totalLines} lines</span>
          <span>{languageLabelForPath(filePath)}</span>
          <span className="hidden md:inline">UTF-8</span>
        </div>
      </div>
    </div>
  );
}
