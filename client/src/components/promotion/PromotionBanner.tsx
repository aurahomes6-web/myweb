import { useState } from 'react'
import { Bookmark, Check, Copy, ExternalLink, Sparkles } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import type { PromotionSettingsInfo } from '@/types'
import {
  isPromotionVisibleOn,
  usePromotionSettings,
  type PromotionPlacement,
} from '@/services/promotionSettings'

/** Copy the promoted website URL, falling back to a hidden textarea. */
async function copyWebsiteLink(url: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(url)
      return true
    }
  } catch {
    // Fall through to the legacy path (also used on insecure contexts).
  }
  try {
    const textarea = document.createElement('textarea')
    textarea.value = url
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    const ok = document.execCommand('copy')
    textarea.remove()
    return ok
  } catch {
    return false
  }
}

export interface PromotionBannerProps {
  settings: PromotionSettingsInfo
  /**
   * Admin-preview mode: renders even when the master switch is off and shows a
   * small "Preview" chip so it is obvious this is not the live banner.
   */
  preview?: boolean
  className?: string
}

/**
 * Presentational promotional banner.
 *
 * Renders only what the admin configured — heading, description, optional
 * image, the promoted website link and up to three independent actions (visit,
 * copy link, bookmark guidance). It is deliberately secondary: a bordered card
 * that sits *below* the page's own content and never covers a button, form or
 * booking detail. Animations are subtle and respect `prefers-reduced-motion`.
 *
 * All content comes from props; nothing about the campaign is hard-coded here.
 */
export function PromotionBanner({ settings, preview = false, className }: PromotionBannerProps) {
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const reducedMotion = useReducedMotion()

  async function handleCopy() {
    const ok = await copyWebsiteLink(settings.websiteUrl)
    if (ok) {
      setCopyFailed(false)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
    } else {
      setCopyFailed(true)
    }
  }

  const hasActions = settings.showVisit || settings.showCopy
  const showImage = Boolean(settings.imageUrl)

  return (
    <aside
      data-testid="promotion-banner"
      aria-label="Promotion"
      className={cn(
        'card-surface relative overflow-hidden rounded-panel p-5 sm:p-6',
        !reducedMotion && 'transition-shadow duration-500 hover:shadow-glow-cyan',
        className
      )}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan/45 to-transparent"
      />

      {preview && (
        <span className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-cyan/40 bg-cyan/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-bright">
          <Sparkles size={11} /> Preview
        </span>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        {showImage && (
          <div className="shrink-0 overflow-hidden rounded-2xl border border-surface-300/50 sm:w-40">
            <img
              src={settings.imageUrl ?? ''}
              alt={settings.imageAlt}
              loading="lazy"
              className="h-36 w-full object-cover sm:h-28 sm:w-40"
            />
          </div>
        )}

        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-cyan-bright">
            <Sparkles size={11} /> AURA HOMES
          </p>
          <h3 className="mt-1.5 font-display text-lg font-semibold leading-snug text-text-primary">
            {settings.heading}
          </h3>
          <p className="mt-1.5 text-sm leading-relaxed text-text-secondary">{settings.description}</p>
          <a
            href={settings.websiteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="link-underline mt-2 inline-block break-all text-sm font-medium text-cyan-bright hover:text-cyan"
          >
            {settings.websiteUrl}
          </a>
        </div>
      </div>

      {hasActions && (
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          {settings.showVisit && (
            <a
              href={settings.websiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                'inline-flex items-center justify-center gap-2 rounded-full bg-purple px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink',
                'transition-all duration-300 ease-out hover:bg-purple-bright',
                !reducedMotion && 'hover:-translate-y-0.5'
              )}
            >
              Visit AURA HOMES Website
              <ExternalLink size={13} />
            </a>
          )}

          {settings.showCopy && (
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-surface-300/80 px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-text-primary transition-all duration-300 ease-out hover:border-cyan/45 hover:text-cyan-bright"
            >
              {copied ? <Check size={13} className="text-cyan-bright" /> : <Copy size={13} />}
              {copied ? 'Link copied' : 'Copy Website Link'}
            </button>
          )}
        </div>
      )}

      {settings.showBookmark && (
        <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-text-muted">
          <Bookmark size={13} className="mt-0.5 shrink-0 text-cyan-bright" />
          <span>
            Prefer to come back later? Bookmark this page with{' '}
            <span className="font-medium text-text-secondary">Ctrl + D</span> (or{' '}
            <span className="font-medium text-text-secondary">⌘ + D</span> on Mac), or use your
            browser&apos;s share menu and choose &ldquo;Add to Home Screen&rdquo;.
          </span>
        </p>
      )}

      {copyFailed && (
        <p className="mt-2 text-xs text-magenta-bright" role="status">
          Couldn&apos;t copy automatically — please copy the link above.
        </p>
      )}
    </aside>
  )
}

export interface PromotionBannerForPageProps {
  placement: PromotionPlacement
  className?: string
}

/**
 * Connected banner for the three public pages. Fetches the settings, waits for
 * the request to settle (renders nothing while loading so no half-configured
 * card flashes), then honours the master switch and the per-placement flag.
 */
export function PromotionBannerForPage({ placement, className }: PromotionBannerForPageProps) {
  const { settings, status } = usePromotionSettings()

  if (status !== 'ready') return null
  if (!isPromotionVisibleOn(settings, placement)) return null

  return <PromotionBanner settings={settings} className={className} />
}
