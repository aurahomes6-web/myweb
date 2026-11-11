import { useEffect, useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import type { AdminPromotionSettings, AdminPromotionSettingsPayload } from '@/types/admin'
import {
  AdminApiError,
  fetchAdminPromotionSettings,
  resetAdminPromotionImage,
  updateAdminPromotionSettings,
  uploadAdminPromotionImage,
} from '@/services/admin'
import {
  WebsitePromotionsForm,
  type PromotionFormValues,
} from '@/components/admin/WebsitePromotionsForm'
import Button from '@/components/ui/Button'

type LoadState = 'loading' | 'error' | 'ready'

function valuesFromSettings(settings: AdminPromotionSettings): PromotionFormValues {
  return {
    enabled: settings.enabled,
    heading: settings.heading,
    description: settings.description,
    websiteUrl: settings.websiteUrl,
    imageAlt: settings.imageAlt,
    showVisit: settings.showVisit,
    showCopy: settings.showCopy,
    showBookmark: settings.showBookmark,
    showOnPayment: settings.showOnPayment,
    showOnConfirmation: settings.showOnConfirmation,
    showOnTracking: settings.showOnTracking,
  }
}

const EMPTY_VALUES: PromotionFormValues = {
  enabled: true,
  heading: '',
  description: '',
  websiteUrl: '',
  imageAlt: '',
  showVisit: true,
  showCopy: true,
  showBookmark: true,
  showOnPayment: true,
  showOnConfirmation: true,
  showOnTracking: true,
}

function isDirty(values: PromotionFormValues, settings: AdminPromotionSettings | null): boolean {
  if (!settings) return false
  const baseline = valuesFromSettings(settings)
  return (Object.keys(baseline) as Array<keyof PromotionFormValues>).some(
    (key) => values[key] !== baseline[key]
  )
}

/**
 * Admin → Website Promotions.
 *
 * Manages the reusable promotional banner shown on the payment, confirmation
 * and booking-tracking pages. All copy, the destination URL, the optional image
 * and every show/placement switch are controlled here; the public component
 * contains no campaign content of its own.
 */
export function WebsitePromotionsTab() {
  const [state, setState] = useState<LoadState>('loading')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [settings, setSettings] = useState<AdminPromotionSettings | null>(null)
  const [values, setValues] = useState<PromotionFormValues>(EMPTY_VALUES)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saveDetails, setSaveDetails] = useState<Array<{ field: string; message: string }>>()
  const [uploading, setUploading] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [operationError, setOperationError] = useState<string | null>(null)

  const dirty = isDirty(values, settings)

  function applySettings(next: AdminPromotionSettings) {
    setSettings(next)
    setValues(valuesFromSettings(next))
    setState('ready')
  }

  async function load() {
    setState('loading')
    setLoadError(null)
    try {
      applySettings(await fetchAdminPromotionSettings())
    } catch (error) {
      setState('error')
      setLoadError(
        error instanceof AdminApiError ? error.message : 'Failed to load promotion settings.'
      )
    }
  }

  useEffect(() => {
    let active = true
    fetchAdminPromotionSettings()
      .then((next) => {
        if (active) applySettings(next)
      })
      .catch((error) => {
        if (!active) return
        setState('error')
        setLoadError(
          error instanceof AdminApiError ? error.message : 'Failed to load promotion settings.'
        )
      })
    return () => {
      active = false
    }
  }, [])

  function handleFieldChange<K extends keyof PromotionFormValues>(
    field: K,
    value: PromotionFormValues[K]
  ) {
    setValues((current) => ({ ...current, [field]: value }))
    setSaved(false)
    setSuccessMessage(null)
    setSaveError(null)
    setSaveDetails(undefined)
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault()
    if (!dirty || saving) return
    setSaving(true)
    setSaved(false)
    setSaveError(null)
    setSaveDetails(undefined)
    setSuccessMessage(null)
    setOperationError(null)
    try {
      const payload: AdminPromotionSettingsPayload = { ...values }
      const next = await updateAdminPromotionSettings(payload)
      applySettings(next)
      setSaved(true)
      setSuccessMessage('Promotion banner saved.')
    } catch (error) {
      if (error instanceof AdminApiError) {
        setSaveError(error.message)
        setSaveDetails(error.details)
      } else {
        setSaveError('The promotion banner could not be saved.')
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleUpload(file: File) {
    if (uploading || resetting) return
    setUploading(true)
    setSuccessMessage(null)
    setOperationError(null)
    setSaveError(null)
    setSaveDetails(undefined)
    setSaved(false)
    try {
      const next = await uploadAdminPromotionImage(file)
      // Update the stored image only; unsaved copy edits are left untouched.
      setSettings(next)
      setSuccessMessage('Promotion image uploaded successfully.')
    } catch (error) {
      setOperationError(
        error instanceof AdminApiError
          ? error.message
          : 'The promotion image could not be uploaded. Please try again.'
      )
    } finally {
      setUploading(false)
    }
  }

  async function handleReset() {
    if (resetting || uploading) return
    setResetting(true)
    setSuccessMessage(null)
    setOperationError(null)
    setSaveError(null)
    setSaveDetails(undefined)
    setSaved(false)
    try {
      const next = await resetAdminPromotionImage()
      setSettings(next)
      setSuccessMessage('Promotion image removed.')
    } catch (error) {
      setOperationError(
        error instanceof AdminApiError ? error.message : 'The promotion image could not be removed.'
      )
    } finally {
      setResetting(false)
    }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-purple-bright">
          Website Promotions
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-text-primary">
          Promotional Banner
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-text-muted">
          Manage the banner shown on the payment, confirmation and booking-tracking pages.
          Changes apply to the website immediately.
        </p>
      </div>

      {state === 'loading' && (
        <div className="flex items-center justify-center gap-3 py-20 text-text-muted">
          <Loader2 size={20} className="animate-spin" />
          Loading promotion settings…
        </div>
      )}

      {state === 'error' && (
        <div className="card-surface flex flex-col items-center gap-3 rounded-panel px-6 py-16 text-center">
          <p className="font-display text-lg font-semibold text-text-primary">
            Could not load promotion settings
          </p>
          <p className="max-w-md text-sm text-text-muted">{loadError}</p>
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      )}

      {state === 'ready' && settings && (
        <WebsitePromotionsForm
          values={values}
          imageUrl={settings.imageUrl}
          imageSource={settings.imageSource}
          onFieldChange={handleFieldChange}
          dirty={dirty}
          saving={saving}
          saved={saved}
          saveError={saveError}
          saveDetails={saveDetails}
          onSave={handleSave}
          uploading={uploading}
          resetting={resetting}
          successMessage={successMessage}
          operationError={operationError}
          onUpload={(file) => void handleUpload(file)}
          onReset={() => void handleReset()}
        />
      )}
    </div>
  )
}
