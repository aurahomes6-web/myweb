import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Loader2, RefreshCw, Wallet } from 'lucide-react'
import Button from '@/components/ui/Button'
import { ErrorBanner, Field, Select, TextInput } from '@/components/admin/AdminFormControls'
import {
  AdminApiError,
  createAdminWageSettlement,
  fetchAdminIncompleteWork,
  fetchAdminProperties,
  fetchAdminWageLedger,
  fetchAdminWageSettlements,
  fetchAdminWorkers,
  type AdminWageLedgerQuery,
} from '@/services/admin'
import { formatINR } from '@/lib/money'
import { formatDayMonthYear, toISODate, today } from '@/lib/date'
import type {
  AdminIncompleteWork,
  AdminProperty,
  AdminWageEntry,
  AdminWageLedger,
  AdminWageSettlement,
  AdminWorker,
} from '@/types/admin'

/**
 * Admin → Wage Settlement.
 *
 * Shows completed wage entries for a selected period and settles the FULL
 * selected unpaid amount in one permanent settlement. Partial settlement is not
 * offered: the server recomputes the total from the selected entry ids, marks
 * every entry settled and keeps a permanent settlement record. Incomplete work
 * is shown separately and never contributes to a payable total.
 */

type Preset = 'month' | 'week' | 'custom'
type LoadState = 'loading' | 'error' | 'ready'

function currentMonthKey(): string {
  return toISODate(today()).slice(0, 7)
}

export function WageSettlementTab() {
  const [state, setState] = useState<LoadState>('loading')
  const [loadError, setLoadError] = useState<string | null>(null)

  const [workers, setWorkers] = useState<AdminWorker[]>([])
  const [properties, setProperties] = useState<AdminProperty[]>([])
  const [ledger, setLedger] = useState<AdminWageLedger | null>(null)
  const [settlements, setSettlements] = useState<AdminWageSettlement[]>([])
  const [incomplete, setIncomplete] = useState<AdminIncompleteWork[]>([])

  const [preset, setPreset] = useState<Preset>('month')
  const [month, setMonth] = useState(currentMonthKey())
  const [week, setWeek] = useState(toISODate(today()))
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [workerId, setWorkerId] = useState('')
  const [propertyId, setPropertyId] = useState('')

  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [paymentDate, setPaymentDate] = useState(toISODate(today()))
  const [paymentMethod, setPaymentMethod] = useState('Cash')
  const [referenceNote, setReferenceNote] = useState('')

  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const buildQuery = useCallback((): AdminWageLedgerQuery => {
    const query: AdminWageLedgerQuery = {}
    if (preset === 'month' && month) query.month = month
    if (preset === 'week' && week) query.week = week
    if (preset === 'custom') {
      if (from) query.from = from
      if (to) query.to = to
    }
    if (workerId) query.workerId = workerId
    if (propertyId) query.propertyId = propertyId
    return query
  }, [preset, month, week, from, to, workerId, propertyId])

  const loadLedger = useCallback(
    async (query: AdminWageLedgerQuery) => {
      setBusy(true)
      setActionError(null)
      try {
        const next = await fetchAdminWageLedger(query)
        setLedger(next)
        setSelected(new Set())
      } catch (err) {
        setActionError(
          err instanceof AdminApiError ? err.message : 'Could not load the wage ledger.'
        )
      } finally {
        setBusy(false)
      }
    },
    []
  )

  useEffect(() => {
    let cancelled = false
    async function boot() {
      try {
        const [nextWorkers, nextProperties, nextSettlements, nextIncomplete] = await Promise.all([
          fetchAdminWorkers(),
          fetchAdminProperties(),
          fetchAdminWageSettlements(),
          fetchAdminIncompleteWork(),
        ])
        if (cancelled) return
        setWorkers(nextWorkers)
        setProperties(nextProperties)
        setSettlements(nextSettlements)
        setIncomplete(nextIncomplete)
        const nextLedger = await fetchAdminWageLedger({ month: currentMonthKey() })
        if (cancelled) return
        setLedger(nextLedger)
        setState('ready')
      } catch (err) {
        if (cancelled) return
        setState('error')
        setLoadError(
          err instanceof AdminApiError ? err.message : 'Failed to load wage settlement data.'
        )
      }
    }
    void boot()
    return () => {
      cancelled = true
    }
  }, [])

  const entries = useMemo(() => ledger?.entries ?? [], [ledger])
  const unsettled = useMemo(
    () => entries.filter((entry) => entry.settlementStatus === 'UNSETTLED'),
    [entries]
  )
  const selectedEntries = useMemo(
    () => unsettled.filter((entry) => selected.has(entry.id)),
    [unsettled, selected]
  )
  const selectedTotal = useMemo(
    () => selectedEntries.reduce((sum, entry) => sum + entry.amountPaise, 0),
    [selectedEntries]
  )

  function toggleEntry(entry: AdminWageEntry) {
    if (entry.settlementStatus !== 'UNSETTLED') return
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(entry.id)) next.delete(entry.id)
      else next.add(entry.id)
      return next
    })
  }

  function toggleAll() {
    setSelected((current) => {
      if (current.size === unsettled.length) return new Set()
      return new Set(unsettled.map((entry) => entry.id))
    })
  }

  async function handleApplyFilters(event: FormEvent) {
    event.preventDefault()
    setNotice(null)
    await loadLedger(buildQuery())
  }

  async function handleSettle(event: FormEvent) {
    event.preventDefault()
    setActionError(null)
    setNotice(null)
    if (selectedEntries.length === 0) {
      setActionError('Select at least one unsettled wage entry to settle.')
      return
    }
    setBusy(true)
    try {
      const settlement = await createAdminWageSettlement({
        entryIds: selectedEntries.map((entry) => entry.id),
        paymentDate,
        paymentMethod: paymentMethod.trim(),
        referenceNote: referenceNote.trim() === '' ? null : referenceNote.trim(),
      })
      setNotice(
        `Settled ${settlement.entryCount} ${settlement.entryCount === 1 ? 'entry' : 'entries'} for ${formatINR(settlement.amountPaise)}.`
      )
      setReferenceNote('')
      const [nextLedger, nextSettlements, nextIncomplete] = await Promise.all([
        fetchAdminWageLedger(buildQuery()),
        fetchAdminWageSettlements(),
        fetchAdminIncompleteWork(),
      ])
      setLedger(nextLedger)
      setSettlements(nextSettlements)
      setIncomplete(nextIncomplete)
      setSelected(new Set())
    } catch (err) {
      setActionError(
        err instanceof AdminApiError ? err.message : 'Could not record the settlement.'
      )
    } finally {
      setBusy(false)
    }
  }

  if (state === 'loading') {
    return (
      <div className="flex items-center justify-center gap-3 py-20 text-text-muted">
        <Loader2 size={20} className="animate-spin" />
        Loading wage settlement…
      </div>
    )
  }

  if (state === 'error' || !ledger) {
    return (
      <div className="card-surface flex flex-col items-center gap-3 rounded-panel px-6 py-16 text-center">
        <p className="font-display text-lg font-semibold text-text-primary">
          Could not load wage settlement
        </p>
        <p className="max-w-md text-sm text-text-muted">{loadError}</p>
        <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
          Retry
        </Button>
      </div>
    )
  }

  const summary = ledger.summary

  return (
    <div className="flex flex-col gap-10">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-purple-bright">
          Payroll
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-text-primary">
          Wage settlement
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-text-muted">
          Review completed work, then settle the full selected unpaid amount in one permanent
          settlement. Partial settlement is not available.
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-cyan/40 bg-cyan/10 px-4 py-3 text-sm text-text-primary"
        >
          {notice}
        </div>
      )}
      {actionError && <ErrorBanner message={actionError} />}

      {/* Filters ------------------------------------------------------------ */}
      <section className="card-surface rounded-panel p-6">
        <form onSubmit={handleApplyFilters} className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Field label="Period">
            <Select value={preset} onChange={(event) => setPreset(event.target.value as Preset)}>
              <option value="month">Month</option>
              <option value="week">Week</option>
              <option value="custom">Custom range</option>
            </Select>
          </Field>

          {preset === 'month' && (
            <Field label="Month">
              <TextInput type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
            </Field>
          )}
          {preset === 'week' && (
            <Field label="Any day in the week">
              <TextInput type="date" value={week} onChange={(event) => setWeek(event.target.value)} />
            </Field>
          )}
          {preset === 'custom' && (
            <>
              <Field label="Start date">
                <TextInput type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
              </Field>
              <Field label="End date">
                <TextInput type="date" value={to} onChange={(event) => setTo(event.target.value)} />
              </Field>
            </>
          )}

          <Field label="Worker">
            <Select value={workerId} onChange={(event) => setWorkerId(event.target.value)}>
              <option value="">All workers</option>
              {workers.map((worker) => (
                <option key={worker.id} value={worker.id}>
                  {worker.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Property">
            <Select value={propertyId} onChange={(event) => setPropertyId(event.target.value)}>
              <option value="">All properties</option>
              {properties.map((property) => (
                <option key={property.id} value={property.id}>
                  {property.name}
                </option>
              ))}
            </Select>
          </Field>

          <div className="flex items-end">
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              Apply filters
            </Button>
          </div>
        </form>
        <p className="mt-3 text-xs text-text-muted">
          Showing {formatDayMonthYear(ledger.filter.from)} → {formatDayMonthYear(ledger.filter.to)}
        </p>
      </section>

      {/* Totals ------------------------------------------------------------- */}
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="card-surface rounded-panel p-5">
          <p className="text-[11px] uppercase tracking-[0.16em] text-text-muted">Total earned</p>
          <p className="mt-2 font-display text-2xl font-bold text-text-primary">
            {formatINR(summary.totalEarnedPaise)}
          </p>
          <p className="mt-1 text-xs text-text-muted">{summary.entryCount} completed entries</p>
        </div>
        <div className="card-surface rounded-panel p-5">
          <p className="text-[11px] uppercase tracking-[0.16em] text-text-muted">Unsettled</p>
          <p className="mt-2 font-display text-2xl font-bold text-magenta-bright">
            {formatINR(summary.unsettledPaise)}
          </p>
          <p className="mt-1 text-xs text-text-muted">{summary.unsettledCount} entries awaiting payment</p>
        </div>
        <div className="card-surface rounded-panel p-5">
          <p className="text-[11px] uppercase tracking-[0.16em] text-text-muted">
            Previously settled
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-text-primary">
            {formatINR(summary.settledPaise)}
          </p>
          <p className="mt-1 text-xs text-text-muted">{summary.settledCount} entries already paid</p>
        </div>
      </section>

      {/* Ledger ------------------------------------------------------------- */}
      <section className="card-surface rounded-panel p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-display text-xl font-semibold text-text-primary">
            Completed wage entries
          </h2>
          <span className="text-xs text-text-muted">
            {selectedEntries.length} selected · {formatINR(selectedTotal)}
          </span>
        </div>

        {entries.length === 0 ? (
          <p className="mt-4 text-sm text-text-muted">No completed work in this period.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[56rem] text-left text-sm">
              <thead>
                <tr className="border-b border-surface-300/50 text-[11px] uppercase tracking-[0.14em] text-text-muted">
                  <th className="py-2 pr-3 font-semibold">
                    <input
                      type="checkbox"
                      aria-label="Select all unsettled entries"
                      checked={unsettled.length > 0 && selected.size === unsettled.length}
                      onChange={toggleAll}
                      disabled={unsettled.length === 0}
                    />
                  </th>
                  <th className="py-2 pr-4 font-semibold">Work date</th>
                  <th className="py-2 pr-4 font-semibold">Worker</th>
                  <th className="py-2 pr-4 font-semibold">Property / scope</th>
                  <th className="py-2 pr-4 font-semibold">Category</th>
                  <th className="py-2 pr-4 font-semibold text-right">Amount</th>
                  <th className="py-2 pr-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => {
                  const isSettled = entry.settlementStatus === 'SETTLED'
                  return (
                    <tr key={entry.id} className="border-b border-surface-300/30">
                      <td className="py-3 pr-3">
                        <input
                          type="checkbox"
                          aria-label={`Select wage for ${entry.workerName} on ${entry.workDate}`}
                          checked={selected.has(entry.id)}
                          onChange={() => toggleEntry(entry)}
                          disabled={isSettled}
                        />
                      </td>
                      <td className="py-3 pr-4 text-text-muted">{formatDayMonthYear(entry.workDate)}</td>
                      <td className="py-3 pr-4 text-text-primary">{entry.workerName}</td>
                      <td className="py-3 pr-4 text-text-muted">{entry.propertyName}</td>
                      <td className="py-3 pr-4 text-text-muted">{entry.wageCategoryName}</td>
                      <td className="py-3 pr-4 text-right text-text-primary">
                        {formatINR(entry.amountPaise)}
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={
                            isSettled
                              ? 'rounded-full bg-surface-100 px-2 py-1 text-xs text-text-muted'
                              : 'rounded-full bg-magenta/15 px-2 py-1 text-xs text-magenta-bright'
                          }
                        >
                          {isSettled ? 'Settled' : 'Unsettled'}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        <form onSubmit={handleSettle} className="mt-6 border-t border-surface-300/40 pt-5">
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Payment date">
              <TextInput
                type="date"
                value={paymentDate}
                onChange={(event) => setPaymentDate(event.target.value)}
                required
              />
            </Field>
            <Field label="Payment method">
              <TextInput
                value={paymentMethod}
                onChange={(event) => setPaymentMethod(event.target.value)}
                placeholder="Cash / UPI / Bank transfer"
                required
              />
            </Field>
            <Field label="Reference / note (optional)">
              <TextInput
                value={referenceNote}
                onChange={(event) => setReferenceNote(event.target.value)}
                placeholder="Optional reference"
              />
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-text-muted">
              Full settlement of the selected unpaid amount:{' '}
              <span className="font-semibold text-text-primary">{formatINR(selectedTotal)}</span>
            </p>
            <Button
              type="submit"
              size="sm"
              disabled={busy || selectedEntries.length === 0}
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Wallet size={14} />}
              Settle selected amount
            </Button>
          </div>
          <p className="mt-2 text-xs text-text-muted">
            The server recomputes this total from the selected entries. Already-settled entries
            cannot be selected again.
          </p>
        </form>
      </section>

      {/* Settlement history ------------------------------------------------ */}
      <section className="card-surface rounded-panel p-6">
        <h2 className="font-display text-xl font-semibold text-text-primary">
          Settlement history
        </h2>
        <p className="mt-1 text-sm text-text-muted">
          Permanent records. Wage and settlement history is never deleted.
        </p>

        {settlements.length === 0 ? (
          <p className="mt-4 text-sm text-text-muted">No settlements recorded yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-surface-300/40">
            {settlements.map((settlement) => (
              <li key={settlement.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-medium text-text-primary">
                    {formatINR(settlement.amountPaise)} · {settlement.paymentMethod}
                  </p>
                  <p className="text-xs text-text-muted">
                    Paid {formatDayMonthYear(settlement.paymentDate)} · {settlement.entryCount}{' '}
                    {settlement.entryCount === 1 ? 'entry' : 'entries'}
                    {settlement.referenceNote ? ` · ${settlement.referenceNote}` : ''}
                  </p>
                </div>
                <span className="text-xs text-text-muted">
                  Recorded {new Date(settlement.createdAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Incomplete work ---------------------------------------------------- */}
      <section className="card-surface rounded-panel p-6">
        <h2 className="font-display text-xl font-semibold text-text-primary">
          Incomplete work — no wage payable
        </h2>
        <p className="mt-1 text-sm text-text-muted">
          These assigned scopes still have pending tasks. When the manager finishes and confirms
          them, a wage entry appears for settlement.
        </p>

        {incomplete.length === 0 ? (
          <p className="mt-4 text-sm text-text-muted">No incomplete work reported.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[52rem] text-left text-sm">
              <thead>
                <tr className="border-b border-surface-300/50 text-[11px] uppercase tracking-[0.14em] text-text-muted">
                  <th className="py-2 pr-4 font-semibold">Property</th>
                  <th className="py-2 pr-4 font-semibold">Work date</th>
                  <th className="py-2 pr-4 font-semibold">Assigned worker</th>
                  <th className="py-2 pr-4 font-semibold">Pending tasks</th>
                  <th className="py-2 pr-4 font-semibold">Last updated</th>
                </tr>
              </thead>
              <tbody>
                {incomplete.map((item) => (
                  <tr key={item.id} className="border-b border-surface-300/30 align-top">
                    <td className="py-3 pr-4 text-text-primary">{item.propertyName}</td>
                    <td className="py-3 pr-4 text-text-muted">
                      {formatDayMonthYear(item.workDate)}
                    </td>
                    <td className="py-3 pr-4 text-text-muted">{item.workerName}</td>
                    <td className="py-3 pr-4 text-text-muted">
                      <ul className="list-disc pl-4">
                        {item.pendingTasks.map((task) => (
                          <li key={task.itemId}>
                            {item.scopeType === 'ALL_THREE' ? `${task.propertyName}: ` : ''}
                            {task.title}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="py-3 pr-4 text-text-muted">
                      {new Date(item.lastUpdatedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
