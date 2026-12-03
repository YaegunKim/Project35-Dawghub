// Pure helpers for the Schedule tab's semester tag — a stable, sortable id like
// "2026-FALL" stamped onto ClassEntry.semester. Deliberately separate from
// search-uga-classes/handler.ts's defaultTerm() even though both use the same
// month-boundary rule: that one picks which SOC catalog CSV to fetch, this one
// tags the user's own personal schedule — different concepts that happen to
// share a heuristic.

export const SEMESTER_TERMS = ['SPRING', 'SUMMER', 'FALL'] as const
export type SemesterTerm = (typeof SEMESTER_TERMS)[number]

const TERM_ORDER: Record<SemesterTerm, number> = { SPRING: 0, SUMMER: 1, FALL: 2 }

const SEMESTER_ID_PATTERN = /^(\d{4})-(SPRING|SUMMER|FALL)$/

export function buildSemesterId(year: number, term: SemesterTerm): string {
  return `${year}-${term}`
}

// UGA's academic year never crosses a calendar-year boundary within one term
// (Fall Aug-Dec, Spring Jan-May, Summer Jun-Jul), so the date's own calendar
// year is always right — no year adjustment needed, unlike a Jan-start academic
// calendar would require.
export function currentSemesterId(date: Date = new Date()): string {
  const month = date.getUTCMonth() + 1
  const year = date.getUTCFullYear()
  const term: SemesterTerm = month >= 8 ? 'FALL' : month >= 6 ? 'SUMMER' : 'SPRING'
  return buildSemesterId(year, term)
}

function parseSemesterId(id: string): { year: number; term: SemesterTerm } | null {
  const match = SEMESTER_ID_PATTERN.exec(id)
  if (!match) return null
  return { year: Number(match[1]), term: match[2] as SemesterTerm }
}

// Malformed ids (e.g. corrupted localStorage) sort last rather than throwing,
// since selectedSemester/addedSemesters round-trip through localStorage.
export function compareSemesterIds(a: string, b: string): number {
  const parsedA = parseSemesterId(a)
  const parsedB = parseSemesterId(b)
  if (!parsedA && !parsedB) return a.localeCompare(b)
  if (!parsedA) return 1
  if (!parsedB) return -1
  if (parsedA.year !== parsedB.year) return parsedA.year - parsedB.year
  return TERM_ORDER[parsedA.term] - TERM_ORDER[parsedB.term]
}

export function formatSemesterId(id: string, t: (key: string, options?: Record<string, unknown>) => string): string {
  const parsed = parseSemesterId(id)
  if (!parsed) return id
  const term = t(`schedule.semester.terms.${parsed.term}`)
  return t('schedule.semester.label', { year: parsed.year, term })
}
