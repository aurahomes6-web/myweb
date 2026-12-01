import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import Navbar from '@/components/layout/Navbar'

describe('Navbar', () => {
  it('places Reviews between Track Booking and About', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Navbar />
      </MemoryRouter>
    )

    const labels = ['Home', 'Properties', 'Availability', 'Track Booking', 'Reviews', 'About']
    const positions = labels.map((label) => html.indexOf(`>${label}</a>`))

    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
  })
})
