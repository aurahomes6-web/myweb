import { useEffect, useMemo, useState } from 'react'
import {
  CalendarX2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  Trash2,
  X,
} from 'lucide-react'
import type {
  AdminBookingDateBlock,
  AdminCalendarDay,
} from '@/types/admin'
import { useAdminProperties } from '@/hooks/useAdminProperties'
import {
  AdminApiError,
  createAdminBookingDateBlock,
  deleteAdminBookingDateBlock,
  fetchAdminBookingDateBlocks,
  fetchAdminCalendarAvailability,
} from '@/services/admin'
import { ErrorBanner, Field } from '@/components/admin/AdminFormControls'
import { AvailabilityCalendar, CalendarLegend } from '@/components/admin/AvailabilityCalendar'
import Button from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { formatDayMonthYear, today as todayDate, toISODate } from '@/lib/date'
import {
  addMonths,
  enumerateDates,
  formatSelectionLabel,
  monthEnd,
  monthStart,
} from '@/lib/calendar'

const DAY_LABELS: Record<AdminCalendarDay['status'], string> = {
  available: 'Available',
  booked: 'Booked',
  blocked: 'Manually blocked',
  past: 'Past',
}

export function BlockDatesTab() {
  const { properties, status: propertiesStatus, error: propertiesError } = useAdminProperties()
  const [propertyId, setPropertyId] = useState('')
  const selectedPropertyId = propertyId || properties[0]?.id || ''

  const [currentMonth, setCurrentMonth] = useState(() => monthStart(todayDate()))
  const [daysMap, setDaysMap] = useState<Map<string, AdminCalendarDay>>(new Map())
  const [blocks, setBlocks] = useState<AdminBookingDateBlock[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  const [selectionStart, setSelectionStart] = useState<string | null>(null)
  const [selectionEnd, setSelectionEnd] = useState<string | null>(null)
  const [phase, setPhase] = useState<'idle' | 'started' | 'complete'>('idle')
  const [hoverDate, setHoverDate] = useState<string | null>(null)
  const [activeDate, setActiveDate] = useState<string | null>(null)

  const today = toISODate(todayDate())
  const windowFrom = toISODate(monthStart(currentMonth))
  const windowTo = toISODate(monthEnd(addMonths(currentMonth, 1)))
  const secondMonth = addMonths(currentMonth, 1)

  useEffect(() => {
    if (!selectedPropertyId) return
    let active = true
    setLoading(true)
    setError(null)
    Promise.all([
      fetchAdminCalendarAvailability(selectedPropertyId, windowFrom, windowTo),
      fetchAdminBookingDateBlocks(selectedPropertyId),
    ])
      .then(([availability, propertyBlocks]) => {
        if (!active) return
        setDaysMap(new Map(availability.days.map((day) => [day.date, day])))
        setBlocks(propertyBlocks)
      })
      .catch((err) => {
        if (!active) return
        setError(
          err instanceof AdminApiError
            ? err.message
            : 'Failed to load calendar availability. Please try again.'
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [selectedPropertyId, windowFrom, windowTo, reloadToken])

  const rangeDates = useMemo(
    () => enumerateDates(selectionStart ?? '', selectionEnd ?? ''),
    [selectionStart, selectionEnd]
  )

  function statusOf(date: string): AdminCalendarDay['status'] {
    const day = daysMap.get(date)
    if (day) return day.status
    return date < today ? 'past' : 'available'
  }

  const rangeHasUnavailable = rangeDates.some((date) => statusOf(date) !== 'available')

  const canBlock = Boolean(
    selectedPropertyId &&
      selectionStart &&
      selectionEnd &&
      rangeDates.length > 0 &&
      !rangeHasUnavailable &&
      !saving
  )

  function clearSelection() {
    setSelectionStart(null)
    setSelectionEnd(null)
    setPhase('idle')
    setHoverDate(null)
  }

  function handlePropertyChange(nextId: string) {
    setPropertyId(nextId)
    clearSelection()
    setActiveDate(null)
    setNotice(null)
    setError(null)
  }

  function handleMonthChange(delta: number) {
    setCurrentMonth((month) => addMonths(month, delta))
  }

  function handleGoToToday() {
    setCurrentMonth(monthStart(todayDate()))
  }

  function handleSelectDate(date: string) {
    const day = daysMap.get(date)
    const status = day?.status ?? (date < today ? 'past' : 'available')

    if (status !== 'available') {
      setActiveDate(date)
      return
    }

    setActiveDate(null)
    setNotice(null)

    if (phase !== 'started' || !selectionStart) {
      setSelectionStart(date)
      setSelectionEnd(date)
      setPhase('started')
      return
    }

    if (date === selectionStart) {
      setPhase('complete')
      return
    }

    const start = date < selectionStart ? date : selectionStart
    const end = date < selectionStart ? selectionStart : date
    setSelectionStart(start)
    setSelectionEnd(end)
    setPhase('complete')
  }

  async function handleBlockSelected() {
    if (!canBlock || !selectionStart || !selectionEnd) return
    const start = selectionStart
    const end = selectionEnd
    setSaving(true)
    setError(null)
    setNotice(null)
    try {
      await createAdminBookingDateBlock(selectedPropertyId, { startDate: start, endDate: end })
      setNotice(`Blocked ${formatSelectionLabel(start, end)} for normal bookings.`)
      clearSelection()
      setActiveDate(null)
      setReloadToken((token) => token + 1)
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to block these dates. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  async function handleUnblock(block: { id: string; startDate: string; endDate: string }) {
    if (!selectedPropertyId) return
    const confirmed = window.confirm(
      `Remove the manual block from ${block.startDate} to ${block.endDate}?`
    )
    if (!confirmed) return
    setSaving(true)
    setError(null)
    setNotice(null)
    try {
      await deleteAdminBookingDateBlock(selectedPropertyId, block.id)
      setNotice(`Removed the manual block from ${block.startDate} to ${block.endDate}.`)
      setActiveDate(null)
      setReloadToken((token) => token + 1)
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to remove the date block. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const activeDay = activeDate ? daysMap.get(activeDate) : undefined
  const selectedProperty = properties.find((property) => property.id === selectedPropertyId)

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-magenta-bright">Block Dates</p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
          NORMAL BOOKING CALENDAR
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-text-muted">
          See every date&apos;s real availability and click to block or unblock dates for AURA HOMES direct
          bookings. Manual blocks never affect Airbnb reservations.
        </p>
      </div>

      {propertiesError && <ErrorBanner message={propertiesError} />}
      {error && <ErrorBanner message={error} />}
      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100"
        >
          <CheckCircle2 size={16} aria-hidden="true" />
          {notice}
        </div>
      )}

      <div className="card-surface flex flex-col gap-5 rounded-panel p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <Field label="Property" className="sm:max-w-xs">
            <select
              value={selectedPropertyId}
              onChange={(event) => handlePropertyChange(event.target.value)}
              disabled={propertiesStatus !== 'ready' || saving}
              aria-label="Property"
              className="select-glass w-full rounded-xl border border-surface-300/70 bg-surface-100/50 px-4 py-2.5 text-sm text-text-primary outline-none focus:border-purple/50"
            >
              {properties.map((property) => (
                <option key={property.id} value={property.id}>
                  {property.name}
                </option>
              ))}
            </select>
          </Field>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleMonthChange(-1)}
              aria-label="Previous month"
              className="grid h-10 w-10 place-items-center rounded-full border border-surface-300/60 text-text-primary transition-colors hover:bg-surface-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-bright"
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleGoToToday}
              className="rounded-full border border-surface-300/60 px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-text-secondary transition-colors hover:bg-surface-100/60 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-bright"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => handleMonthChange(1)}
              aria-label="Next month"
              className="grid h-10 w-10 place-items-center rounded-full border border-surface-300/60 text-text-primary transition-colors hover:bg-surface-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-bright"
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-text-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading availability…
          </div>
        ) : (
          <div className="relative">
            <div className="grid gap-4 md:grid-cols-2">
              <AvailabilityCalendar
                month={currentMonth}
                days={daysMap}
                today={today}
                selectionStart={selectionStart}
                selectionEnd={selectionEnd}
                hoverDate={hoverDate}
                activeDate={activeDate}
                onSelect={handleSelectDate}
                onHover={setHoverDate}
              />
              <div className="hidden md:block">
                <AvailabilityCalendar
                  month={secondMonth}
                  days={daysMap}
                  today={today}
                  selectionStart={selectionStart}
                  selectionEnd={selectionEnd}
                  hoverDate={hoverDate}
                  activeDate={activeDate}
                  onSelect={handleSelectDate}
                  onHover={setHoverDate}
                />
              </div>
            </div>
            {saving && (
              <div className="absolute inset-0 grid place-items-center rounded-card bg-surface/50 backdrop-blur-sm">
                <Loader2 size={22} className="animate-spin text-purple-bright" aria-label="Saving" />
              </div>
            )}
          </div>
        )}

        <CalendarLegend />
      </div>

      {/* Selection summary + actions (below the calendar on every breakpoint). */}
      <div className="card-surface rounded-panel p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Lock size={16} className="text-orange-300" aria-hidden="true" />
          <h2 className="font-display text-base font-bold text-text-primary">Block selected dates</h2>
        </div>

        {selectionStart && selectionEnd ? (
          <div className="mt-3 flex flex-col gap-3">
            <p className="text-sm text-text-secondary">
              Selected:{' '}
              <span className="font-semibold text-text-primary">
                {formatSelectionLabel(selectionStart, selectionEnd)}
              </span>{' '}
              <span className="text-text-muted">
                ({rangeDates.length} {rangeDates.length === 1 ? 'day' : 'days'})
              </span>
            </p>
            {rangeHasUnavailable && (
              <p className="text-xs text-magenta-bright" role="alert">
                This range includes dates that are already booked or blocked. Choose a fully available range.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                size="sm"
                onClick={() => void handleBlockSelected()}
                disabled={!canBlock}
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />}
                Block selected dates
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={clearSelection} disabled={saving}>
                Clear selection
              </Button>
            </div>
          </div>
        ) : (
          <p className="mt-3 text-sm text-text-muted">
            Click an available (green) date to start a selection. Click a second date to choose a range, then
            confirm below.
          </p>
        )}
      </div>

      {/* Click-to-inspect panel: booking / Airbnb / manual block details. */}
      {activeDate && (
        <div className="card-surface rounded-panel p-5 sm:p-6" aria-live="polite">
          <div className="flex items-start justify-between gap-3">
            <h2 className="font-display text-base font-bold text-text-primary">{formatDayMonthYear(activeDate)}</h2>
            <button
              type="button"
              onClick={() => setActiveDate(null)}
              aria-label="Close date details"
              className="grid h-8 w-8 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface-100/60 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-bright"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          {!activeDay || activeDay.status === 'available' ? (
            <p className="mt-2 text-sm text-text-secondary">This date is available.</p>
          ) : activeDay.status === 'past' ? (
            <p className="mt-2 text-sm text-text-secondary">This is a past date and cannot be blocked.</p>
          ) : activeDay.status === 'blocked' && activeDay.block ? (
            <div className="mt-2 flex flex-col gap-3">
              <p className="text-sm text-text-secondary">
                Manually blocked from{' '}
                <span className="font-semibold text-text-primary">{activeDay.block.startDate}</span> to{' '}
                <span className="font-semibold text-text-primary">{activeDay.block.endDate}</span>.
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void handleUnblock(activeDay.block!)}
                disabled={saving}
              >
                <Trash2 size={14} /> Unblock these dates
              </Button>
            </div>
          ) : activeDay.status === 'booked' ? (
            activeDay.booking ? (
              <div className="mt-2 flex flex-col gap-1.5 text-sm text-text-secondary">
                <p>
                  <span className="font-semibold text-text-primary">AURA HOMES booking</span> — {DAY_LABELS.booked}
                </p>
                <p>Booking ID: <span className="font-mono text-text-primary">{activeDay.booking.code}</span></p>
                <p>Status: <span className="text-text-primary">{activeDay.booking.status}</span></p>
                <p>
                  Dates: {activeDay.booking.checkIn} → {activeDay.booking.checkOut}
                </p>
                <p className="text-xs text-text-muted">
                  Bookings are managed from the Bookings tab and cannot be removed here.
                </p>
              </div>
            ) : activeDay.airbnb ? (
              <div className="mt-2 flex flex-col gap-1.5 text-sm text-text-secondary">
                <p>
                  <span className="font-semibold text-text-primary">Airbnb reservation</span> — booked
                </p>
                <p>
                  Reservation: <span className="font-mono text-text-primary">{activeDay.airbnb.reservationNumber}</span>
                </p>
                <p>Status: <span className="text-text-primary">{activeDay.airbnb.status}</span></p>
                <p>
                  Dates: {activeDay.airbnb.checkIn} → {activeDay.airbnb.checkOut}
                </p>
                <p className="text-xs text-text-muted">
                  Airbnb reservations are managed from the Airbnb tab and are never changed here.
                </p>
              </div>
            ) : (
              <p className="mt-2 text-sm text-text-secondary">This date is already booked.</p>
            )
          ) : null}
        </div>
      )}

      {/* Manual blocks list — the existing Block Dates management surface. */}
      <div className="card-surface rounded-panel p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <CalendarX2 size={18} className="text-orange-300" aria-hidden="true" />
          <h2 className="font-display text-lg font-bold text-text-primary">
            Manual blocks{selectedProperty ? ` — ${selectedProperty.name}` : ''}
          </h2>
        </div>
        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-text-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading…
          </div>
        ) : blocks.length === 0 ? (
          <p className="py-6 text-sm text-text-muted">No manual blocks for this property.</p>
        ) : (
          <ul className="mt-4 flex flex-col gap-2">
            {blocks.map((block) => (
              <li
                key={block.id}
                className={cn(
                  'flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-400/25 bg-orange-500/10 px-4 py-3 text-sm'
                )}
              >
                <span className="text-text-primary">
                  {block.startDate} → {block.endDate}
                </span>
                <button
                  type="button"
                  onClick={() => void handleUnblock(block)}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-200 transition-colors hover:text-orange-100 disabled:opacity-50"
                  aria-label={`Remove block ${block.startDate} to ${block.endDate}`}
                >
                  <Trash2 size={13} aria-hidden="true" /> Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
