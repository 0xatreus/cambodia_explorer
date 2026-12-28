import { useEffect } from 'react'
import { ExternalLink, MapPin, X } from 'lucide-react'
import { getDriverCard, googleMapsUrl } from '../data/travelInfo'

export default function DriverCardModal({ place, onClose }) {
  useEffect(() => {
    if (!place) return undefined
    const onKey = event => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [place, onClose])

  if (!place) return null
  const card = getDriverCard(place)

  return (
    <div
      className="suggest-backdrop driver-card-backdrop"
      onMouseDown={event => event.target === event.currentTarget && onClose()}
    >
      <section
        className="driver-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="driver-card-title"
      >
        <div className="driver-card__head">
          <p className="eyebrow">Show to driver</p>
          <button type="button" className="sheet-close" onClick={onClose} aria-label="Close driver card">
            <X size={20} strokeWidth={2} />
          </button>
        </div>

        <div className="driver-card__primary">
          <p className="driver-card__phrase-km" lang="km">{card.phraseKm}</p>
          <p className="driver-card__phrase-en">{card.phraseEn}</p>
          {card.titleKm && (
            <h2 id="driver-card-title" className="driver-card__dest-km" lang="km">
              {card.titleKm}
            </h2>
          )}
          <h3 id={card.titleKm ? undefined : 'driver-card-title'} className="driver-card__dest-en">
            {card.titleEn}
          </h3>
          <p className="driver-card__city">
            {card.cityKm && <span lang="km">{card.cityKm} · </span>}
            {card.cityEn}, Cambodia
          </p>
        </div>

        <div className="driver-card__helpers">
          <div>
            <span lang="km">{card.waitKm}</span>
            <small>{card.waitEn}</small>
          </div>
          <div>
            <span lang="km">{card.costKm}</span>
            <small>{card.costEn}</small>
          </div>
        </div>

        <div className="driver-card__foot">
          {card.coordsLabel && (
            <span className="driver-card__coords">
              <MapPin size={14} aria-hidden="true" /> {card.coordsLabel}
            </span>
          )}
          <a
            href={googleMapsUrl(place)}
            target="_blank"
            rel="noopener noreferrer"
            className="suggest-primary"
          >
            <ExternalLink size={15} aria-hidden="true" /> Open in Google Maps
          </a>
        </div>
      </section>
    </div>
  )
}
