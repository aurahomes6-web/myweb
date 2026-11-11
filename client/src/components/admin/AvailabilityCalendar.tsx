import type { AdminCalendarDay, AdminCalendarDayStatus } from '@/types/admin'
import { cn } from '@/lib/cn'
import { WEEKDAYS } from '@/lib/date'
import { buildMonthGrid, formatMonthYear, isWithinSelection } from '@/lib/calendar'

interface DayDescriptor {
  status: AdminCalendarDayStatus
  label: string
  short: string
}

/**
 * Human-readable status for a date. The colour is never the only signal — every
 * cell carries this text in its `title`/`aria-label` too.
 */
export function describeDay(day: AdminCalendarDay | undefined, date: string, today: string): DayDescriptor {
  if (!day) {
    return date < today
      ? { status: 'past', label: 'Past date', short: 'Past' }
      : { status: 'available', label: 'Available', short: 'Available' }
  }
  switch (day.status) {
    case 'booked':
      if (day.booking) {
        return { status: 'booked', label: `Booked — ${day.booking.code} (${day.booking.status})`, short: 'Booked' }
      }
      return {
        status: 'booked',
        label: `Booked — Airbnb ${day.airbnb?.reservationNumber ?? 'reservation'}`,
        short: 'Booked',
      }
    case 'blocked':
      return { status: 'blocked', label: 'Manually blocked', short: 'Blocked' }
    case 'past':
      return { status: 'past', label: 'Past date', short: 'Past' }
    default:
      return { status: 'available', label: 'Available', short: 'Available' }
  }
}

const STATUS_TONE: Record<AdminCalendarDayStatus, string> = {
  available:
    'bg-emerald-500/15 text-emerald-50 ring-1 ring-emerald-400/30 hover:bg-emerald-500/30 hover:ring-emerald-300/60',
  booked: 'bg-red-500/15 text-red-50 ring-1 ring-red-400/30 hover:bg-red-500/25 hover:ring-red-300/60',
  blocked:
    'bg-orange-500/20 text-orange-50 ring-1 ring-orange-400/35 hover:bg-orange-500/35 hover:ring-orange-300/70',
  past: 'bg-surface-100/30 text-text-muted/50 ring-1 ring-surface-300/20 hover:bg-surface-100/50',
}

interface AvailabilityCalendarProps {
  month: Date
  days: Map<string, AdminCalendarDay>
  today: string
  selectionStart: string | null
  selectionEnd: string | null
  hoverDate: string | null
  activeDate: string | null
  onSelect: (date: string) => void
  onHover: (date: string | null) => void
}

export function AvailabilityCalendar({
  month,
  days,
  today,
  selectionStart,
  selectionEnd,
  hoverDate,
  activeDate,
  onSelect,
  onHover,
}: AvailabilityCalendarProps) {
  const cells = buildMonthGrid(month)
  // The hover preview only matters once a start date exists and no end yet.
  const previewEnd =
    selectionStart && (!selectionEnd || selectionEnd === selectionStart) && hoverDate
      ? hoverDate
      : selectionEnd

  return (
    <section
      className="rounded-card border border-surface-300/40 bg-surface-50/40 p-3 sm:p-4"
      aria-label={`Availability for ${formatMonthYear(month)}`}
    >
      <h3 className="mb-3 text-center font-display text-sm font-bold tracking-wide text-text-primary">
        {formatMonthYear(month)}
      </h3>
      <div className="grid grid-cols-7 gap-1" role="row">
        {WEEKDAYS.map((label) => (
          <div
            key={label}
            className="pb-1 text-center text-[10px] font-semibold uppercase tracking-[0.12em] text-text-muted"
            aria-hidden="true"
          >
            {label.slice(0, 1)}
            <span className="hidden sm:inline">{label.slice(1)}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1" role="grid">
        {cells.map((date, index) => {
          if (!date) {
            return <div key={`blank-${index}`} className="aspect-square" aria-hidden="true" />
          }
          const day = days.get(date)
          const descriptor = describeDay(day, date, today)
          const selected = isWithinSelection(selectionStart, previewEnd, date)
          const isEndpoint = date === selectionStart || date === previewEnd
          const isActive = date === activeDate
          const isoDate = new Date(`${date}T00:00:00`)
          const readable = isoDate.toLocaleDateString('en-GB', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })

          return (
            <button
              key={date}
              type="button"
              onClick={() => onSelect(date)}
              onMouseEnter={() => onHover(date)}
              onMouseLeave={() => onHover(null)}
              onFocus={() => onHover(date)}
              onBlur={() => onHover(null)}
              aria-label={`${readable}, ${descriptor.label}${selected ? ', selected' : ''}`}
              aria-pressed={selected}
              data-date={date}
              data-status={descriptor.status}
              title={`${readable} — ${descriptor.label}`}
              className={cn(
                'relative flex aspect-square min-h-9 w-full items-center justify-center rounded-xl text-sm font-semibold transition-all duration-150',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-bright',
                STATUS_TONE[descriptor.status],
                selected && !isEndpoint && 'bg-purple/25 ring-purple/40',
                isEndpoint && 'bg-purple/50 text-ink ring-2 ring-purple-bright',
                isActive && 'ring-2 ring-cyan-bright'
              )}
            >
              <span className="tabular-nums">{Number(date.slice(8, 10))}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

const LEGEND_ITEMS: Array<{ status: AdminCalendarDayStatus | 'neutral'; label: string; dot: string }> = [
  { status: 'available', label: 'Available', dot: 'bg-emerald-400' },
  { status: 'booked', label: 'Booked (AURA HOMES booking or Airbnb)', dot: 'bg-red-400' },
  { status: 'blocked', label: 'Manually blocked', dot: 'bg-orange-400' },
  { status: 'neutral', label: 'Past / not selectable', dot: 'bg-surface-400' },
]

export function CalendarLegend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-2" aria-label="Calendar legend">
      {LEGEND_ITEMS.map((item) => (
        <li key={item.status} className="flex items-center gap-2 text-xs text-text-secondary">
          <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', item.dot)} aria-hidden="true" />
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  )
}
