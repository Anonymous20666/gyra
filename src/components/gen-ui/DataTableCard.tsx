"use client";

import { useMemo, useState } from "react";
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  Table2,
} from "lucide-react";
import type { DataTableBlock, DataTableRow } from "@/src/lib/demoTypes";

type SortField = "company" | "mrr" | "seats" | "signupDate";

const STATUS_STYLE: Record<DataTableRow["status"], string> = {
  Active: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  Expanded: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  Trial: "border-zinc-500/30 bg-zinc-500/10 text-zinc-300",
  "At Risk": "border-rose-500/30 bg-rose-500/10 text-rose-300",
};

export function DataTableCard({ block }: { block: DataTableBlock }) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("All");
  const [sortField, setSortField] = useState<SortField>("mrr");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(0);
  const [exported, setExported] = useState(false);

  const pageSize = 4;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return block.rows
      .filter((r) => {
        if (statusFilter !== "All" && r.status !== statusFilter) return false;
        if (!q) return true;
        return (
          r.company.toLowerCase().includes(q) ||
          r.plan.toLowerCase().includes(q) ||
          r.region.toLowerCase().includes(q) ||
          r.status.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const dir = sortDir === "asc" ? 1 : -1;
        if (sortField === "mrr") return (a.mrr - b.mrr) * dir;
        if (sortField === "seats") return (a.seats - b.seats) * dir;
        return a[sortField].localeCompare(b[sortField]) * dir;
      });
  }, [block.rows, query, statusFilter, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const visibleRows = filtered.slice(safePage * pageSize, safePage * pageSize + pageSize);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("desc");
    }
  };

  const handleExportCsv = () => {
    const header = "Company,Plan,MRR (USD),Seats,Status,Signup Date,Region";
    const body = filtered
      .map(
        (r) =>
          `"${r.company}",${r.plan},${r.mrr},${r.seats},"${r.status}",${r.signupDate},${r.region}`,
      )
      .join("\n");
    const blob = new Blob([`${header}\n${body}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "gyra-q4-enterprise-signups.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setExported(true);
    setTimeout(() => setExported(false), 2000);
  };

  return (
    <div className="rounded-lg border border-white/10 bg-[#111113] overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Table2 className="h-3.5 w-3.5 text-sky-400 shrink-0" />
            <h4 className="text-[12.5px] font-semibold text-zinc-100 truncate">
              {block.title}
            </h4>
          </div>
          <p className="text-[11px] text-zinc-500 mt-0.5">{block.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 rounded border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.09] transition-colors cursor-pointer"
        >
          <Download className="h-3 w-3" />
          {exported ? "Exported CSV" : "Export CSV"}
        </button>
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] bg-[#0C0C0E] px-3 py-2">
        <div className="relative flex-1 min-w-[140px]">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Filter accounts, plan, region..."
            className="w-full rounded border border-white/8 bg-[#09090B] py-1 pl-7 pr-2 text-[11.5px] text-zinc-200 placeholder:text-zinc-600 outline-none focus:border-sky-500/60"
          />
        </div>
        <div className="flex items-center gap-1">
          {["All", "Active", "Expanded", "At Risk"].map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => {
                setStatusFilter(status);
                setPage(0);
              }}
              className={`rounded px-2 py-1 text-[10.5px] font-medium transition-colors ${
                statusFilter === status
                  ? "bg-white/10 text-white"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[11.5px]">
          <thead>
            <tr className="border-b border-white/8 bg-[#0D0D10] text-[10.5px] font-medium text-zinc-400">
              <th className="px-3 py-2">
                <button
                  type="button"
                  onClick={() => toggleSort("company")}
                  className="inline-flex items-center gap-1 hover:text-zinc-200"
                >
                  Account <ArrowUpDown className="h-2.5 w-2.5" />
                </button>
              </th>
              <th className="px-2.5 py-2">Plan</th>
              <th className="px-2.5 py-2 text-right">
                <button
                  type="button"
                  onClick={() => toggleSort("mrr")}
                  className="inline-flex items-center gap-1 hover:text-zinc-200"
                >
                  MRR <ArrowUpDown className="h-2.5 w-2.5" />
                </button>
              </th>
              <th className="px-2.5 py-2 text-right">
                <button
                  type="button"
                  onClick={() => toggleSort("seats")}
                  className="inline-flex items-center gap-1 hover:text-zinc-200"
                >
                  Seats <ArrowUpDown className="h-2.5 w-2.5" />
                </button>
              </th>
              <th className="px-3 py-2">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">
                  No accounts match your filter.
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => (
                <tr key={row.id} className="hover:bg-white/[0.025] transition-colors">
                  <td className="px-3 py-2">
                    <div className="font-medium text-zinc-200">{row.company}</div>
                    <div className="font-mono text-[10px] text-zinc-500">
                      {row.region} · {row.signupDate}
                    </div>
                  </td>
                  <td className="px-2.5 py-2 font-mono text-[10.5px] text-zinc-400">
                    {row.plan}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono text-zinc-100 tabular-nums">
                    ${row.mrr.toLocaleString()}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono text-zinc-400 tabular-nums">
                    {row.seats}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] ${STATUS_STYLE[row.status]}`}
                    >
                      {row.status}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="flex items-center justify-between border-t border-white/8 bg-[#0C0C0E] px-3 py-1.5 text-[10.5px] text-zinc-500">
        <span className="font-mono tabular-nums">
          {filtered.length} accounts · Page {safePage + 1}/{totalPages}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={safePage === 0}
            aria-label="Previous page"
            className="rounded border border-white/8 p-1 hover:bg-white/[0.06] disabled:opacity-35"
          >
            <ChevronLeft className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            disabled={safePage >= totalPages - 1}
            aria-label="Next page"
            className="rounded border border-white/8 p-1 hover:bg-white/[0.06] disabled:opacity-35"
          >
            <ChevronRight className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
