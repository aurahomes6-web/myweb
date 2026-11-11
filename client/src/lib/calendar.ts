import {
  addDays as addDaysToDate,
  daysInMonth,
  firstWeekday,
  fromISODate,
  toISODate,
} from './date'

/**
 * Pure date helpers for the Admin Block Dates calendar. Everything works on
 * local wall-clock ISO keys (YYYY-MM-DD) so the day a date shows as is never
 * shifted by UTC conversion.
 */

/** First day of the month containing `date`, at local midnight. */
export function monthStart(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

/** Inclusive last day of the month containing `date`. */
export function monthEnd(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0)
}

/** Shift a month anchor by `amount` months, normalising to the first of month. */
export function addMonths(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1)
}

/** True when two month anchors point at the same calendar month. */
export function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()
}

/** "November 2026". */
export function formatMonthYear(date: Date): string {
  return date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
}

/**
 * Cells for one month grid, Sunday-first. Leading/trailing padding days are
 * `null`; every other entry is an ISO date key. The array length is a multiple
 * of 7.
 */
export function buildMonthGrid(month: Date): Array<string | null> {
  const cells: Array<string | null> = []
  const lead = firstWeekday(month)
  for (let i = 0; i < lead; i += 1) cells.push(null)
  const total = daysInMonth(month)
  for (let day = 1; day <= total; day += 1) {
    cells.push(toISODate(new Date(month.getFullYear(), month.getMonth(), day)))
  }
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}

/** Inclusive list of ISO date keys between two keys (empty when start > end). */
export function enumerateDates(start: string, end: string): string[] {
  if (!start || !end || start > end) return []
  const dates: string[] = []
  let cursor = fromISODate(start)
  const last = fromISODate(end)
  while (cursor.getTime() <= last.getTime()) {
    dates.push(toISODate(cursor))
    cursor = addDaysToDate(cursor, 1)
  }
  return dates
}

/** Inclusive containment test that tolerates either selection order. */
export function isWithinSelection(
  selectionStart: string | null,
  selectionEnd: string | null,
  date: string
): boolean {
  if (!selectionStart || !selectionEnd) return false
  const lo = selectionStart <= selectionEnd ? selectionStart : selectionEnd
  const hi = selectionStart <= selectionEnd ? selectionEnd : selectionStart
  return date >= lo && date <= hi
}

/** "12 Nov 2026" for a single day, or "12 – 15 Nov 2026" for a range. */
export function formatSelectionLabel(start: string, end: string): string {
  const from = fromISODate(start)
  const to = fromISODate(end)
  const startText = from.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  if (start === end) return startText
  const endText = to.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  return `${startText} → ${endText}`
}
