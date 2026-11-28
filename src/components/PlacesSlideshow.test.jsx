import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PlacesSlideshow from './PlacesSlideshow'

const sampleSlides = [
  {
    id: 'angkor-wat',
    name: 'Angkor Wat at sunrise',
    province: 'Siem Reap',
    city: 'Siem Reap',
    category: 'Sights',
    imageUrl: '/images/places/angkor-wat.webp',
    thumbUrl: '/images/places/angkor-wat-thumb.webp',
    credit: {
      author: 'Sam Garza',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Angkor_Wat.jpg',
    },
  },
  {
    id: 'bayon-temple',
    name: 'Bayon’s stone faces',
    province: 'Siem Reap',
    city: 'Siem Reap',
    category: 'Sights',
    imageUrl: '/images/places/bayon-temple.webp',
    thumbUrl: '/images/places/bayon-temple-thumb.webp',
    credit: {
      author: 'Isiwal',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:02-Bayon_(NgnL)-06352.jpg',
    },
  },
]

describe('PlacesSlideshow', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('renders slide with "{name}, {province}" alt text, photo credit link, counter, and navigates prev/next', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ slides: sampleSlides }),
    })

    const onSelectPlace = vi.fn()
    render(
      <PlacesSlideshow
        activeProvince="Siem Reap"
        activeCategory="All"
        onSelectPlace={onSelectPlace}
      />
    )

    await waitFor(() => {
      expect(screen.getByAltText('Angkor Wat at sunrise, Siem Reap')).toBeInTheDocument()
    })

    expect(screen.getByText('1 / 2')).toBeInTheDocument()
    expect(screen.getByText(/Sam Garza/)).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1')

    // Click next arrow
    fireEvent.click(screen.getByRole('button', { name: 'Next place' }))
    expect(screen.getByAltText('Bayon’s stone faces, Siem Reap')).toBeInTheDocument()
    expect(screen.getByText('2 / 2')).toBeInTheDocument()

    // Keyboard ArrowLeft goes back
    const carousel = screen.getByRole('region', { name: /Verified Cambodia places slideshow/i })
    fireEvent.keyDown(carousel, { key: 'ArrowLeft' })
    expect(screen.getByAltText('Angkor Wat at sunrise, Siem Reap')).toBeInTheDocument()

    // Clicking the slide calls onSelectPlace
    fireEvent.click(screen.getByRole('button', { name: /Inspect Angkor Wat at sunrise/i }))
    expect(onSelectPlace).toHaveBeenCalledWith(expect.objectContaining({ id: 'angkor-wat' }))
  })

  it('shows only the selected place gallery photos when rendered for a specific place', async () => {
    const placeWithGallery = {
      id: 'angkor-wat',
      name: 'Angkor Wat at sunrise',
      province: 'Siem Reap',
      city: 'Siem Reap',
      category: 'Sights',
      imageUrl: '/images/places/angkor-wat.webp',
      gallery: [
        {
          imageUrl: '/images/places/angkor-wat.webp',
          thumbUrl: '/images/places/angkor-wat-thumb.webp',
          credit: { author: 'Sam Garza', license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Angkor_1.jpg' },
        },
        {
          imageUrl: '/images/places/angkor-wat-2.webp',
          thumbUrl: '/images/places/angkor-wat-2.webp',
          credit: { author: 'Second Photographer', license: 'CC BY 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Angkor_2.jpg' },
        },
      ],
    }

    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    render(<PlacesSlideshow variant="detail" place={placeWithGallery} />)

    expect(screen.getByAltText('Angkor Wat at sunrise, Siem Reap')).toHaveAttribute('src', '/images/places/angkor-wat.webp')
    expect(screen.getByText('1 / 2')).toBeInTheDocument()
    expect(screen.getByText(/Sam Garza/)).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Next photo' }))
    expect(screen.getByAltText('Angkor Wat at sunrise, Siem Reap')).toHaveAttribute('src', '/images/places/angkor-wat-2.webp')
    expect(screen.getByText('2 / 2')).toBeInTheDocument()
    expect(screen.getByText(/Second Photographer/)).toBeInTheDocument()
  })
})
