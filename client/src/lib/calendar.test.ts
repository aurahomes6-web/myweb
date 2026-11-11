import { describe, expect, it } from 'vitest'
import {
  addMonths,
  buildMonthGrid,
  enumerateDates,
  formatMonthYear,
  formatSelectionLabel,
  isSameMonth,
  isWithinSelection,
  monthEnd,
  monthStart,
} from '@/lib/calendar'
import { daysInMonth, firstWeekday, toISODate } from '@/lib/date'

/**
 * The Block Dates calendar identifies every day by a local YYYY-MM-DD key. These
 * helpers build the grid and the selection range, so a day must never shift or
 * disappear regardless of the browser timezone.
 */

describe('monthStart / monthEnd', () => {
  it('snaps to the first and last local day of the month', () => {
    const anchor = new Date(2026, 10, 11, 18, 45) // 11 Nov 2026, evening
    expect(toISODate(monthStart(anchor))).toBe('2026-11-01')
    expect(toISODate(monthEnd(anchor))).toBe('2026-11-30')
  })

  it('handles a leap February', () => {
    expect(toISODate(monthEnd(new Date(2024, 1, 10)))).toBe('2024-02-29')
    expect(toISODate(monthEnd(new Date(2025, 1, 10)))).toBe('2025-02-28')
  })
})

describe('addMonths', () => {
  it('moves forward and backward, normalising to the first of month', () => {
    const nov = new Date(2026, 10, 11)
    expect(toISODate(addMonths(nov, 1))).toBe('2026-12-01')
    expect(toISODate(addMonths(nov, -1))).toBe('2026-10-01')
  })

  it('rolls across a year boundary', () => {
    expect(toISODate(addMonths(new Date(2026, 11, 20), 1))).toBe('2027-01-01')
    expect(toISODate(addMonths(new Date(2026, 0, 5), -1))).toBe('2025-12-01')
  })
})

describe('isSameMonth', () => {
  it('compares the year and month only', () => {
    expect(isSameMonth(new Date(2026, 10, 1), new Date(2026, 10, 30))).toBe(true)
    expect(isSameMonth(new Date(2026, 10, 1), new Date(2026, 11, 1))).toBe(false)
    expect(isSameMonth(new Date(2026, 10, 1), new Date(2027, 10, 1))).toBe(false)
  })
})

describe('formatMonthYear', () => {
  it('renders a readable month heading', () => {
    expect(formatMonthYear(new Date(2026, 10, 1))).toBe('November 2026')
    expect(formatMonthYear(new Date(2027, 0, 1))).toBe('January 2027')
  })
})

describe('buildMonthGrid', () => {
  it('pads the start with the leading weekday and ends on a full week', () => {
    const month = new Date(2026, 10, 1) // November 2026
    const cells = buildMonthGrid(month)
    const lead = firstWeekday(month)

    expect(cells.length % 7).toBe(0)
    expect(cells.slice(0, lead).every((cell) => cell === null)).toBe(true)
    expect(cells[lead]).toBe('2026-11-01')
  })

  it('contains exactly one entry per real day, in order', () => {
    const month = new Date(2026, 1, 1) // February 2026 (28 days)
    const real = buildMonthGrid(month).filter((cell): cell is string => cell !== null)

    expect(real).toHaveLength(daysInMonth(month))
    expect(real[0]).toBe('2026-02-01')
    expect(real[real.length - 1]).toBe('2026-02-28')
  })
})

describe('enumerateDates', () => {
  it('lists every day inclusively', () => {
    expect(enumerateDates('2026-11-12', '2026-11-15')).toEqual([
      '2026-11-12',
      '2026-11-13',
      '2026-11-14',
      '2026-11-15',
    ])
  })

  it('returns a single day when both ends match', () => {
    expect(enumerateDates('2026-11-12', '2026-11-12')).toEqual(['2026-11-12'])
  })

  it('crosses a month boundary without gaps', () => {
    expect(enumerateDates('2026-11-30', '2026-12-02')).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ])
  })

  it('returns an empty list for a missing or reversed range', () => {
    expect(enumerateDates('', '2026-11-15')).toEqual([])
    expect(enumerateDates('2026-11-15', '')).toEqual([])
    expect(enumerateDates('2026-11-15', '2026-11-12')).toEqual([])
  })
})

describe('isWithinSelection', () => {
  it('is inclusive of both endpoints', () => {
    expect(isWithinSelection('2026-11-12', '2026-11-15', '2026-11-12')).toBe(true)
    expect(isWithinSelection('2026-11-12', '2026-11-15', '2026-11-15')).toBe(true)
    expect(isWithinSelection('2026-11-12', '2026-11-15', '2026-11-13')).toBe(true)
  })

  it('excludes days outside the range', () => {
    expect(isWithinSelection('2026-11-12', '2026-11-15', '2026-11-11')).toBe(false)
    expect(isWithinSelection('2026-11-12', '2026-11-15', '2026-11-16')).toBe(false)
  })

  it('tolerates a reversed selection order', () => {
    expect(isWithinSelection('2026-11-15', '2026-11-12', '2026-11-13')).toBe(true)
  })

  it('is false until both ends exist', () => {
    expect(isWithinSelection(null, '2026-11-15', '2026-11-13')).toBe(false)
    expect(isWithinSelection('2026-11-12', null, '2026-11-13')).toBe(false)
    expect(isWithinSelection(null, null, '2026-11-13')).toBe(false)
  })
})

describe('formatSelectionLabel', () => {
  it('shows a single readable day when start and end match', () => {
    expect(formatSelectionLabel('2026-11-12', '2026-11-12')).toBe('12 Nov 2026')
  })

  it('shows a range with both readable ends', () => {
    expect(formatSelectionLabel('2026-11-12', '2026-11-15')).toBe('12 Nov 2026 → 15 Nov 2026')
  })
})
