import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Clock, Loader2, MessageCircle, Moon } from 'lucide-react'
import Button from '@/components/ui/Button'
import { formatDurationHours, formatIndiaTime } from '@/lib/date'
import { formatINR } from '@/lib/money'
import {
  CheckInCheckoutApiError,
  fetchCheckInCheckoutSettings,
  submitCheckInCheckoutRequest,
} from '@/services/checkInCheckout'
import type {
  BookingResponse,
  CheckInCheckoutRequestResult,
  CheckInCheckoutSettingsInfo,
} from '@/types'

interface Props {
  booking: BookingResponse
}

/**
 * Post-booking early check-in / late checkout request card.
 *
 * It only renders for a CONFIRMED normal booking whose payment was not rejected,
 * i.e. after a successful booking — never during initial booking/payment. The
 * server re-validates the booking and primary phone, ignores any client price
 * and returns the WhatsApp click-to-chat message for the configured admin
 * number. Submitting never changes dates, status, timings or payment amount.
 */
export function CheckInCheckoutRequest({ booking }: Props) {
  const eligible = booking.status === 'CONFIRMED' && booking.paymentStatus !== 'REJECTED'
  const [settings, setSettings] = useState<CheckInCheckoutSettingsInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [earlyId, setEarlyId] = useState('')
  const [lateId, setLateId] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<CheckInCheckoutRequestResult | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (!eligible) return
    let active = true
    setLoading(true)
    fetchCheckInCheckoutSettings()
      .then((next) => {
        if (active) setSettings(next)
      })
      .catch(() => {
        if (active) setLoadError('Optional early check-in / late checkout is unavailable right now.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [eligible])

  const earlyOptions = useMemo(() => settings?.earlyCheckInOptions ?? [], [settings])
  const lateOptions = useMemo(() => settings?.lateCheckoutOptions ?? [], [settings])
  const canOfferEarly = Boolean(settings?.earlyCheckInEnabled) && earlyOptions.length > 0
  const canOfferLate = Boolean(settings?.lateCheckoutEnabled) && lateOptions.length > 0

  const early = useMemo(
    () => earlyOptions.find((option) => option.id === earlyId) ?? null,
    [earlyOptions, earlyId]
  )
  const late = useMemo(
    () => lateOptions.find((option) => option.id === lateId) ?? null,
    [lateOptions, lateId]
  )
  const totalPaise = (early?.pricePaise ?? 0) + (late?.pricePaise ?? 0)

  if (!eligible || dismissed) return null
  if (loading) {
    return (
      <div className="card-surface flex items-center justify-center gap-3 rounded-panel p-6 text-sm text-text-muted">
        <Loader2 size={16} className="animate-spin" /> Loading optional timings…
      </div>
    )
  }
  if (loadError || !settings || (!canOfferEarly && !canOfferLate)) return null

  async function handleSubmit() {
    if (!earlyId && !lateId) {
      setError('Choose early check-in, late checkout, or both.')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const next = await submitCheckInCheckoutRequest(booking.code, {
        primaryPhone: booking.primaryPhone,
        earlyCheckInOptionId: earlyId || null,
        lateCheckoutOptionId: lateId || null,
        note: note.trim() || null,
      })
      setResult(next)
      if (next.whatsAppUrl) {
        window.open(next.whatsAppUrl, '_blank', 'noopener,noreferrer')
      }
    } catch (submitError) {
      setError(
        submitError instanceof CheckInCheckoutApiError
          ? submitError.message
          : 'We could not submit your request. Please try again or contact AURA HOMES.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="card-surface rounded-panel p-6 sm:p-7">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber/30 to-cyan/20 text-amber-bright">
          <Clock size={18} />
        </div>
        <div>
          <h2 className="font-display text-base font-semibold text-text-primary">
            Early check-in or late checkout
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-text-muted">
            Standard check-in is{' '}
            <span className="font-semibold text-text-primary">
              {formatIndiaTime(settings.standardCheckInTime)} IST
            </span>{' '}
            and checkout is{' '}
            <span className="font-semibold text-text-primary">
              {formatIndiaTime(settings.standardCheckOutTime)} IST
            </span>
            . Request extra time below — it is subject to availability and admin confirmation.
          </p>
        </div>
      </div>

      {result ? (
        <div className="mt-5 rounded-2xl border border-cyan/35 bg-cyan/10 p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-text-primary">
            <CheckCircle2 size={16} className="text-cyan-bright" /> Request submitted
          </p>
          <p className="mt-2 text-sm leading-relaxed text-text-secondary">
            Your request for{' '}
            <span className="font-semibold text-text-primary">
              {formatINR(result.request.totalPricePaise)}
            </span>{' '}
            has been prepared on WhatsApp. Send it to AURA HOMES to complete the
            request. This is not an approval — the extra time depends on availability
            and admin confirmation. Your booking dates, standard timings, status and
            payment stay unchanged.
          </p>
          {result.whatsAppUrl && (
            <a
              href={result.whatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex items-center gap-2 rounded-full border border-cyan/40 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-cyan-bright transition-colors hover:bg-cyan/10"
            >
              <MessageCircle size={13} /> Open WhatsApp again
            </a>
          )}
        </div>
      ) : (
        <>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {canOfferEarly && (
              <label className="flex flex-col gap-1.5 rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                  <Clock size={12} className="text-cyan-bright" /> Early check-in
                </span>
                <select
                  value={earlyId}
                  onChange={(event) => setEarlyId(event.target.value)}
                  className="rounded-xl border border-surface-300/70 bg-surface-100/60 px-3 py-2.5 text-sm text-text-primary outline-none focus:border-purple/50 focus:ring-2 focus:ring-purple/20"
                >
                  <option value="">No early check-in</option>
                  {earlyOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label} · {formatDurationHours(option.durationMinutes)} ·{' '}
                      {formatINR(option.pricePaise)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {canOfferLate && (
              <label className="flex flex-col gap-1.5 rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                  <Moon size={12} className="text-magenta-bright" /> Late checkout
                </span>
                <select
                  value={lateId}
                  onChange={(event) => setLateId(event.target.value)}
                  className="rounded-xl border border-surface-300/70 bg-surface-100/60 px-3 py-2.5 text-sm text-text-primary outline-none focus:border-purple/50 focus:ring-2 focus:ring-purple/20"
                >
                  <option value="">No late checkout</option>
                  {lateOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label} · {formatDurationHours(option.durationMinutes)} ·{' '}
                      {formatINR(option.pricePaise)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <label className="mt-4 flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
              Note (optional)
            </span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={500}
              rows={2}
              placeholder="Flight arrival time, planned checkout, or anything our team should know"
              className="w-full resize-y rounded-xl border border-surface-300/70 bg-surface-100/50 px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted/60 outline-none focus:border-purple/50 focus:ring-2 focus:ring-purple/20"
            />
          </label>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-300/50 bg-surface-100/40 px-4 py-3">
            <span className="text-sm text-text-secondary">Estimated extra charge</span>
            <span className="text-base font-semibold text-text-primary">{formatINR(totalPaise)}</span>
          </div>

          <p className="mt-3 text-[11px] leading-relaxed text-text-muted">
            This is a request, not automatic approval. Extra time is subject to
            availability and admin confirmation. Your booking dates, standard timings,
            status and payment amount will not change when you submit.
          </p>

          {error && (
            <p role="alert" className="mt-3 text-sm text-magenta-bright">
              {error}
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => void handleSubmit()}
              disabled={submitting || (!earlyId && !lateId)}
            >
              {submitting ? <Loader2 size={14} className="animate-spin" /> : <MessageCircle size={14} />}
              {submitting ? 'Preparing…' : 'Request on WhatsApp'}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setDismissed(true)} disabled={submitting}>
              Skip for now
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
