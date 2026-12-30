import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Clock,
  ImageOff,
  Loader2,
  MessageCircle,
  Minus,
  Moon,
  Plus,
  Quote,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react'
import { cn } from '@/lib/cn'
import { formatDurationHours, formatIndiaTime } from '@/lib/date'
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
} from '@/services/addOns'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import type {
  AddOnCategoryInfo,
  AddOnInfo,
  AddOnOrderInfo,
  AddOnSubmissionResult,
  CheckInCheckoutSettingsInfo,
} from '@/types'

/**
 * Public Add-ons page — standalone checkout.
 *
 * Flow:
 *   1. Browse the live catalogue (with dynamic admin-managed category filters),
 *      extra-time options and custom requirements immediately.
 *   2. At checkout, provide only Customer Name and Phone Number. No Booking ID
 *      or booking verification is required — Airbnb guests and other standalone
 *      customers can order too. Nothing from the browser is trusted; catalogue
 *      prices and the final total are recomputed server-side.
 *   3. Pay the server-calculated priced total via the existing dynamic UPI
 *      settings and submit the UTR. Custom-only requests ask for a quotation
 *      and never show a fabricated payment amount.
 *   4. The saved order is shown before WhatsApp is opened. The WhatsApp link is
 *      built by the server from the persisted order.
 *
 * Selections survive moving between the browse and checkout steps. Early
 * check-in / late checkout are requests subject to manual admin approval and
 * never modify an existing booking automatically.
 */

const MAX_QTY_FALLBACK = 20
const MAX_CUSTOM_REQUIREMENTS = 1000
const MAX_CUSTOMER_NAME = 120

type SubmitState =
  | { kind: 'idle' }
  | { kind: 'submitting' }
  | { kind: 'error'; message: string }

type Step = 'choose' | 'checkout'

function isValidPhone(value: string): boolean {
  const compact = value.replace(/[\s-]/g, '')
  return /^(?:\+?91)?[6-9]\d{9}$/.test(compact)
}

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
              Customer
            </p>
            <p className="mt-1 text-sm font-semibold text-text-primary">
              {order.customerName}
              {order.bookingCode && (
                <span className="ml-2 font-mono text-xs font-normal text-text-muted">
                  · {order.bookingCode}
                </span>
              )}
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
            This is a request, not an approval. Add-ons and early check-in / late
            checkout are subject to availability and manual admin confirmation.
            Your existing booking (if any) is never changed automatically.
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
              from your details, add-ons, payment reference and requirements.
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
  const { settings } = usePaymentSettings()

  const [step, setStep] = useState<Step>('choose')
  const [customerName, setCustomerName] = useState('')
  const [phone, setPhone] = useState('')
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [selectionError, setSelectionError] = useState<string | null>(null)

  const [catalogue, setCatalogue] = useState<AddOnInfo[]>([])
  const [categories, setCategories] = useState<AddOnCategoryInfo[]>([])
  const [activeCategory, setActiveCategory] = useState('ALL')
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
  const [lookupReference, setLookupReference] = useState('')
  const [lookupPhone, setLookupPhone] = useState('')
  const [lookupLoading, setLookupLoading] = useState(false)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [lookedUp, setLookedUp] = useState<AddOnSubmissionResult | null>(null)

  useEffect(() => {
    let active = true
    setCatalogueLoading(true)
    fetchAddOns()
      .then((catalogueResult) => {
        if (active) {
          setCatalogue(catalogueResult.addOns)
          setCategories(catalogueResult.categories)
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

  const activeCategoryInfo = useMemo(
    () => categories.find((category) => category.id === activeCategory) ?? null,
    [categories, activeCategory]
  )
  const visibleCatalogue = useMemo(() => {
    if (activeCategory === 'ALL') return catalogue
    return catalogue.filter((item) =>
      item.categoryId
        ? item.categoryId === activeCategory
        : activeCategoryInfo !== null && item.category === activeCategoryInfo.name
    )
  }, [catalogue, activeCategory, activeCategoryInfo])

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

  function handleContinue() {
    if (!hasSelection) {
      setSelectionError(
        'Choose at least one add-on, an extra-time option, or describe your requirements before continuing.'
      )
      return
    }
    setSelectionError(null)
    setCheckoutError(null)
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
    const name = customerName.trim()
    const contact = phone.trim()
    if (!name) {
      setCheckoutError('Enter your name to save this add-on request.')
      return
    }
    if (!isValidPhone(contact)) {
      setCheckoutError('Enter a valid 10-digit Indian phone number.')
      return
    }
    if (!hasSelection) {
      setCheckoutError(
        'Choose at least one add-on, an extra-time option, or describe your requirements.'
      )
      return
    }

    const normalizedUtr = normalizeUtr(utr)
    if (requiresPayment && !isValidUtr(normalizedUtr)) {
      setUtrError('Enter the 12–22 character UTR from your add-on UPI payment.')
      return
    }

    setSubmitState({ kind: 'submitting' })
    setCheckoutError(null)
    setUtrError(null)
    try {
      const result = await submitAddOnOrder({
        customerName: name,
        phone: contact,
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
      setLookedUp(null)
      setSubmitState({ kind: 'idle' })
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
      }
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

  function startNewRequest() {
    setSaved(null)
    setLookedUp(null)
    setQuantities({})
    setEarlyId('')
    setLateId('')
    setCustomRequirements('')
    setUtr('')
    setUtrError(null)
    setSubmitState({ kind: 'idle' })
    setCheckoutError(null)
    setSelectionError(null)
    setStep('choose')
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
    }
  }

  async function handleLookup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reference = lookupReference.trim()
    const contact = lookupPhone.trim()
    if (!reference || !isValidPhone(contact)) {
      setLookupError('Enter your payment reference and the phone used for the request.')
      return
    }
    setLookupLoading(true)
    setLookupError(null)
    setLookedUp(null)
    try {
      const result = await lookupAddOnOrder(reference, contact)
      setLookedUp(result)
      setSaved(null)
    } catch (error) {
      setLookupError(
        error instanceof AddOnApiError
          ? error.message
          : 'We could not load your saved request. Please try again.'
      )
    } finally {
      setLookupLoading(false)
    }
  }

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
          anything else you need. No Booking ID is required — you only enter your
          name and phone at checkout. Every request is checked by AURA HOMES —
          nothing is charged or changed automatically.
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
                        Extra time is a request subject to availability and manual
                        admin approval; it never changes your booking automatically.
                      </p>
                    </div>
                  </div>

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
                    Availability and approval are confirmed manually by AURA HOMES
                    after you submit your request.
                  </p>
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

                {categories.length > 0 && (
                  <div
                    role="group"
                    aria-label="Filter add-ons by category"
                    className="mt-6 flex flex-wrap gap-2"
                  >
                    {[
                      { id: 'ALL', name: 'All' },
                      ...categories,
                    ].map((chip) => {
                      const active = activeCategory === chip.id
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setActiveCategory(chip.id)}
                          className={cn(
                            'rounded-full border px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] transition-colors',
                            active
                              ? 'border-cyan/50 bg-cyan/15 text-cyan-bright'
                              : 'border-surface-300/70 text-text-muted hover:border-cyan/45 hover:text-text-primary'
                          )}
                        >
                          {chip.name}
                        </button>
                      )
                    })}
                  </div>
                )}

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
                ) : visibleCatalogue.length === 0 ? (
                  <p className="mt-5 rounded-2xl border border-surface-300/50 bg-surface-100/30 p-6 text-center text-sm text-text-muted">
                    {activeCategory === 'ALL'
                      ? 'No add-ons are available right now. You can still describe your requirements below.'
                      : 'No add-ons in this category right now. Choose another category or describe your requirements below.'}
                  </p>
                ) : (
                  <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {visibleCatalogue.map((item) => (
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
                  Only your name and phone are needed at checkout. Your selections
                  stay with you between steps.
                </p>
              </div>

              <div className="card-surface rounded-panel p-6 sm:p-7">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan/30 to-purple/20 text-cyan-bright">
                    <Search size={18} />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-semibold text-text-primary">
                      Already submitted a request?
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-text-muted">
                      Enter your payment reference and the phone you used to check
                      your saved request and quotation status.
                    </p>
                  </div>
                </div>
                <form onSubmit={handleLookup} noValidate className="mt-5 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                  <input
                    type="text"
                    aria-label="Payment reference"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="PAY-…"
                    value={lookupReference}
                    onChange={(event) => setLookupReference(event.target.value)}
                    className="input-glass w-full px-4 py-3 font-mono text-sm text-text-primary placeholder:text-text-muted/50"
                  />
                  <input
                    type="tel"
                    aria-label="Phone used for the request"
                    autoComplete="tel"
                    inputMode="tel"
                    placeholder="10-digit mobile number"
                    value={lookupPhone}
                    onChange={(event) => setLookupPhone(event.target.value)}
                    className="input-glass w-full px-4 py-3 text-sm text-text-primary placeholder:text-text-muted/50"
                  />
                  <button
                    type="submit"
                    disabled={lookupLoading}
                    className="inline-flex items-center justify-center gap-2 rounded-full border border-surface-300/70 px-6 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-text-secondary transition-colors hover:border-cyan/45 hover:text-cyan-bright disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {lookupLoading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                    Look up
                  </button>
                </form>
                {lookupError && (
                  <p role="alert" className="mt-3 text-sm text-magenta-bright">
                    {lookupError}
                  </p>
                )}
                {lookedUp && (
                  <div className="mt-6">
                    <SavedOrderCard
                      result={lookedUp}
                      phone={lookupPhone.trim()}
                      onUpdated={(order) =>
                        setLookedUp((previous) => (previous ? { ...previous, order } : previous))
                      }
                    />
                    <button
                      type="button"
                      onClick={() => setLookedUp(null)}
                      className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-text-muted transition-colors hover:text-text-primary"
                    >
                      <ArrowLeft size={13} /> Hide saved request
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              {selectionSummary}

              {saved ? (
                <>
                  <SavedOrderCard
                    result={saved}
                    phone={phone.trim()}
                    onUpdated={(order) =>
                      setSaved((previous) => (previous ? { ...previous, order } : previous))
                    }
                  />
                  <button
                    type="button"
                    onClick={startNewRequest}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-surface-300/70 py-3.5 text-xs font-semibold uppercase tracking-[0.14em] text-text-secondary transition-colors hover:border-cyan/45 hover:text-cyan-bright"
                  >
                    <Plus size={14} /> Start another request
                  </button>
                </>
              ) : (
                <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
                  <div className="card-surface rounded-panel p-6 sm:p-7">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-purple/30 to-cyan/20 text-cyan-bright">
                        <ShieldCheck size={18} />
                      </div>
                      <div>
                        <h2 className="font-display text-base font-semibold text-text-primary">
                          Your contact details
                        </h2>
                        <p className="mt-1 text-sm leading-relaxed text-text-muted">
                          Enter your name and phone number so AURA HOMES can confirm
                          and fulfil this request. No Booking ID or booking
                          verification is needed.
                        </p>
                      </div>
                    </div>

                    <div className="mt-5 grid gap-4 sm:grid-cols-2">
                      <label className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                          Customer name
                        </span>
                        <input
                          type="text"
                          autoComplete="name"
                          maxLength={MAX_CUSTOMER_NAME}
                          placeholder="Your full name"
                          value={customerName}
                          onChange={(event) => {
                            setCustomerName(event.target.value)
                            if (checkoutError) setCheckoutError(null)
                          }}
                          className="input-glass w-full px-4 py-3 text-sm text-text-primary placeholder:text-text-muted/50"
                        />
                      </label>
                      <label className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                          Phone number
                        </span>
                        <input
                          type="tel"
                          autoComplete="tel"
                          inputMode="tel"
                          placeholder="10-digit mobile number"
                          value={phone}
                          onChange={(event) => {
                            setPhone(event.target.value)
                            if (checkoutError) setCheckoutError(null)
                          }}
                          className="input-glass w-full px-4 py-3 text-sm text-text-primary placeholder:text-text-muted/50"
                        />
                      </label>
                    </div>
                  </div>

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
                              details above, then enter the transaction reference.
                              This payment is tracked separately from any booking payment.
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

                  {checkoutError && (
                    <div
                      role="alert"
                      className="flex items-start gap-3 rounded-2xl border border-magenta/50 bg-magenta/10 p-5 text-sm leading-relaxed text-text-secondary"
                    >
                      <AlertCircle size={17} className="mt-0.5 shrink-0 text-magenta-bright" />
                      {checkoutError}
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
                    This is a request, not an approval. Add-ons and early check-in /
                    late checkout are subject to manual admin confirmation and never
                    change your booking automatically.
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
