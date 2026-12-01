import { describe, expect, it } from 'vitest'
import {
  airbnbRatingSnapshot,
  featuredReviews,
  guestReviews,
  shortReviews,
} from '@/data/reviews'

describe('Airbnb guest review content', () => {
  it('uses stable, unique IDs for every displayed review', () => {
    const ids = guestReviews.map((review) => review.id)

    expect(guestReviews).toHaveLength(16)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('keeps the rating snapshot and supplied star ratings', () => {
    expect(airbnbRatingSnapshot).toEqual({ rating: 4.8, reviewCount: 35 })
    expect(featuredReviews.map((review) => review.rating)).toEqual([5, 5, 5, 5, 5, 4])
    expect(shortReviews.every((review) => review.rating === 5)).toBe(true)
  })

  it('does not duplicate the repeated Ayman and Viswa entries or include the cut-off review', () => {
    expect(guestReviews.filter((review) => review.guestName === 'Ayman')).toHaveLength(1)
    expect(guestReviews.filter((review) => review.guestName === 'Viswa')).toHaveLength(1)
    expect(guestReviews.some((review) => review.guestName === 'Shahabas')).toBe(false)
  })

  it('preserves distinctive guest wording', () => {
    const maddy = guestReviews.find((review) => review.id === 'maddy')
    const ayush = guestReviews.find((review) => review.id === 'ayush')
    const ayman = guestReviews.find((review) => review.id === 'ayman')

    expect(maddy?.paragraphs[0]).toContain('a really nice and chill stayyy!')
    expect(ayush?.paragraphs[0]).toBe(
      'very welcoming host had a good stay most recommended place must visit'
    )
    expect(ayman?.paragraphs[0]).toContain('peaceful stay in bengaluru')
  })
})
