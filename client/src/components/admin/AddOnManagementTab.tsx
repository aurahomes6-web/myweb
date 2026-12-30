import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Archive,
  CheckCircle2,
  ImageOff,
  Loader2,
  Pencil,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import Button from '@/components/ui/Button'
import { ErrorBanner, Field, Select, TextArea, TextInput } from '@/components/admin/AdminFormControls'
import { formatINR, formatINRWithoutSymbol, parseINRToPaise } from '@/lib/money'
import {
  AdminApiError,
  createAdminAddOn,
  createAdminAddOnCategory,
  deleteAdminAddOn,
  deleteAdminAddOnCategory,
  fetchAdminAddOnCategories,
  fetchAdminAddOns,
  reorderAdminAddOns,
  resetAdminAddOnImage,
  updateAdminAddOn,
  updateAdminAddOnCategory,
  uploadAdminAddOnImage,
} from '@/services/admin'
import type {
  AdminAddOn,
  AdminAddOnCategory,
  AdminAddOnCreatePayload,
  AdminAddOnUpdatePayload,
} from '@/types/admin'
import { cn } from '@/lib/cn'

function errorMessage(error: unknown): string {
  if (error instanceof AdminApiError) {
    if (error.status === 401) return 'Your admin session is missing or has expired. Sign in again.'
    if (error.status === 403) {
      return 'The admin request was blocked by security checks. Reload the page and try again.'
    }
    if (error.status === 503) return 'Admin authentication is not configured on the server.'
    if (error.status >= 500) {
      return 'The server could not save this add-on. Confirm the add-ons migration is applied, then retry.'
    }
    return error.details?.[0]?.message ?? error.message
  }
  if (error instanceof TypeError) {
    return 'Could not reach the server. Check your connection and try again.'
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

function priceInputValue(paise: number): string {
  return formatINRWithoutSymbol(paise).replace(/,/g, '')
}

const LEGACY_CATEGORY = '__legacy__'

interface FormState {
  name: string
  description: string
  categorySelection: string
  legacyCategory: string | null
  price: string
  maxQuantity: string
  isActive: boolean
}

const EMPTY_FORM: FormState = {
  name: '',
  description: '',
  categorySelection: '',
  legacyCategory: null,
  price: '',
  maxQuantity: '',
  isActive: true,
}

function formFromAddOn(addOn: AdminAddOn): FormState {
  const legacyCategory =
    addOn.categoryId === null && addOn.category ? addOn.category : null
  return {
    name: addOn.name,
    description: addOn.description,
    categorySelection: addOn.categoryId ?? (legacyCategory ? LEGACY_CATEGORY : ''),
    legacyCategory,
    price: priceInputValue(addOn.pricePaise),
    maxQuantity: addOn.maxQuantity == null ? '' : String(addOn.maxQuantity),
    isActive: addOn.isActive,
  }
}

type AddOnPayloadResult =
  | { ok: true; create: AdminAddOnCreatePayload; update: AdminAddOnUpdatePayload }
  | { ok: false; message: string }

function buildPayload(form: FormState): AddOnPayloadResult {
  const name = form.name.trim()
  if (!name) return { ok: false, message: 'Enter an add-on name.' }
  const pricePaise = parseINRToPaise(form.price)
  if (pricePaise === null) return { ok: false, message: 'Enter a valid fixed price in INR.' }
  const quantity = form.maxQuantity.trim()
  let maxQuantity: number | null = null
  if (quantity) {
    const parsed = Number(quantity)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 99) {
      return { ok: false, message: 'Quantity limit must be a whole number between 1 and 99, or blank.' }
    }
    maxQuantity = parsed
  }
  const base = {
    name,
    description: form.description.trim(),
    pricePaise,
    isActive: form.isActive,
    maxQuantity,
  }
  const categoryId =
    form.categorySelection === LEGACY_CATEGORY ? null : form.categorySelection || null
  const update: AdminAddOnUpdatePayload =
    form.categorySelection === LEGACY_CATEGORY ? base : { ...base, categoryId }
  return { ok: true, create: { ...base, categoryId }, update }
}

function sortCategories(categories: AdminAddOnCategory[]): AdminAddOnCategory[] {
  return [...categories].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)
  )
}

export function AddOnManagementTab() {
  const [addOns, setAddOns] = useState<AdminAddOn[]>([])
  const [categories, setCategories] = useState<AdminAddOnCategory[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [imageTargetId, setImageTargetId] = useState<string | null>(null)

  const [categoryFormOpen, setCategoryFormOpen] = useState(false)
  const [categoryEditingId, setCategoryEditingId] = useState<string | null>(null)
  const [categoryName, setCategoryName] = useState('')
  const [categorySaving, setCategorySaving] = useState(false)
  const [categoryBusyId, setCategoryBusyId] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    Promise.all([fetchAdminAddOns(), fetchAdminAddOnCategories()])
      .then(([items, categoryItems]) => {
        if (!active) return
        setAddOns(items)
        setCategories(sortCategories(categoryItems))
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

  const editing = useMemo(
    () => addOns.find((item) => item.id === editingId) ?? null,
    [addOns, editingId]
  )

  function openCreate() {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setFormOpen(true)
    setActionError(null)
    setNotice(null)
  }

  function openEdit(addOn: AdminAddOn) {
    setEditingId(addOn.id)
    setForm(formFromAddOn(addOn))
    setFormOpen(true)
    setActionError(null)
    setNotice(null)
  }

  function closeForm() {
    setFormOpen(false)
    setEditingId(null)
    setForm(EMPTY_FORM)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const payload = buildPayload(form)
    if (!payload.ok) {
      setActionError(payload.message)
      return
    }
    setSaving(true)
    setActionError(null)
    setNotice(null)
    try {
      if (editing) {
        const updated = await updateAdminAddOn(editing.id, payload.update)
        setAddOns((previous) => previous.map((item) => (item.id === updated.id ? updated : item)))
        setNotice(`Updated “${updated.name}”.`)
      } else {
        const created = await createAdminAddOn(payload.create)
        setAddOns((previous) => [...previous, created])
        setNotice(`Added “${created.name}” to the catalogue.`)
      }
      closeForm()
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  function openCategoryCreate() {
    setCategoryEditingId(null)
    setCategoryName('')
    setCategoryFormOpen(true)
    setActionError(null)
    setNotice(null)
  }

  function openCategoryEdit(category: AdminAddOnCategory) {
    setCategoryEditingId(category.id)
    setCategoryName(category.name)
    setCategoryFormOpen(true)
    setActionError(null)
    setNotice(null)
  }

  function closeCategoryForm() {
    setCategoryFormOpen(false)
    setCategoryEditingId(null)
    setCategoryName('')
  }

  async function handleCategorySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = categoryName.trim()
    if (!name) {
      setActionError('Enter a category name.')
      return
    }
    setCategorySaving(true)
    setActionError(null)
    setNotice(null)
    try {
      if (categoryEditingId) {
        const updated = await updateAdminAddOnCategory(categoryEditingId, { name })
        setCategories((previous) =>
          sortCategories(previous.map((item) => (item.id === updated.id ? updated : item)))
        )
        setAddOns((previous) =>
          previous.map((item) =>
            item.categoryId === updated.id ? { ...item, category: updated.name } : item
          )
        )
        setNotice(`Renamed category to “${updated.name}”.`)
      } else {
        const created = await createAdminAddOnCategory({ name })
        setCategories((previous) => sortCategories([...previous, created]))
        setNotice(`Added category “${created.name}”.`)
      }
      closeCategoryForm()
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setCategorySaving(false)
    }
  }

  async function handleCategoryDelete(category: AdminAddOnCategory) {
    if (
      !window.confirm(
        `Delete category “${category.name}”? Its add-ons will move to Uncategorized and remain in the catalogue.`
      )
    ) {
      return
    }
    setCategoryBusyId(category.id)
    setActionError(null)
    setNotice(null)
    try {
      const result = await deleteAdminAddOnCategory(category.id)
      const [nextAddOns, nextCategories] = await Promise.all([
        fetchAdminAddOns(),
        fetchAdminAddOnCategories(),
      ])
      setAddOns(nextAddOns)
      setCategories(sortCategories(nextCategories))
      if (formOpen && form.categorySelection === category.id) {
        setForm((current) => ({ ...current, categorySelection: '' }))
      }
      setNotice(
        result.reassignedCount > 0
          ? `Deleted “${category.name}”. ${result.reassignedCount} add-on(s) moved to Uncategorized.`
          : `Deleted “${category.name}”.`
      )
      closeCategoryForm()
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setCategoryBusyId(null)
    }
  }

  async function handleDelete(addOn: AdminAddOn) {
    const confirmed = window.confirm(
      addOn.usageCount > 0
        ? `“${addOn.name}” is used by ${addOn.usageCount} request(s). It will be archived and hidden from new requests, while historical orders stay unchanged. Continue?`
        : `Delete “${addOn.name}” permanently? This cannot be undone.`
    )
    if (!confirmed) return
    setBusyId(addOn.id)
    setActionError(null)
    setNotice(null)
    try {
      const result = await deleteAdminAddOn(addOn.id)
      setAddOns((previous) => previous.filter((item) => item.id !== addOn.id))
      setNotice(
        result.archived
          ? `Archived “${addOn.name}”. Existing requests keep their saved details.`
          : `Deleted “${addOn.name}”.`
      )
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setBusyId(null)
    }
  }

  async function move(addOn: AdminAddOn, direction: -1 | 1) {
    const index = addOns.findIndex((item) => item.id === addOn.id)
    const target = index + direction
    if (index < 0 || target < 0 || target >= addOns.length) return
    const next = [...addOns]
    ;[next[index], next[target]] = [next[target], next[index]]
    setBusyId(addOn.id)
    setActionError(null)
    setNotice(null)
    try {
      setAddOns(await reorderAdminAddOns(next.map((item) => item.id)))
      setNotice('Display order saved.')
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setBusyId(null)
    }
  }

  function triggerImageUpload(addOn: AdminAddOn) {
    setImageTargetId(addOn.id)
    setActionError(null)
    setNotice(null)
    fileInputRef.current?.click()
  }

  async function handleImageSelected(file: File | null) {
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (!file || !imageTargetId) return
    setBusyId(imageTargetId)
    setActionError(null)
    setNotice(null)
    try {
      const updated = await uploadAdminAddOnImage(imageTargetId, file)
      setAddOns((previous) => previous.map((item) => (item.id === updated.id ? updated : item)))
      setNotice(`Image updated for “${updated.name}”.`)
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setBusyId(null)
      setImageTargetId(null)
    }
  }

  async function handleResetImage(addOn: AdminAddOn) {
    if (!window.confirm(`Remove the image for “${addOn.name}”?`)) return
    setBusyId(addOn.id)
    setActionError(null)
    setNotice(null)
    try {
      const updated = await resetAdminAddOnImage(addOn.id)
      setAddOns((previous) => previous.map((item) => (item.id === updated.id ? updated : item)))
      setNotice(`Image removed for “${updated.name}”.`)
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-purple-bright">
            Add-ons
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
            ADD-ON MANAGEMENT
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-text-muted">
            The public Add-ons page reads this catalogue live. Inactive add-ons are
            hidden from new requests; archived add-ons keep their historical orders.
          </p>
        </div>
        <Button type="button" onClick={openCreate} disabled={saving}>
          <Plus size={15} /> New add-on
        </Button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => void handleImageSelected(event.target.files?.[0] ?? null)}
      />

      {actionError && <ErrorBanner message={actionError} />}
      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100"
        >
          <CheckCircle2 size={16} aria-hidden="true" />
          {notice}
        </div>
      )}
      {status === 'error' && <ErrorBanner message={loadError ?? 'Failed to load add-ons.'} />}

      <section className="card-surface flex flex-col gap-4 rounded-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-cyan-bright">
              Categories
            </p>
            <h2 className="mt-1 font-display text-lg font-bold text-text-primary">
              CATEGORY MANAGEMENT
            </h2>
            <p className="mt-1 text-xs text-text-muted">
              Categories drive the public Add-ons filters. Deleting a category keeps its add-ons
              and moves them to Uncategorized.
            </p>
          </div>
          <Button type="button" variant="ghost" onClick={openCategoryCreate} disabled={categorySaving}>
            <Plus size={14} /> Add category
          </Button>
        </div>

        {categoryFormOpen && (
          <form
            onSubmit={(event) => void handleCategorySubmit(event)}
            className="flex flex-wrap items-end gap-3 rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4"
          >
            <Field label={categoryEditingId ? 'Rename category' : 'New category'} className="min-w-[14rem] flex-1">
              <TextInput
                value={categoryName}
                onChange={(event) => setCategoryName(event.target.value)}
                maxLength={60}
                placeholder="e.g. Electronics, Gadgets, Decorations"
                required
              />
            </Field>
            <Button type="submit" disabled={categorySaving}>
              {categorySaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {categoryEditingId ? 'Save name' : 'Create category'}
            </Button>
            <Button type="button" variant="ghost" onClick={closeCategoryForm} disabled={categorySaving}>
              Cancel
            </Button>
          </form>
        )}

        {categories.length === 0 ? (
          <p className="text-xs text-text-muted">
            No categories yet. Add one to show category filters on the public Add-ons page.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {categories.map((category) => {
              const busy = categoryBusyId === category.id
              return (
                <div
                  key={category.id}
                  className="inline-flex items-center gap-1 rounded-full border border-surface-300/60 bg-surface-100/40 py-1 pl-3 pr-1 text-xs text-text-primary"
                >
                  <span className="font-semibold">{category.name}</span>
                  <button
                    type="button"
                    onClick={() => openCategoryEdit(category)}
                    disabled={busy || categorySaving}
                    aria-label={`Edit category ${category.name}`}
                    className="grid h-6 w-6 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface-100/60 hover:text-cyan-bright disabled:opacity-50"
                  >
                    <Pencil size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCategoryDelete(category)}
                    disabled={busy || categorySaving}
                    aria-label={`Delete category ${category.name}`}
                    className="grid h-6 w-6 place-items-center rounded-full text-text-muted transition-colors hover:bg-rose-400/10 hover:text-rose-300 disabled:opacity-50"
                  >
                    {busy ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />}
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {formOpen && (
        <form onSubmit={handleSubmit} className="card-surface flex flex-col gap-4 rounded-panel p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-text-primary">
              {editing ? `Edit “${editing.name}”` : 'New add-on'}
            </h2>
            <button
              type="button"
              onClick={closeForm}
              aria-label="Close add-on form"
              className="grid h-8 w-8 place-items-center rounded-full text-text-muted transition-colors hover:bg-surface-100/60 hover:text-text-primary"
            >
              <X size={16} />
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name">
              <TextInput
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                maxLength={120}
                placeholder="e.g. Airport pickup"
                required
              />
            </Field>
            <Field label="Category (optional)" hint="Shown as a badge and used for public category filters.">
              <Select
                value={form.categorySelection}
                onChange={(event) =>
                  setForm((current) => ({ ...current, categorySelection: event.target.value }))
                }
              >
                <option value="">Uncategorized</option>
                {form.legacyCategory && (
                  <option value={LEGACY_CATEGORY}>
                    Keep existing: {form.legacyCategory}
                  </option>
                )}
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Fixed price (₹)" hint="Saved as integer paise. Server recalculates all totals.">
              <TextInput
                value={form.price}
                onChange={(event) => setForm((current) => ({ ...current, price: event.target.value }))}
                inputMode="decimal"
                placeholder="e.g. 1500"
                required
              />
            </Field>
            <Field label="Quantity limit (optional)" hint="Leave blank for a sensible default. 1 = single select.">
              <TextInput
                value={form.maxQuantity}
                onChange={(event) =>
                  setForm((current) => ({ ...current, maxQuantity: event.target.value }))
                }
                inputMode="numeric"
                placeholder="e.g. 4"
              />
            </Field>
          </div>

          <Field label="Description">
            <TextArea
              value={form.description}
              onChange={(event) =>
                setForm((current) => ({ ...current, description: event.target.value }))
              }
              maxLength={1000}
              rows={3}
              placeholder="What the guest gets, any conditions, and what is not included."
            />
          </Field>

          <label className="flex items-center gap-2.5 text-sm text-text-secondary">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(event) => setForm((current) => ({ ...current, isActive: event.target.checked }))}
              className="h-4 w-4 rounded border-surface-300/70 bg-surface-100/50 accent-purple-bright"
            />
            Active — show on the public Add-ons page
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {editing ? 'Save changes' : 'Create add-on'}
            </Button>
            <Button type="button" variant="ghost" onClick={closeForm} disabled={saving}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {status === 'loading' ? (
        <div className="flex items-center justify-center gap-3 py-20 text-text-muted">
          <Loader2 size={20} className="animate-spin" /> Loading add-ons…
        </div>
      ) : addOns.length === 0 ? (
        <div className="card-surface rounded-panel p-12 text-center text-text-muted">
          <p className="font-display text-lg text-text-primary">No add-ons yet.</p>
          <p className="mt-2 text-sm">
            Create your first add-on. It appears on the public page only while active.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {addOns.map((addOn, index) => {
            const busy = busyId === addOn.id
            return (
              <div
                key={addOn.id}
                className={cn(
                  'card-surface flex flex-col overflow-hidden rounded-panel',
                  !addOn.isActive && 'opacity-70'
                )}
              >
                <div className="relative h-32 w-full overflow-hidden bg-gradient-to-br from-purple/20 via-surface-200 to-cyan/15">
                  {addOn.imageUrl ? (
                    <img
                      src={addOn.imageUrl}
                      alt={addOn.name}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-text-muted/60">
                      <ImageOff size={26} />
                    </div>
                  )}
                  <span
                    className={cn(
                      'absolute left-3 top-3 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em]',
                      addOn.isActive
                        ? 'bg-cyan/90 text-ink'
                        : 'bg-surface/85 text-text-muted backdrop-blur'
                    )}
                  >
                    {addOn.isActive ? 'Active' : 'Inactive'}
                  </span>
                  {addOn.category && (
                    <span className="absolute right-3 top-3 rounded-full bg-surface/85 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-cyan-bright backdrop-blur">
                      {addOn.category}
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="font-display text-base font-semibold text-text-primary">
                      {addOn.name}
                    </h2>
                    <span className="shrink-0 text-sm font-semibold text-text-primary">
                      {formatINR(addOn.pricePaise)}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-3 flex-1 text-xs leading-relaxed text-text-muted">
                    {addOn.description || 'No description.'}
                  </p>
                  <p className="mt-3 text-[11px] text-text-muted">
                    {addOn.maxQuantity == null ? 'Default quantity' : `Max ${addOn.maxQuantity}`} ·{' '}
                    {addOn.usageCount} request{addOn.usageCount === 1 ? '' : 's'}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void move(addOn, -1)}
                      disabled={busy || index === 0}
                      aria-label={`Move ${addOn.name} up`}
                      className="grid h-8 w-8 place-items-center rounded-full border border-surface-300/60 text-text-secondary transition-colors hover:bg-surface-100/60 hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void move(addOn, 1)}
                      disabled={busy || index === addOns.length - 1}
                      aria-label={`Move ${addOn.name} down`}
                      className="grid h-8 w-8 place-items-center rounded-full border border-surface-300/60 text-text-secondary transition-colors hover:bg-surface-100/60 hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(addOn)}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 rounded-full border border-surface-300/60 px-3 py-1.5 text-[11px] font-semibold text-text-secondary transition-colors hover:border-cyan/45 hover:text-cyan-bright disabled:opacity-50"
                    >
                      <Pencil size={12} /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerImageUpload(addOn)}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 rounded-full border border-surface-300/60 px-3 py-1.5 text-[11px] font-semibold text-text-secondary transition-colors hover:border-cyan/45 hover:text-cyan-bright disabled:opacity-50"
                    >
                      {busy ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                      Image
                    </button>
                    {addOn.imageUrl && (
                      <button
                        type="button"
                        onClick={() => void handleResetImage(addOn)}
                        disabled={busy}
                        aria-label={`Remove image for ${addOn.name}`}
                        className="grid h-8 w-8 place-items-center rounded-full border border-surface-300/60 text-text-secondary transition-colors hover:border-magenta/45 hover:text-magenta-bright disabled:opacity-50"
                      >
                        <Archive size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDelete(addOn)}
                      disabled={busy}
                      aria-label={`Delete or archive ${addOn.name}`}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 px-3 py-1.5 text-[11px] font-semibold text-rose-300 transition-colors hover:border-rose-400/60 hover:bg-rose-400/10 disabled:opacity-50"
                    >
                      {busy ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                      {addOn.usageCount > 0 ? 'Archive' : 'Delete'}
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
