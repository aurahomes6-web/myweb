import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Phone,
  Quote,
  Send,
  X,
} from 'lucide-react'
import Button from '@/components/ui/Button'
import { ErrorBanner, Field, Select, TextArea, TextInput } from '@/components/admin/AdminFormControls'
import { formatINR, parseINRToPaise } from '@/lib/money'
import { formatShortDate } from '@/lib/date'
import { cn } from '@/lib/cn'
import {
  acceptAdminAddOnPayment,
  acceptAdminAddOnQuotePayment,
  AdminApiError,
  fetchAdminAddOnOrders,
  quoteAdminAddOnOrder,
  rejectAdminAddOnPayment,
  rejectAdminAddOnQuotePayment,
  updateAdminAddOnService,
} from '@/services/admin'
import type {
  AdminAddOnOrder,
  AdminAddOnPaymentStatus,
  AdminAddOnServiceStatus,
} from '@/types/admin'

function errorMessage(error: unknown): string {
  if (error instanceof AdminApiError) {
    if (error.status === 401) return 'Your admin session is missing or has expired. Sign in again.'
    if (error.status === 403) {
      return 'The admin request was blocked by security checks. Reload the page and try again.'
    }
    if (error.status === 503) return 'Admin authentication is not configured on the server.'
    if (error.status >= 500) {
      return 'The server could not update this request. Confirm the add-ons migration is applied, then retry.'
    }
    return error.details?.[0]?.message ?? error.message
  }
  if (error instanceof TypeError) {
    return 'Could not reach the server. Check your connection and try again.'
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

const PAYMENT_FILTERS: Array<'ALL' | AdminAddOnPaymentStatus> = [
  'ALL',
  'PENDING',
  'ACCEPTED',
  'REJECTED',
]
const SERVICE_FILTERS: Array<'ALL' | AdminAddOnServiceStatus> = [
  'ALL',
  'PENDING_REVIEW',
  'APPROVED',
  'IN_PROGRESS',
  'COMPLETED',
  'REJECTED',
]
const SERVICE_STATUSES: AdminAddOnServiceStatus[] = [
  'PENDING_REVIEW',
  'APPROVED',
  'IN_PROGRESS',
  'COMPLETED',
  'REJECTED',
]

function label(value: string): string {
  return value.replaceAll('_', ' ').toLowerCase()
}

function paymentTone(status: AdminAddOnPaymentStatus): string {
  if (status === 'ACCEPTED') return 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
  if (status === 'REJECTED') return 'border-rose-400/40 bg-rose-400/10 text-rose-300'
  return 'border-amber-400/40 bg-amber-400/10 text-amber-300'
}

function serviceTone(status: AdminAddOnServiceStatus): string {
  if (status === 'APPROVED' || status === 'COMPLETED') {
    return 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
  }
  if (status === 'REJECTED') return 'border-rose-400/40 bg-rose-400/10 text-rose-300'
  if (status === 'IN_PROGRESS') return 'border-cyan-400/40 bg-cyan-400/10 text-cyan-300'
  return 'border-amber-400/40 bg-amber-400/10 text-amber-300'
}

function Pill({ children, className }: { children: React.ReactNode; className: string }) {
  return (
    <span
      className={cn(
        'inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em]',
        className
      )}
    >
      {children}
    </span>
  )
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function AddOnOrderCard({
  order,
  onUpdated,
}: {
  order: AdminAddOnOrder
  onUpdated: (order: AdminAddOnOrder) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [serviceStatus, setServiceStatus] = useState<AdminAddOnServiceStatus>(order.serviceStatus)
  const [serviceNote, setServiceNote] = useState(order.serviceNote ?? '')
  const [quoteAmount, setQuoteAmount] = useState(
    order.quoteAmountPaise > 0 ? String(order.quoteAmountPaise / 100) : ''
  )
  const [quoteMessage, setQuoteMessage] = useState(order.quoteMessage ?? '')

  async function run(action: () => Promise<AdminAddOnOrder>) {
    setBusy(true)
    setError(null)
    try {
      onUpdated(await action())
    } catch (actionError) {
      setError(errorMessage(actionError))
    } finally {
      setBusy(false)
    }
  }

  async function handleAcceptPayment() {
    if (
      !window.confirm(
        'Accept this add-on UPI payment? Any original booking payment is not changed.'
      )
    ) {
      return
    }
    await run(() => acceptAdminAddOnPayment(order.id))
  }

  async function handleRejectPayment() {
    const reason = window.prompt('Optional reason shown to the guest for rejecting this add-on payment:')
    if (reason === null) return
    await run(() => rejectAdminAddOnPayment(order.id, reason.trim() || null))
  }

  async function handleService() {
    const note = serviceNote.trim()
    await run(() => updateAdminAddOnService(order.id, serviceStatus, note || null))
  }

  async function handleQuote() {
    const amountPaise = parseINRToPaise(quoteAmount)
    if (amountPaise === null || amountPaise <= 0) {
      setError('Enter a valid quotation amount in INR.')
      return
    }
    await run(() => quoteAdminAddOnOrder(order.id, amountPaise, quoteMessage.trim() || null))
  }

  async function handleAcceptQuotePayment() {
    if (!window.confirm('Accept this quotation payment? The priced add-on payment stays separate.')) {
      return
    }
    await run(() => acceptAdminAddOnQuotePayment(order.id))
  }

  async function handleRejectQuotePayment() {
    const reason = window.prompt('Optional reason shown to the guest for rejecting this quotation payment:')
    if (reason === null) return
    await run(() => rejectAdminAddOnQuotePayment(order.id, reason.trim() || null))
  }

  const paymentPending = order.paymentStatus === 'PENDING' && order.totalPaise > 0
  const quotePaymentPending = order.quotePaymentStatus === 'PENDING'

  return (
    <div className="card-surface flex flex-col gap-5 rounded-panel p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono text-sm font-bold tracking-[0.08em] text-text-primary">
              {order.reference}
            </p>
            <Pill className={paymentTone(order.paymentStatus)}>
              Payment: {label(order.paymentStatus)}
            </Pill>
            <Pill className={serviceTone(order.serviceStatus)}>
              Service: {label(order.serviceStatus)}
            </Pill>
            {order.requiresQuotation && (
              <Pill className="border-purple-400/40 bg-purple-400/10 text-purple-200">
                Quote: {label(order.quoteStatus)}
              </Pill>
            )}
            {order.standalone && (
              <Pill className="border-cyan-400/40 bg-cyan-400/10 text-cyan-200">
                Standalone
              </Pill>
            )}
          </div>
          <p className="mt-1.5 text-sm font-semibold text-text-primary">
            {order.customerName}
            <span className="ml-2 inline-flex items-center gap-1 text-xs font-normal text-text-muted">
              <Phone size={11} /> {order.phone}
            </span>
          </p>
          {order.bookingCode && order.checkIn && order.checkOut ? (
            <p className="mt-1 text-xs text-text-muted">
              Booking <span className="font-mono font-semibold">{order.bookingCode}</span>
              {order.propertyName ? ` · ${order.propertyName}` : ''} ·{' '}
              {formatShortDate(order.checkIn)} → {formatShortDate(order.checkOut)}
            </p>
          ) : (
            <p className="mt-1 text-xs text-text-muted">No website booking linked</p>
          )}
          <p className="mt-1 text-xs text-text-muted">
            Submitted {formatDateTime(order.createdAt)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] uppercase tracking-[0.14em] text-text-muted">Total</p>
          <p className="font-display text-xl font-bold text-text-primary">
            {order.totalPaise > 0 ? formatINR(order.totalPaise) : 'No payment due'}
          </p>
        </div>
      </div>

      {order.items.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-surface-300/50">
          <ul className="divide-y divide-surface-300/40">
            {order.items.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-4 px-4 py-3">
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
                    {item.category ?? label(item.kind)}
                    {item.durationMinutes ? ` · ${item.durationMinutes} min` : ''}
                    {' · '}
                    {formatINR(item.unitPricePaise)} each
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

      {order.customRequirements && (
        <div className="rounded-2xl border border-purple-400/30 bg-purple-400/10 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-purple-200">
            Other requirements — quotation required
          </p>
          <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-text-secondary">
            {order.customRequirements}
          </p>
          <p className="mt-2 text-[11px] text-text-muted">
            Custom requirements are excluded from the priced add-ons total.
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
            Add-on payment
          </p>
          <div className="mt-2 flex flex-col gap-1 text-sm text-text-secondary">
            <span>
              Priced add-ons: <strong className="text-text-primary">{formatINR(order.itemsTotalPaise)}</strong>
            </span>
            {order.quoteAmountPaise > 0 && (
              <span>
                Quotation: <strong className="text-text-primary">{formatINR(order.quoteAmountPaise)}</strong>
              </span>
            )}
            <span>
              Total: <strong className="text-text-primary">{formatINR(order.totalPaise)}</strong>
            </span>
            {order.utr && (
              <span className="font-mono text-xs text-text-primary">UTR: {order.utr}</span>
            )}
            <span className="text-xs text-text-muted">
              Submitted: {formatDateTime(order.paymentSubmittedAt)}
            </span>
            {order.paymentRejectionMessage && (
              <span className="text-xs text-rose-300">{order.paymentRejectionMessage}</span>
            )}
          </div>
          {paymentPending && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleAcceptPayment()}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition-colors hover:border-emerald-400/60 hover:bg-emerald-400/10 disabled:opacity-50"
              >
                {busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                Accept payment
              </button>
              <button
                type="button"
                onClick={() => void handleRejectPayment()}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 px-3 py-1.5 text-xs font-semibold text-rose-300 transition-colors hover:border-rose-400/60 hover:bg-rose-400/10 disabled:opacity-50"
              >
                <X size={12} /> Reject payment
              </button>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted">
            Service fulfilment
          </p>
          <div className="mt-3 grid gap-3">
            <Select
              value={serviceStatus}
              onChange={(event) => setServiceStatus(event.target.value as AdminAddOnServiceStatus)}
              aria-label="Service status"
            >
              {SERVICE_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {label(status)}
                </option>
              ))}
            </Select>
            <TextArea
              value={serviceNote}
              onChange={(event) => setServiceNote(event.target.value)}
              maxLength={1000}
              rows={2}
              placeholder="Optional note saved with this service status."
              aria-label="Service note"
            />
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" onClick={() => void handleService()} disabled={busy}>
                {busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                Update service
              </Button>
              {order.serviceNote && order.serviceNote !== serviceNote.trim() && (
                <span className="text-[11px] text-amber-300">Unsaved note changes</span>
              )}
            </div>
            <p className="text-[11px] text-text-muted">
              Payment and service statuses are independent. Updating one never changes the other.
            </p>
          </div>
        </div>
      </div>

      {order.requiresQuotation && (
        <div className="rounded-2xl border border-purple-400/30 bg-purple-400/[0.06] p-4">
          <div className="flex items-center gap-2">
            <Quote size={15} className="text-purple-200" />
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-purple-200">
              Custom quotation
            </p>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-text-secondary">
            <span>
              Status: <strong className="text-text-primary">{label(order.quoteStatus)}</strong>
            </span>
            {order.quoteAmountPaise > 0 && (
              <span>
                Amount: <strong className="text-text-primary">{formatINR(order.quoteAmountPaise)}</strong>
              </span>
            )}
            {order.quoteMessage && <span className="text-xs text-text-muted">{order.quoteMessage}</span>}
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
            <Field label="Quote (₹)">
              <TextInput
                value={quoteAmount}
                onChange={(event) => setQuoteAmount(event.target.value)}
                inputMode="decimal"
                placeholder="e.g. 2500"
              />
            </Field>
            <Field label="Quote note (optional)">
              <TextInput
                value={quoteMessage}
                onChange={(event) => setQuoteMessage(event.target.value)}
                maxLength={1000}
                placeholder="Shown to the guest with the quotation."
              />
            </Field>
            <Button type="button" onClick={() => void handleQuote()} disabled={busy}>
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
              Send quote
            </Button>
          </div>

          {order.quotePaymentStatus && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-text-secondary">
              <Pill className={paymentTone(order.quotePaymentStatus)}>
                Quote payment: {label(order.quotePaymentStatus)}
              </Pill>
              {order.quoteUtr && (
                <span className="font-mono text-xs text-text-primary">UTR: {order.quoteUtr}</span>
              )}
              <span className="text-xs text-text-muted">
                {formatDateTime(order.quotePaymentSubmittedAt)}
              </span>
              {order.quotePaymentRejectionMessage && (
                <span className="text-xs text-rose-300">{order.quotePaymentRejectionMessage}</span>
              )}
            </div>
          )}

          {quotePaymentPending && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleAcceptQuotePayment()}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition-colors hover:border-emerald-400/60 hover:bg-emerald-400/10 disabled:opacity-50"
              >
                {busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                Accept quote payment
              </button>
              <button
                type="button"
                onClick={() => void handleRejectQuotePayment()}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 px-3 py-1.5 text-xs font-semibold text-rose-300 transition-colors hover:border-rose-400/60 hover:bg-rose-400/10 disabled:opacity-50"
              >
                <X size={12} /> Reject quote payment
              </button>
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      )}
    </div>
  )
}

export function AddOnOrdersTab() {
  const [orders, setOrders] = useState<AdminAddOnOrder[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | AdminAddOnPaymentStatus>('ALL')
  const [serviceFilter, setServiceFilter] = useState<'ALL' | AdminAddOnServiceStatus>('ALL')

  useEffect(() => {
    let active = true
    fetchAdminAddOnOrders()
      .then((items) => {
        if (!active) return
        setOrders(items)
        setStatus('ready')
      })
      .catch((error) => {
        if (!active) return
        setStatus('error')
        setLoadError(errorMessage(error))
      })
    return () => {
      active = false
    }
  }, [])

  const visible = useMemo(
    () =>
      orders.filter(
        (order) =>
          (paymentFilter === 'ALL' || order.paymentStatus === paymentFilter) &&
          (serviceFilter === 'ALL' || order.serviceStatus === serviceFilter)
      ),
    [orders, paymentFilter, serviceFilter]
  )

  const pendingPayments = orders.filter(
    (order) => order.paymentStatus === 'PENDING' && order.totalPaise > 0
  ).length
  const pendingService = orders.filter((order) =>
    ['PENDING_REVIEW', 'IN_PROGRESS'].includes(order.serviceStatus)
  ).length
  const pendingQuotes = orders.filter((order) => order.requiresQuotation).length

  function handleUpdated(updated: AdminAddOnOrder) {
    setOrders((previous) => previous.map((order) => (order.id === updated.id ? updated : order)))
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-purple-bright">
          Add-ons
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
          ADD-ON ORDERS
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-text-muted">
          Verify add-on payments, manage service fulfilment and quote custom
          requirements. These actions never modify the guest&apos;s original booking or its payment.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="card-surface rounded-panel p-4">
          <p className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.14em] text-text-muted">
            <Clock size={12} /> Requests
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-text-primary">
            {status === 'ready' ? orders.length : '—'}
          </p>
        </div>
        <div className="card-surface rounded-panel p-4">
          <p className="text-[11px] uppercase tracking-[0.14em] text-text-muted">Payments pending</p>
          <p className="mt-1 font-display text-2xl font-bold text-amber-300">
            {status === 'ready' ? pendingPayments : '—'}
          </p>
        </div>
        <div className="card-surface rounded-panel p-4">
          <p className="text-[11px] uppercase tracking-[0.14em] text-text-muted">Service open</p>
          <p className="mt-1 font-display text-2xl font-bold text-cyan-300">
            {status === 'ready' ? pendingService : '—'}
          </p>
        </div>
        <div className="card-surface rounded-panel p-4">
          <p className="text-[11px] uppercase tracking-[0.14em] text-text-muted">Quotation requests</p>
          <p className="mt-1 font-display text-2xl font-bold text-purple-200">
            {status === 'ready' ? pendingQuotes : '—'}
          </p>
        </div>
      </div>

      {loadError && <ErrorBanner message={loadError} />}

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-full border border-surface-300/50 p-1">
          {PAYMENT_FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setPaymentFilter(value)}
              className={cn(
                'rounded-full px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] transition-colors',
                paymentFilter === value
                  ? 'bg-gradient-to-r from-purple/25 to-cyan/25 text-text-primary ring-1 ring-purple/30'
                  : 'text-text-muted hover:text-text-primary'
              )}
            >
              {value === 'ALL' ? 'All payments' : label(value)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-full border border-surface-300/50 p-1">
          {SERVICE_FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setServiceFilter(value)}
              className={cn(
                'rounded-full px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] transition-colors',
                serviceFilter === value
                  ? 'bg-gradient-to-r from-purple/25 to-cyan/25 text-text-primary ring-1 ring-purple/30'
                  : 'text-text-muted hover:text-text-primary'
              )}
            >
              {value === 'ALL' ? 'All service' : label(value)}
            </button>
          ))}
        </div>
      </div>

      {status === 'loading' && (
        <div className="flex items-center justify-center gap-3 py-20 text-text-muted">
          <Loader2 size={20} className="animate-spin" /> Loading add-on orders…
        </div>
      )}

      {status === 'error' && <ErrorBanner message={loadError ?? 'Failed to load add-on orders.'} />}

      {status === 'ready' && visible.length === 0 && (
        <div className="card-surface rounded-panel p-12 text-center text-text-muted">
          <CalendarDays size={22} className="mx-auto text-text-muted" />
          <p className="mt-3 font-display text-lg text-text-primary">No requests match these filters.</p>
          <p className="mt-2 text-sm">
            Guests submit add-on requests from the public Add-ons page.
          </p>
        </div>
      )}

      {status === 'ready' && visible.length > 0 && (
        <div className="flex flex-col gap-4">
          {visible.map((order) => (
            <AddOnOrderCard key={order.id} order={order} onUpdated={handleUpdated} />
          ))}
        </div>
      )}
    </div>
  )
}
