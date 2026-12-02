import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Loader2, Pencil, Plus, RefreshCw, Save, X } from 'lucide-react'
import Button from '@/components/ui/Button'
import { ErrorBanner, Field, Select, TextInput } from '@/components/admin/AdminFormControls'
import {
  AdminApiError,
  createAdminWageCategory,
  createAdminWorker,
  deleteAdminWageCategory,
  fetchAdminIncompleteWork,
  fetchAdminWageSettings,
  fetchAdminWorkers,
  setAdminScopeWage,
  updateAdminWageCategory,
  updateAdminWorker,
} from '@/services/admin'
import { formatINR, formatINRWithoutSymbol, parseINRToPaise } from '@/lib/money'
import { formatDayMonthYear } from '@/lib/date'
import type {
  AdminIncompleteWork,
  AdminWageCategory,
  AdminWageScopeSetting,
  AdminWageSettings,
  AdminWorker,
} from '@/types/admin'

/**
 * Admin → Worker Wages.
 *
 * Configuration ONLY: workers, the wage CATEGORIES that hold each amount, and
 * which category is the default for a penthouse or the all-three scope. A wage
 * is always one amount for a completed work scope — never per checklist task.
 * Historical wage entries snapshot their category + amount, so editing a rate
 * here never changes the past.
 */

type LoadState = 'loading' | 'error' | 'ready'

interface WorkerForm {
  id: string | null
  name: string
  phone: string
  isActive: boolean
}

const emptyWorkerForm: WorkerForm = { id: null, name: '', phone: '', isActive: true }

interface CategoryForm {
  id: string | null
  name: string
  amount: string
  isActive: boolean
}

const emptyCategoryForm: CategoryForm = { id: null, name: '', amount: '', isActive: true }

export function WorkerWagesTab() {
  const [state, setState] = useState<LoadState>('loading')
  const [loadError, setLoadError] = useState<string | null>(null)

  const [workers, setWorkers] = useState<AdminWorker[]>([])
  const [settings, setSettings] = useState<AdminWageSettings | null>(null)
  const [incomplete, setIncomplete] = useState<AdminIncompleteWork[]>([])

  const [workerForm, setWorkerForm] = useState<WorkerForm>(emptyWorkerForm)
  const [workerError, setWorkerError] = useState<string | null>(null)
  const [workerSaving, setWorkerSaving] = useState(false)

  const [categoryForm, setCategoryForm] = useState<CategoryForm>(emptyCategoryForm)
  const [categoryError, setCategoryError] = useState<string | null>(null)
  const [categorySaving, setCategorySaving] = useState(false)

  const [scopeDrafts, setScopeDrafts] = useState<Record<string, string>>({})
  const [scopeError, setScopeError] = useState<string | null>(null)
  const [scopeSaving, setScopeSaving] = useState<string | null>(null)

  const [notice, setNotice] = useState<string | null>(null)

  const categories = useMemo(() => settings?.categories ?? [], [settings])
  const scopes = useMemo(() => settings?.scopes ?? [], [settings])
  const activeCategories = useMemo(
    () => categories.filter((category) => category.isActive),
    [categories]
  )

  const applySettings = useCallback((next: AdminWageSettings) => {
    setSettings(next)
    setScopeDrafts((current) => {
      const drafts: Record<string, string> = {}
      for (const scope of next.scopes) {
        drafts[scope.scopeKey] = current[scope.scopeKey] ?? scope.wageCategoryId ?? ''
      }
      return drafts
    })
  }, [])

  const load = useCallback(async () => {
    setState('loading')
    setLoadError(null)
    try {
      const [nextWorkers, nextSettings, nextIncomplete] = await Promise.all([
        fetchAdminWorkers(),
        fetchAdminWageSettings(),
        fetchAdminIncompleteWork(),
      ])
      setWorkers(nextWorkers)
      applySettings(nextSettings)
      setIncomplete(nextIncomplete)
      setState('ready')
    } catch (err) {
      setState('error')
      setLoadError(
        err instanceof AdminApiError ? err.message : 'Failed to load worker wage settings.'
      )
    }
  }, [applySettings])

  useEffect(() => {
    void load()
  }, [load])

  async function refreshIncomplete() {
    try {
      setIncomplete(await fetchAdminIncompleteWork())
    } catch (err) {
      setNotice(err instanceof AdminApiError ? err.message : 'Could not refresh incomplete work.')
    }
  }

  // ── workers ────────────────────────────────────────────────────────────────

  function startEditWorker(worker: AdminWorker) {
    setWorkerForm({
      id: worker.id,
      name: worker.name,
      phone: worker.phone ?? '',
      isActive: worker.isActive,
    })
    setWorkerError(null)
    setNotice(null)
  }

  async function handleWorkerSubmit(event: FormEvent) {
    event.preventDefault()
    setWorkerSaving(true)
    setWorkerError(null)
    setNotice(null)
    try {
      const payload = {
        name: workerForm.name.trim(),
        phone: workerForm.phone.trim() === '' ? null : workerForm.phone.trim(),
        isActive: workerForm.isActive,
      }
      if (workerForm.id) {
        await updateAdminWorker(workerForm.id, payload)
        setNotice('Worker updated.')
      } else {
        await createAdminWorker(payload)
        setNotice('Worker added.')
      }
      setWorkerForm(emptyWorkerForm)
      setWorkers(await fetchAdminWorkers())
    } catch (err) {
      setWorkerError(err instanceof AdminApiError ? err.message : 'Could not save the worker.')
    } finally {
      setWorkerSaving(false)
    }
  }

  async function toggleWorkerActive(worker: AdminWorker) {
    setWorkerError(null)
    try {
      await updateAdminWorker(worker.id, { isActive: !worker.isActive })
      setWorkers(await fetchAdminWorkers())
    } catch (err) {
      setWorkerError(err instanceof AdminApiError ? err.message : 'Could not update the worker.')
    }
  }

  // ── wage categories ────────────────────────────────────────────────────────

  function startEditCategory(category: AdminWageCategory) {
    setCategoryForm({
      id: category.id,
      name: category.name,
      amount: formatINRWithoutSymbol(category.amountPaise),
      isActive: category.isActive,
    })
    setCategoryError(null)
    setNotice(null)
  }

  async function handleCategorySubmit(event: FormEvent) {
    event.preventDefault()
    setCategorySaving(true)
    setCategoryError(null)
    setNotice(null)
    const amountPaise = parseINRToPaise(categoryForm.amount)
    if (amountPaise === null) {
      setCategorySaving(false)
      setCategoryError('Enter a valid wage amount in ₹ (whole rupees or paise).')
      return
    }
    try {
      const payload = {
        name: categoryForm.name.trim(),
        amountPaise,
        isActive: categoryForm.isActive,
      }
      if (categoryForm.id) {
        await updateAdminWageCategory(categoryForm.id, payload)
        setNotice('Wage category updated. Historical entries keep their original amount.')
      } else {
        await createAdminWageCategory(payload)
        setNotice('Wage category added.')
      }
      setCategoryForm(emptyCategoryForm)
      applySettings(await fetchAdminWageSettings())
    } catch (err) {
      setCategoryError(
        err instanceof AdminApiError ? err.message : 'Could not save the wage category.'
      )
    } finally {
      setCategorySaving(false)
    }
  }

  async function toggleCategoryActive(category: AdminWageCategory) {
    setCategoryError(null)
    setNotice(null)
    try {
      await updateAdminWageCategory(category.id, { isActive: !category.isActive })
      applySettings(await fetchAdminWageSettings())
    } catch (err) {
      setCategoryError(
        err instanceof AdminApiError ? err.message : 'Could not update the wage category.'
      )
    }
  }

  async function removeCategory(category: AdminWageCategory) {
    setCategoryError(null)
    setNotice(null)
    try {
      await deleteAdminWageCategory(category.id)
      setNotice('Wage category deleted.')
      applySettings(await fetchAdminWageSettings())
    } catch (err) {
      setCategoryError(
        err instanceof AdminApiError
          ? err.message
          : 'Could not delete the wage category. Deactivate it instead.'
      )
    }
  }

  // ── per-scope defaults ─────────────────────────────────────────────────────

  async function saveScope(scope: AdminWageScopeSetting) {
    const wageCategoryId = scopeDrafts[scope.scopeKey] ?? ''
    if (wageCategoryId === '') {
      setScopeError('Choose a wage category for this scope.')
      return
    }
    setScopeSaving(scope.scopeKey)
    setScopeError(null)
    setNotice(null)
    try {
      await setAdminScopeWage(scope.scopeKey, wageCategoryId)
      setNotice(`Default wage saved for ${scope.propertyName}.`)
      applySettings(await fetchAdminWageSettings())
    } catch (err) {
      setScopeError(
        err instanceof AdminApiError ? err.message : 'Could not save the scope wage default.'
      )
    } finally {
      setScopeSaving(null)
    }
  }

  // ── render ─────────────────────────────────────────────────────────────────

  if (state === 'loading') {
    return (
      <div className="flex items-center justify-center gap-3 py-20 text-text-muted">
        <Loader2 size={20} className="animate-spin" />
        Loading worker wages…
      </div>
    )
  }

  if (state === 'error' || !settings) {
    return (
      <div className="card-surface flex flex-col items-center gap-3 rounded-panel px-6 py-16 text-center">
        <p className="font-display text-lg font-semibold text-text-primary">
          Could not load worker wage settings
        </p>
        <p className="max-w-md text-sm text-text-muted">{loadError}</p>
        <Button variant="secondary" size="sm" onClick={() => void load()}>
          Retry
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-10">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-purple-bright">
          Workers
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-text-primary">
          Worker wages
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-text-muted">
          One wage amount per completed work scope. Checklist tasks are never priced
          individually, and a category change never rewrites a past wage.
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

      {/* Workers ------------------------------------------------------------ */}
      <section className="card-surface rounded-panel p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-text-primary">Workers</h2>
            <p className="mt-1 text-sm text-text-muted">
              Only active workers can be assigned to a completed scope.
            </p>
          </div>
          <span className="text-xs uppercase tracking-[0.18em] text-text-muted">
            {workers.length} total · {workers.filter((worker) => worker.isActive).length} active
          </span>
        </div>

        {workerError && (
          <div className="mt-4">
            <ErrorBanner message={workerError} />
          </div>
        )}

        <form onSubmit={handleWorkerSubmit} className="mt-5 grid gap-4 sm:grid-cols-[1fr_1fr_auto]">
          <Field label={workerForm.id ? 'Edit worker name' : 'Worker name'}>
            <TextInput
              value={workerForm.name}
              onChange={(event) =>
                setWorkerForm((current) => ({ ...current, name: event.target.value }))
              }
              placeholder="e.g. Lakshmi"
              required
            />
          </Field>
          <Field label="Phone (optional)">
            <TextInput
              value={workerForm.phone}
              onChange={(event) =>
                setWorkerForm((current) => ({ ...current, phone: event.target.value }))
              }
              placeholder="Optional contact number"
            />
          </Field>
          <div className="flex items-end gap-2">
            <Button type="submit" size="sm" disabled={workerSaving}>
              {workerSaving ? <Loader2 size={14} className="animate-spin" /> : workerForm.id ? <Save size={14} /> : <Plus size={14} />}
              {workerForm.id ? 'Save' : 'Add'}
            </Button>
            {workerForm.id && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setWorkerForm(emptyWorkerForm)}
              >
                <X size={14} /> Cancel
              </Button>
            )}
          </div>
        </form>

        <ul className="mt-5 divide-y divide-surface-300/40">
          {workers.length === 0 && (
            <li className="py-4 text-sm text-text-muted">
              No workers yet. Add the first worker above.
            </li>
          )}
          {workers.map((worker) => (
            <li key={worker.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="text-sm font-medium text-text-primary">{worker.name}</p>
                <p className="text-xs text-text-muted">
                  {worker.phone ?? 'No phone'} · {worker.isActive ? 'Active' : 'Inactive'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => startEditWorker(worker)}
                >
                  <Pencil size={14} /> Edit
                </Button>
                <Button
                  type="button"
                  variant={worker.isActive ? 'secondary' : 'primary'}
                  size="sm"
                  onClick={() => void toggleWorkerActive(worker)}
                >
                  {worker.isActive ? 'Deactivate' : 'Activate'}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Wage categories ---------------------------------------------------- */}
      <section className="card-surface rounded-panel p-6">
        <h2 className="font-display text-xl font-semibold text-text-primary">Wage categories</h2>
        <p className="mt-1 text-sm text-text-muted">
          Amounts are stored in integer paise. Categories still used by history cannot be
          deleted — deactivate them instead.
        </p>

        {categoryError && (
          <div className="mt-4">
            <ErrorBanner message={categoryError} />
          </div>
        )}

        <form
          onSubmit={handleCategorySubmit}
          className="mt-5 grid gap-4 sm:grid-cols-[1fr_1fr_auto]"
        >
          <Field label={categoryForm.id ? 'Edit category name' : 'Category name'}>
            <TextInput
              value={categoryForm.name}
              onChange={(event) =>
                setCategoryForm((current) => ({ ...current, name: event.target.value }))
              }
              placeholder="e.g. Standard cleaning"
              required
            />
          </Field>
          <Field label="Wage amount (₹)" hint="One amount for the completed scope.">
            <TextInput
              value={categoryForm.amount}
              onChange={(event) =>
                setCategoryForm((current) => ({ ...current, amount: event.target.value }))
              }
              inputMode="decimal"
              placeholder="e.g. 500"
              required
            />
          </Field>
          <div className="flex items-end gap-2">
            <Button type="submit" size="sm" disabled={categorySaving}>
              {categorySaving ? <Loader2 size={14} className="animate-spin" /> : categoryForm.id ? <Save size={14} /> : <Plus size={14} />}
              {categoryForm.id ? 'Save' : 'Add'}
            </Button>
            {categoryForm.id && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setCategoryForm(emptyCategoryForm)}
              >
                <X size={14} /> Cancel
              </Button>
            )}
          </div>
        </form>

        <ul className="mt-5 divide-y divide-surface-300/40">
          {categories.length === 0 && (
            <li className="py-4 text-sm text-text-muted">
              No wage categories yet. Add one to configure per-scope defaults.
            </li>
          )}
          {categories.map((category) => (
            <li key={category.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="text-sm font-medium text-text-primary">
                  {category.name} · {formatINR(category.amountPaise)}
                </p>
                <p className="text-xs text-text-muted">
                  {category.isActive ? 'Active' : 'Inactive'} · used by {category.usageCount}{' '}
                  {category.usageCount === 1 ? 'entry' : 'entries'}
                  {category.configuredScopeKeys.length > 0
                    ? ` · default for ${category.configuredScopeKeys.length} ${category.configuredScopeKeys.length === 1 ? 'scope' : 'scopes'}`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => startEditCategory(category)}
                >
                  <Pencil size={14} /> Edit
                </Button>
                <Button
                  type="button"
                  variant={category.isActive ? 'secondary' : 'primary'}
                  size="sm"
                  onClick={() => void toggleCategoryActive(category)}
                >
                  {category.isActive ? 'Deactivate' : 'Activate'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void removeCategory(category)}
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Per-scope defaults ------------------------------------------------- */}
      <section className="card-surface rounded-panel p-6">
        <h2 className="font-display text-xl font-semibold text-text-primary">
          Default wage per penthouse
        </h2>
        <p className="mt-1 text-sm text-text-muted">
          Set one default category for each penthouse and one for all three together. The
          manager may choose another active category when confirming work.
        </p>

        {scopeError && (
          <div className="mt-4">
            <ErrorBanner message={scopeError} />
          </div>
        )}

        <ul className="mt-5 divide-y divide-surface-300/40">
          {scopes.map((scope) => (
            <li key={scope.scopeKey} className="grid gap-3 py-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <div>
                <p className="text-sm font-medium text-text-primary">{scope.propertyName}</p>
                <p className="text-xs text-text-muted">
                  {scope.scopeType === 'ALL_THREE' ? 'All three together' : 'Individual penthouse'}
                  {scope.amountPaise !== null ? ` · current ${formatINR(scope.amountPaise)}` : ' · no default yet'}
                </p>
              </div>
              <Field label="Default category">
                <Select
                  value={scopeDrafts[scope.scopeKey] ?? ''}
                  onChange={(event) =>
                    setScopeDrafts((current) => ({
                      ...current,
                      [scope.scopeKey]: event.target.value,
                    }))
                  }
                >
                  <option value="">Choose a category…</option>
                  {activeCategories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name} — {formatINR(category.amountPaise)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button
                type="button"
                size="sm"
                disabled={scopeSaving === scope.scopeKey}
                onClick={() => void saveScope(scope)}
              >
                {scopeSaving === scope.scopeKey ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Save size={14} />
                )}
                Save
              </Button>
            </li>
          ))}
        </ul>
      </section>

      {/* Incomplete work ---------------------------------------------------- */}
      <section className="card-surface rounded-panel p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-text-primary">
              Incomplete work
            </h2>
            <p className="mt-1 text-sm text-text-muted">
              Scopes a manager has assigned but not fully completed. No wage is created until
              every required task is done.
            </p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={() => void refreshIncomplete()}>
            <RefreshCw size={14} /> Refresh
          </Button>
        </div>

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
