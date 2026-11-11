import type { FormEvent, ReactNode } from 'react'
import { ImagePlus, Loader2, RotateCcw, Save } from 'lucide-react'
import Button from '@/components/ui/Button'
import { PromotionBanner } from '@/components/promotion/PromotionBanner'
import {
  DetailList,
  ErrorBanner,
  Field,
  TextArea,
  TextInput,
} from '@/components/admin/AdminFormControls'
import type { PromotionSettingsInfo } from '@/types'

/** Editable draft of every promotion field (mirrors AdminPromotionSettingsPayload). */
export interface PromotionFormValues {
  enabled: boolean
  heading: string
  description: string
  websiteUrl: string
  imageAlt: string
  showVisit: boolean
  showCopy: boolean
  showBookmark: boolean
  showOnPayment: boolean
  showOnConfirmation: boolean
  showOnTracking: boolean
}

export interface WebsitePromotionsFormProps {
  values: PromotionFormValues
  /** Active image URL (custom blob or null). */
  imageUrl: string | null
  imageSource: 'custom' | 'fallback'
  onFieldChange: <K extends keyof PromotionFormValues>(
    field: K,
    value: PromotionFormValues[K]
  ) => void
  dirty: boolean
  saving: boolean
  saved: boolean
  saveError: string | null
  saveDetails?: Array<{ field: string; message: string }>
  onSave: (event: FormEvent<HTMLFormElement>) => void
  uploading: boolean
  resetting: boolean
  successMessage: string | null
  operationError: string | null
  onUpload: (file: File) => void
  onReset: () => void
}

function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  disabled: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <label className="flex cursor-pointer select-none items-start gap-3 rounded-2xl border border-surface-300/40 bg-surface-100/20 p-3.5">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-purple"
      />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-text-primary">{label}</span>
        {hint && <span className="mt-0.5 block text-xs leading-relaxed text-text-muted">{hint}</span>}
      </span>
    </label>
  )
}

function SectionCard({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-surface-300/40 bg-surface-100/20 p-4 sm:p-5">
      <div>
        <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
        {description && <p className="mt-1 text-xs leading-relaxed text-text-muted">{description}</p>}
      </div>
      {children}
    </section>
  )
}

/**
 * Admin form for the promotional banner. All copy is editable here — nothing is
 * hard-coded in the public component — and the desktop + mobile previews render
 * the *draft* values through the same `PromotionBanner` the site uses, so what
 * the admin sees is what customers get.
 */
export function WebsitePromotionsForm({
  values,
  imageUrl,
  imageSource,
  onFieldChange,
  dirty,
  saving,
  saved,
  saveError,
  saveDetails,
  onSave,
  uploading,
  resetting,
  successMessage,
  operationError,
  onUpload,
  onReset,
}: WebsitePromotionsFormProps) {
  const busy = uploading || resetting || saving

  const previewSettings: PromotionSettingsInfo = {
    enabled: values.enabled,
    heading: values.heading.trim() || 'Your heading',
    description: values.description.trim() || 'Your description will appear here.',
    imageUrl,
    imageAlt: values.imageAlt.trim() || 'Promotion image',
    websiteUrl: values.websiteUrl.trim() || 'https://aura-homes-bay.vercel.app/',
    showVisit: values.showVisit,
    showCopy: values.showCopy,
    showBookmark: values.showBookmark,
    showOnPayment: values.showOnPayment,
    showOnConfirmation: values.showOnConfirmation,
    showOnTracking: values.showOnTracking,
  }

  return (
    <form onSubmit={onSave} className="flex flex-col gap-6">
      <SectionCard
        title="Banner"
        description="Turn the banner on or off everywhere. When off it is hidden on all three pages."
      >
        <Toggle
          label="Show the promotional banner"
          hint="Master switch for the payment, confirmation and booking-tracking pages."
          checked={values.enabled}
          disabled={busy}
          onChange={(value) => onFieldChange('enabled', value)}
        />
      </SectionCard>

      <SectionCard title="Content" description="Heading and description shown inside the banner.">
        <Field label="Heading" hint="Maximum 120 characters.">
          <TextInput
            value={values.heading}
            maxLength={120}
            required
            autoComplete="off"
            placeholder="Discover more with AURA HOMES"
            disabled={busy}
            onChange={(event) => onFieldChange('heading', event.target.value)}
          />
        </Field>
        <Field label="Description" hint="Maximum 400 characters.">
          <TextArea
            value={values.description}
            maxLength={400}
            required
            placeholder="Explore our full collection of curated homes…"
            disabled={busy}
            onChange={(event) => onFieldChange('description', event.target.value)}
          />
        </Field>
        <Field label="Website URL" hint="Absolute http(s) link opened by the Visit button.">
          <TextInput
            type="url"
            value={values.websiteUrl}
            required
            autoComplete="off"
            placeholder="https://aura-homes-bay.vercel.app/"
            disabled={busy}
            onChange={(event) => onFieldChange('websiteUrl', event.target.value)}
          />
        </Field>
      </SectionCard>

      <SectionCard
        title="Optional image"
        description="A small image is shown beside the copy. Upload a JPEG, PNG, WebP, GIF or AVIF up to 10 MB."
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="w-full max-w-[10rem] shrink-0">
            <div className="aspect-[4/3] overflow-hidden rounded-xl border border-surface-300/50 bg-surface-100/40">
              {imageUrl ? (
                <img src={imageUrl} alt={values.imageAlt} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-text-muted">
                  <ImagePlus size={20} />
                </div>
              )}
            </div>
            <p className="mt-2 text-xs text-text-muted">
              {imageSource === 'custom' ? 'Custom image in use.' : 'No image — copy only.'}
            </p>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <label
                className={`inline-flex cursor-pointer items-center gap-2 rounded-full border border-surface-300/80 px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-text-primary transition-colors hover:border-purple/50 hover:text-purple-bright ${
                  busy ? 'pointer-events-none opacity-50' : ''
                }`}
              >
                {uploading ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
                {uploading ? 'Uploading…' : imageSource === 'custom' ? 'Replace Image' : 'Upload Image'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                  className="hidden"
                  disabled={busy}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0] ?? null
                    event.currentTarget.value = ''
                    if (file) onUpload(file)
                  }}
                />
              </label>
              {imageSource === 'custom' && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onReset}
                  disabled={busy}
                  className="text-rose-300 hover:bg-rose-400/10 hover:text-rose-200"
                >
                  {resetting ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
                  {resetting ? 'Removing…' : 'Remove Image'}
                </Button>
              )}
            </div>
            <Field label="Image alt text" hint="Describe the image for screen readers. Maximum 160 characters.">
              <TextInput
                value={values.imageAlt}
                maxLength={160}
                autoComplete="off"
                placeholder="AURA HOMES website preview"
                disabled={busy}
                onChange={(event) => onFieldChange('imageAlt', event.target.value)}
              />
            </Field>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Actions" description="Each action can be hidden independently.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Toggle
            label="Visit button"
            hint="Opens the website in a new tab."
            checked={values.showVisit}
            disabled={busy}
            onChange={(value) => onFieldChange('showVisit', value)}
          />
          <Toggle
            label="Copy link button"
            hint="Copies the website URL."
            checked={values.showCopy}
            disabled={busy}
            onChange={(value) => onFieldChange('showCopy', value)}
          />
          <Toggle
            label="Bookmark guidance"
            hint="Shows a short how-to-bookmark note."
            checked={values.showBookmark}
            disabled={busy}
            onChange={(value) => onFieldChange('showBookmark', value)}
          />
        </div>
      </SectionCard>

      <SectionCard title="Pages" description="Choose which pages display the banner.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Toggle
            label="Payment page"
            checked={values.showOnPayment}
            disabled={busy}
            onChange={(value) => onFieldChange('showOnPayment', value)}
          />
          <Toggle
            label="Confirmation page"
            checked={values.showOnConfirmation}
            disabled={busy}
            onChange={(value) => onFieldChange('showOnConfirmation', value)}
          />
          <Toggle
            label="Booking tracking"
            checked={values.showOnTracking}
            disabled={busy}
            onChange={(value) => onFieldChange('showOnTracking', value)}
          />
        </div>
      </SectionCard>

      <SectionCard title="Preview" description="Live preview of the draft values on desktop and mobile.">
        <div className="flex flex-col gap-5 lg:flex-row">
          <div className="min-w-0 flex-1">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
              Desktop
            </p>
            <div className="rounded-2xl border border-surface-300/50 bg-surface p-4">
              <PromotionBanner settings={previewSettings} preview />
            </div>
          </div>
          <div className="w-full shrink-0 lg:w-72">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
              Mobile
            </p>
            <div className="mx-auto max-w-[20rem] rounded-[1.75rem] border border-surface-300/50 bg-surface p-3">
              <PromotionBanner settings={previewSettings} preview />
            </div>
          </div>
        </div>
      </SectionCard>

      {successMessage && (
        <div
          role="status"
          className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-300"
        >
          {successMessage}
        </div>
      )}
      {operationError && <ErrorBanner message={operationError} />}
      {saveError && (
        <div>
          <ErrorBanner message={saveError} />
          <DetailList details={saveDetails} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || !dirty}>
          <Save size={14} />
          {saving ? 'Saving…' : 'Save Changes'}
        </Button>
        {saved && !dirty && <span className="text-xs text-text-muted">Your changes are live.</span>}
        {!dirty && !saved && !successMessage && (
          <span className="text-xs text-text-muted">No changes yet.</span>
        )}
      </div>
    </form>
  )
}
