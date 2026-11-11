import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebsitePromotionsTab } from '@/components/admin/WebsitePromotionsTab'
import { AdminApiError } from '@/services/admin'
import type { AdminPromotionSettings } from '@/types/admin'

const api = vi.hoisted(() => ({
  fetchAdminPromotionSettings: vi.fn(),
  updateAdminPromotionSettings: vi.fn(),
  uploadAdminPromotionImage: vi.fn(),
  resetAdminPromotionImage: vi.fn(),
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

const base: AdminPromotionSettings = {
  enabled: true,
  heading: 'Discover more with AURA HOMES',
  description: 'Explore our full collection of curated homes.',
  imageUrl: null,
  imageAlt: 'AURA HOMES website preview',
  websiteUrl: 'https://aura-homes-bay.vercel.app/',
  showVisit: true,
  showCopy: true,
  showBookmark: true,
  showOnPayment: true,
  showOnConfirmation: true,
  showOnTracking: true,
  imageSource: 'fallback',
}

const custom: AdminPromotionSettings = {
  ...base,
  imageUrl: 'https://blob.example/promotion/image-current.jpg',
  imageSource: 'custom',
}

function file(name = 'promotion.png') {
  return new File(['image'], name, { type: 'image/png' })
}

async function renderTab(settings: AdminPromotionSettings = base) {
  api.fetchAdminPromotionSettings.mockResolvedValue(settings)
  const result = render(<WebsitePromotionsTab />)
  await screen.findByDisplayValue(settings.heading)
  return result
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('WebsitePromotionsTab', () => {
  it('renders the promotion UI with the loaded copy and a desktop + mobile preview', async () => {
    await renderTab()

    expect(screen.getByText('Website Promotions')).toBeTruthy()
    expect(screen.getByText('Promotional Banner')).toBeTruthy()
    expect(screen.getByDisplayValue(base.heading)).toBeTruthy()
    expect(screen.getByDisplayValue(base.description)).toBeTruthy()
    expect(screen.getByDisplayValue(base.websiteUrl)).toBeTruthy()
    // Two live previews render the same banner component.
    expect(screen.getAllByTestId('promotion-banner').length).toBe(2)
  })

  it('keeps Save disabled until an edit and then persists the whole payload', async () => {
    api.updateAdminPromotionSettings.mockResolvedValue({ ...base, heading: 'Updated heading' })
    await renderTab()

    const save = screen.getByRole('button', { name: 'Save Changes' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)

    fireEvent.change(screen.getByDisplayValue(base.heading), {
      target: { value: 'Updated heading' },
    })
    expect(save.disabled).toBe(false)
    fireEvent.click(save)

    await waitFor(() => {
      expect(api.updateAdminPromotionSettings).toHaveBeenCalledWith({
        enabled: true,
        heading: 'Updated heading',
        description: base.description,
        websiteUrl: base.websiteUrl,
        imageAlt: base.imageAlt,
        showVisit: true,
        showCopy: true,
        showBookmark: true,
        showOnPayment: true,
        showOnConfirmation: true,
        showOnTracking: true,
      })
    })
    expect(await screen.findByText('Promotion banner saved.')).toBeTruthy()
  })

  it('uploads an image and previews the returned custom image', async () => {
    let resolveUpload: ((settings: AdminPromotionSettings) => void) | undefined
    api.uploadAdminPromotionImage.mockImplementation(
      () =>
        new Promise<AdminPromotionSettings>((resolve) => {
          resolveUpload = resolve
        })
    )
    const { container } = await renderTab()
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    const selected = file()

    fireEvent.change(input, { target: { files: [selected] } })

    expect(screen.getByText('Uploading…')).toBeTruthy()
    expect(api.uploadAdminPromotionImage).toHaveBeenCalledWith(selected)

    resolveUpload?.(custom)
    await waitFor(() => {
      expect(screen.getByText('Promotion image uploaded successfully.')).toBeTruthy()
    })
  })

  it('removes a custom image', async () => {
    api.resetAdminPromotionImage.mockResolvedValue(base)
    await renderTab(custom)

    fireEvent.click(screen.getByRole('button', { name: 'Remove Image' }))

    await waitFor(() => {
      expect(api.resetAdminPromotionImage).toHaveBeenCalledTimes(1)
    })
    expect(await screen.findByText('Promotion image removed.')).toBeTruthy()
  })

  it('toggles the master switch and the per-page placement flags', async () => {
    await renderTab()

    fireEvent.click(screen.getByLabelText(/Show the promotional banner/i))
    expect(screen.getByRole('button', { name: 'Save Changes' })).toHaveProperty('disabled', false)

    fireEvent.click(screen.getByLabelText('Payment page'))
    expect(screen.getByRole('button', { name: 'Save Changes' })).toHaveProperty('disabled', false)
  })

  it('shows upload and validation error states', async () => {
    api.uploadAdminPromotionImage.mockRejectedValue(
      new AdminApiError({
        status: 400,
        error: 'INVALID_IMAGE',
        message: 'Only JPEG, PNG, WebP, GIF and AVIF images are allowed.',
      })
    )
    api.updateAdminPromotionSettings.mockRejectedValue(
      new AdminApiError({
        status: 400,
        error: 'VALIDATION_ERROR',
        message: 'Please review the highlighted fields.',
        details: [{ field: 'websiteUrl', message: 'Enter a valid http(s) website URL.' }],
      })
    )
    const { container } = await renderTab()
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement

    fireEvent.change(fileInput, { target: { files: [file('invalid.txt')] } })
    expect(
      await screen.findByText('Only JPEG, PNG, WebP, GIF and AVIF images are allowed.')
    ).toBeTruthy()

    fireEvent.change(screen.getByDisplayValue(base.heading), { target: { value: 'Changed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

    expect(await screen.findByText('Please review the highlighted fields.')).toBeTruthy()
    expect(screen.getByRole('listitem').textContent).toBe(
      'websiteUrl: Enter a valid http(s) website URL.'
    )
  })
})
