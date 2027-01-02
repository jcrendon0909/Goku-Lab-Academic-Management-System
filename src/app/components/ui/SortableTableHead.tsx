import React from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { SortState } from "../../utils/tableSorting";

interface SortableTableHeadProps {
  label: React.ReactNode;
  sortKey: string;
  sortState: SortState | null;
  onSort: (key: string) => void;
  className?: string;
  align?: "left" | "center" | "right";
}

export function SortableTableHead({
  label,
  sortKey,
  sortState,
  onSort,
  className = "",
  align = "left",
}: SortableTableHeadProps) {
  const active = sortState?.key === sortKey;
  const Icon = active
    ? sortState?.direction === "asc" ? ArrowUp : ArrowDown
    : ArrowUpDown;
  return (
    <th
      scope="col"
      aria-sort={active
        ? sortState?.direction === "asc" ? "ascending" : "descending"
        : "none"}
      className={className}
    >
      <button
        type="button"
        className={`gl-sort-trigger ${align === "right" ? "justify-end" : align === "center" ? "justify-center" : "justify-start"}`}
        onClick={() => onSort(sortKey)}
        aria-label={`Ordenar por ${typeof label === "string" ? label : sortKey}`}
      >
        <span>{label}</span>
        <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 opacity-80" />
      </button>
    </th>
  );
}
