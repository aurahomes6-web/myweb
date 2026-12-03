import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import Navbar from '@/components/layout/Navbar'

describe('Navbar', () => {
  it('keeps the public links in order without a separate Reviews page', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Navbar />
      </MemoryRouter>
    )

    const labels = ['Home', 'Properties', 'Availability', 'Track Booking', 'Add-ons', 'About']
    const positions = labels.map((label) => html.indexOf(`>${label}</a>`))

    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
    // Add-ons sits beside Track Booking and has its own standalone route.
    expect(html).toContain('href="/add-ons"')
    expect(html).not.toContain('>Reviews</a>')
    expect(html).not.toContain('href="/reviews"')
  })
})
