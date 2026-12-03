import { describe, expect, it } from 'vitest'
import { buildSemesterId, compareSemesterIds, currentSemesterId, formatSemesterId } from './semester'

describe('currentSemesterId', () => {
  it('resolves Aug-Dec to FALL', () => {
    expect(currentSemesterId(new Date('2026-08-01T00:00:00Z'))).toBe('2026-FALL')
    expect(currentSemesterId(new Date('2026-12-15T00:00:00Z'))).toBe('2026-FALL')
  })

  it('resolves Jun-Jul to SUMMER', () => {
    expect(currentSemesterId(new Date('2026-06-01T00:00:00Z'))).toBe('2026-SUMMER')
    expect(currentSemesterId(new Date('2026-07-31T00:00:00Z'))).toBe('2026-SUMMER')
  })

  it('resolves Jan-May to SPRING', () => {
    expect(currentSemesterId(new Date('2026-01-01T00:00:00Z'))).toBe('2026-SPRING')
    expect(currentSemesterId(new Date('2026-05-31T00:00:00Z'))).toBe('2026-SPRING')
  })
})

describe('buildSemesterId', () => {
  it('joins year and term', () => {
    expect(buildSemesterId(2027, 'SPRING')).toBe('2027-SPRING')
  })
})

describe('compareSemesterIds', () => {
  it('sorts by year first', () => {
    expect(compareSemesterIds('2026-FALL', '2027-SPRING')).toBeLessThan(0)
  })

  it('sorts SPRING < SUMMER < FALL within the same year', () => {
    expect(compareSemesterIds('2026-SPRING', '2026-SUMMER')).toBeLessThan(0)
    expect(compareSemesterIds('2026-SUMMER', '2026-FALL')).toBeLessThan(0)
    expect(compareSemesterIds('2026-FALL', '2026-SPRING')).toBeGreaterThan(0)
  })

  it('returns 0 for identical ids', () => {
    expect(compareSemesterIds('2026-FALL', '2026-FALL')).toBe(0)
  })

  it('sorts malformed ids last rather than throwing', () => {
    expect(compareSemesterIds('not-a-semester', '2026-FALL')).toBeGreaterThan(0)
    expect(compareSemesterIds('2026-FALL', 'not-a-semester')).toBeLessThan(0)
  })
})

describe('formatSemesterId', () => {
  const en = (key: string, options?: Record<string, unknown>) => {
    const terms: Record<string, string> = { SPRING: 'Spring', SUMMER: 'Summer', FALL: 'Fall' }
    if (key.startsWith('schedule.semester.terms.')) return terms[key.split('.').pop() as string]
    if (key === 'schedule.semester.label') return `${options?.term} ${options?.year}`
    return key
  }

  it('formats using the provided translator', () => {
    expect(formatSemesterId('2026-FALL', en)).toBe('Fall 2026')
  })

  it('falls back to the raw id when malformed', () => {
    expect(formatSemesterId('garbage', en)).toBe('garbage')
  })
})
