import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, MapPin, Pause, Play } from 'lucide-react'
import { CATEGORY_COLORS } from '../data/places'
import { api } from '../lib/api'

const AUTO_ADVANCE_MS = 5000
const SWIPE_THRESHOLD_PX = 44
const EMPTY_SLIDES = []

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  )

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = event => setReduced(event.matches)
    if (media.addEventListener) {
      media.addEventListener('change', onChange)
      return () => media.removeEventListener('change', onChange)
    }
    return undefined
  }, [])

  return reduced
}

function buildPlaceSlides(place) {
  if (!place || place.needsReview) return []
  const province = place.province || place.city || ''
  const city = place.city || place.province || ''
  if (Array.isArray(place.gallery) && place.gallery.length > 0) {
    return place.gallery
      .filter(item => item && item.imageUrl)
      .map((item, idx) => ({
        id: `${place.id}:${idx}`,
        placeId: place.id,
        name: place.name,
        province,
        city,
        category: place.category,
        imageUrl: item.imageUrl,
        thumbUrl: item.thumbUrl || item.imageUrl,
        credit: item.credit || null,
      }))
  }
  const singleUrl = place.imageUrl || place.image
  if (!singleUrl) return []
  return [
    {
      id: `${place.id}:0`,
      placeId: place.id,
      name: place.name,
      province,
      city,
      category: place.category,
      imageUrl: singleUrl,
      thumbUrl: place.thumbUrl || singleUrl,
      credit: place.credit || null,
    },
  ]
}

export default function PlacesSlideshow({
  place = null,
  activeProvince,
  activeCategory = 'All',
  fallbackSlides = EMPTY_SLIDES,
  variant = 'banner',
  lowData = false,
  onSelectPlace,
}) {
  const isPerPlace = Boolean(place)
  const isEmbedded = isPerPlace || variant === 'compact' || variant === 'detail'
  const prefersReducedMotion = usePrefersReducedMotion()
  const [scopeAllProvinces, setScopeAllProvinces] = useState(false)
  const [slides, setSlides] = useState(() => (place ? buildPlaceSlides(place) : []))
  const [index, setIndex] = useState(0)
  const [isHovered, setIsHovered] = useState(false)
  const [isFocused, setIsFocused] = useState(false)
  const [userPaused, setUserPaused] = useState(false)
  const [isLoading, setIsLoading] = useState(() => !place)
  const swipeRef = useRef({ startX: 0, startY: 0, swiped: false })

  const placeId = place?.id || null
  const placeRef = useRef(place)
  placeRef.current = place

  const filterProvince = !isEmbedded && scopeAllProvinces ? 'All' : activeProvince

  useEffect(() => {
    let cancelled = false

    // Per-place mode: ONLY show photos belonging to this exact place
    if (placeId) {
      const currentPlace = placeRef.current
      const localSlides = buildPlaceSlides(currentPlace)
      setSlides(localSlides)
      setIndex(0)

      // Community picks or places already carrying a multi-photo gallery don't need an extra fetch
      if (currentPlace?.suggestionId || localSlides.length > 1 || currentPlace?.needsReview) {
        setIsLoading(false)
        return undefined
      }

      setIsLoading(localSlides.length === 0)
      api
        .placeSlideshow(placeId)
        .then(result => {
          if (cancelled) return
          if (Array.isArray(result?.slides) && result.slides.length > 0) {
            setSlides(result.slides)
            setIndex(0)
          }
        })
        .catch(() => {
          // Keep localSlides fallback for this place
        })
        .finally(() => {
          if (!cancelled) setIsLoading(false)
        })

      return () => {
        cancelled = true
      }
    }

    // Standalone banner mode (when no specific place is passed)
    setIsLoading(true)
    api
      .placesSlideshow({ province: filterProvince, category: activeCategory })
      .then(result => {
        if (cancelled) return
        if (Array.isArray(result?.slides) && result.slides.length > 0) {
          setSlides(result.slides)
          setIndex(0)
        } else {
          setSlides([])
          setIndex(0)
        }
      })
      .catch(() => {
        if (cancelled) return
        const filteredFallback = fallbackSlides.filter(
          item =>
            (item.imageUrl || item.image) &&
            !item.needsReview &&
            (filterProvince === 'All' || !filterProvince || item.province === filterProvince) &&
            (activeCategory === 'All' || !activeCategory || item.category === activeCategory)
        )
        setSlides(filteredFallback)
        setIndex(0)
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [placeId, filterProvince, activeCategory, fallbackSlides])

  const total = slides.length
  const currentSlide = total > 0 ? slides[index % total] : null
  const nextSlide = total > 1 ? slides[(index + 1) % total] : null

  const isAutoPlaying =
    !prefersReducedMotion && !lowData && !userPaused && !isHovered && !isFocused && total > 1

  const goNext = useCallback(() => {
    if (total <= 1) return
    setIndex(current => (current + 1) % total)
  }, [total])

  const goPrev = useCallback(() => {
    if (total <= 1) return
    setIndex(current => (current - 1 + total) % total)
  }, [total])

  // Auto-advance every 5 seconds when active
  useEffect(() => {
    if (!isAutoPlaying) return undefined
    const timer = window.setTimeout(goNext, AUTO_ADVANCE_MS)
    return () => window.clearTimeout(timer)
  }, [isAutoPlaying, index, goNext])

  // Preload only the next slide image
  useEffect(() => {
    if (lowData || !nextSlide?.imageUrl || typeof Image === 'undefined') return
    const img = new Image()
    img.src = nextSlide.imageUrl
  }, [nextSlide, lowData])

  const handleKeyDown = event => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      goPrev()
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      goNext()
    }
  }

  const handlePointerDown = event => {
    swipeRef.current = {
      startX: event.clientX ?? 0,
      startY: event.clientY ?? 0,
      swiped: false,
    }
  }

  const handlePointerUp = event => {
    const dx = (event.clientX ?? 0) - swipeRef.current.startX
    const dy = (event.clientY ?? 0) - swipeRef.current.startY
    if (Math.abs(dx) >= SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy)) {
      swipeRef.current.swiped = true
      if (dx < 0) goNext()
      else goPrev()
    }
  }

  const handleSlideActivate = () => {
    if (swipeRef.current.swiped) {
      swipeRef.current.swiped = false
      return
    }
    if (currentSlide && onSelectPlace) {
      onSelectPlace(currentSlide)
    }
  }

  const progressRatio = useMemo(
    () => (total > 0 ? ((index + 1) / total) * 100 : 0),
    [index, total]
  )

  if (!isLoading && total === 0) {
    return null
  }

  const isClickableSlide = Boolean(onSelectPlace)

  return (
    <section
      className={`places-slideshow${variant !== 'banner' ? ` places-slideshow--${variant}` : ''}`}
      aria-roledescription="carousel"
      aria-label={isPerPlace ? `Photos of ${place.name}` : 'Verified Cambodia places slideshow'}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocusCapture={() => setIsFocused(true)}
      onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setIsFocused(false)
        }
      }}
      onKeyDown={handleKeyDown}
    >
      {(!isPerPlace || total > 1) && (
        <div className="places-slideshow__topbar">
          <div className="places-slideshow__heading">
            <span className="places-slideshow__kicker">
              {isPerPlace ? 'Photos' : 'Verified photo postcard'}
            </span>
            {!isEmbedded && (
              <div className="places-slideshow__scope">
                <button
                  type="button"
                  className={`chip places-slideshow__scope-btn${!scopeAllProvinces ? ' is-selected' : ''}`}
                  aria-pressed={!scopeAllProvinces}
                  onClick={() => setScopeAllProvinces(false)}
                >
                  In {activeProvince}
                </button>
                <button
                  type="button"
                  className={`chip places-slideshow__scope-btn${scopeAllProvinces ? ' is-selected' : ''}`}
                  aria-pressed={scopeAllProvinces}
                  onClick={() => setScopeAllProvinces(true)}
                >
                  All 25 provinces
                </button>
              </div>
            )}
          </div>

          {total > 0 && (
            <div className="places-slideshow__controls">
              <span className="places-slideshow__counter" aria-live="polite" aria-atomic="true">
                {index + 1} / {total}
              </span>
              {!prefersReducedMotion && !lowData && total > 1 && (
                <button
                  type="button"
                  className="places-slideshow__icon-btn"
                  onClick={() => setUserPaused(paused => !paused)}
                  aria-pressed={userPaused}
                  aria-label={userPaused ? 'Resume slideshow autoplay' : 'Pause slideshow autoplay'}
                >
                  {userPaused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
                </button>
              )}
              <button
                type="button"
                className="places-slideshow__icon-btn"
                onClick={goPrev}
                disabled={total <= 1}
                aria-label={isPerPlace ? 'Previous photo' : 'Previous place'}
              >
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="places-slideshow__icon-btn"
                onClick={goNext}
                disabled={total <= 1}
                aria-label={isPerPlace ? 'Next photo' : 'Next place'}
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}

      {currentSlide && (
        <div
          className="places-slideshow__stage"
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
        >
          <div
            role={isClickableSlide ? 'button' : undefined}
            tabIndex={isClickableSlide ? 0 : undefined}
            className={`places-slideshow__slide${isClickableSlide ? '' : ' is-static'}`}
            onClick={isClickableSlide ? handleSlideActivate : undefined}
            onKeyDown={
              isClickableSlide
                ? event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      handleSlideActivate()
                    }
                  }
                : undefined
            }
            aria-label={
              isClickableSlide
                ? isPerPlace
                  ? `View details for ${currentSlide.name}`
                  : `Inspect ${currentSlide.name} in ${currentSlide.province} on the map`
                : undefined
            }
          >
            {lowData ? (
              <div className="places-slideshow__deferred">
                Photo deferred in low-data mode
              </div>
            ) : (
              <img
                key={currentSlide.id}
                src={currentSlide.imageUrl}
                alt={`${currentSlide.name}, ${currentSlide.province}`}
                loading="lazy"
                decoding="async"
                className="places-slideshow__image"
              />
            )}
            {!isPerPlace && (
              <div className="places-slideshow__overlay">
                <div className="places-slideshow__meta">
                  <span
                    className="places-slideshow__badge"
                    style={{ '--slide-cat-color': CATEGORY_COLORS[currentSlide.category] }}
                  >
                    {currentSlide.category}
                  </span>
                  <span className="places-slideshow__province">
                    <MapPin size={13} aria-hidden="true" /> {currentSlide.province}
                  </span>
                </div>
                <h3 className="places-slideshow__title">{currentSlide.name}</h3>
                <span className="places-slideshow__cta">Click to zoom map &amp; view details →</span>
              </div>
            )}
          </div>

          {currentSlide.credit && (
            <div className="places-slideshow__credit">
              <span>
                Photo: {currentSlide.credit.author} ({currentSlide.credit.license})
              </span>
              {currentSlide.credit.sourceUrl && /^https?:\/\//i.test(currentSlide.credit.sourceUrl) && (
                <a
                  href={currentSlide.credit.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={event => event.stopPropagation()}
                >
                  Wikimedia Commons <ExternalLink size={11} aria-hidden="true" />
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {total > 1 && (
        <div
          className="places-slideshow__progress"
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={total}
          aria-valuenow={index + 1}
          aria-label="Slideshow position"
        >
          <div
            className="places-slideshow__progress-bar"
            style={{ width: `${progressRatio}%` }}
          />
        </div>
      )}
    </section>
  )
}
