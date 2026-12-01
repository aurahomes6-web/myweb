import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Loader2,
  Moon,
  Pencil,
  Plus,
  Save,
  Trash2,
} from 'lucide-react'
import Button from '@/components/ui/Button'
import { ErrorBanner, Field, Select, TextInput } from '@/components/admin/AdminFormControls'
import { formatINR, formatINRWithoutSymbol, parseINRToPaise } from '@/lib/money'
import { formatDurationHours } from '@/lib/date'
import {
  AdminApiError,
  createAdminCheckInCheckoutOption,
  deleteAdminCheckInCheckoutOption,
  fetchAdminCheckInCheckoutSettings,
  reorderAdminCheckInCheckoutOptions,
  updateAdminCheckInCheckoutOption,
  updateAdminCheckInCheckoutSettings,
} from '@/services/admin'
import type {
  AdminCheckInCheckoutOption,
  AdminCheckInCheckoutOptionType,
  AdminCheckInCheckoutSettings,
} from '@/types/admin'

function errorMessage(error: unknown): string {
  if (error instanceof AdminApiError) {
    if (error.status === 401) {
      return 'Your admin session is missing or has expired. Sign in again.'
    }
    if (error.status === 403) {
      return 'The admin request was blocked by security checks. Reload the page and try again.'
    }
    if (error.status === 503) {
      return 'Admin authentication is not configured on the server.'
    }
    if (error.status >= 500) {
      return 'The server could not load these settings. Confirm the check-in/check-out migration is applied, then retry.'
    }
    return error.details?.[0]?.message ?? error.message
  }
  if (error instanceof TypeError) {
    return 'Could not reach the server. Check your connection and try again.'
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

function sortOptions(options: AdminCheckInCheckoutOption[]) {
  return [...options].sort((left, right) => {
    if (left.sortOrder !== right.sortOrder) return left.sortOrder - right.sortOrder
    return left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id)
  })
}

function priceInputValue(paise: number): string {
  return formatINRWithoutSymbol(paise).replace(/,/g, '')
}

interface ParsedOptionForm {
  durationHours: number
  label: string
  pricePaise: number
}

function parseOptionForm(
  duration: string,
  label: string,
  price: string
): { ok: true; value: ParsedOptionForm } | { ok: false; message: string } {
  const normalizedDuration = duration.trim()
  const durationHours = Number(normalizedDuration)
  if (!normalizedDuration || !Number.isFinite(durationHours) || durationHours <= 0) {
    return { ok: false, message: 'Enter a duration in hours, for example 1.5.' }
  }
  const normalizedLabel = label.trim()
  if (!normalizedLabel) {
    return { ok: false, message: 'Enter a customer-facing label.' }
  }
  const pricePaise = parseINRToPaise(price)
  if (pricePaise === null) {
    return { ok: false, message: 'Enter a valid extra charge in INR.' }
  }
  return {
    ok: true,
    value: { durationHours, label: normalizedLabel, pricePaise },
  }
}

interface OptionSectionProps {
  type: AdminCheckInCheckoutOptionType
  heading: string
  description: string
  enabled: boolean
  options: AdminCheckInCheckoutOption[]
  onOptionsChange: (type: AdminCheckInCheckoutOptionType, options: AdminCheckInCheckoutOption[]) => void
  onError: (message: string | null) => void
  onSuccess: (message: string | null) => void
}

function OptionSection({
  type,
  heading,
  description,
  enabled,
  options,
  onOptionsChange,
  onError,
  onSuccess,
}: OptionSectionProps) {
  const [duration, setDuration] = useState('1')
  const [label, setLabel] = useState('')
  const [price, setPrice] = useState('')
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDuration, setEditDuration] = useState('')
  const [editLabel, setEditLabel] = useState('')
  const [editPrice, setEditPrice] = useState('')
  const [savingEditId, setSavingEditId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [reordering, setReordering] = useState(false)

  const busy = creating || savingEditId !== null || busyId !== null || reordering

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = parseOptionForm(duration, label, price)
    if (!parsed.ok) {
      setFormError(parsed.message)
      return
    }

    setCreating(true)
    setFormError(null)
    onError(null)
    onSuccess(null)
    try {
      const created = await createAdminCheckInCheckoutOption({
        type,
        durationHours: parsed.value.durationHours,
        label: parsed.value.label,
        pricePaise: parsed.value.pricePaise,
      })
      onOptionsChange(type, sortOptions([...options, created]))
      setDuration('1')
      setLabel('')
      setPrice('')
      onSuccess('Option added.')
    } catch (error) {
      setFormError(errorMessage(error))
    } finally {
      setCreating(false)
    }
  }

  function beginEdit(option: AdminCheckInCheckoutOption) {
    setEditingId(option.id)
    setEditDuration(String(option.durationHours))
    setEditLabel(option.label)
    setEditPrice(priceInputValue(option.pricePaise))
    onError(null)
    onSuccess(null)
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingId) return
    const parsed = parseOptionForm(editDuration, editLabel, editPrice)
    if (!parsed.ok) {
      onError(parsed.message)
      return
    }

    const id = editingId
    setSavingEditId(id)
    onError(null)
    onSuccess(null)
    try {
      const updated = await updateAdminCheckInCheckoutOption(id, {
        durationHours: parsed.value.durationHours,
        label: parsed.value.label,
        pricePaise: parsed.value.pricePaise,
      })
      onOptionsChange(
        type,
        sortOptions(options.map((option) => (option.id === id ? updated : option)))
      )
      setEditingId(null)
      onSuccess('Option updated.')
    } catch (error) {
      onError(errorMessage(error))
    } finally {
      setSavingEditId(null)
    }
  }

  async function toggleActive(option: AdminCheckInCheckoutOption) {
    setBusyId(option.id)
    onError(null)
    onSuccess(null)
    try {
      const updated = await updateAdminCheckInCheckoutOption(option.id, {
        isActive: !option.isActive,
      })
      onOptionsChange(
        type,
        sortOptions(options.map((item) => (item.id === option.id ? updated : item)))
      )
      onSuccess(updated.isActive ? 'Option activated.' : 'Option deactivated.')
    } catch (error) {
      onError(errorMessage(error))
    } finally {
      setBusyId(null)
    }
  }

  async function moveOption(index: number, direction: -1 | 1) {
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= options.length) return

    const reordered = [...options]
    const current = reordered[index]
    reordered[index] = reordered[targetIndex]
    reordered[targetIndex] = current
    setReordering(true)
    onError(null)
    onSuccess(null)
    try {
      const next = await reorderAdminCheckInCheckoutOptions(
        type,
        reordered.map((option) => option.id)
      )
      onOptionsChange(type, sortOptions(next))
      onSuccess('Order updated.')
    } catch (error) {
      onError(errorMessage(error))
    } finally {
      setReordering(false)
    }
  }

  async function removeOption(option: AdminCheckInCheckoutOption) {
    if (!window.confirm(`Delete “${option.label}”? Existing customer requests are not changed.`)) {
      return
    }
    setBusyId(option.id)
    onError(null)
    onSuccess(null)
    try {
      await deleteAdminCheckInCheckoutOption(option.id)
      onOptionsChange(
        type,
        options.filter((item) => item.id !== option.id)
      )
      if (editingId === option.id) setEditingId(null)
      onSuccess('Option deleted.')
    } catch (error) {
      onError(errorMessage(error))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="glass rounded-3xl p-5 shadow-card sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-text-primary">{heading}</h2>
          <p className="mt-1 text-xs text-text-muted">{description}</p>
        </div>
        <span
          className={
            enabled
              ? 'rounded-full bg-cyan/20 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-cyan-bright'
              : 'rounded-full bg-surface-300/30 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted'
          }
        >
          {enabled ? 'Requests on' : 'Requests off'}
        </span>
      </div>

      <form onSubmit={handleCreate} className="mt-5 rounded-2xl border border-surface-300/45 bg-surface-100/35 p-4 sm:p-5">
        <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
          Add option
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Duration (hours)">
            <TextInput
              type="number"
              min="0.25"
              max="24"
              step="0.25"
              value={duration}
              onChange={(event) => {
                setDuration(event.target.value)
                if (formError) setFormError(null)
              }}
              disabled={creating}
            />
          </Field>
          <Field label="Customer label">
            <TextInput
              value={label}
              maxLength={80}
              placeholder="Early check-in"
              onChange={(event) => {
                setLabel(event.target.value)
                if (formError) setFormError(null)
              }}
              disabled={creating}
            />
          </Field>
          <Field label="Extra charge (INR)">
            <TextInput
              inputMode="decimal"
              placeholder="500"
              value={price}
              onChange={(event) => {
                setPrice(event.target.value)
                if (formError) setFormError(null)
              }}
              disabled={creating}
            />
          </Field>
        </div>
        {formError && <p className="mt-3 text-xs text-magenta-bright">{formError}</p>}
        <div className="mt-4 flex justify-end">
          <Button type="submit" size="sm" disabled={creating || busy}>
            {creating ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
            {creating ? 'Adding…' : 'Add option'}
          </Button>
        </div>
      </form>

      {options.length === 0 ? (
        <p className="mt-5 rounded-2xl border border-dashed border-surface-300/50 bg-surface-100/25 p-5 text-center text-sm text-text-muted">
          No options yet. Customers cannot request this extra time until you add an active option.
        </p>
      ) : (
        <ol className="mt-5 flex flex-col gap-3">
          {options.map((option, index) => (
            <li
              key={option.id}
              className="rounded-2xl border border-surface-300/45 bg-surface-100/35 p-4 sm:p-5"
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-text-muted">
                      Position {index + 1}
                    </span>
                    <span
                      className={
                        option.isActive
                          ? 'rounded-full bg-cyan/20 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-cyan-bright'
                          : 'rounded-full bg-surface-300/30 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted'
                      }
                    >
                      {option.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </div>

                  {editingId === option.id ? (
                    <form onSubmit={saveEdit} className="mt-3">
                      <div className="grid gap-4 sm:grid-cols-3">
                        <Field label="Duration (hours)">
                          <TextInput
                            type="number"
                            min="0.25"
                            max="24"
                            step="0.25"
                            value={editDuration}
                            onChange={(event) => setEditDuration(event.target.value)}
                            disabled={savingEditId === option.id}
                            autoFocus
                          />
                        </Field>
                        <Field label="Customer label">
                          <TextInput
                            value={editLabel}
                            maxLength={80}
                            onChange={(event) => setEditLabel(event.target.value)}
                            disabled={savingEditId === option.id}
                          />
                        </Field>
                        <Field label="Extra charge (INR)">
                          <TextInput
                            inputMode="decimal"
                            value={editPrice}
                            onChange={(event) => setEditPrice(event.target.value)}
                            disabled={savingEditId === option.id}
                          />
                        </Field>
                      </div>
                      <div className="mt-3 flex flex-wrap justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setEditingId(null)}
                          disabled={savingEditId === option.id}
                        >
                          Cancel
                        </Button>
                        <Button type="submit" size="sm" disabled={savingEditId === option.id}>
                          {savingEditId === option.id ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <Save size={14} />
                          )}
                          Save changes
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <p className="mt-3 text-sm text-text-primary">
                      <span className="font-semibold">{option.label}</span>
                      <span className="text-text-muted">
                        {' '}
                        · {formatDurationHours(option.durationMinutes)} ·{' '}
                        {formatINR(option.pricePaise)}
                      </span>
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="px-3 py-1.5"
                    onClick={() => void moveOption(index, -1)}
                    disabled={busy || index === 0}
                    aria-label={`Move ${option.label} up`}
                  >
                    <ArrowUp size={14} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="px-3 py-1.5"
                    onClick={() => void moveOption(index, 1)}
                    disabled={busy || index === options.length - 1}
                    aria-label={`Move ${option.label} down`}
                  >
                    <ArrowDown size={14} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="px-3 py-1.5"
                    onClick={() => beginEdit(option)}
                    disabled={busy}
                    aria-label={`Edit ${option.label}`}
                  >
                    <Pencil size={14} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="px-3 py-1.5"
                    onClick={() => void toggleActive(option)}
                    disabled={busy}
                    aria-label={`${option.isActive ? 'Deactivate' : 'Activate'} ${option.label}`}
                  >
                    {busyId === option.id ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : option.isActive ? (
                      'On'
                    ) : (
                      'Off'
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="px-3 py-1.5 text-magenta-bright hover:text-magenta-bright"
                    onClick={() => void removeOption(option)}
                    disabled={busy}
                    aria-label={`Delete ${option.label}`}
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export function CheckInCheckoutSettingsTab() {
  const [settings, setSettings] = useState<AdminCheckInCheckoutSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)

  const [standardCheckInTime, setStandardCheckInTime] = useState('14:00')
  const [standardCheckOutTime, setStandardCheckOutTime] = useState('11:00')
  const [earlyCheckInEnabled, setEarlyCheckInEnabled] = useState(true)
  const [lateCheckoutEnabled, setLateCheckoutEnabled] = useState(true)
  const [savingSettings, setSavingSettings] = useState(false)
  const [settingsError, setSettingsError] = useState<string | null>(null)

  const applySettings = useCallback((next: AdminCheckInCheckoutSettings) => {
    setSettings(next)
    setStandardCheckInTime(next.standardCheckInTime)
    setStandardCheckOutTime(next.standardCheckOutTime)
    setEarlyCheckInEnabled(next.earlyCheckInEnabled)
    setLateCheckoutEnabled(next.lateCheckoutEnabled)
  }, [])

  const loadSettings = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      applySettings(await fetchAdminCheckInCheckoutSettings())
    } catch (error) {
      setLoadError(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }, [applySettings])

  useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  const earlyOptions = useMemo(
    () => sortOptions(settings?.earlyCheckInOptions ?? []),
    [settings]
  )
  const lateOptions = useMemo(
    () => sortOptions(settings?.lateCheckoutOptions ?? []),
    [settings]
  )

  function handleOptionsChange(
    type: AdminCheckInCheckoutOptionType,
    nextOptions: AdminCheckInCheckoutOption[]
  ) {
    setSettings((current) => {
      if (!current) return current
      return type === 'EARLY_CHECK_IN'
        ? { ...current, earlyCheckInOptions: nextOptions }
        : { ...current, lateCheckoutOptions: nextOptions }
    })
  }

  async function handleSaveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSavingSettings(true)
    setSettingsError(null)
    setActionError(null)
    setActionSuccess(null)
    try {
      const next = await updateAdminCheckInCheckoutSettings({
        standardCheckInTime,
        standardCheckOutTime,
        earlyCheckInEnabled,
        lateCheckoutEnabled,
      })
      applySettings(next)
      setActionSuccess('Standard timings and request availability saved.')
    } catch (error) {
      setSettingsError(errorMessage(error))
    } finally {
      setSavingSettings(false)
    }
  }

  return (
    <section className="flex flex-col gap-7">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-purple-bright">
          Stay Timing
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold text-text-primary">
          Check-in &amp; Checkout Settings
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-text-muted">
          Set the standard check-in and checkout times, then add the optional paid
          early check-in and late checkout durations customers can request after
          their booking is confirmed. All times are Asia/Kolkata (IST).
        </p>
      </div>

      {loadError ? (
        <div className="flex flex-col items-start gap-3">
          <ErrorBanner message={loadError} />
          <Button variant="secondary" size="sm" onClick={() => void loadSettings()}>
            Retry
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="glass flex items-center justify-center gap-3 rounded-3xl p-12 text-sm text-text-muted">
          <Loader2 size={18} className="animate-spin" />
          Loading settings…
        </div>
      ) : settings && !loadError ? (
        <>
          <form
            onSubmit={handleSaveSettings}
            className="glass rounded-3xl p-5 shadow-card sm:p-6"
          >
            <div className="mb-5 flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-purple/15 text-purple-bright">
                <Clock size={19} />
              </span>
              <div>
                <h2 className="font-display text-lg font-semibold text-text-primary">
                  Standard timings
                </h2>
                <p className="text-xs text-text-muted">
                  Shown to guests and included in their WhatsApp request.
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Standard check-in time (IST)">
                <TextInput
                  type="time"
                  value={standardCheckInTime}
                  onChange={(event) => {
                    setStandardCheckInTime(event.target.value)
                    if (settingsError) setSettingsError(null)
                  }}
                  disabled={savingSettings}
                  required
                />
              </Field>
              <Field label="Standard checkout time (IST)">
                <TextInput
                  type="time"
                  value={standardCheckOutTime}
                  onChange={(event) => {
                    setStandardCheckOutTime(event.target.value)
                    if (settingsError) setSettingsError(null)
                  }}
                  disabled={savingSettings}
                  required
                />
              </Field>
              <Field label="Early check-in requests">
                <Select
                  value={earlyCheckInEnabled ? 'on' : 'off'}
                  onChange={(event) => setEarlyCheckInEnabled(event.target.value === 'on')}
                  disabled={savingSettings}
                >
                  <option value="on">Enabled</option>
                  <option value="off">Disabled</option>
                </Select>
              </Field>
              <Field label="Late checkout requests">
                <Select
                  value={lateCheckoutEnabled ? 'on' : 'off'}
                  onChange={(event) => setLateCheckoutEnabled(event.target.value === 'on')}
                  disabled={savingSettings}
                >
                  <option value="on">Enabled</option>
                  <option value="off">Disabled</option>
                </Select>
              </Field>
            </div>

            {settingsError && <p className="mt-3 text-xs text-magenta-bright">{settingsError}</p>}

            <div className="mt-5 flex justify-end">
              <Button type="submit" size="sm" disabled={savingSettings}>
                {savingSettings ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Save size={15} />
                )}
                {savingSettings ? 'Saving…' : 'Save settings'}
              </Button>
            </div>
          </form>

          {actionError ? <ErrorBanner message={actionError} /> : null}
          {actionSuccess ? (
            <div className="rounded-xl border border-cyan/40 bg-cyan/10 px-4 py-3 text-sm text-cyan-bright">
              {actionSuccess}
            </div>
          ) : null}

          <OptionSection
            type="EARLY_CHECK_IN"
            heading="Early check-in options"
            description="Paid durations a guest can request before the standard check-in time."
            enabled={settings.earlyCheckInEnabled}
            options={earlyOptions}
            onOptionsChange={handleOptionsChange}
            onError={setActionError}
            onSuccess={setActionSuccess}
          />

          <OptionSection
            type="LATE_CHECKOUT"
            heading="Late checkout options"
            description="Paid durations a guest can request after the standard checkout time."
            enabled={settings.lateCheckoutEnabled}
            options={lateOptions}
            onOptionsChange={handleOptionsChange}
            onError={setActionError}
            onSuccess={setActionSuccess}
          />
        </>
      ) : null}

      <div className="flex items-start gap-3 rounded-2xl border border-surface-300/45 bg-surface-100/35 p-4 text-xs leading-relaxed text-text-muted">
        <Moon size={16} className="mt-0.5 shrink-0 text-cyan-bright" />
        <p>
          Charges are estimates shown to the guest and in the WhatsApp request. A
          request never changes the booking dates, standard timings, status or
          payment amount — the team confirms extra time and payment separately.
        </p>
      </div>
    </section>
  )
}
