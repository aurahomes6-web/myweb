import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReviewsTab } from '@/components/admin/ReviewsTab'
import { AdminApiError } from '@/services/admin'
import type { AdminReview } from '@/types/admin'

const api = vi.hoisted(() => ({
  fetchAdminReviews: vi.fn(),
  replyAdminReview: vi.fn(),
  deleteAdminReview: vi.fn(),
}))

vi.mock('@/services/admin', () => {
  class MockAdminApiError extends Error {
    status: number
    code: string
    details?: Array<{ field: string; message: string }>

    constructor(shape: {
      status: number
      error: string
      message: string
      details?: Array<{ field: string; message: string }>
    }) {
      super(shape.message)
      this.name = 'AdminApiError'
      this.status = shape.status
      this.code = shape.error
      this.details = shape.details
    }
  }

  return {
    AdminApiError: MockAdminApiError,
    ...api,
  }
})

const first: AdminReview = {
  id: 'first',
  customerName: 'Asha Rao',
  rating: 5,
  reviewText: 'Lovely stay with a warm welcome.',
  adminReply: null,
  adminReplyUpdatedAt: null,
  createdAt: '2026-01-02T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
}

const second: AdminReview = {
  id: 'second',
  customerName: 'Rahul Mehta',
  rating: 4,
  reviewText: 'Comfortable, but the water was cold.',
  adminReply: null,
  adminReplyUpdatedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('confirm', vi.fn(() => true))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ReviewsTab', () => {
  it('lists customer reviews with their ratings and reply state', async () => {
    api.fetchAdminReviews.mockResolvedValue([first, second])
    render(<ReviewsTab />)

    expect(await screen.findByRole('heading', { name: 'Asha Rao' })).toBeTruthy()
    expect(screen.getByText('Lovely stay with a warm welcome.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Rahul Mehta' })).toBeTruthy()
    expect(screen.getByText('Comfortable, but the water was cold.')).toBeTruthy()
    expect(screen.getByRole('img', { name: '5 out of 5 stars' })).toBeTruthy()
    expect(screen.getByRole('img', { name: '4 out of 5 stars' })).toBeTruthy()
    expect(api.fetchAdminReviews).toHaveBeenCalledTimes(1)
  })

  it('shows an empty state when nobody has submitted a review', async () => {
    api.fetchAdminReviews.mockResolvedValue([])
    render(<ReviewsTab />)

    expect(await screen.findByText('No customer reviews yet')).toBeTruthy()
  })

  it('creates a trimmed reply and shows it as a public reply', async () => {
    const updated: AdminReview = {
      ...first,
      adminReply: 'Thank you Asha!',
      adminReplyUpdatedAt: '2026-01-04T00:00:00.000Z',
      updatedAt: '2026-01-04T00:00:00.000Z',
    }
    api.fetchAdminReviews.mockResolvedValue([first])
    api.replyAdminReview.mockResolvedValue(updated)
    render(<ReviewsTab />)
    await screen.findByRole('heading', { name: 'Asha Rao' })

    fireEvent.click(screen.getByRole('button', { name: 'Reply to Asha Rao' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Reply to Asha Rao' }), {
      target: { value: '  Thank you Asha!  ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save reply' }))

    await waitFor(() => {
      expect(api.replyAdminReview).toHaveBeenCalledWith('first', 'Thank you Asha!', false)
    })
    expect(await screen.findByText('Thank you Asha!')).toBeTruthy()
    expect(screen.getByText('Public reply from AURA HOMES')).toBeTruthy()
  })

  it('edits an existing reply with the edit method', async () => {
    const withReply: AdminReview = {
      ...first,
      adminReply: 'Original reply',
      adminReplyUpdatedAt: '2026-01-04T00:00:00.000Z',
    }
    const edited: AdminReview = {
      ...withReply,
      adminReply: 'Updated reply',
      adminReplyUpdatedAt: '2026-01-05T00:00:00.000Z',
    }
    api.fetchAdminReviews.mockResolvedValue([withReply])
    api.replyAdminReview.mockResolvedValue(edited)
    render(<ReviewsTab />)
    await screen.findByRole('heading', { name: 'Asha Rao' })

    fireEvent.click(screen.getByRole('button', { name: 'Edit reply to Asha Rao' }))
    const textarea = screen.getByRole('textbox', {
      name: 'Reply to Asha Rao',
    }) as HTMLTextAreaElement
    expect(textarea.value).toBe('Original reply')

    fireEvent.change(textarea, { target: { value: 'Updated reply' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save reply' }))

    await waitFor(() => {
      expect(api.replyAdminReview).toHaveBeenCalledWith('first', 'Updated reply', true)
    })
    expect(await screen.findByText('Updated reply')).toBeTruthy()
    expect(screen.queryByText('Original reply')).toBeNull()
  })

  it('rejects a blank reply before calling the API', async () => {
    api.fetchAdminReviews.mockResolvedValue([first])
    render(<ReviewsTab />)
    await screen.findByRole('heading', { name: 'Asha Rao' })

    fireEvent.click(screen.getByRole('button', { name: 'Reply to Asha Rao' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save reply' }))

    expect(await screen.findByText('Write a reply before saving.')).toBeTruthy()
    expect(api.replyAdminReview).not.toHaveBeenCalled()
  })

  it('deletes a review after confirmation and updates the list', async () => {
    api.fetchAdminReviews.mockResolvedValue([first, second])
    api.deleteAdminReview.mockResolvedValue({ deleted: true })
    render(<ReviewsTab />)
    await screen.findByRole('heading', { name: 'Asha Rao' })

    fireEvent.click(screen.getByRole('button', { name: 'Delete review from Asha Rao' }))

    await waitFor(() => {
      expect(api.deleteAdminReview).toHaveBeenCalledWith('first')
    })
    expect(screen.queryByText('Lovely stay with a warm welcome.')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Rahul Mehta' })).toBeTruthy()
  })

  it('does nothing when deletion is cancelled', async () => {
    vi.stubGlobal('confirm', vi.fn(() => false))
    api.fetchAdminReviews.mockResolvedValue([first])
    render(<ReviewsTab />)
    await screen.findByRole('heading', { name: 'Asha Rao' })

    fireEvent.click(screen.getByRole('button', { name: 'Delete review from Asha Rao' }))

    expect(api.deleteAdminReview).not.toHaveBeenCalled()
    expect(screen.getByText('Lovely stay with a warm welcome.')).toBeTruthy()
  })

  it('explains an expired admin session and offers a retry', async () => {
    api.fetchAdminReviews.mockRejectedValue(
      new AdminApiError({
        status: 401,
        error: 'UNAUTHORIZED',
        message: 'Admin authentication required.',
      })
    )
    render(<ReviewsTab />)

    expect(
      await screen.findByText('Your admin session is missing or has expired. Sign in again.')
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  })

  it('hints at the database migration when the server fails', async () => {
    api.fetchAdminReviews.mockRejectedValue(
      new AdminApiError({
        status: 500,
        error: 'INTERNAL_ERROR',
        message: 'Request failed. Please try again.',
      })
    )
    render(<ReviewsTab />)

    expect(
      await screen.findByText(
        'The server could not load reviews. Check the server logs and confirm the customer reviews database migration is applied, then retry.'
      )
    ).toBeTruthy()
  })
})
