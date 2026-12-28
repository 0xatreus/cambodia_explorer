import { Check, ChevronLeft, ChevronRight, Undo2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatMoney } from '../data/money'

export default function SwipeBrowser({ places, lowData, onAdd, onOpen, currency }) {
  const [index, setIndex] = useState(0)
  const gestureRef = useRef({ startX: 0, moved: false })
  const place = places[index]

  useEffect(() => setIndex(0), [places])
  if (!place) return null

  const prev = () => setIndex(current => Math.max(0, current - 1))
  const next = () => setIndex(current => Math.min(current + 1, places.length - 1))
  const add = () => {
    onAdd(place)
    next()
  }
  const handlePointerDown = event => {
    gestureRef.current = { startX: event.clientX, moved: false }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const handlePointerUp = event => {
    const distance = event.clientX - gestureRef.current.startX
    if (Math.abs(distance) < 48) return
    gestureRef.current.moved = true
    if (distance > 0) add()
    else next()
  }
  const imgSrc = place.thumbUrl || place.image

  return (
    <section className="swipe-browser" aria-labelledby="swipe-browser-title">
      <div className="swipe-browser__heading">
        <div>
          <p className="eyebrow">Mobile browse</p>
          <h3 id="swipe-browser-title">A few places to consider</h3>
        </div>
        <span>{index + 1}/{places.length}</span>
      </div>
      <button
        type="button"
        className="swipe-card"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onClick={event => {
          if (gestureRef.current.moved) {
            event.preventDefault()
            gestureRef.current.moved = false
            return
          }
          onOpen(place)
        }}
        aria-label={`Open details for ${place.name}`}
      >
        {lowData || !imgSrc ? (
          <div className="swipe-card__image swipe-card__image--deferred">
            {lowData ? 'Photo deferred in low-data mode' : 'No verified photo yet'}
          </div>
        ) : (
          <img src={imgSrc} alt="" className="swipe-card__image" />
        )}
        <div className="swipe-card__body">
          <b>{place.name}</b>
          <span>{place.city} · {formatMoney(place.cost, currency)} est. · {place.time}h</span>
          <p>{place.tip}</p>
        </div>
      </button>
      <div className="swipe-browser__actions swipe-browser__actions--three">
        <button type="button" onClick={prev} disabled={index === 0} aria-label="Previous place">
          <Undo2 size={17} aria-hidden="true" /> Back
        </button>
        <button type="button" onClick={next} disabled={index >= places.length - 1} aria-label={`Skip ${place.name}`}>
          <X size={18} aria-hidden="true" /> Skip
        </button>
        <button type="button" onClick={add} aria-label={`Add ${place.name}`}>
          <Check size={18} aria-hidden="true" /> Add
        </button>
      </div>
      <div className="swipe-browser__hint">
        <ChevronLeft size={14} aria-hidden="true" /> Swipe or use buttons — Undo appears on toast <ChevronRight size={14} aria-hidden="true" />
      </div>
    </section>
  )
}
