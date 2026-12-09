import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  CalendarX2,
  CheckCircle2,
  Clock,
  ImageOff,
  Loader2,
  MessageCircle,
  Minus,
  Moon,
  Plus,
  Quote,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react'
import { cn } from '@/lib/cn'
import { formatDurationHours, formatIndiaTime, formatShortDate } from '@/lib/date'
import { formatINR } from '@/lib/money'
import { isValidUtr, normalizeUtr } from '@/lib/upi'
import { PaymentDetails } from '@/components/booking/PaymentDetails'
import { usePaymentSettings } from '@/services/paymentSettings'
import { fetchCheckInCheckoutSettings } from '@/services/checkInCheckout'
import {
  acceptAddOnQuote,
  AddOnApiError,
  fetchAddOns,
  lookupAddOnOrder,
  submitAddOnOrder,
  submitAddOnQuotePayment,
  verifyAddOnBooking,
} from '@/services/addOns'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import type {
  AddOnBookingSummary,
  AddOnInfo,
  AddOnOrderInfo,
  AddOnSubmissionResult,
  CheckInCheckoutSettingsInfo,
} from '@/types'

/**
 * Public Add-ons page.
 *
 * Flow:
 *   1. Browse the live catalogue, extra-time options and custom requirements
 *      immediately. No Booking ID or phone is needed to look around.
 *   2. At checkout, verify the Booking ID + primary phone against the database
 *      (the existing secure ownership check). Nothing from the browser is
 *      trusted; catalogue prices and the final total are recomputed server-side.
 *   3. Pay the server-calculated priced total via the existing dynamic UPI
 *      settings and submit the UTR. Custom-only requests ask for a quotation
 *      and never show a fabricated payment amount.
 *   4. The saved order is shown before WhatsApp is opened. The WhatsApp link is
 *      built by the server from the persisted order.
 *
 * Selections survive moving between the browse and checkout steps. Submitting
 * never changes the booking's dates, payment or confirmation status.
 */

const MAX_QTY_FALLBACK = 20
const MAX_CUSTOM_REQUIREMENTS = 1000

type VerifyState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; summary: AddOnBookingSummary }
  | { kind: 'error'; message: string }

type SubmitState =
  | { kind: 'idle' }
  | { kind: 'submitting' }
  | { kind: 'error'; message: string }

type Step = 'choose' | 'checkout'

function StatusPill({
  tone,
  children,
}: {
  tone: 'cyan' | 'amber' | 'magenta' | 'neutral'
  children: React.ReactNode
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em]',
        tone === 'cyan' && 'bg-cyan/15 text-cyan-bright',
        tone === 'amber' && 'bg-amber/15 text-amber-bright',
        tone === 'magenta' && 'bg-magenta/15 text-magenta-bright',
        tone === 'neutral' && 'bg-surface-300/40 text-text-muted'
      )}
    >
      {children}
    </span>
  )
}

function paymentTone(status: string | null): 'cyan' | 'amber' | 'magenta' | 'neutral' {
  if (status === 'ACCEPTED') return 'cyan'
  if (status === 'REJECTED') return 'magenta'
  if (status === 'PENDING') return 'amber'
  return 'neutral'
}

function paymentLabel(status: string | null): string {
  if (status === 'ACCEPTED') return 'Payment verified'
  if (status === 'REJECTED') return 'Payment declined'
  if (status === 'PENDING') return 'Payment verification pending'
  return 'No payment due'
}

function serviceTone(status: string): 'cyan' | 'amber' | 'magenta' | 'neutral' {
  if (status === 'APPROVED' || status === 'COMPLETED') return 'cyan'
  if (status === 'REJECTED') return 'magenta'
  if (status === 'IN_PROGRESS') return 'amber'
  return 'neutral'
}

function serviceLabel(status: string): string {
  return status.replaceAll('_', ' ').toLowerCase()
}

function quoteLabel(status: string): string {
  return status.replaceAll('_', ' ').toLowerCase()
}

function QuoteStatusCard({
  order,
  phone,
  onUpdated,
}: {
  order: AddOnOrderInfo
  phone: string
  onUpdated: (order: AddOnOrderInfo) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [utr, setUtr] = useState('')
  const [utrError, setUtrError] = useState<string | null>(null)
  const { settings } = usePaymentSettings()

  if (!order.requiresQuotation) return null

  async function handleAccept() {
    setBusy(true)
    setError(null)
    try {
      onUpdated(await acceptAddOnQuote(order.reference, phone))
    } catch (acceptError) {
      setError(
        acceptError instanceof AddOnApiError
          ? acceptError.message
          : 'We could not accept the quotation. Please try again.'
      )
    } finally {
      setBusy(false)
    }
  }

  async function handlePay() {
    const normalized = normalizeUtr(utr)
    if (!isValidUtr(normalized)) {
      setUtrError('Enter the 12–22 character UTR from your quotation payment.')
      return
    }
    setBusy(true)
    setError(null)
    setUtrError(null)
    try {
      onUpdated(await submitAddOnQuotePayment(order.reference, phone, normalized))
      setUtr('')
    } catch (payError) {
      setError(
        payError instanceof AddOnApiError
          ? payError.message
          : 'We could not submit the quotation payment. Please try again.'
      )
    } finally {
      setBusy(false)
    }
  }

  const awaitingQuote = order.quoteStatus === 'REQUESTED'
  const quoted = order.quoteStatus === 'QUOTED'
  const accepted = order.quoteStatus === 'ACCEPTED'
  const paid = order.quotePaymentStatus === 'ACCEPTED'

  return (
    <div className="card-surface flex flex-col rounded-panel p-6 sm:p-7">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-purple/30 to-cyan/20 text-purple-bright">
          <Quote size={18} />
        </div>
        <div>
          <h2 className="font-display text-base font-semibold text-text-primary">
            Custom requirements quotation
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-text-muted">
            Your “Other requirements” are handled as a separate quotation. They are
            never included in the priced add-ons total.
          </p>
        </div>
        <div className="ml-auto">
          <StatusPill tone={quoted ? 'amber' : accepted || paid ? 'cyan' : 'neutral'}>
            {quoteLabel(order.quoteStatus)}
          </StatusPill>
        </div>
      </div>

      {order.customRequirements && (
        <div className="mt-5 rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
            Your requirements
          </p>
          <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-text-secondary">
            {order.customRequirements}
          </p>
        </div>
      )}

      {awaitingQuote && (
        <p className="mt-4 text-sm leading-relaxed text-text-muted">
          AURA HOMES is reviewing your requirements. You will see the quotation
          amount here once it is ready — no payment has been taken for them yet.
        </p>
      )}

      {order.quoteAmountPaise > 0 && (
        <div className="mt-5 rounded-2xl border border-surface-300/50 bg-surface-100/40 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-text-secondary">Quotation amount</span>
            <span className="text-lg font-semibold text-text-primary">
              {formatINR(order.quoteAmountPaise)}
            </span>
          </div>
          {order.quoteMessage && (
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-text-secondary">
              {order.quoteMessage}
            </p>
          )}
          {order.quotePaymentStatus && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <StatusPill tone={paymentTone(order.quotePaymentStatus)}>
                {paymentLabel(order.quotePaymentStatus)}
              </StatusPill>
              {order.quotePaymentRejectionMessage && (
                <span className="text-xs text-magenta-bright">
                  {order.quotePaymentRejectionMessage}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {quoted && order.quoteAmountPaise > 0 && (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleAccept()}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-purple via-magenta to-cyan px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink shadow-glow-purple disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
            {busy ? 'Accepting…' : 'Accept quotation'}
          </button>
          <span className="text-xs text-text-muted">
            Accepting does not charge you; it unlocks the UPI payment step.
          </span>
        </div>
      )}

      {accepted && order.quoteAmountPaise > 0 && !paid && (
        <div className="mt-5">
          {order.quotePaymentStatus === 'PENDING' ? (
            <p className="rounded-2xl border border-amber/35 bg-amber/10 p-4 text-sm text-text-secondary">
              Your quotation payment is awaiting AURA HOMES verification. The
              reference you submitted is stored securely against this request.
            </p>
          ) : (
            <>
              <PaymentDetails settings={settings} />
              <div className="card-surface mt-4 rounded-panel p-5">
                <label
                  htmlFor="quote-utr"
                  className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.14em] text-text-secondary"
                >
                  <ShieldCheck size={13} className="text-cyan-bright" /> Quotation UTR
                </label>
                <input
                  id="quote-utr"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="e.g. 408216918253"
                  value={utr}
                  onChange={(event) => {
                    setUtr(event.target.value)
                    if (utrError) setUtrError(null)
                    if (error) setError(null)
                  }}
                  className={cn(
                    'input-glass w-full px-4 py-3 font-mono text-sm text-text-primary placeholder:text-text-muted/50',
                    utrError && 'border-magenta/70'
                  )}
                />
                {utrError && (
                  <p role="alert" className="mt-2 text-xs text-magenta-bright">
                    {utrError}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => void handlePay()}
                  disabled={busy}
                  className="mt-3 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-purple via-magenta to-cyan px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink shadow-glow-purple disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  {busy ? 'Submitting…' : 'Submit quotation payment'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {paid && (
        <p className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-cyan-bright">
          <CheckCircle2 size={15} /> Quotation payment verified
        </p>
      )}

      {error && (
        <p role="alert" className="mt-4 text-sm text-magenta-bright">
          {error}
        </p>
      )}
    </div>
  )
}

function SavedOrderCard({
  result,
  phone,
  onUpdated,
}: {
  result: AddOnSubmissionResult
  phone: string
  onUpdated: (order: AddOnOrderInfo) => void
}) {
  const order = result.order
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col gap-6"
    >
      <div className="card-surface rounded-panel p-6 sm:p-7">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan/30 to-purple/20 text-cyan-bright">
            <CheckCircle2 size={21} />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold text-text-primary">
              Request saved
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-text-muted">
              Your add-on request has been stored. Review the saved confirmation
              below, then send it to AURA HOMES on WhatsApp.
            </p>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
              Payment reference
            </p>
            <p className="mt-1 font-mono text-sm font-semibold text-text-primary">
              {order.reference}
            </p>
          </div>
          <div className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
              Booking ID
            </p>
            <p className="mt-1 font-mono text-sm font-semibold text-text-primary">
              {order.bookingCode}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <StatusPill tone={paymentTone(order.totalPaise > 0 ? order.paymentStatus : null)}>
            {order.totalPaise > 0 ? paymentLabel(order.paymentStatus) : 'No payment due'}
          </StatusPill>
          <StatusPill tone={serviceTone(order.serviceStatus)}>
            Service: {serviceLabel(order.serviceStatus)}
          </StatusPill>
          {order.requiresQuotation && (
            <StatusPill tone={order.quoteStatus === 'QUOTED' ? 'amber' : 'neutral'}>
              Quote: {quoteLabel(order.quoteStatus)}
            </StatusPill>
          )}
        </div>

        <div className="mt-5 overflow-hidden rounded-2xl border border-surface-300/50">
          {order.items.length === 0 ? (
            <p className="p-4 text-sm text-text-muted">
              No priced add-ons selected. Your request is a custom quotation only.
            </p>
          ) : (
            <ul className="divide-y divide-surface-300/40">
              {order.items.map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-4 p-4">
                  <div>
                    <p className="text-sm font-semibold text-text-primary">
                      {item.name}
                      {item.quantity > 1 && (
                        <span className="ml-1.5 text-xs font-normal text-text-muted">
                          × {item.quantity}
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-text-muted">
                      {item.category ?? (item.kind === 'CATALOGUE' ? 'Add-on' : 'Stay timing')}
                      {item.durationMinutes
                        ? ` · ${formatDurationHours(item.durationMinutes)}`
                        : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-semibold text-text-primary">
                    {formatINR(item.lineTotalPaise)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {order.itemsTotalPaise > 0 && (
          <div className="mt-3 flex items-center justify-between rounded-2xl border border-surface-300/50 bg-surface-100/40 px-4 py-3 text-sm">
            <span className="text-text-secondary">Priced add-ons total</span>
            <span className="font-semibold text-text-primary">
              {formatINR(order.itemsTotalPaise)}
            </span>
          </div>
        )}

        {order.customRequirements && (
          <div className="mt-4 rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
              Other requirements (quotation required)
            </p>
            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-text-secondary">
              {order.customRequirements}
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
              These are not included in the priced total above. AURA HOMES will
              review availability and share a separate quotation.
            </p>
          </div>
        )}

        <div className="mt-5 rounded-2xl border border-cyan/25 bg-cyan/10 p-4">
          <p className="text-[11px] leading-relaxed text-text-secondary">
            This is a request, not an approval. Add-ons and extra time are subject
            to availability and admin confirmation. Your booking dates, status and
            original booking payment remain unchanged.
          </p>
        </div>
      </div>

      <div className="card-surface rounded-panel p-6 sm:p-7">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan/30 to-purple/20 text-cyan-bright">
            <MessageCircle size={18} />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-text-primary">
              Send request to WhatsApp
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-text-muted">
              The message below is saved with your request and is built by the server
              from your booking, add-ons, payment reference and requirements.
            </p>
          </div>
        </div>
        <pre className="mt-5 max-h-80 overflow-auto rounded-2xl border border-surface-300/50 bg-surface-100/40 p-5 font-mono text-xs leading-relaxed text-text-secondary">
          {result.whatsAppMessage}
        </pre>
        {result.whatsAppUrl ? (
          <a
            href={result.whatsAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-purple via-magenta to-cyan bg-[length:200%_100%] bg-left px-7 py-3.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink shadow-glow-purple transition-all duration-300 hover:bg-right hover:shadow-glow-magenta"
          >
            <Send size={14} /> Send Request to WhatsApp
          </a>
        ) : (
          <p className="mt-5 text-xs leading-relaxed text-text-muted">
            WhatsApp is not configured right now. Your request is saved — contact
            AURA HOMES and our team will assist you.
          </p>
        )}
      </div>

      <QuoteStatusCard order={order} phone={phone} onUpdated={onUpdated} />
    </motion.div>
  )
}

function ExistingOrderCard({
  result,
  phone,
  onUpdated,
}: {
  result: AddOnSubmissionResult
  phone: string
  onUpdated: (order: AddOnOrderInfo) => void
}) {
  const order = result.order
  return (
    <div className="flex flex-col gap-6">
      <div className="card-surface rounded-panel p-6 sm:p-7">
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-purple/30 to-cyan/20 text-purple-bright">
            <Sparkles size={20} />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold text-text-primary">
              Add-on request already submitted
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-text-muted">
              One request per booking. You can review its status and quotation here.
            </p>
          </div>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
              Payment reference
            </p>
            <p className="mt-1 font-mono text-sm font-semibold text-text-primary">
              {order.reference}
            </p>
          </div>
          <div className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
              Booking ID
            </p>
            <p className="mt-1 font-mono text-sm font-semibold text-text-primary">
              {order.bookingCode}
            </p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <StatusPill tone={paymentTone(order.totalPaise > 0 ? order.paymentStatus : null)}>
            {order.totalPaise > 0 ? paymentLabel(order.paymentStatus) : 'No payment due'}
          </StatusPill>
          <StatusPill tone={serviceTone(order.serviceStatus)}>
            Service: {serviceLabel(order.serviceStatus)}
          </StatusPill>
          {order.requiresQuotation && (
            <StatusPill tone={order.quoteStatus === 'QUOTED' ? 'amber' : 'neutral'}>
              Quote: {quoteLabel(order.quoteStatus)}
            </StatusPill>
          )}
        </div>

        {order.items.length > 0 && (
          <div className="mt-5 overflow-hidden rounded-2xl border border-surface-300/50">
            <ul className="divide-y divide-surface-300/40">
              {order.items.map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-4 p-4">
                  <div>
                    <p className="text-sm font-semibold text-text-primary">
                      {item.name}
                      {item.quantity > 1 && (
                        <span className="ml-1.5 text-xs font-normal text-text-muted">
                          × {item.quantity}
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-text-muted">
                      {item.category ?? 'Add-on'}
                      {item.durationMinutes
                        ? ` · ${formatDurationHours(item.durationMinutes)}`
                        : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-semibold text-text-primary">
                    {formatINR(item.lineTotalPaise)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {order.paymentRejectionMessage && (
          <p className="mt-4 rounded-2xl border border-magenta/35 bg-magenta/10 p-4 text-sm text-text-secondary">
            {order.paymentRejectionMessage}
          </p>
        )}
      </div>

      <div className="card-surface rounded-panel p-6 sm:p-7">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan/30 to-purple/20 text-cyan-bright">
            <MessageCircle size={18} />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-text-primary">
              Send request to WhatsApp
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-text-muted">
              The saved message includes this request&apos;s current status, items,
              payment reference and quotation details.
            </p>
          </div>
        </div>
        <pre className="mt-5 max-h-80 overflow-auto rounded-2xl border border-surface-300/50 bg-surface-100/40 p-5 font-mono text-xs leading-relaxed text-text-secondary">
          {result.whatsAppMessage}
        </pre>
        {result.whatsAppUrl ? (
          <a
            href={result.whatsAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-purple via-magenta to-cyan bg-[length:200%_100%] bg-left px-7 py-3.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink shadow-glow-purple transition-all duration-300 hover:bg-right hover:shadow-glow-magenta"
          >
            <Send size={14} /> Send Request to WhatsApp
          </a>
        ) : (
          <p className="mt-5 text-xs leading-relaxed text-text-muted">
            WhatsApp is not configured right now. Your request is saved — contact
            AURA HOMES and our team will assist you.
          </p>
        )}
      </div>

      <QuoteStatusCard order={order} phone={phone} onUpdated={onUpdated} />
    </div>
  )
}

function CatalogueItemCard({
  item,
  quantity,
  onQuantity,
}: {
  item: AddOnInfo
  quantity: number
  onQuantity: (quantity: number) => void
}) {
  const max = Math.max(1, item.maxQuantity ?? MAX_QTY_FALLBACK)
  const single = max === 1
  const selected = quantity > 0

  return (
    <div
      className={cn(
        'card-surface flex flex-col overflow-hidden rounded-panel transition-colors',
        selected && 'ring-1 ring-cyan/50'
      )}
    >
      <div className="relative h-32 w-full overflow-hidden bg-gradient-to-br from-purple/20 via-surface-200 to-cyan/15">
        {item.imageUrl ? (
          <img
            src={item.imageUrl}
            alt={item.name}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-text-muted/60">
            <ImageOff size={26} />
          </div>
        )}
        {item.category && (
          <span className="absolute left-3 top-3 rounded-full bg-surface/80 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-cyan-bright backdrop-blur">
            {item.category}
          </span>
        )}
        {selected && (
          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-cyan/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink">
            <CheckCircle2 size={10} /> Added
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-display text-base font-semibold text-text-primary">{item.name}</h3>
          <span className="shrink-0 text-sm font-semibold text-text-primary">
            {formatINR(item.pricePaise)}
          </span>
        </div>
        {item.description && (
          <p className="mt-2 flex-1 text-xs leading-relaxed text-text-muted">
            {item.description}
          </p>
        )}

        <div className="mt-4">
          {single ? (
            <button
              type="button"
              onClick={() => onQuantity(selected ? 0 : 1)}
              className={cn(
                'inline-flex w-full items-center justify-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] transition-colors',
                selected
                  ? 'border-cyan/50 bg-cyan/10 text-cyan-bright'
                  : 'border-surface-300/70 text-text-secondary hover:border-cyan/45 hover:text-cyan-bright'
              )}
            >
              {selected ? <CheckCircle2 size={13} /> : <Plus size={13} />}
              {selected ? 'Selected' : 'Add to request'}
            </button>
          ) : (
            <div className="flex items-center justify-between rounded-full border border-surface-300/70 px-2 py-1">
              <button
                type="button"
                aria-label={`Remove one ${item.name}`}
                onClick={() => onQuantity(Math.max(0, quantity - 1))}
                disabled={quantity === 0}
                className="grid h-7 w-7 place-items-center rounded-full text-text-secondary transition-colors hover:bg-surface-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Minus size={13} />
              </button>
              <span className="text-xs font-semibold text-text-primary">
                {quantity > 0 ? `${quantity} selected` : 'Add to request'}
              </span>
              <button
                type="button"
                aria-label={`Add one ${item.name}`}
                onClick={() => onQuantity(Math.min(max, quantity + 1))}
                disabled={quantity >= max}
                className="grid h-7 w-7 place-items-center rounded-full text-text-secondary transition-colors hover:bg-surface-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus size={13} />
              </button>
            </div>
          )}
          {!single && <p className="mt-2 text-center text-[10px] text-text-muted">Max {max}</p>}
        </div>
      </div>
    </div>
  )
}

export default function AddonsPage() {
  const reduced = useReducedMotion()
  const [searchParams] = useSearchParams()
  const { settings } = usePaymentSettings()

  const [bookingCode, setBookingCode] = useState(
    (searchParams.get('booking') ?? '').trim().toUpperCase()
  )
  const [phone, setPhone] = useState('')
  const [step, setStep] = useState<Step>('choose')
  const [verifyState, setVerifyState] = useState<VerifyState>({ kind: 'idle' })
  const [checkoutNotice, setCheckoutNotice] = useState<string | null>(null)
  const [selectionError, setSelectionError] = useState<string | null>(null)

  const [catalogue, setCatalogue] = useState<AddOnInfo[]>([])
  const [catalogueLoading, setCatalogueLoading] = useState(true)
  const [catalogueError, setCatalogueError] = useState<string | null>(null)
  const [checkInSettings, setCheckInSettings] = useState<CheckInCheckoutSettingsInfo | null>(null)

  const [quantities, setQuantities] = useState<Record<string, number>>({})
  const [earlyId, setEarlyId] = useState('')
  const [lateId, setLateId] = useState('')
  const [customRequirements, setCustomRequirements] = useState('')
  const [utr, setUtr] = useState('')
  const [utrError, setUtrError] = useState<string | null>(null)
  const [submitState, setSubmitState] = useState<SubmitState>({ kind: 'idle' })
  const [saved, setSaved] = useState<AddOnSubmissionResult | null>(null)
  const [lookupLoading, setLookupLoading] = useState(false)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [submittedHere, setSubmittedHere] = useState(false)

  useEffect(() => {
    let active = true
    setCatalogueLoading(true)
    fetchAddOns()
      .then((items) => {
        if (active) {
          setCatalogue(items)
          setCatalogueError(null)
        }
      })
      .catch(() => {
        if (active) setCatalogueError('We could not load the add-ons right now. Please refresh.')
      })
      .finally(() => {
        if (active) setCatalogueLoading(false)
      })
    fetchCheckInCheckoutSettings()
      .then((next) => {
        if (active) setCheckInSettings(next)
      })
      .catch(() => {
        if (active) setCheckInSettings(null)
      })
    return () => {
      active = false
    }
  }, [])

  const summary = verifyState.kind === 'ready' ? verifyState.summary : null

  const earlyOptions = useMemo(() => {
    if (!checkInSettings?.earlyCheckInEnabled) return []
    return checkInSettings.earlyCheckInOptions
  }, [checkInSettings])
  const lateOptions = useMemo(() => {
    if (!checkInSettings?.lateCheckoutEnabled) return []
    return checkInSettings.lateCheckoutOptions
  }, [checkInSettings])

  const early = useMemo(
    () => earlyOptions.find((option) => option.id === earlyId) ?? null,
    [earlyOptions, earlyId]
  )
  const late = useMemo(
    () => lateOptions.find((option) => option.id === lateId) ?? null,
    [lateOptions, lateId]
  )

  const cartLines = useMemo(
    () =>
      catalogue
        .map((item) => ({ item, quantity: quantities[item.id] ?? 0 }))
        .filter((line) => line.quantity > 0),
    [catalogue, quantities]
  )

  const pricedTotalPaise =
    cartLines.reduce((sum, line) => sum + line.item.pricePaise * line.quantity, 0) +
    (early?.pricePaise ?? 0) +
    (late?.pricePaise ?? 0)
  const customTrimmed = customRequirements.trim()
  const hasSelection =
    cartLines.length > 0 || early !== null || late !== null || customTrimmed.length > 0
  const requiresPayment = pricedTotalPaise > 0
  const hasCheckInRequest = summary?.hasCheckInRequest ?? false

  async function handleVerify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const code = bookingCode.trim().toUpperCase()
    const contact = phone.trim()
    if (!code || !contact) {
      setVerifyState({
        kind: 'error',
        message: 'Enter your Booking ID and the primary contact phone used for the stay.',
      })
      return
    }

    setVerifyState({ kind: 'loading' })
    setSaved(null)
    setSubmittedHere(false)
    setLookupError(null)
    setCheckoutNotice(null)
    try {
      const next = await verifyAddOnBooking({ bookingCode: code, primaryPhone: contact })
      setVerifyState({ kind: 'ready', summary: next })
      setBookingCode(next.code)
      if (next.hasCheckInRequest) {
        setEarlyId('')
        setLateId('')
        setCheckoutNotice(
          'An early check-in / late checkout request already exists for this booking, so extra time is not available in this request. Contact AURA HOMES if you need to change it.'
        )
      }
      if (next.hasExistingOrder && next.existingOrder) {
        setLookupLoading(true)
        try {
          const existing = await lookupAddOnOrder(next.existingOrder.reference, contact)
          setSaved(existing)
        } catch (lookupFailure) {
          setLookupError(
            lookupFailure instanceof AddOnApiError
              ? lookupFailure.message
              : 'We could not load your saved add-on request. Please refresh and try again.'
          )
        } finally {
          setLookupLoading(false)
        }
      }
    } catch (error) {
      if (error instanceof AddOnApiError) {
        const message =
          error.code === 'NOT_FOUND'
            ? 'We could not find a booking with that Booking ID. Check the ID from your confirmation.'
            : error.code === 'UNAUTHORIZED'
              ? 'The phone number does not match this booking. Use the primary contact phone used when booking.'
              : error.message
        setVerifyState({ kind: 'error', message })
      } else {
        setVerifyState({
          kind: 'error',
          message: 'We could not reach our server. Check your connection and try again.',
        })
      }
    }
  }

  function resetVerification() {
    setVerifyState({ kind: 'idle' })
    setSaved(null)
    setSubmittedHere(false)
    setLookupError(null)
    setCheckoutNotice(null)
    setUtr('')
    setUtrError(null)
    setSubmitState({ kind: 'idle' })
  }

  function handleContinue() {
    if (!hasSelection) {
      setSelectionError(
        'Choose at least one add-on, an extra-time option, or describe your requirements before continuing.'
      )
      return
    }
    setSelectionError(null)
    setCheckoutNotice(null)
    setStep('checkout')
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
    }
  }

  function handleBackToSelection() {
    setSelectionError(null)
    setStep('choose')
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
    }
  }

  function setQuantity(id: string, quantity: number) {
    setQuantities((previous) => ({ ...previous, [id]: Math.max(0, quantity) }))
    if (submitState.kind === 'error') setSubmitState({ kind: 'idle' })
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!summary || !summary.eligible) {
      setSubmitState({
        kind: 'error',
        message: 'Verify an eligible booking at checkout before saving this request.',
      })
      return
    }
    if (!hasSelection) {
      setSubmitState({
        kind: 'error',
        message: 'Choose at least one add-on, an extra-time option, or describe your requirements.',
      })
      return
    }

    const normalizedUtr = normalizeUtr(utr)
    if (requiresPayment && !isValidUtr(normalizedUtr)) {
      setUtrError('Enter the 12–22 character UTR from your add-on UPI payment.')
      return
    }

    setSubmitState({ kind: 'submitting' })
    setUtrError(null)
    try {
      const result = await submitAddOnOrder({
        bookingCode: summary.code,
        primaryPhone: phone.trim(),
        items: cartLines.map((line) => ({
          addOnId: line.item.id,
          quantity: line.quantity,
        })),
        earlyCheckInOptionId: earlyId || null,
        lateCheckoutOptionId: lateId || null,
        customRequirements: customTrimmed || null,
        utr: requiresPayment ? normalizedUtr : null,
      })
      setSaved(result)
      setSubmittedHere(true)
      setVerifyState({
        kind: 'ready',
        summary: {
          ...summary,
          hasExistingOrder: true,
          existingOrder: {
            reference: result.order.reference,
            paymentStatus: result.order.paymentStatus,
            serviceStatus: result.order.serviceStatus,
            quoteStatus: result.order.quoteStatus,
            quoteAmountPaise: result.order.quoteAmountPaise,
            quoteMessage: result.order.quoteMessage,
            quotePaymentStatus: result.order.quotePaymentStatus,
            itemsTotalPaise: result.order.itemsTotalPaise,
            totalPaise: result.order.totalPaise,
            requiresQuotation: result.order.requiresQuotation,
            createdAt: result.order.createdAt,
          },
        },
      })
      setSubmitState({ kind: 'idle' })
    } catch (error) {
      if (error instanceof AddOnApiError) {
        setSubmitState({ kind: 'error', message: error.message })
        for (const detail of error.details ?? []) {
          if (detail.field === 'utr') setUtrError(detail.message)
        }
      } else {
        setSubmitState({
          kind: 'error',
          message: 'We could not submit your request. Please try again or contact AURA HOMES.',
        })
      }
    }
  }

  const showForm =
    summary !== null && summary.eligible && !summary.hasExistingOrder && !lookupLoading

  const canReviewSelection =
    !summary || (summary.eligible && !summary.hasExistingOrder)

  const selectionSummary = (
    <div className="card-surface rounded-panel p-6 sm:p-7">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-purple/30 to-cyan/20 text-cyan-bright">
          <Wallet size={18} />
        </div>
        <h2 className="font-display text-base font-semibold text-text-primary">
          Request summary
        </h2>
      </div>

      <div className="mt-5 flex flex-col gap-2">
        {cartLines.length === 0 && !early && !late && (
          <p className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4 text-sm text-text-muted">
            No priced extras selected yet.
          </p>
        )}
        {cartLines.map((line) => (
          <div
            key={line.item.id}
            className="flex items-center justify-between gap-4 rounded-2xl border border-surface-300/50 bg-surface-100/40 px-4 py-3"
          >
            <span className="text-sm text-text-secondary">
              {line.item.name}
              {line.quantity > 1 && (
                <span className="ml-1.5 text-xs text-text-muted">× {line.quantity}</span>
              )}
            </span>
            <span className="text-sm font-semibold text-text-primary">
              {formatINR(line.item.pricePaise * line.quantity)}
            </span>
          </div>
        ))}
        {early && (
          <div className="flex items-center justify-between gap-4 rounded-2xl border border-surface-300/50 bg-surface-100/40 px-4 py-3">
            <span className="text-sm text-text-secondary">
              {early.label} · {formatDurationHours(early.durationMinutes)}
            </span>
            <span className="text-sm font-semibold text-text-primary">
              {formatINR(early.pricePaise)}
            </span>
          </div>
        )}
        {late && (
          <div className="flex items-center justify-between gap-4 rounded-2xl border border-surface-300/50 bg-surface-100/40 px-4 py-3">
            <span className="text-sm text-text-secondary">
              {late.label} · {formatDurationHours(late.durationMinutes)}
            </span>
            <span className="text-sm font-semibold text-text-primary">
              {formatINR(late.pricePaise)}
            </span>
          </div>
        )}
        {customTrimmed && (
          <div className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
              Other requirements
            </p>
            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-text-secondary">
              {customTrimmed}
            </p>
          </div>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-surface-300/40 pt-4">
        <div>
          <p className="text-sm font-semibold text-text-primary">Priced total</p>
          <p className="text-[11px] text-text-muted">
            Server-verified amount · custom requirements excluded
          </p>
        </div>
        <p className="font-display text-2xl font-bold tracking-tight text-text-primary">
          {formatINR(pricedTotalPaise)}
        </p>
      </div>

      {customTrimmed && (
        <p className="mt-4 flex items-start gap-2 rounded-2xl border border-amber/35 bg-amber/10 p-4 text-xs leading-relaxed text-text-secondary">
          <Quote size={14} className="mt-0.5 shrink-0 text-amber-bright" />
          Your other requirements have no payable amount yet. This request will be
          marked “quotation required” and AURA HOMES will share a separate quote.
        </p>
      )}
    </div>
  )

  return (
    <div className="mx-auto max-w-5xl px-5 pb-28 pt-28 sm:px-8 lg:pt-32">
      <Link
        to="/"
        className="mb-10 inline-flex items-center gap-2 text-sm text-text-muted transition-colors hover:text-text-primary"
      >
        <ArrowLeft size={15} />
        Back to home
      </Link>

      <motion.div
        initial={reduced ? undefined : { opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      >
        <p className="mb-5 flex items-center gap-3 text-xs font-medium uppercase tracking-[0.32em] text-purple-bright">
          <span className="h-px w-8 bg-current opacity-50" />
          Add-ons
        </p>
        <h1 className="font-display text-4xl font-bold tracking-tight text-text-primary sm:text-5xl">
          MAKE YOUR STAY <span className="text-gradient">YOURS</span>
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-relaxed text-text-secondary">
          Choose extras, request early check-in or late checkout, and tell us
          anything else you need. You only enter your Booking ID and phone at
          checkout. Every request is checked by AURA HOMES — nothing is charged or
          changed automatically.
        </p>

        <div className="mt-6 flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[0.2em]">
          <span
            className={cn(
              'rounded-full px-3 py-1',
              step === 'choose'
                ? 'bg-cyan/15 text-cyan-bright'
                : 'bg-surface-300/40 text-text-muted'
            )}
          >
            1 · Choose
          </span>
          <span className="h-px w-6 bg-surface-300/60" />
          <span
            className={cn(
              'rounded-full px-3 py-1',
              step === 'checkout'
                ? 'bg-cyan/15 text-cyan-bright'
                : 'bg-surface-300/40 text-text-muted'
            )}
          >
            2 · Checkout
          </span>
        </div>

        {step === 'checkout' && (
          <button
            type="button"
            onClick={handleBackToSelection}
            className="mt-6 inline-flex items-center gap-1.5 text-sm text-text-muted transition-colors hover:text-text-primary"
          >
            <ArrowLeft size={14} /> Back to add-ons
          </button>
        )}

        <div className="mt-9 flex flex-col gap-6">
          {step === 'choose' ? (
            <>
              {(earlyOptions.length > 0 || lateOptions.length > 0) && (
                <div className="card-surface rounded-panel p-6 sm:p-7">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber/30 to-cyan/20 text-amber-bright">
                      <Clock size={18} />
                    </div>
                    <div>
                      <h2 className="font-display text-base font-semibold text-text-primary">
                        Extra time
                      </h2>
                      <p className="mt-1 text-sm leading-relaxed text-text-muted">
                        {checkInSettings && (
                          <>
                            Standard check-in is{' '}
                            <span className="font-semibold text-text-primary">
                              {formatIndiaTime(checkInSettings.standardCheckInTime)} IST
                            </span>{' '}
                            and checkout is{' '}
                            <span className="font-semibold text-text-primary">
                              {formatIndiaTime(checkInSettings.standardCheckOutTime)} IST
                            </span>
                            .{' '}
                          </>
                        )}
                        Extra time is subject to availability and admin confirmation.
                      </p>
                    </div>
                  </div>

                  {hasCheckInRequest ? (
                    <p className="mt-4 rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4 text-sm leading-relaxed text-text-muted">
                      An early check-in / late checkout request already exists for
                      this booking. Contact AURA HOMES if you need to change it.
                    </p>
                  ) : (
                    <>
                      <div className="mt-5 grid gap-4 sm:grid-cols-2">
                        {earlyOptions.length > 0 && (
                          <label className="flex flex-col gap-1.5 rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
                            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                              <Clock size={12} className="text-cyan-bright" /> Early check-in
                            </span>
                            <select
                              value={earlyId}
                              onChange={(event) => {
                                setEarlyId(event.target.value)
                                if (selectionError) setSelectionError(null)
                              }}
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
                        {lateOptions.length > 0 && (
                          <label className="flex flex-col gap-1.5 rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
                            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                              <Moon size={12} className="text-magenta-bright" /> Late checkout
                            </span>
                            <select
                              value={lateId}
                              onChange={(event) => {
                                setLateId(event.target.value)
                                if (selectionError) setSelectionError(null)
                              }}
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
                      <p className="mt-3 text-[11px] leading-relaxed text-text-muted">
                        Availability is checked against your booking after you enter
                        your Booking ID at checkout.
                      </p>
                    </>
                  )}
                </div>
              )}

              <div className="card-surface rounded-panel p-6 sm:p-7">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan/30 to-purple/20 text-cyan-bright">
                      <Sparkles size={18} />
                    </div>
                    <div>
                      <h2 className="font-display text-base font-semibold text-text-primary">
                        Choose add-ons
                      </h2>
                      <p className="mt-1 text-sm leading-relaxed text-text-muted">
                        These are managed by AURA HOMES and priced live. The server
                        recalculates the final total when you submit.
                      </p>
                    </div>
                  </div>
                </div>

                {catalogueLoading ? (
                  <div className="mt-6 flex items-center justify-center gap-3 rounded-2xl border border-surface-300/50 bg-surface-100/30 p-8 text-sm text-text-muted">
                    <Loader2 size={16} className="animate-spin" /> Loading add-ons…
                  </div>
                ) : catalogueError ? (
                  <p
                    role="alert"
                    className="mt-5 rounded-2xl border border-magenta/40 bg-magenta/10 p-4 text-sm text-text-secondary"
                  >
                    {catalogueError}
                  </p>
                ) : catalogue.length === 0 ? (
                  <p className="mt-5 rounded-2xl border border-surface-300/50 bg-surface-100/30 p-6 text-center text-sm text-text-muted">
                    No add-ons are available right now. You can still describe your
                    requirements below.
                  </p>
                ) : (
                  <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {catalogue.map((item) => (
                      <CatalogueItemCard
                        key={item.id}
                        item={item}
                        quantity={quantities[item.id] ?? 0}
                        onQuantity={(quantity) => setQuantity(item.id, quantity)}
                      />
                    ))}
                  </div>
                )}
              </div>

              <div className="card-surface rounded-panel p-6 sm:p-7">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-purple/30 to-magenta/20 text-magenta-bright">
                    <Quote size={18} />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-semibold text-text-primary">
                      Other requirements
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-text-muted">
                      Need something not listed? Describe it here. Custom requests
                      need a separate quotation, so they are not included in the
                      priced total and no payment is taken for them now.
                    </p>
                  </div>
                </div>
                <label htmlFor="custom-requirements" className="sr-only">
                  Other requirements
                </label>
                <textarea
                  id="custom-requirements"
                  value={customRequirements}
                  onChange={(event) => {
                    setCustomRequirements(event.target.value)
                    if (selectionError) setSelectionError(null)
                    if (submitState.kind === 'error') setSubmitState({ kind: 'idle' })
                  }}
                  maxLength={MAX_CUSTOM_REQUIREMENTS}
                  rows={4}
                  placeholder="Airport pickup, celebration setup, extra bedding, groceries, anything else…"
                  className="mt-4 w-full resize-y rounded-xl border border-surface-300/70 bg-surface-100/50 px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted/60 outline-none focus:border-purple/50 focus:ring-2 focus:ring-purple/20"
                />
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck size={11} /> Saved with your request and sent to AURA HOMES.
                  </span>
                  <span>
                    {customRequirements.length}/{MAX_CUSTOM_REQUIREMENTS}
                  </span>
                </div>
              </div>

              {selectionSummary}

              {selectionError && (
                <div
                  role="alert"
                  className="flex items-start gap-3 rounded-2xl border border-magenta/50 bg-magenta/10 p-5 text-sm leading-relaxed text-text-secondary"
                >
                  <AlertCircle size={17} className="mt-0.5 shrink-0 text-magenta-bright" />
                  {selectionError}
                </div>
              )}

              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  onClick={handleContinue}
                  className="group inline-flex w-full items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-purple via-magenta to-cyan bg-[length:200%_100%] bg-left py-4 text-sm font-semibold uppercase tracking-[0.14em] text-ink shadow-glow-purple transition-all duration-300 hover:bg-right hover:shadow-glow-magenta"
                >
                  Continue to checkout
                  <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
                </button>
                <p className="text-center text-[11px] leading-relaxed text-text-muted">
                  Your Booking ID and primary phone are only needed at checkout. Your
                  selections stay with you between steps.
                </p>
              </div>
            </>
          ) : (
            <>
              {canReviewSelection && selectionSummary}

              {verifyState.kind !== 'ready' && (
                <form onSubmit={handleVerify} noValidate className="card-surface rounded-panel p-6 sm:p-7">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-purple/30 to-cyan/20 text-cyan-bright">
                      <ShieldCheck size={18} />
                    </div>
                    <div>
                      <h2 className="font-display text-base font-semibold text-text-primary">
                        Verify your booking
                      </h2>
                      <p className="mt-1 text-sm leading-relaxed text-text-muted">
                        Enter the Booking ID from your confirmation and the primary
                        contact phone used for the stay. We use it only to match this
                        request to your booking.
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 grid gap-4 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                        Booking ID
                      </span>
                      <input
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="e.g. AURA8F2K9Q"
                        value={bookingCode}
                        onChange={(event) => {
                          setBookingCode(event.target.value.toUpperCase())
                          if (verifyState.kind === 'error') setVerifyState({ kind: 'idle' })
                        }}
                        className="input-glass w-full px-4 py-3 font-mono text-sm uppercase tracking-[0.08em] text-text-primary placeholder:normal-case placeholder:tracking-normal placeholder:text-text-muted/50"
                      />
                    </label>
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                        Primary contact phone
                      </span>
                      <input
                        type="tel"
                        autoComplete="tel"
                        inputMode="tel"
                        placeholder="10-digit mobile number"
                        value={phone}
                        onChange={(event) => {
                          setPhone(event.target.value)
                          if (verifyState.kind === 'error') setVerifyState({ kind: 'idle' })
                        }}
                        className="input-glass w-full px-4 py-3 text-sm text-text-primary placeholder:text-text-muted/50"
                      />
                    </label>
                  </div>

                  {verifyState.kind === 'error' && (
                    <p role="alert" className="mt-4 flex items-start gap-2 text-sm text-magenta-bright">
                      <AlertCircle size={15} className="mt-0.5 shrink-0" />
                      {verifyState.message}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={verifyState.kind === 'loading'}
                    className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-purple via-magenta to-cyan bg-[length:200%_100%] bg-left py-3.5 text-sm font-semibold uppercase tracking-[0.14em] text-ink shadow-glow-purple transition-all duration-300 hover:bg-right hover:shadow-glow-magenta disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:px-8"
                  >
                    {verifyState.kind === 'loading' ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <ShieldCheck size={15} />
                    )}
                    {verifyState.kind === 'loading' ? 'Verifying…' : 'Verify booking'}
                  </button>
                  <p className="mt-4 text-[11px] leading-relaxed text-text-muted">
                    We never expose Aadhaar or full guest details. Verification only
                    returns your booking dates, property, guest count and masked phone.
                  </p>
                </form>
              )}

              {summary && (
                <div className="card-surface rounded-panel p-6 sm:p-7">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-purple-bright">
                        Verified booking
                      </p>
                      <h2 className="mt-1 font-display text-lg font-semibold text-text-primary">
                        {summary.propertyName}
                      </h2>
                      <p className="mt-1 text-xs text-text-muted">
                        Booking <span className="font-mono font-semibold">{summary.code}</span> ·
                        contact {summary.primaryPhoneMasked}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={resetVerification}
                      className="inline-flex items-center gap-1.5 rounded-full border border-surface-300/70 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-text-secondary transition-colors hover:border-cyan/45 hover:text-cyan-bright"
                    >
                      <RefreshCw size={12} /> Change booking
                    </button>
                  </div>

                  <div className="mt-5 grid gap-3 sm:grid-cols-4">
                    <div className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
                      <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-text-muted">
                        <CalendarDays size={11} className="text-cyan-bright" /> Check-in
                      </p>
                      <p className="mt-1 text-sm font-semibold text-text-primary">
                        {formatShortDate(summary.checkIn)}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
                      <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-text-muted">
                        <CalendarX2 size={11} className="text-magenta-bright" /> Check-out
                      </p>
                      <p className="mt-1 text-sm font-semibold text-text-primary">
                        {formatShortDate(summary.checkOut)}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
                      <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-text-muted">
                        Duration
                      </p>
                      <p className="mt-1 text-sm font-semibold text-text-primary">
                        {summary.nights} night{summary.nights === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
                      <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-text-muted">
                        <Users size={11} className="text-cyan-bright" /> Guests
                      </p>
                      <p className="mt-1 text-sm font-semibold text-text-primary">
                        {summary.guestCount}
                      </p>
                    </div>
                  </div>

                  {!summary.eligible && (
                    <p className="mt-4 rounded-2xl border border-magenta/40 bg-magenta/10 p-4 text-sm leading-relaxed text-text-secondary">
                      {summary.eligibilityMessage ??
                        'Add-ons are not available for this booking.'}
                    </p>
                  )}
                </div>
              )}

              {checkoutNotice && (
                <div
                  role="status"
                  className="flex items-start gap-3 rounded-2xl border border-amber/40 bg-amber/10 p-5 text-sm leading-relaxed text-text-secondary"
                >
                  <Clock size={17} className="mt-0.5 shrink-0 text-amber-bright" />
                  {checkoutNotice}
                </div>
              )}

              {lookupLoading && (
                <div className="card-surface flex items-center justify-center gap-3 rounded-panel p-6 text-sm text-text-muted">
                  <Loader2 size={16} className="animate-spin" /> Loading your saved request…
                </div>
              )}

              {lookupError && (
                <div
                  role="alert"
                  className="rounded-2xl border border-magenta/50 bg-magenta/10 p-5 text-sm leading-relaxed text-text-secondary"
                >
                  {lookupError}
                </div>
              )}

              {saved && submittedHere && (
                <SavedOrderCard
                  result={saved}
                  phone={phone.trim()}
                  onUpdated={(order) => setSaved((previous) => (previous ? { ...previous, order } : previous))}
                />
              )}

              {summary?.hasExistingOrder && saved && !submittedHere && !lookupLoading && (
                <ExistingOrderCard
                  result={saved}
                  phone={phone.trim()}
                  onUpdated={(order) => setSaved((previous) => (previous ? { ...previous, order } : previous))}
                />
              )}

              {showForm && (
                <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
                  {requiresPayment && (
                    <>
                      <PaymentDetails settings={settings} />
                      <div className="card-surface rounded-panel p-6 sm:p-7">
                        <div className="flex items-start gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan/30 to-purple/20 text-magenta-bright">
                            <BadgeCheck size={18} />
                          </div>
                          <div>
                            <h2 className="font-display text-base font-semibold text-text-primary">
                              Pay the add-on total
                            </h2>
                            <p className="mt-1 text-sm leading-relaxed text-text-muted">
                              Transfer exactly {formatINR(pricedTotalPaise)} using the UPI
                              details above, then enter the transaction reference. This
                              payment is tracked separately from your booking payment.
                            </p>
                          </div>
                        </div>
                        <label
                          htmlFor="addon-utr"
                          className="mb-2 mt-5 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.14em] text-text-secondary"
                        >
                          <ShieldCheck size={13} className="text-cyan-bright" /> UTR number
                        </label>
                        <input
                          id="addon-utr"
                          type="text"
                          autoComplete="off"
                          spellCheck={false}
                          placeholder="e.g. 408216918253"
                          value={utr}
                          onChange={(event) => {
                            setUtr(event.target.value)
                            if (utrError) setUtrError(null)
                            if (submitState.kind === 'error') setSubmitState({ kind: 'idle' })
                          }}
                          className={cn(
                            'input-glass w-full px-4 py-3.5 font-mono text-sm text-text-primary placeholder:text-text-muted/50',
                            utrError && 'border-magenta/70'
                          )}
                        />
                        {utrError && (
                          <p role="alert" className="mt-2 text-xs text-magenta-bright">
                            {utrError}
                          </p>
                        )}
                        <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
                          The UTR is stored securely for verification and is never shown
                          publicly. AURA HOMES confirms the add-on payment separately.
                        </p>
                      </div>
                    </>
                  )}

                  {!requiresPayment && customTrimmed && (
                    <div className="rounded-2xl border border-cyan/25 bg-cyan/10 p-5 text-sm leading-relaxed text-text-secondary">
                      <p className="font-semibold text-text-primary">No payment due now</p>
                      <p className="mt-1">
                        Your request contains only custom requirements, so there is no
                        priced total to pay. AURA HOMES will review availability and
                        share a quotation.
                      </p>
                    </div>
                  )}

                  {submitState.kind === 'error' && (
                    <div
                      role="alert"
                      className="flex items-start gap-3 rounded-2xl border border-magenta/50 bg-magenta/10 p-5 text-sm leading-relaxed text-text-secondary"
                    >
                      <AlertCircle size={17} className="mt-0.5 shrink-0 text-magenta-bright" />
                      {submitState.message}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitState.kind === 'submitting' || !hasSelection}
                    className="group inline-flex w-full items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-purple via-magenta to-cyan bg-[length:200%_100%] bg-left py-4 text-sm font-semibold uppercase tracking-[0.14em] text-ink shadow-glow-purple transition-all duration-300 hover:bg-right hover:shadow-glow-magenta disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submitState.kind === 'submitting' ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <Send size={16} />
                    )}
                    {submitState.kind === 'submitting' ? 'Saving request…' : 'Save add-on request'}
                  </button>
                  <p className="text-center text-[11px] leading-relaxed text-text-muted">
                    This is a request, not an approval. Your booking dates, status and
                    original booking payment will not change.
                  </p>
                </form>
              )}
            </>
          )}
        </div>
      </motion.div>
    </div>
  )
}
