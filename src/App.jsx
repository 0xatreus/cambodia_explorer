import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, ArrowRight, Bell, Compass, Landmark, List, Map as MapIcon, Menu, Plus, Search, Sparkles, ThumbsUp, Trees, User, UtensilsCrossed, WifiOff } from 'lucide-react'
import AccountPanel from './components/AccountPanel'
import MapView from './components/MapView'
import SlideOver from './components/SlideOver'
import ItineraryBar from './components/ItineraryBar'
import SwipeBrowser from './components/SwipeBrowser'
import DestinationFilters from './components/DestinationFilters'
import SuggestionsDialog from './components/SuggestionsDialog'
import FlowStepper from './components/FlowStepper'
import PlanMyTripModal from './components/PlanMyTripModal'
import Toast from './components/Toast'
import { CATEGORY_COLORS, CITIES, PLACES, PROVINCES, STARTER_ROUTES } from './data/places'
import { formatMoney, PRICE_FRESHNESS_NOTE } from './data/money'
import { api } from './lib/api'
import { trackEvent } from './lib/analytics'
import { generateTripFromPreferences } from './lib/tripGenerator'
import { parseTrip } from './lib/tripValidation'
import { suggestionToPlace } from './lib/communityPlaces'

const GeneratePlanModal = lazy(() => import('./components/GeneratePlanModal'))
const AdminDashboard = lazy(() => import('./components/AdminDashboard'))
const TripPage = lazy(() => import('./components/TripPage'))
const CATEGORY_ICONS = { Sights: Landmark, Food: UtensilsCrossed, Nature: Trees, Activities: Activity }

function PlaceCardThumb({ place, lowData }) {
  const [failed, setFailed] = useState(false)
  const CategoryIcon = CATEGORY_ICONS[place.category] || Landmark
  const src = !lowData && !failed ? (place.thumbUrl || place.image) : ''
  if (!src) {
    return (
      <span className="place-card__icon-tile" aria-hidden="true">
        <CategoryIcon size={24} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </span>
    )
  }
  return (
    <span className="place-card__thumb" aria-hidden="true">
      <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
    </span>
  )
}

// The guest trip lives in a single draft (`ce-guest-trip`). Older builds kept a second "saved" copy under
// `ce-saved-local-trip`; fold it in once so nobody loses a trip they saved before this change.
function readGuestDraft() {
  const parse = key => {
    try { return JSON.parse(window.localStorage.getItem(key) || 'null') } catch { return null }
  }
  const draft = parse('ce-guest-trip')
  const legacy = parse('ce-saved-local-trip')
  if (legacy !== null || window.localStorage.getItem('ce-saved-local-trip') !== null) window.localStorage.removeItem('ce-saved-local-trip')
  const hasStops = trip => Array.isArray(trip?.placeIds) && trip.placeIds.length > 0
  if (hasStops(legacy)) return hasStops(draft) ? { ...draft, guestSaved: true } : { ...legacy, guestSaved: true }
  return draft
}

function parsePathname(pathname) {
  if (pathname === '/admin') return { page: 'admin' }
  if (pathname === '/plan') return { page: 'plan' }
  const tripMatch = pathname.match(/^\/trip\/([^/]+)$/)
  if (tripMatch) return { page: 'trip', tripId: tripMatch[1] }
  const shareMatch = pathname.match(/^\/shared\/([^/]+)$/)
  if (shareMatch) return { page: 'shared', shareToken: shareMatch[1] }
  return { page: 'home' }
}

export default function App() {
  const [activeCity, setActiveCity] = useState('Siem Reap')
  const [activeCategory, setActiveCategory] = useState('All')
  const [activeVibes, setActiveVibes] = useState([])
  const [showEverything, setShowEverything] = useState(false)
  const [selected, setSelected] = useState(null)
  const [isDetailsOpen, setIsDetailsOpen] = useState(false)
  const [focusedPlace, setFocusedPlace] = useState(null)
  const [itinerary, setItinerary] = useState([])
  const [selectedTransport, setSelectedTransport] = useState({})
  const [checkedPrepIds, setCheckedPrepIds] = useState(new Set())
  const [checkedPlaceIds, setCheckedPlaceIds] = useState(new Set())
  const [placeReasons, setPlaceReasons] = useState({})
  const [startDate, setStartDate] = useState('')
  const [dayAssignments, setDayAssignments] = useState({})
  const [tripName, setTripName] = useState('My Cambodia trip')
  const [isSavingTrip, setIsSavingTrip] = useState(false)
  const [isPlanWizardOpen, setIsPlanWizardOpen] = useState(false)
  const [wizardPrefs, setWizardPrefs] = useState(null)
  const [days, setDays] = useState(5)
  const [tier, setTier] = useState('value')
  const [guestSaved, setGuestSaved] = useState(false)
  const [mapScope, setMapScope] = useState('province')
  const [exploreView, setExploreView] = useState('list')
  const [toast, setToast] = useState(null)
  const [isTripPanelOpen, setIsTripPanelOpen] = useState(false)
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false)
  const [isStarterRoutesVisible, setIsStarterRoutesVisible] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const [user, setUser] = useState(null)
  const [isAccountOpen, setIsAccountOpen] = useState(false)
  const [authReason, setAuthReason] = useState(null)
  const [resetToken, setResetToken] = useState('')
  const hasNavigatedRef = useRef(false)
  const mainRef = useRef(null)
  const [currency, setCurrency] = useState('USD')
  const [partySize, setPartySize] = useState(1)
  const [activeTripId, setActiveTripId] = useState(null)
  const [lowData, setLowData] = useState(() => window.sessionStorage.getItem('ce-low-data') === 'true')
  const [isOnline, setIsOnline] = useState(() => navigator.onLine)
  const [communityOnly, setCommunityOnly] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [isSuggestOpen, setIsSuggestOpen] = useState(false)
  const [suggestInitialTab, setSuggestInitialTab] = useState('new')
  const [unreadCount, setUnreadCount] = useState(0)
  const [routeState, setRouteState] = useState(() => parsePathname(window.location.pathname))
  const isAdminRoute = routeState.page === 'admin'
  const isTripRoute = routeState.page === 'trip' || routeState.page === 'shared'
  const isPlanRoute = routeState.page === 'plan'
  const pendingIntentRef = useRef(null)
  const toastIdRef = useRef(0)
  const [dbPlaces, setDbPlaces] = useState(null)
  const [communityPlaces, setCommunityPlaces] = useState([])
  const pendingCommunityIds = useRef([])
  // `announcement` feeds the sr-only live region; `toast` is the visible equivalent (with optional Undo / follow-up actions).
  const notify = useCallback((message, options = {}) => {
    setAnnouncement(message)
    toastIdRef.current += 1
    setToast({ id: toastIdRef.current, message, actions: options.actions || [], duration: options.duration })
  }, [])
  const dismissToast = useCallback(() => setToast(null), [])
  const isCountryScope = mapScope === 'country'
  const catalogPlaces = useMemo(() => {
    if (!dbPlaces || !dbPlaces.length) return PLACES
    const localById = new Map(PLACES.map(place => [place.id, place]))
    return dbPlaces.map(place => {
      if (Array.isArray(place.gallery) && place.gallery.length > 0) return place
      const local = localById.get(place.id)
      return local?.gallery?.length ? { ...place, gallery: local.gallery } : place
    })
  }, [dbPlaces])
  const allPlaces = useMemo(() => [...catalogPlaces, ...communityPlaces], [catalogPlaces, communityPlaces])
  const itineraryIds = useMemo(() => new Set(itinerary.map(place => place.id)), [itinerary])
  const categories = useMemo(() => ['All', ...new Set(allPlaces.filter(place => isCountryScope || place.province === activeCity).map(place => place.category))], [activeCity, allPlaces, isCountryScope])
  const allPlacesRef = useRef(allPlaces)
  allPlacesRef.current = allPlaces
  const tripCounts = useMemo(() => itinerary.reduce((counts, place) => ({ ...counts, [place.province]: (counts[place.province] || 0) + 1 }), {}), [itinerary])
  const routeStops = useMemo(() => {
    const names = [...new Set(itinerary.map(place => place.city))]
    return names
      .map(name => ({ name, coords: CITIES.find(city => city.name === name)?.coords || itinerary.find(place => place.city === name)?.coords }))
      .filter(stop => Array.isArray(stop.coords))
  }, [itinerary])
  const filteredPlaces = useMemo(() => {
    const cityPlaces = isCountryScope ? allPlaces : allPlaces.filter(place => place.province === activeCity)
    const highlights = cityPlaces.filter(place => place.vibeTags.includes('must-see') || place.tags?.includes('must-see') || place.suggestionId)
    const query = searchTerm.trim().toLowerCase()
    const hasSearch = query.length > 0
    const source = showEverything || communityOnly || hasSearch || !highlights.length ? cityPlaces : highlights
    return source.filter(place => (activeCategory === 'All' || place.category === activeCategory) && (!activeVibes.length || activeVibes.every(vibe => place.vibeTags.includes(vibe) || place.dietaryTags.includes(vibe))) && (!communityOnly || place.communityPick) && (!hasSearch || place.name.toLowerCase().includes(query) || place.description.toLowerCase().includes(query)))
  }, [allPlaces, activeCity, activeCategory, activeVibes, showEverything, communityOnly, searchTerm, isCountryScope])

  // Community picks are fetched after first paint; ids that can't be resolved yet are kept and re-added once they arrive.
  const restorePlaces = useCallback(ids => {
    const known = new Map(allPlacesRef.current.map(place => [place.id, place]))
    pendingCommunityIds.current = ids.filter(id => id.startsWith('community-') && !known.has(id))
    return ids.map(id => known.get(id)).filter(Boolean)
  }, [])
  const refreshPlaces = useCallback(() => api.places().then(result => {
    if (Array.isArray(result?.places) && result.places.length) setDbPlaces(result.places)
  }).catch(() => {}), [])
  useEffect(() => { refreshPlaces() }, [refreshPlaces])
  const refreshCommunity = useCallback(() => api.communityPlaces().then(result => setCommunityPlaces(result.places.map(suggestionToPlace))).catch(() => {}), [])
  useEffect(() => { refreshCommunity() }, [refreshCommunity, user])
  const refreshNotifications = useCallback(() => {
    if (!user) { setUnreadCount(0); return }
    api.notifications().then(result => setUnreadCount(result.unreadCount || 0)).catch(() => {})
  }, [user])
  useEffect(() => { refreshNotifications() }, [refreshNotifications])
  useEffect(() => {
    if (!pendingCommunityIds.current.length) return
    const known = new Map(communityPlaces.map(place => [place.id, place]))
    const found = pendingCommunityIds.current.map(id => known.get(id)).filter(Boolean)
    pendingCommunityIds.current = []
    if (found.length) setItinerary(items => [...items, ...found.filter(place => !items.some(item => item.id === place.id))])
  }, [communityPlaces])
  const toggleLike = useCallback(async place => {
    if (!user) {
      setAuthReason('like')
      notify('Sign in to like community picks.')
      setIsAccountOpen(true)
      return
    }
    try {
      const result = await api.likeSuggestion(place.suggestionId, !place.liked)
      setCommunityPlaces(items => items.map(item => (item.id === place.id ? { ...item, likes: result.likes, liked: result.liked } : item)))
    } catch (error) { notify(error.message) }
  }, [user, notify])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const verifyTok = params.get('verify_token')
    const resetTok = params.get('reset_token')
    if (verifyTok) {
      api.verifyEmail(verifyTok)
        .then(result => {
          if (result.user) setUser(result.user)
          notify('Email verified. Thank you!')
        })
        .catch(error => notify(error.message))
        .finally(() => window.history.replaceState({}, '', window.location.pathname))
    } else if (resetTok) {
      setResetToken(resetTok)
      setIsAccountOpen(true)
      window.history.replaceState({}, '', window.location.pathname)
    }
    api.me().then(result => setUser(result.user)).catch(() => setUser(null))
    const draft = readGuestDraft()
    const saved = Boolean(draft?.placeIds?.length)
    const shared = new URLSearchParams(window.location.hash.slice(1)).get('trip')
    if (shared) {
      try {
        const trip = parseTrip(JSON.parse(decodeURIComponent(shared)))
        if (!saved || window.confirm('Load shared trip and replace your current one?')) {
          setItinerary(restorePlaces(trip.placeIds))
          setDays(trip.days)
          setTier(trip.tier)
          setCurrency(trip.currency)
          setPartySize(trip.partySize)
          notify('Shared trip loaded.')
        }
        window.history.replaceState({}, '', window.location.pathname)
      } catch { window.history.replaceState({}, '', window.location.pathname) }
    } else if (saved) {
      try {
        const raw = draft
        const trip = parseTrip(raw)
        setItinerary(restorePlaces(trip.placeIds))
        setDays(trip.days)
        setTier(trip.tier)
        setCurrency(trip.currency)
        setPartySize(trip.partySize)
        if (raw.selectedTransport && typeof raw.selectedTransport === 'object') setSelectedTransport(raw.selectedTransport)
        if (Array.isArray(raw.checkedPrepIds)) setCheckedPrepIds(new Set(raw.checkedPrepIds))
        if (Array.isArray(raw.checkedPlaceIds)) setCheckedPlaceIds(new Set(raw.checkedPlaceIds))
        if (raw.placeReasons && typeof raw.placeReasons === 'object') setPlaceReasons(raw.placeReasons)
        if (typeof raw.startDate === 'string') setStartDate(raw.startDate)
        if (raw.dayAssignments && typeof raw.dayAssignments === 'object') setDayAssignments(raw.dayAssignments)
        if (typeof raw.name === 'string' && raw.name.trim()) setTripName(raw.name.trim())
        if (raw.guestSaved) setGuestSaved(true)
        if (raw.wizardPrefs && typeof raw.wizardPrefs === 'object') setWizardPrefs(raw.wizardPrefs)
      } catch { window.localStorage.removeItem('ce-guest-trip') }
    }
    const updateOnline = () => setIsOnline(navigator.onLine)
    const updateRoute = () => setRouteState(parsePathname(window.location.pathname))
    window.addEventListener('online', updateOnline)
    window.addEventListener('offline', updateOnline)
    window.addEventListener('popstate', updateRoute)
    return () => {
      window.removeEventListener('online', updateOnline)
      window.removeEventListener('offline', updateOnline)
      window.removeEventListener('popstate', updateRoute)
    }
  }, [restorePlaces])

  const navigateTo = useCallback(pathname => {
    hasNavigatedRef.current = true
    if (window.location.pathname !== pathname) window.history.pushState({}, '', pathname)
    setRouteState(parsePathname(pathname))
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [])

  // Dynamic document titles & accessible focus shift on route transitions.
  useEffect(() => {
    const title = routeState.page === 'admin'
      ? 'Admin Dashboard · Cambodia Explorer'
      : routeState.page === 'plan'
        ? `Review Plan (${tripName}) · Cambodia Explorer`
        : routeState.page === 'trip'
          ? `${tripName} · Cambodia Explorer`
          : routeState.page === 'shared'
            ? 'Shared Cambodia Itinerary · Cambodia Explorer'
            : 'Cambodia Explorer | Plan a trip that feels like yours'
    document.title = title
    if (routeState.page === 'plan') trackEvent('plan_reviewed', { onceKey: `${itinerary.length}` })
    if (!hasNavigatedRef.current) return undefined
    const timer = window.setTimeout(() => {
      const target = mainRef.current?.querySelector('h1, h2') || mainRef.current
      if (target) {
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
        target.focus({ preventScroll: true })
      }
    }, 60)
    return () => window.clearTimeout(timer)
  }, [routeState.page, tripName, itinerary.length])

  useEffect(() => {
    if (activeCategory !== 'All' || activeVibes.length > 0 || searchTerm.trim().length > 0 || communityOnly) {
      trackEvent('explore_filter', { onceKey: 'session' })
    }
  }, [activeCategory, activeVibes, searchTerm, communityOnly])

  useEffect(() => {
    window.localStorage.setItem(
      'ce-guest-trip',
      JSON.stringify({
        name: tripName,
        placeIds: itinerary.map(place => place.id),
        days,
        tier,
        currency,
        partySize,
        startDate,
        dayAssignments,
        selectedTransport,
        checkedPrepIds: [...checkedPrepIds],
        checkedPlaceIds: [...checkedPlaceIds],
        placeReasons,
        guestSaved,
        wizardPrefs,
      })
    )
  }, [tripName, itinerary, days, tier, currency, partySize, startDate, dayAssignments, selectedTransport, checkedPrepIds, checkedPlaceIds, placeReasons, guestSaved, wizardPrefs])

  useEffect(() => {
    if (itinerary.length) setAnnouncement(`Budget updated for ${partySize} ${partySize === 1 ? 'traveller' : 'travellers'}, ${days} days, in ${currency}.`)
  }, [days, tier, currency, partySize, itinerary.length])

  useEffect(() => { window.sessionStorage.setItem('ce-low-data', String(lowData)) }, [lowData])

  useEffect(() => {
    const routesSection = document.getElementById('routes')
    if (!routesSection) return undefined
    const observer = new IntersectionObserver(([entry]) => setIsStarterRoutesVisible(entry.isIntersecting), { threshold: 0.01 })
    observer.observe(routesSection)
    return () => observer.disconnect()
  }, [isAdminRoute])

  const openPlace = useCallback(place => { setSelected(place); setIsDetailsOpen(true) }, [])
  const selectCity = useCallback(city => { setActiveCity(city); setActiveCategory('All'); setActiveVibes([]); setFocusedPlace(null); setMapScope('province') }, [])

  // Snapshots power the "Undo" actions on toasts, so replacing or clearing a trip is never a one-way door.
  const takeSnapshot = () => ({ itinerary, selectedTransport, checkedPrepIds, checkedPlaceIds, placeReasons, days, tier, tripName, activeTripId, wizardPrefs, guestSaved, startDate, dayAssignments })
  const restoreSnapshot = snapshot => {
    setItinerary(snapshot.itinerary)
    setSelectedTransport(snapshot.selectedTransport)
    setCheckedPrepIds(snapshot.checkedPrepIds)
    setCheckedPlaceIds(snapshot.checkedPlaceIds)
    setPlaceReasons(snapshot.placeReasons)
    setDays(snapshot.days)
    setTier(snapshot.tier)
    setTripName(snapshot.tripName)
    setActiveTripId(snapshot.activeTripId)
    setWizardPrefs(snapshot.wizardPrefs)
    setGuestSaved(snapshot.guestSaved)
    setStartDate(snapshot.startDate || '')
    setDayAssignments(snapshot.dayAssignments || {})
    notify('Restored your previous trip.')
  }
  const resetTripState = () => {
    setItinerary([])
    setSelectedTransport({})
    setCheckedPrepIds(new Set())
    setCheckedPlaceIds(new Set())
    setPlaceReasons({})
    setDayAssignments({})
    setStartDate('')
    setActiveTripId(null)
    setGuestSaved(false)
    setWizardPrefs(null)
  }
  const undoAction = snapshot => (snapshot.itinerary.length ? [{ label: 'Undo', onClick: () => restoreSnapshot(snapshot) }] : [])

  const addToItinerary = useCallback((place, { keepOpen = false } = {}) => {
    if (itineraryIds.has(place.id)) { notify(`${place.name} is already in your trip.`); return }
    const count = itinerary.length + 1
    setItinerary(items => [...items, place])
    trackEvent('place_added')
    if (!keepOpen) setIsDetailsOpen(false)
    notify(`${place.name} added · ${count} ${count === 1 ? 'stop' : 'stops'} in your trip`, {
      actions: [
        { label: 'Undo', onClick: () => setItinerary(items => items.filter(item => item.id !== place.id)) },
        { label: 'View trip', onClick: () => setIsTripPanelOpen(true) },
      ],
    })
  }, [itineraryIds, itinerary.length, notify])
  const selectedFilteredIndex = useMemo(
    () => (selected ? filteredPlaces.findIndex(item => item.id === selected.id) : -1),
    [selected, filteredPlaces]
  )
  const addAndSeeNext = useCallback(place => {
    if (!itineraryIds.has(place.id)) addToItinerary(place, { keepOpen: true })
    if (selectedFilteredIndex >= 0 && selectedFilteredIndex < filteredPlaces.length - 1) {
      const next = filteredPlaces[selectedFilteredIndex + 1]
      setSelected(next)
      setFocusedPlace(next)
    } else {
      setIsDetailsOpen(false)
    }
  }, [itineraryIds, addToItinerary, selectedFilteredIndex, filteredPlaces])
  const removePlace = useCallback(id => {
    const index = itinerary.findIndex(place => place.id === id)
    if (index < 0) return
    const removed = itinerary[index]
    setItinerary(items => items.filter(place => place.id !== id))
    notify(`${removed.name} removed from your trip.`, {
      actions: [{ label: 'Undo', onClick: () => setItinerary(items => (items.some(place => place.id === removed.id) ? items : [...items.slice(0, index), removed, ...items.slice(index)])) }],
    })
  }, [itinerary, notify])
  const clearItinerary = () => {
    const snapshot = takeSnapshot()
    resetTripState()
    notify('Your trip was cleared.', { actions: undoAction(snapshot) })
  }
  const openPlan = useCallback(() => {
    setIsTripPanelOpen(false)
    navigateTo('/plan')
  }, [navigateTo])
  const closePlan = useCallback(() => {
    navigateTo('/')
    setTimeout(() => document.querySelector('#explore')?.scrollIntoView({ behavior: 'smooth' }), 50)
  }, [navigateTo])
  const loadTrip = useCallback((trip, { navigate = true } = {}) => {
    setItinerary(restorePlaces(trip.placeIds || []))
    setDays(trip.days || 5)
    setTier(trip.tier || 'value')
    setCurrency(trip.currency || 'USD')
    setPartySize(trip.partySize || 1)
    setSelectedTransport(trip.selectedTransport || {})
    setCheckedPrepIds(new Set(trip.checkedPrepIds || []))
    setCheckedPlaceIds(new Set(trip.checkedPlaceIds || []))
    setPlaceReasons(trip.placeReasons || {})
    setStartDate(trip.startDate || '')
    setDayAssignments(trip.dayAssignments || {})
    setTripName(trip.name || 'My Cambodia trip')
    setActiveTripId(trip.id && trip.id !== 'local' ? trip.id : null)
    notify(`${trip.name} loaded.`)
    if (navigate) {
      navigateTo('/')
      setTimeout(() => document.querySelector('#explore')?.scrollIntoView({ behavior: 'smooth' }), 50)
    }
  }, [restorePlaces, navigateTo, notify])

  const editTripInPlanner = useCallback(trip => {
    // The guest trip already is the live draft, so there is nothing to load.
    if (trip.id !== 'local') loadTrip(trip, { navigate: false })
    navigateTo('/plan')
  }, [loadTrip, navigateTo])

  const openTripPage = useCallback(id => {
    setIsTripPanelOpen(false)
    navigateTo(`/trip/${id}`)
  }, [navigateTo])

  const buildTripBody = payload => ({
    name: (payload?.name || tripName || 'My Cambodia trip').trim(),
    days,
    tier,
    currency,
    partySize,
    startDate: (payload?.startDate !== undefined ? payload.startDate : startDate) || null,
    dayAssignments: payload?.dayAssignments || dayAssignments,
    placeIds: (payload?.items || itinerary).map(place => place.id),
    selectedTransport: payload?.selectedTransport || selectedTransport,
    checkedPrepIds: payload?.checkedPrepIds || [...checkedPrepIds],
    checkedPlaceIds: payload?.checkedPlaceIds || [...checkedPlaceIds],
    placeReasons,
  })
  const saveToAccount = async (body, { forceCreate = false } = {}) => {
    const result = activeTripId && !forceCreate ? await api.updateTrip(activeTripId, body) : await api.createTrip(body)
    setActiveTripId(result.trip.id)
    setTripName(result.trip.name)
    setGuestSaved(false)
    return result.trip
  }
  // Signing in from a guest trip should carry that trip into the account, so remember why the panel was opened.
  const openAccountToSync = () => {
    pendingIntentRef.current = 'sync'
    setAuthReason('sync')
    setIsAccountOpen(true)
  }
  const closeAccount = () => {
    pendingIntentRef.current = null
    setAuthReason(null)
    setIsAccountOpen(false)
  }

  const performSaveAndView = async payload => {
    const body = buildTripBody(payload)
    if (!body.placeIds.length) return
    if (!user) {
      setGuestSaved(true)
      notify('Trip saved on this device.', { actions: [{ label: 'Sign in to keep it', onClick: openAccountToSync }], duration: 10000 })
      navigateTo('/trip/local')
      return
    }
    setIsSavingTrip(true)
    try {
      const trip = await saveToAccount(body)
      trackEvent('trip_saved')
      notify(`${trip.name} saved.`)
      navigateTo(`/trip/${trip.id}`)
    } catch (error) {
      notify(error.message)
    } finally {
      setIsSavingTrip(false)
    }
  }

  const shareSavedTrip = async trip => {
    const shared = trip.shareEnabled && trip.shareToken ? trip : (await api.setTripShare(trip.id, true)).trip
    const url = `${window.location.origin}/shared/${shared.shareToken}`
    const viewTrip = { label: 'View trip', onClick: () => navigateTo(`/trip/${shared.id}`) }
    try {
      await navigator.clipboard.writeText(url)
      trackEvent('trip_shared')
      notify('Share link copied. Anyone with it can view a read-only copy.', { actions: [viewTrip] })
    } catch {
      trackEvent('trip_shared')
      notify(`Share link: ${url}`, { actions: [viewTrip], duration: 15000 })
    }
  }
  const shareTrip = async () => {
    if (!itinerary.length) { notify('Add a few places before sharing your trip.'); return }
    if (!user) {
      pendingIntentRef.current = 'share'
      setAuthReason('share')
      setIsAccountOpen(true)
      notify('Sign in to get a share link. We will save this trip to your account first.')
      return
    }
    setIsSavingTrip(true)
    try {
      await shareSavedTrip(await saveToAccount(buildTripBody()))
    } catch (error) {
      notify(error.message)
    } finally {
      setIsSavingTrip(false)
    }
  }

  const handlePendingAuthSuccess = async () => {
    const intent = pendingIntentRef.current
    if (!itinerary.length || !(intent || guestSaved)) return
    pendingIntentRef.current = null
    setIsAccountOpen(false)
    try {
      const trip = await saveToAccount(buildTripBody(), { forceCreate: true })
      if (intent === 'share') {
        await shareSavedTrip(trip)
        if (routeState.page === 'trip' && routeState.tripId === 'local') navigateTo(`/trip/${trip.id}`)
        return
      }
      notify(`${trip.name} saved to your account.`)
      navigateTo(`/trip/${trip.id}`)
    } catch (error) {
      notify(error.message)
    }
  }
  const handleAuthChange = nextUser => {
    // A different account must never inherit the previous account's trip id.
    if (!nextUser) setActiveTripId(null)
    setUser(nextUser)
  }
  const updateLocalTrip = patch => {
    if (typeof patch.name === 'string') setTripName(patch.name)
    if (patch.startDate !== undefined) setStartDate(patch.startDate || '')
    if (patch.dayAssignments) setDayAssignments(patch.dayAssignments)
    if (patch.selectedTransport) setSelectedTransport(patch.selectedTransport)
    if (patch.checkedPrepIds) setCheckedPrepIds(new Set(patch.checkedPrepIds))
    if (patch.checkedPlaceIds) setCheckedPlaceIds(new Set(patch.checkedPlaceIds))
  }

  const reorderItinerary = useCallback(items => setItinerary(items), [])
  const applyRoute = route => {
    const snapshot = takeSnapshot()
    setItinerary(route.ids.map(id => catalogPlaces.find(place => place.id === id)).filter(Boolean))
    setDays(route.days)
    setTripName(route.title)
    setSelectedTransport({})
    setCheckedPrepIds(new Set())
    setCheckedPlaceIds(new Set())
    setPlaceReasons({})
    setDayAssignments({})
    setActiveTripId(null)
    setGuestSaved(false)
    setWizardPrefs(null)
    document.querySelector('#explore')?.scrollIntoView({ behavior: 'smooth' })
    notify(snapshot.itinerary.length ? `${route.title} replaced your trip.` : `${route.title} is ready to make your own.`, {
      actions: [...undoAction(snapshot), { label: 'Review plan', onClick: openPlan }],
    })
  }
  const applyGeneratedTrip = (result, { keepProgress = false, message }) => {
    const snapshot = takeSnapshot()
    setItinerary(result.items)
    setDays(result.preferences.days)
    setTier(result.preferences.tier)
    setPlaceReasons(result.placeReasons || {})
    setWizardPrefs(result.preferences)
    setDayAssignments({})
    if (result.startDate !== undefined) setStartDate(result.startDate || '')
    setCheckedPlaceIds(new Set())
    if (!keepProgress) {
      // A brand-new trip must not inherit transport picks or checklist progress from the previous one.
      setTripName(`${result.preferences.startCity} & beyond (${result.preferences.days}d)`)
      setSelectedTransport({})
      setCheckedPrepIds(new Set())
      setActiveTripId(null)
      setGuestSaved(false)
    }
    setIsPlanWizardOpen(false)
    navigateTo('/plan')
    notify(message, { actions: undoAction(snapshot) })
  }
  const handleApplyGeneratedTrip = result => applyGeneratedTrip(result, { message: 'Your custom itinerary is ready to review.' })
  const regenerateTrip = () => {
    if (!wizardPrefs) return
    const result = generateTripFromPreferences({ ...wizardPrefs, excludeIds: itinerary.map(place => place.id) }, allPlaces)
    if (!result.ok) { notify(result.message); return }
    if (result.items.length === itinerary.length && result.items.every(place => itineraryIds.has(place.id))) {
      notify('No other places match your answers. Try Adjust preferences for more variety.')
      return
    }
    applyGeneratedTrip(result, { keepProgress: true, message: 'Shuffled your stops: same cities and pace, fresh picks.' })
  }
  const toggleVibe = vibe => setActiveVibes(current => current.includes(vibe) ? current.filter(item => item !== vibe) : [...current, vibe])
  const exportTrip = () => {
    const headerHeight = 365
    const rowHeight = 96
    const footerHeight = 140
    const canvas = document.createElement('canvas')
    canvas.width = 1080
    canvas.height = Math.max(1200, headerHeight + itinerary.length * rowHeight + footerHeight)
    const context = canvas.getContext('2d')
    context.fillStyle = '#F2F5EF'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#1F4D3A'
    context.font = '700 64px "Bricolage Grotesque", sans-serif'
    context.fillText('CAMBODIA', 76, 130)
    context.fillStyle = '#F2A33A'
    context.font = '700 28px "Bricolage Grotesque", sans-serif'
    context.fillText(tripName.slice(0, 42).toUpperCase(), 80, 182)
    context.fillStyle = '#1F4D3A'
    context.font = '600 34px "Bricolage Grotesque", sans-serif'
    context.fillText(`${days} days · ${itinerary.length} stops`, 80, 265)
    context.fillStyle = '#4F6358'
    context.font = '24px "Figtree", sans-serif'
    context.fillText(`${PRICE_FRESHNESS_NOTE} · A plan made to be used.`, 80, 310)
    itinerary.forEach((place, index) => {
      const y = headerHeight + index * rowHeight + 36
      context.fillStyle = '#FFF3DC'
      context.beginPath()
      context.arc(100, y - 8, 22, 0, Math.PI * 2)
      context.fill()
      context.fillStyle = '#1F4D3A'
      context.font = '700 20px "Bricolage Grotesque", sans-serif'
      context.textAlign = 'center'
      context.fillText(String(index + 1), 100, y - 1)
      context.textAlign = 'left'
      context.font = '700 28px "Bricolage Grotesque", sans-serif'
      context.fillText(place.name.slice(0, 42), 148, y - 5)
      context.fillStyle = '#4F6358'
      context.font = '22px "Figtree", sans-serif'
      context.fillText(`${place.city} · ${formatMoney(place.cost, currency)} est. · ${place.time}h`, 148, y + 28)
    })
    context.fillStyle = '#1F4D3A'
    context.font = '600 32px "Bricolage Grotesque", sans-serif'
    context.fillText('Pack lightly. Leave room for the unexpected.', 80, canvas.height - 64)
    canvas.toBlob(blob => {
      if (!blob) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `${(tripName || 'cambodia-explorer-trip').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`
      link.click()
      URL.revokeObjectURL(link.href)
      notify(`Trip image downloaded (${itinerary.length} stops).`)
    }, 'image/png')
  }

  const isAdmin = user?.role === 'admin' || Boolean(user?.isAdmin)
  // The stepper reflects the trip's state (not which panel happens to be open), and unlocks every step that is reachable.
  const currentStep = isTripRoute
    ? 'saved'
    : isPlanRoute
      ? 'review'
      : itinerary.length > 0
        ? 'build'
        : 'explore'
  const hasSavedTrip = Boolean(activeTripId || guestSaved)
  const enabledSteps = ['explore', 'build', ...(itinerary.length > 0 ? ['review'] : []), ...(hasSavedTrip || user ? ['saved'] : [])]
  const localTrip = useMemo(() => ({
    id: 'local',
    name: tripName,
    placeIds: itinerary.map(place => place.id),
    days,
    tier,
    currency,
    partySize,
    startDate: startDate || null,
    dayAssignments,
    selectedTransport,
    checkedPrepIds: [...checkedPrepIds],
    checkedPlaceIds: [...checkedPlaceIds],
    placeReasons,
  }), [tripName, itinerary, days, tier, currency, partySize, startDate, dayAssignments, selectedTransport, checkedPrepIds, checkedPlaceIds, placeReasons])
  const guestDraft = itinerary.length ? { name: tripName, days, tier, count: itinerary.length } : null

  const handleStepNavigation = useCallback(stepId => {
    if (stepId === 'explore') {
      setIsTripPanelOpen(false)
      setIsPlanWizardOpen(false)
      if (routeState.page !== 'home') navigateTo('/')
      setTimeout(() => document.querySelector('#explore')?.scrollIntoView({ behavior: 'smooth' }), 30)
      return
    }
    if (stepId === 'build') {
      if (routeState.page !== 'home') navigateTo('/')
      if (itinerary.length > 0) setIsTripPanelOpen(true)
      else setIsPlanWizardOpen(true)
      return
    }
    if (stepId === 'review') {
      if (itinerary.length > 0) openPlan()
      else setIsPlanWizardOpen(true)
      return
    }
    if (stepId === 'saved') {
      if (activeTripId) openTripPage(activeTripId)
      else if (guestSaved) openTripPage('local')
      else setIsAccountOpen(true)
    }
  }, [routeState.page, navigateTo, itinerary.length, activeTripId, guestSaved, openTripPage, openPlan])

  return <div className="app-shell">
    <a className="skip-link" href="#explore">Skip to explore</a>
    <header className="site-header">
      <a className="brand" href="#top" aria-label="Cambodia Explorer home" onClick={e => { if (routeState.page !== 'home') { e.preventDefault(); navigateTo('/') } }}>
        <span className="brand-mark" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 21c-4-2-7-5.5-7-10a7 7 0 0 1 14 0c0 4.5-3 8-7 10Z" />
            <path d="M12 21V9" />
            <path d="M7 11c1.5 2 3 2.6 5 2.6" />
            <path d="M17 11c-1.5 2-3 2.6-5 2.6" />
          </svg>
        </span>
        <span>CAMBODIA<br /><b>EXPLORER</b></span>
      </a>
      <nav className={isMobileNavOpen ? 'is-open' : ''}>
        <a href="#explore" onClick={e => { setIsMobileNavOpen(false); if (routeState.page !== 'home') { e.preventDefault(); navigateTo('/') } }}>Explore</a>
        <button type="button" onClick={() => { setIsMobileNavOpen(false); setIsPlanWizardOpen(true) }}>Plan for me</button>
        <button type="button" onClick={() => { setIsMobileNavOpen(false); setIsAccountOpen(true) }}>My trips</button>
        <button type="button" aria-pressed={communityOnly} onClick={() => { setIsMobileNavOpen(false); if (routeState.page !== 'home') navigateTo('/'); setCommunityOnly(value => !value); document.querySelector('#explore')?.scrollIntoView({ behavior: 'smooth' }) }}>{communityOnly ? 'All places' : 'Community picks'}</button>
        {isAdmin && (
          <button type="button" onClick={() => { setIsMobileNavOpen(false); navigateTo('/admin') }}>Admin</button>
        )}
      </nav>
      <button className="header-menu" aria-label="Open navigation" aria-expanded={isMobileNavOpen} onClick={() => setIsMobileNavOpen(open => !open)}><Menu size={22} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /></button>
      <div className="header-actions">
        {user && (
          <button
            type="button"
            className="header-account"
            aria-label={unreadCount > 0 ? `Inbox (${unreadCount} unread)` : 'Inbox'}
            onClick={() => { setSuggestInitialTab('inbox'); setIsSuggestOpen(true) }}
          >
            <Bell size={16} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            <span>Inbox</span>
            {unreadCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#F2A33A] text-[#1F4D3A] text-xs font-bold">
                {unreadCount}
              </span>
            )}
          </button>
        )}
        <button type="button" className="header-account" onClick={() => setIsAccountOpen(true)}>
          <User size={16} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          <span>{user ? user.username : 'Sign in'}</span>
        </button>
      </div>
    </header>
    {!isAdminRoute && (
      <FlowStepper currentStep={currentStep} onNavigateStep={handleStepNavigation} enabledSteps={enabledSteps} />
    )}
    {!isOnline && <div className="offline-banner" role="status"><WifiOff size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /> Offline mode: your trip is still available on this device.</div>}
    <main id="top" ref={mainRef}>
      {isAdminRoute ? (
        <Suspense fallback={<p className="plan-loading" role="status">Loading admin dashboard…</p>}>
          <AdminDashboard
            user={user}
            onBack={() => navigateTo('/')}
            onOpenSignIn={() => setIsAccountOpen(true)}
            onPlacesChanged={refreshCommunity}
          />
        </Suspense>
      ) : isPlanRoute ? (
        <Suspense fallback={<p className="plan-loading" role="status">Preparing your plan…</p>}>
          <GeneratePlanModal
            asPage
            open
            items={itinerary}
            tripDays={days}
            currency={currency}
            selectedTransport={selectedTransport}
            onSelectTransport={setSelectedTransport}
            checkedPrepIds={checkedPrepIds}
            onChangeCheckedPrepIds={setCheckedPrepIds}
            checkedPlaceIds={checkedPlaceIds}
            onChangeCheckedPlaceIds={setCheckedPlaceIds}
            placeReasons={placeReasons}
            onReopenWizard={() => setIsPlanWizardOpen(true)}
            onRegenerate={wizardPrefs ? regenerateTrip : undefined}
            onSaveAndView={performSaveAndView}
            isSaving={isSavingTrip}
            tripName={tripName}
            onChangeTripName={setTripName}
            startDate={startDate}
            onChangeStartDate={setStartDate}
            dayAssignments={dayAssignments}
            onChangeDayAssignments={setDayAssignments}
            onNotify={notify}
            allPlaces={allPlaces}
            onClose={closePlan}
            onReorder={reorderItinerary}
          />
        </Suspense>
      ) : isTripRoute ? (
        <Suspense fallback={<p className="plan-loading" role="status">Loading your saved trip…</p>}>
          <TripPage
            tripId={routeState.tripId}
            sharedToken={routeState.shareToken}
            resolvePlaces={restorePlaces}
            onEditTrip={editTripInPlanner}
            onDeletedTrip={() => {
              resetTripState()
              notify('Trip deleted.')
              navigateTo('/')
            }}
            onBackToExplore={() => navigateTo('/')}
            onOpenAccount={openAccountToSync}
            onNotify={notify}
            localTrip={localTrip}
            localItems={itinerary}
            onUpdateLocalTrip={updateLocalTrip}
          />
        </Suspense>
      ) : (
        <>
          <section className="hero">
            <div className="hero-copy">
              <p className="eyebrow"><Compass size={14} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /> Cambodia, made easy</p>
              <h1>Make your <em>Cambodia</em> trip feel like yours.</h1>
              <p className="hero-text">Pick the moments that call to you. We’ll turn them into a simple, doable trip — with a budget you can trust.</p>
              <div className="hero-actions">
                <button type="button" onClick={() => setIsPlanWizardOpen(true)}>
                  <Sparkles size={17} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /> Plan my trip for me
                </button>
                <a href="#routes" onClick={event => { event.preventDefault(); document.querySelector('#routes')?.scrollIntoView({ behavior: 'smooth' }) }}>Or start with a route</a>
                <a href="#explore">Explore the map</a>
              </div>
              <div className="hero-proof">
                <span><b>1 min</b> to a first draft</span>
                <span><b>{catalogPlaces.length}</b> handpicked places</span>
                <span><b>{PROVINCES.length}</b> provinces</span>
              </div>
            </div>
            <div className="hero-art" aria-label="An illustrated view of Cambodia’s temple landscape">
              <div className="sun" />
              <div className="temple temple--back" />
              <div className="temple temple--front"><i /><i /><i /></div>
              <div className="palm palm--one" />
              <div className="palm palm--two" />
              <p>SIEM REAP · 13.36° N</p>
            </div>
          </section>
          <section id="routes" className="routes-section">
            <div className="section-intro">
              <h2>Pick a starting point.</h2>
              <div className="section-intro__aside">
                <p>Steal one of these, then swap anything out.</p>
                {isStarterRoutesVisible && (
                  <button type="button" className="routes-trip-trigger" onClick={() => setIsTripPanelOpen(true)} aria-expanded={isTripPanelOpen}>
                    <span>{itinerary.length}</span>Your trip
                  </button>
                )}
              </div>
            </div>
            <div className="route-grid">
              {STARTER_ROUTES.map((route, index) => (
                <article className={`route-card route-card--${index + 1}`} key={route.id}>
                  <p>{route.meta}</p>
                  <h3>{route.title}</h3>
                  <span>{route.description}</span>
                  <button type="button" onClick={() => applyRoute(route)}>
                    Use this route <ArrowRight size={16} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  </button>
                </article>
              ))}
            </div>
          </section>
          <section id="explore" className="explorer">
            <div className="explorer-heading">
              <div>
                <p className="eyebrow">The map, without the chaos</p>
                <h2>What feels good today?</h2>
              </div>
            </div>
            <DestinationFilters
              activeProvince={activeCity}
              onSelectProvince={selectCity}
              tripCounts={tripCounts}
              categories={categories}
              activeCategory={activeCategory}
              onSelectCategory={setActiveCategory}
              activeVibes={activeVibes}
              onToggleVibe={toggleVibe}
            />
            <SwipeBrowser places={filteredPlaces} lowData={lowData} onAdd={addToItinerary} onOpen={openPlace} currency={currency} />
            <div className="mobile-view-tabs" role="tablist" aria-label="Explore view">
              <button type="button" role="tab" aria-selected={exploreView === 'list'} onClick={() => setExploreView('list')}>
                <List size={15} aria-hidden="true" /> List ({filteredPlaces.length})
              </button>
              <button type="button" role="tab" aria-selected={exploreView === 'map'} onClick={() => setExploreView('map')}>
                <MapIcon size={15} aria-hidden="true" /> Map
              </button>
            </div>
            <div className={`explore-layout explore-layout--mobile-${exploreView}`}>
              <MapView
                activeCity={activeCity}
                onSelectCity={selectCity}
                filteredPlaces={filteredPlaces}
                itineraryIds={itineraryIds}
                focusedPlace={focusedPlace}
                onFocusPlace={setFocusedPlace}
                onOpenDetails={openPlace}
                onAddPlace={addToItinerary}
                onRemovePlace={removePlace}
                lowData={lowData}
                scope={mapScope}
                onChangeScope={setMapScope}
                routeStops={routeStops}
              />
              <div className="place-panel">
                <div className="place-panel__top">
                  <div>
                    <p>{isCountryScope ? 'All Cambodia' : activeCity}</p>
                    <h3>{showEverything ? 'Every place' : 'Local highlights'}</h3>
                  </div>
                  <div className="place-panel__controls">
                    <span>{filteredPlaces.length} places</span>
                    <button type="button" onClick={() => setShowEverything(value => !value)} aria-pressed={showEverything}>
                      {showEverything ? 'Highlights only' : 'Show everything'}
                    </button>
                  </div>
                </div>
                <div className="place-search">
                  <Search size={16} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={event => setSearchTerm(event.target.value)}
                    placeholder={isCountryScope ? 'Search places across Cambodia' : `Search places in ${activeCity}`}
                    aria-label="Search places"
                  />
                </div>
                <div className="place-list">
                  {filteredPlaces.map(place => {
                    return (
                      <article
                        key={place.id}
                        className={`place-card${focusedPlace?.id === place.id ? ' is-focused' : ''}`}
                        style={{ '--category-color': CATEGORY_COLORS[place.category] }}
                        onClick={() => setFocusedPlace(place)}
                      >
                        <PlaceCardThumb place={place} lowData={lowData} />
                        <div className="place-card__body">
                          <div className="place-card__main">
                            <div className="flex items-center gap-2 mb-1 flex-wrap">
                              <span className="place-card__category">{place.category}</span>
                              {place.communityPick && <em className="community-badge">Community pick</em>}
                            </div>
                            <b className="place-card__name">{place.name}</b>
                            <p className="place-card__blurb">{place.description}</p>
                          </div>
                          <div className="place-card__foot">
                            <small>{formatMoney(place.cost, currency)} <i>·</i> {place.time}h</small>
                            {place.suggestionId && (
                              <button type="button" className={`like-button${place.liked ? ' is-liked' : ''}`} aria-pressed={place.liked} onClick={event => { event.stopPropagation(); toggleLike(place) }}>
                                <ThumbsUp size={14} aria-hidden="true" /> I liked this too · {place.likes}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                itineraryIds.has(place.id) ? removePlace(place.id) : addToItinerary(place)
                              }}
                              className={itineraryIds.has(place.id) ? 'is-added' : ''}
                              aria-label={`${itineraryIds.has(place.id) ? 'Remove' : 'Add'} ${place.name}`}
                            >
                              {itineraryIds.has(place.id) ? '✓ Saved' : <><Plus size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /> Add</>}
                            </button>
                          </div>
                        </div>
                      </article>
                    )
                  })}
                  <button type="button" className="suggest-place-button" onClick={() => { setSuggestInitialTab('new'); setIsSuggestOpen(true) }}>
                    Suggest a place you loved
                  </button>
                </div>
              </div>
            </div>
          </section>
          <section id="about" className="trust-row">
            <div>
              <span>01</span>
              <h3>Small by design</h3>
              <p>We start you with the standout stops, not a giant directory.</p>
            </div>
            <div>
              <span>02</span>
              <h3>Costs, explained</h3>
              <p>Your total includes daily basics and the experiences you choose.</p>
            </div>
            <div>
              <span>03</span>
              <h3>Made to use there</h3>
              <p>Turn your saved list into a simple day-by-day checklist.</p>
            </div>
          </section>
          <footer className="photo-data-credits" aria-label="Photo and data sources">
            <p>
              <b>Photo &amp; data sources:</b> Place photographs from{' '}
              <a href="https://commons.wikimedia.org/" target="_blank" rel="noopener noreferrer">Wikimedia Commons</a>{' '}
              under reusable licenses (CC0, Public Domain, CC BY, CC BY-SA) with individual creator attribution on each slide and place card. Place metadata curated from{' '}
              <a href="https://www.wikidata.org/" target="_blank" rel="noopener noreferrer">Wikidata</a>,{' '}
              <a href="https://en.wikipedia.org/" target="_blank" rel="noopener noreferrer">Wikipedia</a>,{' '}
              <a href="https://en.wikivoyage.org/" target="_blank" rel="noopener noreferrer">Wikivoyage</a> (CC BY-SA), and{' '}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">&copy; OpenStreetMap contributors</a> (ODbL).
            </p>
          </footer>
        </>
      )}
    </main>
    <SlideOver
      place={selected}
      open={isDetailsOpen}
      isAdded={selected ? itineraryIds.has(selected.id) : false}
      onClose={() => setIsDetailsOpen(false)}
      onAdd={addToItinerary}
      onAddAndNext={addAndSeeNext}
      hasNextPlace={selectedFilteredIndex >= 0 && selectedFilteredIndex < filteredPlaces.length - 1}
      lowData={lowData}
      currency={currency}
    />
    {!isAdminRoute && !isTripRoute && !isPlanRoute && (
      <ItineraryBar
        items={itinerary}
        selectedTransport={selectedTransport}
        onRemove={removePlace}
        onClear={clearItinerary}
        onOpenPlan={openPlan}
        onShare={shareTrip}
        onExport={exportTrip}
        days={days}
        onChangeDays={setDays}
        startDate={startDate}
        onChangeStartDate={setStartDate}
        tier={tier}
        onChangeTier={setTier}
        currency={currency}
        onChangeCurrency={setCurrency}
        partySize={partySize}
        onChangePartySize={setPartySize}
        isOpen={isTripPanelOpen}
        onOpenChange={setIsTripPanelOpen}
        hiddenOnStarterRoutes={isStarterRoutesVisible && !isTripPanelOpen}
      />
    )}
    <AccountPanel
      open={isAccountOpen}
      onClose={closeAccount}
      user={user}
      onAuthChange={handleAuthChange}
      items={itinerary}
      days={days}
      tier={tier}
      currency={currency}
      partySize={partySize}
      startDate={startDate}
      dayAssignments={dayAssignments}
      selectedTransport={selectedTransport}
      checkedPrepIds={checkedPrepIds}
      checkedPlaceIds={checkedPlaceIds}
      placeReasons={placeReasons}
      onLoadTrip={loadTrip}
      onOpenTripPage={openTripPage}
      onPendingAuthSuccess={handlePendingAuthSuccess}
      activeTripId={activeTripId}
      onActiveTripIdChange={setActiveTripId}
      onOpenAdmin={() => navigateTo('/admin')}
      guestDraft={guestDraft}
      onOpenDraft={() => navigateTo(guestSaved ? '/trip/local' : '/plan')}
      onClearDraft={clearItinerary}
      authReason={authReason}
      resetToken={resetToken}
      onClearResetToken={() => setResetToken('')}
    />
    {isPlanWizardOpen && (
      <PlanMyTripModal
        open
        initialPreferences={wizardPrefs}
        catalog={allPlaces}
        currency={currency}
        partySize={partySize}
        initialStartDate={startDate}
        onApplyGeneratedTrip={handleApplyGeneratedTrip}
        onClose={() => setIsPlanWizardOpen(false)}
      />
    )}
    {isSuggestOpen && (
      <SuggestionsDialog
        user={user}
        activeProvince={activeCity}
        places={allPlaces}
        initialTab={suggestInitialTab}
        unreadCount={unreadCount}
        onNotificationsChanged={setUnreadCount}
        onClose={() => setIsSuggestOpen(false)}
        onChanged={() => { refreshCommunity(); refreshNotifications() }}
        onRequestSignIn={() => { setIsSuggestOpen(false); setAuthReason('suggest'); setIsAccountOpen(true) }}
      />
    )}
    {!isAdminRoute && !isTripRoute && !isPlanRoute && (
      <button
        type="button"
        className="low-data-toggle"
        onClick={() => setLowData(value => !value)}
        aria-pressed={lowData}
      >
        {lowData ? 'Low-data on' : 'Low-data off'}
      </button>
    )}
    <p className="sr-only" aria-live="polite">{announcement}</p>
    <Toast toast={toast} onDismiss={dismissToast} lifted={!isAdminRoute && !isTripRoute && !isPlanRoute} topAligned={isTripPanelOpen} />
  </div>
}
