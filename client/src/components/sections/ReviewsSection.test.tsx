import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MotionGlobalConfig } from 'framer-motion'
import ReviewsSection from '@/components/sections/ReviewsSection'
import type { CustomerReview } from '@/types/reviews'

MotionGlobalConfig.skipAnimations = true

const service = vi.hoisted(() => ({
  useCustomerReviews: vi.fn(),
  submitCustomerReview: vi.fn(),
}))

vi.mock('@/services/reviews', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/reviews')>()
  return {
    ...actual,
    useCustomerReviews: service.useCustomerReviews,
    submitCustomerReview: service.submitCustomerReview,
  }
})

vi.mock('@/hooks/useReducedMotion', () => ({
  useReducedMotion: () => true,
}))

const review: CustomerReview = {
  id: 'review-1',
  customerName: 'Asha Rao',
  rating: 5,
  reviewText: 'Lovely stay with a warm welcome.',
  adminReply: 'Thank you Asha, we loved hosting you!',
  adminReplyUpdatedAt: '2026-01-03T00:00:00.000Z',
  createdAt: '2026-01-02T00:00:00.000Z',
}

interface ReviewsStateOverrides {
  reviews?: CustomerReview[]
  total?: number
  averageRating?: number | null
  loading?: boolean
  loadingMore?: boolean
  error?: string | null
}

function reviewsState(overrides: ReviewsStateOverrides = {}) {
  return {
    reviews: [] as CustomerReview[],
    total: 0,
    averageRating: null as number | null,
    loading: false,
    loadingMore: false,
    error: null as string | null,
    loadMore: vi.fn().mockResolvedValue(undefined),
    refresh: vi.fn(),
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('ReviewsSection', () => {
  it('keeps the curated Airbnb snapshot and renders persisted website reviews', () => {
    service.useCustomerReviews.mockReturnValue(
      reviewsState({
        reviews: [review],
        total: 1,
        averageRating: 5,
      })
    )

    render(<ReviewsSection />)

    // Curated Airbnb content and its honest snapshot caveat are preserved.
    expect(screen.getByLabelText('4.8 out of 5 from 35 reviews')).toBeTruthy()
    expect(screen.getByText(/not a live feed/)).toBeTruthy()
    expect(screen.getByText(/not all 35 reviews/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Hemu' })).toBeTruthy()

    // Website review summary comes from the API response.
    expect(
      screen.getByLabelText('Average 5 out of 5 from 1 website review')
    ).toBeTruthy()

    // The persisted review, its rating, date, and admin reply are visible.
    const card = screen.getByRole('heading', { name: 'Asha Rao' }).closest('article')
    expect(card).not.toBeNull()
    expect(screen.getByRole('heading', { name: 'Asha Rao' })).toBeTruthy()
    expect(screen.getByText('Lovely stay with a warm welcome.')).toBeTruthy()
    expect(within(card as HTMLElement).getByLabelText('5 out of 5 stars')).toBeTruthy()
    expect(screen.getByText('Reply from AURA HOMES')).toBeTruthy()
    expect(screen.getByText('Thank you Asha, we loved hosting you!')).toBeTruthy()

    // The submission form lives in the same section.
    expect(screen.getByRole('form', { name: 'Write a review' })).toBeTruthy()
  })

  it('invites the first review when the website has none', () => {
    service.useCustomerReviews.mockReturnValue(reviewsState())

    render(<ReviewsSection />)

    expect(screen.getAllByText('No website reviews yet')).toHaveLength(2)
    expect(
      screen.getByText('Be the first guest to share a review directly on this site.')
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Load more reviews' })).toBeNull()
  })

  it('shows a retry action when website reviews fail to load', () => {
    const state = reviewsState({
      error: 'Reviews are temporarily unavailable. Please try again shortly.',
    })
    service.useCustomerReviews.mockReturnValue(state)

    render(<ReviewsSection />)

    expect(
      screen.getByText('Reviews are temporarily unavailable. Please try again shortly.')
    ).toBeTruthy()
    expect(screen.getByText(/Website reviews are temporarily unavailable/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(state.refresh).toHaveBeenCalledTimes(1)
    // Curated Airbnb notes are still shown even if the API request fails.
    expect(screen.getByRole('heading', { name: 'Hemu' })).toBeTruthy()
  })

  it('loads more reviews when more exist than are currently shown', () => {
    const state = reviewsState({ reviews: [review], total: 3, averageRating: 4.5 })
    service.useCustomerReviews.mockReturnValue(state)

    render(<ReviewsSection />)

    fireEvent.click(screen.getByRole('button', { name: 'Load more reviews' }))
    expect(state.loadMore).toHaveBeenCalledTimes(1)
  })

  it('disables the load-more button while the next page is loading', () => {
    service.useCustomerReviews.mockReturnValue(
      reviewsState({ reviews: [review], total: 3, averageRating: 4.5, loadingMore: true })
    )

    render(<ReviewsSection />)

    const button = screen.getByRole('button', { name: /Loading/ }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
  })

  it('shows a loading state for the website summary', () => {
    service.useCustomerReviews.mockReturnValue(reviewsState({ loading: true }))

    render(<ReviewsSection />)

    expect(screen.getByText('Loading website reviews…')).toBeTruthy()
  })
})
