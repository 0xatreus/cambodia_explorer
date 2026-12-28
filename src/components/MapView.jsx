import { useEffect, useMemo, useRef, useState } from 'react'
import { divIcon } from 'leaflet'
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap, ZoomControl } from 'react-leaflet'
import MarkerClusterGroup from 'react-leaflet-cluster'
import { ChevronDown, ChevronUp, Plus, X } from 'lucide-react'
import 'leaflet/dist/leaflet.css'
import { CATEGORY_COLORS, CITIES, PROVINCES } from '../data/places'
import PlacesSlideshow from './PlacesSlideshow'

const CAMBODIA_BOUNDS = [[9.85, 102.25], [14.75, 107.75]]
const CAMBODIA_CENTER = [12.5657, 104.991]
const CATEGORY_GLYPHS = {
  Sights: '<path d="M4 10h16M6 10V7l6-4 6 4v3M8 10v8m8-8v8M5 18h14"/><path d="M12 3v15"/>',
  Food: '<path d="M5 3v7a3 3 0 0 0 6 0V3M8 3v15M17 3v15M14 3v6a3 3 0 0 0 3 3"/>',
  Nature: '<path d="M12 21V10M12 15c-4 0-7-2-7-7 5 0 7 2 7 7Zm0-4c0-5 3-8 8-8 0 5-3 8-8 8Z"/>',
  Activities: '<circle cx="12" cy="12" r="8"/><path d="m12 12 5-5M12 7v5h5"/>',
}

function createCategoryIcon(category, isSaved) {
  const color = CATEGORY_COLORS[category] || CATEGORY_COLORS.Sights
  const glyph = CATEGORY_GLYPHS[category] || CATEGORY_GLYPHS.Sights
  return divIcon({
    className: 'category-marker-wrap',
    html: `<span class="category-marker${isSaved ? ' is-saved' : ''}" style="--marker-color:${color}"><svg viewBox="0 0 24 24" aria-hidden="true">${glyph}</svg></span>`,
    iconSize: [38, 46],
    iconAnchor: [19, 42],
    popupAnchor: [0, -40],
  })
}

function isValidCoords(coords) {
  return Array.isArray(coords) && coords.length === 2 && Number.isFinite(coords[0]) && Number.isFinite(coords[1])
}

function safeFlyTo(map, coords, zoom) {
  if (!isValidCoords(coords)) return
  const size = map.getSize?.()
  if (!size || !size.x || !size.y) return
  try {
    map.stop()
    map.flyTo(coords, zoom, { animate: true, duration: 0.7 })
  } catch {
    map.setView(coords, zoom, { animate: false })
  }
}

function MapSizeObserver() {
  const map = useMap()
  useEffect(() => {
    const container = map.getContainer?.()
    if (!container || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => {
      const rect = container.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) map.invalidateSize({ pan: false })
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [map])
  return null
}

function MapViewport({ activeCity, scope }) {
  const map = useMap()
  const previous = useRef({ activeCity, scope })

  useEffect(() => {
    const before = previous.current
    if (before.activeCity === activeCity && before.scope === scope) {
      return
    }
    previous.current = { activeCity, scope }
    if (scope === 'country') {
      safeFlyTo(map, CAMBODIA_CENTER, 7)
      return
    }
    const city = CITIES.find(item => item.name === activeCity)
    if (city) safeFlyTo(map, city.coords, 11)
  }, [activeCity, scope, map])

  return null
}

function MapPlaceFlyTo({ focusedPlace }) {
  const map = useMap()
  const previousId = useRef(null)

  useEffect(() => {
    if (focusedPlace && focusedPlace.id !== previousId.current && isValidCoords(focusedPlace.coords)) {
      previousId.current = focusedPlace.id
      safeFlyTo(map, focusedPlace.coords, 14)
    }
  }, [focusedPlace, map])

  return null
}

export default function MapView({ activeCity, onSelectCity, filteredPlaces, itineraryIds, focusedPlace, onFocusPlace, onOpenDetails, onAddPlace, onRemovePlace, lowData, scope = 'province', onChangeScope, routeStops = [] }) {
  const [controlsCollapsed, setControlsCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= 860
  )
  const visiblePlaces = filteredPlaces
  const markerIcons = useMemo(() => new Map(visiblePlaces.map(place => [place.id, createCategoryIcon(place.category, itineraryIds.has(place.id))])), [visiblePlaces, itineraryIds])
  const isFocusedAdded = focusedPlace ? itineraryIds.has(focusedPlace.id) : false

  return <section className="map-shell" aria-label="Interactive map of Cambodia">
    <MapContainer className="leaflet-map" center={CAMBODIA_CENTER} zoom={7} minZoom={7} maxZoom={16} maxBounds={CAMBODIA_BOUNDS} maxBoundsViscosity={1} scrollWheelZoom zoomControl={false}>
      {!lowData && <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />}
      <MapSizeObserver />
      <MapViewport activeCity={activeCity} scope={scope} />
      <MapPlaceFlyTo focusedPlace={focusedPlace} />
      <ZoomControl position="bottomright" />
      {routeStops.length > 1 && <Polyline positions={routeStops.map(stop => stop.coords)} pathOptions={{ color: '#F2A33A', weight: 3, dashArray: '7 8' }} />}
      {routeStops.length > 1 && routeStops.map((stop, index) => (
        <CircleMarker key={stop.name} center={stop.coords} radius={6} pathOptions={{ color: '#F8FAF6', weight: 3, fillColor: '#1F4D3A', fillOpacity: 1 }}>
          <Tooltip direction="top" offset={[0, -8]}>{index + 1}. {stop.name}</Tooltip>
        </CircleMarker>
      ))}
      <MarkerClusterGroup chunkedLoading showCoverageOnHover={false} spiderfyOnMaxZoom maxClusterRadius={46}>
        {visiblePlaces.filter(place => isValidCoords(place.coords)).map(place => <Marker key={place.id} position={place.coords} icon={markerIcons.get(place.id)} eventHandlers={{ click: () => onFocusPlace(place) }} title={place.name} />)}
      </MarkerClusterGroup>
    </MapContainer>
    {lowData && <p className="map-data-note">Low-data mode: map tiles deferred</p>}
    <div className={`map-start-card${controlsCollapsed ? ' is-collapsed' : ''}`}>
      <button
        type="button"
        className="map-start-card__toggle"
        aria-expanded={!controlsCollapsed}
        onClick={() => setControlsCollapsed(value => !value)}
      >
        <span>{scope === 'country' ? 'All Cambodia' : activeCity}</span>
        {controlsCollapsed ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronUp size={15} aria-hidden="true" />}
      </button>
      {!controlsCollapsed && (
        <>
          <div className="map-scope" role="group" aria-label="Map scope">
            <button type="button" aria-pressed={scope === 'province'} onClick={() => onChangeScope?.('province')}>One province</button>
            <button type="button" aria-pressed={scope === 'country'} onClick={() => onChangeScope?.('country')}>All Cambodia</button>
          </div>
          <label htmlFor="map-start-city">Province shown on map</label>
          <select id="map-start-city" value={activeCity} onChange={event => onSelectCity(event.target.value)}>
            {PROVINCES.map(city => <option key={city.name} value={city.name}>{city.name}</option>)}
          </select>
        </>
      )}
    </div>
    {focusedPlace && <div className="map-focus-card">
      <button type="button" className="map-focus-card__close" onClick={() => onFocusPlace(null)} aria-label="Close place preview"><X size={18} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /></button>
      <div className="flex items-center gap-2">
        <span className="map-focus-card__category" style={{ '--category-color': CATEGORY_COLORS[focusedPlace.category] }}>{focusedPlace.category}</span>
        {focusedPlace.communityPick && <em className="community-badge">Community pick</em>}
      </div>
      <b>{focusedPlace.name}</b>
      <PlacesSlideshow
        variant="compact"
        place={focusedPlace}
        lowData={lowData}
        onSelectPlace={() => onOpenDetails(focusedPlace)}
      />
      <p>{focusedPlace.description}</p>
      <div className="map-focus-card__actions">
        <button type="button" onClick={() => isFocusedAdded ? onRemovePlace(focusedPlace.id) : onAddPlace(focusedPlace)} className={isFocusedAdded ? 'is-added' : ''}>{isFocusedAdded ? '✓ Saved' : <><Plus size={16} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /> Add</>}</button>
        <button type="button" onClick={() => onOpenDetails(focusedPlace)}>Details</button>
      </div>
    </div>}
    <div className="map-legend" aria-label="Map legend">
      <strong>Place types</strong>
      {Object.entries(CATEGORY_COLORS).map(([category, color]) => <span key={category}><i className="legend-marker" style={{ '--legend-color': color }} />{category}</span>)}
      {routeStops.length > 1 && <span><i className="legend-route" />Your route</span>}
    </div>
    {!focusedPlace && <p className="map-attribution-note">Approximate locations · tap a pin to explore</p>}
  </section>
}
