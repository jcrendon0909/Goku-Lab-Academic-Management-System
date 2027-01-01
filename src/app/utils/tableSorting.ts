export type SortDirection = "asc" | "desc";
export interface SortState {
  key: string;
  direction: SortDirection;
}

function normalizeSortValue(value: unknown): string | number {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? value : "";
  if (value instanceof Date) return value.getTime();
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "";
    // ISO dates and common YYYY-MM-DD values sort chronologically.
    if (/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(trimmed)) {
      const timestamp = Date.parse(trimmed);
      if (Number.isFinite(timestamp)) return timestamp;
    }
    // Numeric strings (including currency values) sort numerically.
    const numeric = Number(trimmed.replace(/[$,\s]/g, ""));
    if (Number.isFinite(numeric) && /[\d]/.test(trimmed)) return numeric;
    return trimmed.toLocaleLowerCase("es-MX");
  }
  return String(value).toLocaleLowerCase("es-MX");
}

export function sortRows<T>(
  rows: readonly T[],
  state: SortState | null,
  getValue: (row: T, key: string) => unknown = (row, key) =>
    (row as unknown as Record<string, unknown>)[key],
): T[] {
  if (!state) return [...rows];
  const direction = state.direction === "asc" ? 1 : -1;
  return [...rows].sort((left, right) => {
    const a = normalizeSortValue(getValue(left, state.key));
    const b = normalizeSortValue(getValue(right, state.key));
    if (a === b) return 0;
    if (a === "") return 1;
    if (b === "") return -1;
    if (typeof a === "number" && typeof b === "number") return (a - b) * direction;
    return String(a).localeCompare(String(b), "es-MX", {
      numeric: true,
      sensitivity: "base",
    }) * direction;
  });
}

export function nextSortState(current: SortState | null, key: string): SortState {
  return current?.key === key && current.direction === "asc"
    ? { key, direction: "desc" }
    : { key, direction: "asc" };
}
