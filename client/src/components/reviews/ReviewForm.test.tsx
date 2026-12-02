import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReviewForm from '@/components/reviews/ReviewForm'
import { ReviewApiError } from '@/services/reviews'
import type { CustomerReview } from '@/types/reviews'

const api = vi.hoisted(() => ({
  submitCustomerReview: vi.fn(),
}))

vi.mock('@/services/reviews', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/reviews')>()
  return { ...actual, submitCustomerReview: api.submitCustomerReview }
})

function submittedReview(overrides: Partial<CustomerReview> = {}): CustomerReview {
  return {
    id: 'review-1',
    customerName: 'Asha Rao',
    rating: 5,
    reviewText: 'Lovely stay',
    adminReply: null,
    adminReplyUpdatedAt: null,
    createdAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  }
}

function fillForm({
  name = 'Asha Rao',
  stars,
  text = 'Lovely stay',
}: {
  name?: string
  stars?: 1 | 2 | 3 | 4 | 5
  text?: string
} = {}) {
  if (name) {
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: name } })
  }
  if (stars) {
    fireEvent.click(
      screen.getByRole('radio', {
        name: `Select ${stars} ${stars === 1 ? 'star' : 'stars'}`,
      })
    )
  }
  if (text) {
    fireEvent.change(screen.getByLabelText('Your review'), { target: { value: text } })
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('ReviewForm', () => {
  it('blocks submission and explains every missing field', () => {
    render(<ReviewForm />)

    fireEvent.click(screen.getByRole('button', { name: 'Publish review' }))

    expect(screen.getByText('Please enter your name.')).toBeTruthy()
    expect(screen.getByText('Please choose a star rating.')).toBeTruthy()
    expect(screen.getByText('Please write a few words about your stay.')).toBeTruthy()
    expect(api.submitCustomerReview).not.toHaveBeenCalled()
  })

  it('trims the name and review text, publishes, and reports success', async () => {
    const onSubmitted = vi.fn()
    api.submitCustomerReview.mockResolvedValue(submittedReview())
    render(<ReviewForm onSubmitted={onSubmitted} />)

    fillForm({ name: '  Asha Rao  ', stars: 5, text: '  Lovely stay  ' })
    fireEvent.click(screen.getByRole('button', { name: 'Publish review' }))

    await waitFor(() => {
      expect(api.submitCustomerReview).toHaveBeenCalledWith({
        customerName: 'Asha Rao',
        rating: 5,
        reviewText: 'Lovely stay',
      })
    })
    expect(await screen.findByText('Thank you! Your review has been published.')).toBeTruthy()
    expect(onSubmitted).toHaveBeenCalledTimes(1)
    expect((screen.getByLabelText('Your name') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Your review') as HTMLTextAreaElement).value).toBe('')
    expect(
      screen.getByRole('radio', { name: 'Select 5 stars' }).getAttribute('aria-checked')
    ).toBe('false')
  })

  it('accepts the lowest rating boundary', async () => {
    api.submitCustomerReview.mockResolvedValue(submittedReview({ rating: 1 }))
    render(<ReviewForm />)

    fillForm({ stars: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Publish review' }))

    await waitFor(() => {
      expect(api.submitCustomerReview).toHaveBeenCalledWith({
        customerName: 'Asha Rao',
        rating: 1,
        reviewText: 'Lovely stay',
      })
    })
  })

  it('accepts the highest rating boundary', async () => {
    api.submitCustomerReview.mockResolvedValue(submittedReview({ rating: 5 }))
    render(<ReviewForm />)

    fillForm({ stars: 5 })
    fireEvent.click(screen.getByRole('button', { name: 'Publish review' }))

    await waitFor(() => {
      expect(api.submitCustomerReview).toHaveBeenCalledWith({
        customerName: 'Asha Rao',
        rating: 5,
        reviewText: 'Lovely stay',
      })
    })
  })

  it('shows the server error without clearing the entered content', async () => {
    api.submitCustomerReview.mockRejectedValue(
      new ReviewApiError({
        status: 500,
        error: 'INTERNAL_ERROR',
        message: 'Request failed. Please try again.',
      })
    )
    render(<ReviewForm />)

    fillForm({ stars: 4 })
    fireEvent.click(screen.getByRole('button', { name: 'Publish review' }))

    expect(
      await screen.findByText('Reviews are temporarily unavailable. Please try again shortly.')
    ).toBeTruthy()
    expect(screen.queryByText('Thank you! Your review has been published.')).toBeNull()
    expect((screen.getByLabelText('Your name') as HTMLInputElement).value).toBe('Asha Rao')
    expect((screen.getByLabelText('Your review') as HTMLTextAreaElement).value).toBe('Lovely stay')
  })

  it('prevents a duplicate submission while the first is in flight', async () => {
    let resolveSubmit: (review: CustomerReview) => void = () => undefined
    api.submitCustomerReview.mockImplementation(
      () =>
        new Promise<CustomerReview>((resolve) => {
          resolveSubmit = resolve
        })
    )
    render(<ReviewForm />)

    fillForm({ stars: 5 })
    const submit = screen.getByRole('button', { name: 'Publish review' })
    fireEvent.click(submit)
    fireEvent.click(submit)

    await waitFor(() => {
      expect(api.submitCustomerReview).toHaveBeenCalledTimes(1)
    })
    expect((screen.getByRole('button', { name: /Publishing/ }) as HTMLButtonElement).disabled).toBe(
      true
    )

    resolveSubmit(submittedReview())
    expect(await screen.findByText('Thank you! Your review has been published.')).toBeTruthy()
    expect(api.submitCustomerReview).toHaveBeenCalledTimes(1)
  })
})
