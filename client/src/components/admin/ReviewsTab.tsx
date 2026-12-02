import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  Loader2,
  MessageCircle,
  MessageSquareQuote,
  Pencil,
  Trash2,
} from 'lucide-react'
import Button from '@/components/ui/Button'
import { ErrorBanner, Field, TextArea } from '@/components/admin/AdminFormControls'
import StarRating from '@/components/reviews/StarRating'
import type { ReviewRating } from '@/data/reviews'
import { MAX_ADMIN_REPLY_LENGTH, formatReviewDate } from '@/lib/reviews'
import {
  AdminApiError,
  deleteAdminReview,
  fetchAdminReviews,
  replyAdminReview,
} from '@/services/admin'
import type { AdminReview } from '@/types/admin'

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
      return 'The server could not load reviews. Check the server logs and confirm the customer reviews database migration is applied, then retry.'
    }
    return error.details?.[0]?.message ?? error.message
  }
  if (error instanceof TypeError) {
    return 'Could not reach the server. Check your connection and try again.'
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export function ReviewsTab() {
  const [reviews, setReviews] = useState<AdminReview[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [replyText, setReplyText] = useState('')
  const [savingId, setSavingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const loadReviews = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      setReviews(await fetchAdminReviews())
    } catch (error) {
      setLoadError(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    fetchAdminReviews()
      .then((result) => {
        if (!active) return
        setReviews(result)
        setLoading(false)
      })
      .catch((error: unknown) => {
        if (!active) return
        setLoadError(errorMessage(error))
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  function beginReply(review: AdminReview) {
    setEditingId(review.id)
    setReplyText(review.adminReply ?? '')
    setActionError(null)
  }

  async function saveReply(event: FormEvent<HTMLFormElement>, review: AdminReview) {
    event.preventDefault()
    const reply = replyText.trim()
    if (!reply) {
      setActionError('Write a reply before saving.')
      return
    }
    if (reply.length > MAX_ADMIN_REPLY_LENGTH) {
      setActionError(`Replies must be ${MAX_ADMIN_REPLY_LENGTH} characters or fewer.`)
      return
    }

    setSavingId(review.id)
    setActionError(null)
    try {
      const updated = await replyAdminReview(review.id, reply, review.adminReply !== null)
      setReviews((current) =>
        current.map((item) => (item.id === review.id ? updated : item))
      )
      setEditingId(null)
      setReplyText('')
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setSavingId(null)
    }
  }

  async function removeReview(review: AdminReview) {
    if (
      !window.confirm(
        `Delete the review from “${review.customerName}”? This cannot be undone and will update the public review count and average.`
      )
    ) {
      return
    }

    setDeletingId(review.id)
    setActionError(null)
    try {
      await deleteAdminReview(review.id)
      setReviews((current) => current.filter((item) => item.id !== review.id))
      if (editingId === review.id) setEditingId(null)
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setDeletingId(null)
    }
  }

  const busy = savingId !== null || deletingId !== null

  return (
    <section className="flex flex-col gap-7">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-purple-bright">
          Guest Communication
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold text-text-primary">
          Customer Reviews
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-text-muted">
          Read reviews submitted on the public homepage, reply publicly, or remove content that
          should not be shown.
        </p>
      </div>

      {loadError ? (
        <div className="flex flex-col items-start gap-3">
          <ErrorBanner message={loadError} />
          <Button variant="secondary" size="sm" onClick={() => void loadReviews()}>
            Retry
          </Button>
        </div>
      ) : null}

      {actionError ? <ErrorBanner message={actionError} /> : null}

      {loading ? (
        <div className="glass flex items-center justify-center gap-3 rounded-3xl p-12 text-sm text-text-muted">
          <Loader2 size={18} className="animate-spin" />
          Loading reviews…
        </div>
      ) : !loadError && reviews.length === 0 ? (
        <div className="glass rounded-3xl p-10 text-center shadow-card">
          <MessageSquareQuote size={28} className="mx-auto text-purple/70" />
          <h2 className="mt-4 font-display text-lg font-semibold text-text-primary">
            No customer reviews yet
          </h2>
          <p className="mt-2 text-sm text-text-muted">
            Reviews submitted on the homepage will appear here.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {reviews.map((review) => {
            const created = formatReviewDate(review.createdAt)
            const editing = editingId === review.id
            const saving = savingId === review.id
            const deleting = deletingId === review.id
            const replyDate = review.adminReplyUpdatedAt
              ? formatReviewDate(review.adminReplyUpdatedAt)
              : ''

            return (
              <li
                key={review.id}
                className="glass rounded-3xl p-5 shadow-card sm:p-6"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <h2 className="font-display text-lg font-semibold text-text-primary">
                        {review.customerName}
                      </h2>
                      <StarRating rating={review.rating as ReviewRating} size={13} />
                      <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">
                        Website review
                      </span>
                    </div>
                    {created ? (
                      <p className="mt-1 text-xs text-text-muted">
                        <time dateTime={review.createdAt}>{created}</time>
                      </p>
                    ) : null}
                    <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-text-secondary [overflow-wrap:anywhere]">
                      {review.reviewText}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="px-3 py-1.5"
                      onClick={() => beginReply(review)}
                      disabled={busy}
                      aria-label={`${review.adminReply ? 'Edit reply to' : 'Reply to'} ${review.customerName}`}
                    >
                      {review.adminReply ? <Pencil size={14} /> : <MessageCircle size={14} />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="px-3 py-1.5 text-magenta-bright hover:text-magenta-bright"
                      onClick={() => void removeReview(review)}
                      disabled={busy}
                      aria-label={`Delete review from ${review.customerName}`}
                    >
                      {deleting ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Trash2 size={14} />
                      )}
                    </Button>
                  </div>
                </div>

                {editing ? (
                  <form
                    onSubmit={(event) => void saveReply(event, review)}
                    className="mt-4 rounded-2xl border border-cyan/30 bg-cyan/[0.06] p-4 sm:p-5"
                  >
                    <Field
                      label={review.adminReply ? 'Edit reply' : 'Your reply'}
                      hint={`${replyText.length}/${MAX_ADMIN_REPLY_LENGTH} characters`}
                    >
                      <TextArea
                        aria-label={`Reply to ${review.customerName}`}
                        value={replyText}
                        onChange={(event) => setReplyText(event.target.value)}
                        maxLength={MAX_ADMIN_REPLY_LENGTH}
                        autoFocus
                      />
                    </Field>
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditingId(null)
                          setReplyText('')
                          setActionError(null)
                        }}
                        disabled={saving}
                      >
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={saving}>
                        {saving ? <Loader2 size={14} className="animate-spin" /> : null}
                        {saving ? 'Saving…' : 'Save reply'}
                      </Button>
                    </div>
                  </form>
                ) : review.adminReply ? (
                  <div className="mt-4 rounded-2xl border border-cyan/30 bg-cyan/[0.07] p-4">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-bright">
                      Public reply from AURA HOMES
                    </p>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-text-secondary [overflow-wrap:anywhere]">
                      {review.adminReply}
                    </p>
                    {replyDate ? (
                      <p className="mt-2 text-xs text-text-muted">
                        <time dateTime={review.adminReplyUpdatedAt ?? undefined}>{replyDate}</time>
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
