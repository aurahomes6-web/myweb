/**
 * Curated guest reviews shared on Airbnb.
 *
 * The rating/count below is a snapshot taken from the Airbnb listing at the
 * time these notes were collected. It is not a live connection to Airbnb, and
 * the reviews shown here are a selection rather than all 35 reviews.
 */

export type ReviewRating = 1 | 2 | 3 | 4 | 5

export interface GuestReview {
  id: string
  guestName: string
  rating: ReviewRating
  /** Each entry is one paragraph, preserving the guest's original wording. */
  paragraphs: readonly string[]
  stay?: {
    dates: string
    nights: string
    property: string
  }
}

export interface AirbnbRatingSnapshot {
  rating: number
  reviewCount: number
}

export const airbnbRatingSnapshot: AirbnbRatingSnapshot = {
  rating: 4.8,
  reviewCount: 35,
}

export const featuredReviews: GuestReview[] = [
  {
    id: 'hemu',
    guestName: 'Hemu',
    rating: 5,
    stay: {
      dates: '24–26 November',
      nights: '2 nights',
      property: 'AURA Cozy Moon Loft',
    },
    paragraphs: [
      'Had a really comfortable and peaceful stay! The place was absolutely worth the money. The check-in and check-out process was smooth and hassle-free.',
      'The host was amazing, very friendly, responsive, and always ready to help whenever needed. Communication was great throughout the stay.',
      'Overall, a lovely experience. Would definitely recommend!',
    ],
  },
  {
    id: 'akshay',
    guestName: 'Akshay',
    rating: 5,
    stay: {
      dates: '14–16 November',
      nights: '2 nights',
      property: 'Aura Cozy Feather loft | terrace stay',
    },
    paragraphs: [
      'The place is nicely maintained and the host really knows how to take care of the guests and the place',
    ],
  },
  {
    id: 'vimal',
    guestName: 'Vimal',
    rating: 5,
    stay: {
      dates: '14–15 November',
      nights: '1 night',
      property: 'Aura CozyTerra Loft | Terrace Stay',
    },
    paragraphs: ['The stay was good'],
  },
  {
    id: 'viswa',
    guestName: 'Viswa',
    rating: 5,
    stay: {
      dates: '11–13 October',
      nights: '2 nights',
      property: 'Aura Cozy Feather loft | terrace stay',
    },
    paragraphs: [
      'I had a very calm and peaceful stay here. The place was comfortable, quiet, and perfect for relaxing. I really enjoyed my time here and had a pleasant experience overall. Thank you for making my stay comfortable!',
    ],
  },
  {
    id: 'ayman',
    guestName: 'Ayman',
    rating: 5,
    stay: {
      dates: '9–11 November',
      nights: '2 nights',
      property: 'Aura Cozy Feather loft | terrace stay',
    },
    paragraphs: [
      'Cozy place, great neighborhood, helpful and responsive host. Would recommend to anyone looking for a peaceful stay in bengaluru',
    ],
  },
  {
    id: 'maddy',
    guestName: 'Maddy',
    rating: 4,
    stay: {
      dates: '29–30 September',
      nights: '1 night',
      property: 'Aura Cozy Feather loft | terrace stay',
    },
    paragraphs: [
      'Had a really good stay here! The place was clean, cozy and well maintained. The host was super friendly. The room was little small, but honestly it was still comfortable. Overall, a really nice and chill stayyy!',
    ],
  },
]

export const shortReviews: GuestReview[] = [
  {
    id: 'madhav',
    guestName: 'Madhav',
    rating: 5,
    paragraphs: ['Good stay'],
  },
  {
    id: 'apoorva',
    guestName: 'Apoorva',
    rating: 5,
    paragraphs: ['It was a very good experience'],
  },
  {
    id: 'ayush',
    guestName: 'Ayush',
    rating: 5,
    paragraphs: ['very welcoming host had a good stay most recommended place must visit'],
  },
  {
    id: 'sreehari',
    guestName: 'Sreehari',
    rating: 5,
    paragraphs: ['Good environment with a pleasant vibe'],
  },
  {
    id: 'vishwa-guru',
    guestName: 'Vishwa Guru',
    rating: 5,
    paragraphs: ['The stay was good'],
  },
  {
    id: 'prajwal',
    guestName: 'Prajwal',
    rating: 5,
    paragraphs: ['Good stay..'],
  },
  {
    id: 'abi',
    guestName: 'Abi',
    rating: 5,
    paragraphs: ['Good'],
  },
  {
    id: 'manjeet',
    guestName: 'Manjeet',
    rating: 5,
    paragraphs: ["It's was awesome"],
  },
  {
    id: 'varsha',
    guestName: 'Varsha',
    rating: 5,
    paragraphs: ['Good responsive host and peaceful compact stay'],
  },
  {
    id: 'arjun',
    guestName: 'Arjun',
    rating: 5,
    paragraphs: ['Good comfortable stay and host was also very good'],
  },
]

export const guestReviews: GuestReview[] = [...featuredReviews, ...shortReviews]
