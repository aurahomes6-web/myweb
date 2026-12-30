import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ImageOff, Moon, Quote } from 'lucide-react'
import { motion } from 'framer-motion'
import { resolveImageUrl } from '@/config/api'
import { formatINR } from '@/lib/money'
import { fetchAddOns } from '@/services/addOns'
import { fetchCheckInCheckoutSettings } from '@/services/checkInCheckout'
import SectionHeading from '@/components/ui/SectionHeading'
import { cn } from '@/lib/cn'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import type { AddOnCategoryInfo, AddOnInfo } from '@/types'

/**
 * Homepage preview of the dynamic add-ons catalogue.
 *
 * Reads the live catalogue, its admin-managed categories and early/late checkout
 * options from the same public API the /add-ons page uses, so admin changes are
 * reflected automatically. No Booking ID or verification is required.
 */
export default function AddOnsSection() {
  const reduced = useReducedMotion()
  const [addOns, setAddOns] = useState<AddOnInfo[]>([])
  const [categories, setCategories] = useState<AddOnCategoryInfo[]>([])
  const [activeCategory, setActiveCategory] = useState('ALL')
  const [settings, setSettings] = useState<{ early: { label: string; pricePaise: number }[]; late: { label: string; pricePaise: number }[] } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)

    let settled = 0
    const finish = () => {
      settled += 1
      if (active && settled === 2) setLoading(false)
    }

    fetchAddOns()
      .then((catalogue) => {
        if (active) {
          setAddOns(catalogue.addOns)
          setCategories(catalogue.categories)
        }
      })
      .catch(() => {
        if (active) setError('We could not load the add-ons right now. Please refresh.')
      })
      .finally(finish)

    fetchCheckInCheckoutSettings()
      .then((next) => {
        if (!active) return
        setSettings({
          early: next.earlyCheckInEnabled
            ? next.earlyCheckInOptions.map((o) => ({ label: o.label, pricePaise: o.pricePaise }))
            : [],
          late: next.lateCheckoutEnabled
            ? next.lateCheckoutOptions.map((o) => ({ label: o.label, pricePaise: o.pricePaise }))
            : [],
        })
      })
      .catch(() => {})
      .finally(finish)

    return () => {
      active = false
    }
  }, [])

  const activeCategoryInfo = useMemo(
    () => categories.find((category) => category.id === activeCategory) ?? null,
    [categories, activeCategory]
  )
  const visibleAddOns = useMemo(() => {
    if (activeCategory === 'ALL') return addOns
    return addOns.filter((item) =>
      item.categoryId
        ? item.categoryId === activeCategory
        : activeCategoryInfo !== null && item.category === activeCategoryInfo.name
    )
  }, [addOns, activeCategory, activeCategoryInfo])

  const early = settings?.early ?? []
  const late = settings?.late ?? []
  const hasExtras = early.length > 0 || late.length > 0

  return (
    <section id="add-ons" className="relative py-24 lg:py-32">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-purple/40 to-transparent" />

      <div className="relative mx-auto max-w-7xl px-5 sm:px-8">
        <SectionHeading
          eyebrow="Add-ons"
          title={
            <>
              MAKE YOUR <span className="text-gradient">STAY YOURS</span>
            </>
          }
          description="Choose extras, request early check-in or late checkout, and tell us anything else you need. Everything is priced live by AURA HOMES — nothing is charged until you confirm."
        />

        {loading ? (
          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <div
                key={index}
                className="animate-pulse card-surface flex min-w-0 flex-col overflow-hidden rounded-panel"
              >
                <div className="aspect-[4/3] rounded-t-panel bg-surface-100/30" />
                <div className="flex-1 flex-col p-5">
                  <div className="h-4 w-24 rounded-full bg-surface-200/50 mb-3" />
                  <div className="h-3 w-full rounded-full bg-surface-200/50 mb-2" />
                  <div className="h-3 w-3/4 rounded-full bg-surface-200/50" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="mt-12 rounded-panel border border-surface-300/45 bg-surface-100/35 p-8 lg:p-10 text-center">
            <p className="text-sm leading-relaxed text-text-secondary">{error}</p>
          </div>
        ) : (
          <>
            {categories.length > 0 && (
              <div
                role="group"
                aria-label="Filter add-ons by category"
                className="mt-10 flex flex-wrap gap-2"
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

            <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {visibleAddOns.map((item) => (
                <AddOnCard key={item.id} item={item} reduced={reduced} />
              ))}
              {visibleAddOns.length === 0 && (
                <div className="col-span-full card-surface rounded-panel p-12 lg:p-16 text-center">
                  <ImageOff size={28} className="mx-auto mb-4 text-text-muted/50" />
                  <p className="font-display text-lg text-text-primary">
                    {activeCategory === 'ALL'
                      ? 'No add-ons available right now.'
                      : 'No add-ons in this category right now.'}
                  </p>
                  <p className="mt-2 text-sm text-text-muted">
                    New extras will appear here as they are added.
                  </p>
                </div>
              )}
            </div>

            {hasExtras && (
              <div className="mt-14 card-surface rounded-panel p-6 lg:p-8">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-purple-bright">
                      Stay extras
                    </p>
                    <h3 className="mt-1 font-display text-xl font-semibold tracking-tight text-text-primary lg:text-2xl">
                      Tailor your stay
                    </h3>
                  </div>
                </div>

                <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {early.length > 0 && (
                    <div className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4 lg:p-5">
                      <p className="flex items-center gap-1.5 mb-3 text-[10px] font-medium uppercase tracking-[0.12em] text-cyan-bright">
                        <span className="text-cyan-bright" aria-hidden="true">&#9733;</span> Early check-in
                      </p>
                      <ul className="space-y-2">
                        {early.map((option) => (
                          <li key={option.label} className="flex items-center justify-between text-sm text-text-secondary">
                            <span>{option.label}</span>
                            <span className="tabular-nums text-text-primary">{formatINR(option.pricePaise)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {late.length > 0 && (
                    <div className="rounded-2xl border border-surface-300/50 bg-surface-100/40 p-4 lg:p-5">
                      <p className="flex items-center gap-1.5 mb-3 text-[10px] font-medium uppercase tracking-[0.12em] text-magenta-bright">
                        <Moon size={10} className="text-magenta-bright" /> Late checkout
                      </p>
                      <ul className="space-y-2">
                        {late.map((option) => (
                          <li key={option.label} className="flex items-center justify-between text-sm text-text-secondary">
                            <span>{option.label}</span>
                            <span className="tabular-nums text-text-primary">{formatINR(option.pricePaise)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <p className="mt-5 rounded-2xl border border-amber/35 bg-amber/10 p-4 lg:p-5 text-sm leading-relaxed text-text-secondary">
                  <Quote size={12} className="mr-2 text-amber-bright" aria-hidden="true" />
                  Have other requirements? Describe them on the add-ons page —
                  they&rsquo;re handled as a separate quotation and are never
                  included in the priced total.
                </p>
              </div>
            )}

            <div className="mt-12 flex flex-col sm:flex-row sm:items-end gap-3">
              <Link
                to="/add-ons"
                className={cn(
                  'inline-flex w-full sm:w-auto items-center justify-center gap-2.5 rounded-full py-4 text-sm font-semibold uppercase tracking-[0.14em] text-ink',
                  'bg-gradient-to-r from-purple via-magenta to-cyan bg-[length:200%_100%] bg-left',
                  'transition-all duration-300 hover:bg-right hover:shadow-glow-magenta hover:-translate-y-0.5'
                )}
              >
                Explore Add-ons <ArrowRight size={15} className="transition-transform group-hover/btn:translate-x-1" />
              </Link>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

function AddOnCard({ item, reduced }: { item: AddOnInfo; reduced: boolean }) {
  const imageUrl = resolveImageUrl(item.imageUrl)

  return (
    <motion.article
      initial={reduced ? undefined : { opacity: 0, y: 40 }}
      whileInView={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      viewport={{ once: true, margin: '-60px' }}
      className="group card-surface flex min-w-0 flex-col overflow-hidden rounded-panel transition-transform duration-500 hover:-translate-y-2 hover:shadow-card-hover"
      style={{ transitionProperty: 'transform, box-shadow, border-color' }}
    >
      <div className="relative aspect-[4/3] overflow-hidden">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={item.name}
            loading="lazy"
            className="h-full w-full object-cover group-hover:scale-[1.05] transition-transform duration-[900ms] ease-out"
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
      </div>
      <div className="flex flex-1 flex-col p-5 lg:p-6">
        <h3 className="font-display text-base font-semibold tracking-tight text-text-primary lg:text-lg">
          {item.name}
        </h3>
        {item.description && (
          <p className="mt-2 flex-1 text-xs leading-relaxed text-text-muted lg:text-sm">
            {item.description}
          </p>
        )}
        <div className="mt-4 flex items-center justify-between gap-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-text-muted">
            Price
          </p>
          <p className="font-display text-lg font-bold tabular-nums text-text-primary">
            {formatINR(item.pricePaise)}
          </p>
        </div>
      </div>
    </motion.article>
  )
}
