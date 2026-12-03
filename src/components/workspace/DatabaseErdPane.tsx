"use client";

import { useState } from "react";
import { Check, Copy, Database, KeyRound, Link2 } from "lucide-react";
import { useCodingStore } from "@/src/lib/workspaceStore";

export function DatabaseErdPane() {
  const snapshot = useCodingStore((s) =>
    s.scrubIndex !== null && s.frames[s.scrubIndex]
      ? s.frames[s.scrubIndex].snapshot
      : s.live,
  );
  const setSchemaState = useCodingStore((s) => s.setSchemaState);
  const [copied, setCopied] = useState(false);

  const schema = snapshot.schemaState;
  if (!schema) {
    return (
      <div className="grid h-full place-items-center bg-[#09090B] text-[12px] text-zinc-500">
        Database ERD Studio activates in Demo 3 (Generative UI &amp; Schema Studio).
      </div>
    );
  }

  const selectedTable =
    schema.tables.find((t) => t.id === schema.selectedTableId) ?? schema.tables[0];

  // Collect FK edges
  const edges: Array<{ from: string; to: string; label: string }> = [];
  for (const table of schema.tables) {
    for (const col of table.columns) {
      if (col.fk) {
        edges.push({
          from: table.id,
          to: col.fk.table,
          label: `${table.name}.${col.name} → ${col.fk.table}.${col.fk.column}`,
        });
      }
    }
  }

  const relatedIds = new Set<string>([selectedTable.id]);
  for (const edge of edges) {
    if (edge.from === selectedTable.id || edge.to === selectedTable.id) {
      relatedIds.add(edge.from);
      relatedIds.add(edge.to);
    }
  }

  const copyDdl = () => {
    void navigator.clipboard?.writeText(selectedTable.ddl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="flex h-full flex-col bg-[#09090B]">
      {/* Header */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-white/8 bg-[#111113] px-3.5">
        <div className="flex items-center gap-2">
          <Database className="h-3.5 w-3.5 text-emerald-400" />
          <span className="text-[12px] font-semibold text-zinc-100">
            PostgreSQL 16 Schema Studio &amp; ERD
          </span>
        </div>
        <span className="font-mono text-[10.5px] text-zinc-400">
          Click any table to highlight foreign-key links &amp; SQL DDL
        </span>
      </div>

      {/* ERD Interactive Canvas */}
      <div className="relative flex-1 overflow-auto p-4 gyra-scroll">
        <div className="relative min-h-[300px] min-w-[540px] rounded-xl border border-white/8 bg-[#0C0C0F] p-5">
          {/* SVG FK connector lines */}
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            viewBox="0 0 640 320"
            preserveAspectRatio="none"
          >
            {edges.map((edge, idx) => {
              const fromT = schema.tables.find((t) => t.id === edge.from);
              const toT = schema.tables.find((t) => t.id === edge.to);
              if (!fromT || !toT) return null;
              const isHighlighted =
                edge.from === selectedTable.id || edge.to === selectedTable.id;
              const x1 = fromT.x + 100;
              const y1 = fromT.y + 42;
              const x2 = toT.x + 100;
              const y2 = toT.y + 42;
              const cx = (x1 + x2) / 2;
              return (
                <path
                  key={idx}
                  d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={isHighlighted ? "#38BDF8" : "rgba(255,255,255,0.14)"}
                  strokeWidth={isHighlighted ? 2.2 : 1.2}
                  strokeDasharray={isHighlighted ? undefined : "4 4"}
                />
              );
            })}
          </svg>

          {/* Table cards */}
          <div className="relative z-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
            {schema.tables.map((table) => {
              const isSelected = table.id === selectedTable.id;
              const isRelated = relatedIds.has(table.id);
              return (
                <button
                  key={table.id}
                  type="button"
                  onClick={() =>
                    setSchemaState((p) => (p ? { ...p, selectedTableId: table.id } : p))
                  }
                  className={`text-left rounded-lg border transition-all cursor-pointer overflow-hidden ${
                    isSelected
                      ? "border-sky-400 bg-[#12161D] shadow-[0_0_0_1px_rgba(56,189,248,0.3)]"
                      : isRelated
                        ? "border-sky-500/35 bg-[#111113]"
                        : "border-white/8 bg-[#111113] opacity-60 hover:opacity-90"
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-white/8 bg-[#16161B] px-3 py-2">
                    <span className="font-mono text-[11.5px] font-semibold text-zinc-100">
                      {table.name}
                    </span>
                    <span className="font-mono text-[9.5px] text-zinc-500 tabular-nums">
                      {table.rowCount}
                    </span>
                  </div>
                  <div className="divide-y divide-white/[0.04] px-3 py-1.5 font-mono text-[10.5px]">
                    {table.columns.map((col) => (
                      <div
                        key={col.name}
                        className="flex items-center justify-between gap-2 py-1"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {col.pk ? (
                            <KeyRound className="h-3 w-3 text-amber-400 shrink-0" />
                          ) : col.fk ? (
                            <Link2 className="h-3 w-3 text-sky-400 shrink-0" />
                          ) : (
                            <span className="h-1.5 w-1.5 rounded-full bg-zinc-700 shrink-0 ml-0.5" />
                          )}
                          <span className="truncate text-zinc-200">{col.name}</span>
                        </div>
                        <span className="shrink-0 text-[9.5px] text-zinc-500">
                          {col.type}
                        </span>
                      </div>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active FK relationships pill strip */}
          <div className="relative z-10 mt-4 flex flex-wrap gap-1.5">
            {edges
              .filter(
                (e) => e.from === selectedTable.id || e.to === selectedTable.id,
              )
              .map((edge, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] text-sky-200"
                >
                  <Link2 className="h-2.5 w-2.5" />
                  {edge.label}
                </span>
              ))}
          </div>
        </div>
      </div>

      {/* Generated SQL DDL panel */}
      <div className="shrink-0 border-t border-white/10 bg-[#0C0C0E]">
        <div className="flex items-center justify-between border-b border-white/8 px-3.5 py-1.5">
          <span className="font-mono text-[10.5px] text-zinc-300">
            Generated SQL DDL — <span className="text-sky-300">{selectedTable.name}</span>
          </span>
          <button
            type="button"
            onClick={copyDdl}
            className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied SQL" : "Copy SQL"}
          </button>
        </div>
        <pre className="max-h-40 overflow-auto p-3.5 font-mono text-[11px] leading-5 text-emerald-200/90 gyra-scroll">
          {selectedTable.ddl}
        </pre>
      </div>
    </div>
  );
}
