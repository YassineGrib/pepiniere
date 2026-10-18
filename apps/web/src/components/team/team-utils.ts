import type { TeamRow } from "./team-types"

export interface TeamFilters {
  role: "all" | string
  status: "all" | "active" | "pending"
}

export const DEFAULT_TEAM_FILTERS: TeamFilters = { role: "all", status: "all" }

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "U"
  if (parts.length === 1) {
    const first = parts[0]
    return first ? first.slice(0, 2).toUpperCase() : "U"
  }
  const first = parts[0]
  const second = parts[1]
  const c1 = first ? first[0] : ""
  const c2 = second ? second[0] : ""
  return (c1 + c2).toUpperCase() || "U"
}

const AVATAR_COLORS = [
  "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  "bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300",
  "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  "bg-cyan-100 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300",
]

/** Same name always gets the same colour. */
export function getAvatarColor(name: string): string {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  const color = AVATAR_COLORS[hash % AVATAR_COLORS.length]
  return color || "bg-muted text-muted-foreground"
}

export function applyTeamFilters(
  rows: TeamRow[],
  search: string,
  filters: TeamFilters
): TeamRow[] {
  const query = search.trim().toLowerCase()

  return rows.filter((row) => {
    const matchesSearch =
      !query ||
      [row.name, row.email, row.role].join(" ").toLowerCase().includes(query)

    const matchesRole = filters.role === "all" || row.role === filters.role
    const matchesStatus =
      filters.status === "all" || row.status === filters.status

    return matchesSearch && matchesRole && matchesStatus
  })
}

export function formatTeamDate(iso: string): string {
  if (!iso) return "—"
  try {
    const date = new Date(iso)
    if (isNaN(date.getTime())) return iso
    return new Intl.DateTimeFormat("fr-FR", {
      dateStyle: "medium",
    }).format(date)
  } catch {
    return iso
  }
}
