import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import ReviewsPage from '@/pages/ReviewsPage'

function renderPage(): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <ReviewsPage />
    </MemoryRouter>
  )
}

describe('ReviewsPage', () => {
  it('frames the notes as a curated Airbnb snapshot, not a live feed', () => {
    const html = renderPage()

    expect(html).toContain('Loved by')
    expect(html).toContain('4.8')
    expect(html).toContain('35 reviews')
    expect(html).toContain('originally shared by guests on Airbnb')
    expect(html).toContain('not a live feed')
    expect(html).toContain('not all 35 reviews')
  })

  it('renders every supplied review once with accessible star labels', () => {
    const html = renderPage()

    expect(html.match(/Airbnb guest/g)).toHaveLength(16)
    expect(html.match(/5 out of 5 stars/g)).toHaveLength(16)
    expect(html.match(/4 out of 5 stars/g)).toHaveLength(1)
    expect(html).toContain('Vishwa Guru')
    expect(html).toContain('AURA Cozy Moon Loft')
    expect(html).not.toContain('Shahabas')
  })
})
