import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, ArrowRight, Bell, Compass, Landmark, Menu, Plus, Search, Sparkles, ThumbsUp, Trees, User, UtensilsCrossed, WifiOff } from 'lucide-react'
import AccountPanel from './components/AccountPanel'
import MapView from './components/MapView'
import SlideOver from './components/SlideOver'
import ItineraryBar from './components/ItineraryBar'
import SwipeBrowser from './components/SwipeBrowser'
import DestinationFilters from './components/DestinationFilters'
import SuggestionsDialog from './components/SuggestionsDialog'
import FlowStepper from './components/FlowStepper'
import PlanMyTripModal from './components/PlanMyTripModal'
import { CATEGORY_COLORS, PLACES, STARTER_ROUTES } from './data/places'
import { formatMoney } from './data/money'
import { api } from './lib/api'
import { parseTrip } from './lib/tripValidation'
import { suggestionToPlace } from './lib/communityPlaces'

const GeneratePlanModal = lazy(() => import('./components/GeneratePlanModal'))
const AdminDashboard = lazy(() => import('./components/AdminDashboard'))
const TripPage = lazy(() => import('./components/TripPage'))
const CATEGORY_ICONS = { Sights: Landmark, Food: UtensilsCrossed, Nature: Trees, Activities: Activity }

function parsePathname(pathname) {
  if (pathname === '/admin') return { page: 'admin' }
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
  const [tripName, setTripName] = useState('My Cambodia trip')
  const [isSavingTrip, setIsSavingTrip] = useState(false)
  const [isPlanWizardOpen, setIsPlanWizardOpen] = useState(false)
  const [wizardPrefs, setWizardPrefs] = useState(null)
  const [days, setDays] = useState(5)
  const [tier, setTier] = useState('value')
  const [isPlanOpen, setIsPlanOpen] = useState(false)
  const [isTripPanelOpen, setIsTripPanelOpen] = useState(false)
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false)
  const [isStarterRoutesVisible, setIsStarterRoutesVisible] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const [user, setUser] = useState(null)
  const [isAccountOpen, setIsAccountOpen] = useState(false)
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
  const pendingSavePayloadRef = useRef(null)
  const [dbPlaces, setDbPlaces] = useState(null)
  const [communityPlaces, setCommunityPlaces] = useState([])
  const pendingCommunityIds = useRef([])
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
  const categories = useMemo(() => ['All', ...new Set(allPlaces.filter(place => place.province === activeCity).map(place => place.category))], [activeCity, allPlaces])
  const allPlacesRef = useRef(allPlaces)
  allPlacesRef.current = allPlaces
  const tripCounts = useMemo(() => itinerary.reduce((counts, place) => ({ ...counts, [place.province]: (counts[place.province] || 0) + 1 }), {}), [itinerary])
  const filteredPlaces = useMemo(() => {
    const cityPlaces = allPlaces.filter(place => place.province === activeCity)
    const highlights = cityPlaces.filter(place => place.vibeTags.includes('must-see') || place.tags?.includes('must-see') || place.suggestionId)
    const query = searchTerm.trim().toLowerCase()
    const hasSearch = query.length > 0
    const source = showEverything || communityOnly || hasSearch || !highlights.length ? cityPlaces : highlights
    return source.filter(place => (activeCategory === 'All' || place.category === activeCategory) && (!activeVibes.length || activeVibes.every(vibe => place.vibeTags.includes(vibe) || place.dietaryTags.includes(vibe))) && (!communityOnly || place.communityPick) && (!hasSearch || place.name.toLowerCase().includes(query) || place.description.toLowerCase().includes(query)))
  }, [allPlaces, activeCity, activeCategory, activeVibes, showEverything, communityOnly, searchTerm])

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
    if (!user) { setAnnouncement('Sign in to like community picks.'); setIsAccountOpen(true); return }
    try {
      const result = await api.likeSuggestion(place.suggestionId, !place.liked)
      setCommunityPlaces(items => items.map(item => (item.id === place.id ? { ...item, likes: result.likes, liked: result.liked } : item)))
    } catch (error) { setAnnouncement(error.message) }
  }, [user])

  useEffect(() => {
    api.me().then(result => setUser(result.user)).catch(() => setUser(null))
    const saved = window.localStorage.getItem('ce-guest-trip')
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
          setAnnouncement('Shared trip loaded.')
        }
        window.history.replaceState({}, '', window.location.pathname)
      } catch { window.history.replaceState({}, '', window.location.pathname) }
    } else if (saved) {
      try {
        const raw = JSON.parse(saved)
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
        if (typeof raw.name === 'string' && raw.name.trim()) setTripName(raw.name.trim())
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
    if (window.location.pathname !== pathname) window.history.pushState({}, '', pathname)
    setRouteState(parsePathname(pathname))
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [])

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
        selectedTransport,
        checkedPrepIds: [...checkedPrepIds],
        checkedPlaceIds: [...checkedPlaceIds],
        placeReasons,
      })
    )
  }, [tripName, itinerary, days, tier, currency, partySize, selectedTransport, checkedPrepIds, checkedPlaceIds, placeReasons])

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
  const selectCity = useCallback(city => { setActiveCity(city); setActiveCategory('All'); setActiveVibes([]); setFocusedPlace(null) }, [])
  const addToItinerary = useCallback(place => {
    if (itineraryIds.has(place.id)) { setAnnouncement(`${place.name} is already saved.`); return }
    setItinerary(items => [...items, place]); setAnnouncement(`${place.name} added to your trip.`); setIsDetailsOpen(false)
  }, [itineraryIds])
  const removePlace = useCallback(id => { const removed = itinerary.find(place => place.id === id); setItinerary(items => items.filter(place => place.id !== id)); if (removed) setAnnouncement(`${removed.name} removed from your trip.`) }, [itinerary])
  const clearItinerary = useCallback(() => {
    setItinerary([])
    setSelectedTransport({})
    setCheckedPrepIds(new Set())
    setCheckedPlaceIds(new Set())
    setPlaceReasons({})
    setActiveTripId(null)
    setAnnouncement('Your trip was cleared.')
  }, [])
  const openPlan = useCallback(() => { setIsPlanOpen(true); setAnnouncement('Your day-by-day checklist is ready.') }, [])
  const closePlan = useCallback(() => setIsPlanOpen(false), [])
  const loadTrip = useCallback(trip => {
    setItinerary(restorePlaces(trip.placeIds || []))
    setDays(trip.days || 5)
    setTier(trip.tier || 'value')
    setCurrency(trip.currency || 'USD')
    setPartySize(trip.partySize || 1)
    setSelectedTransport(trip.selectedTransport || {})
    setCheckedPrepIds(new Set(trip.checkedPrepIds || []))
    setCheckedPlaceIds(new Set(trip.checkedPlaceIds || []))
    setPlaceReasons(trip.placeReasons || {})
    setTripName(trip.name || 'My Cambodia trip')
    setActiveTripId(trip.id || null)
    setAnnouncement(`${trip.name} loaded.`)
    navigateTo('/')
    setTimeout(() => document.querySelector('#explore')?.scrollIntoView({ behavior: 'smooth' }), 50)
  }, [restorePlaces, navigateTo])

  const editTripInPlanner = useCallback(trip => {
    loadTrip(trip)
    setIsPlanOpen(true)
  }, [loadTrip])

  const openTripPage = useCallback(id => {
    setIsPlanOpen(false)
    setIsTripPanelOpen(false)
    navigateTo(`/trip/${id}`)
  }, [navigateTo])

  const performSaveAndView = useCallback(async (payload, currentUser = user) => {
    const itemsToSave = payload?.items || itinerary
    if (!itemsToSave.length) return
    const body = {
      name: (payload?.name || tripName || 'My Cambodia trip').trim(),
      days,
      tier,
      currency,
      partySize,
      placeIds: itemsToSave.map(place => place.id),
      selectedTransport: payload?.selectedTransport || selectedTransport,
      checkedPrepIds: payload?.checkedPrepIds || [...checkedPrepIds],
      checkedPlaceIds: payload?.checkedPlaceIds || [...checkedPlaceIds],
      placeReasons,
    }
    if (!currentUser) {
      pendingSavePayloadRef.current = body
      window.localStorage.setItem('ce-saved-local-trip', JSON.stringify({ id: 'local', ...body }))
      setIsPlanOpen(false)
      setAnnouncement('Trip saved on this device. Sign in anytime to sync across devices or share.')
      navigateTo('/trip/local')
      return
    }
    setIsSavingTrip(true)
    try {
      const result = activeTripId
        ? await api.updateTrip(activeTripId, body)
        : await api.createTrip(body)
      setActiveTripId(result.trip.id)
      setTripName(result.trip.name)
      setIsPlanOpen(false)
      setAnnouncement(`${result.trip.name} saved.`)
      navigateTo(`/trip/${result.trip.id}`)
    } catch (error) {
      setAnnouncement(error.message)
    } finally {
      setIsSavingTrip(false)
    }
  }, [user, itinerary, tripName, days, tier, currency, partySize, selectedTransport, checkedPrepIds, checkedPlaceIds, placeReasons, activeTripId, navigateTo])

  const handlePendingAuthSuccess = useCallback(async () => {
    let payload = pendingSavePayloadRef.current
    if (!payload) {
      try {
        const localRaw = JSON.parse(window.localStorage.getItem('ce-saved-local-trip') || 'null')
        if (localRaw && Array.isArray(localRaw.placeIds) && localRaw.placeIds.length) {
          payload = localRaw
        }
      } catch {
        payload = null
      }
    }
    if (!payload) return
    pendingSavePayloadRef.current = null
    window.localStorage.removeItem('ce-saved-local-trip')
    setIsAccountOpen(false)
    try {
      const result = await api.createTrip(payload)
      setActiveTripId(result.trip.id)
      setTripName(result.trip.name)
      setAnnouncement(`${result.trip.name} saved to your account.`)
      navigateTo(`/trip/${result.trip.id}`)
    } catch (error) {
      setAnnouncement(error.message)
    }
  }, [navigateTo])

  const reorderItinerary = useCallback(items => setItinerary(items), [])
  const applyRoute = route => {
    setItinerary(route.ids.map(id => catalogPlaces.find(place => place.id === id)).filter(Boolean))
    setDays(route.days)
    setTripName(route.title)
    setPlaceReasons({})
    setActiveTripId(null)
    setAnnouncement(`${route.title} is ready to make your own.`)
    document.querySelector('#explore')?.scrollIntoView({ behavior: 'smooth' })
  }
  const handleApplyGeneratedTrip = useCallback(result => {
    setItinerary(result.items)
    setDays(result.preferences.days)
    setTier(result.preferences.tier)
    setPlaceReasons(result.placeReasons || {})
    setWizardPrefs(result.preferences)
    setTripName(`${result.preferences.startCity} & beyond (${result.preferences.days}d)`)
    setActiveTripId(null)
    setIsPlanWizardOpen(false)
    setIsPlanOpen(true)
    setAnnouncement('Your custom itinerary is ready to review.')
  }, [])
  const toggleVibe = vibe => setActiveVibes(current => current.includes(vibe) ? current.filter(item => item !== vibe) : [...current, vibe])
  const shareTrip = async () => {
    const payload = encodeURIComponent(JSON.stringify({ placeIds: itinerary.map(place => place.id), days, tier, currency, partySize }))
    const url = `${window.location.origin}${window.location.pathname}#trip=${payload}`
    try {
      if (navigator.share) await navigator.share({ title: 'My Cambodia trip', url })
      else { await navigator.clipboard.writeText(url); setAnnouncement('Share link copied.') }
    } catch (error) {
      if (error.name !== 'AbortError') setAnnouncement('Share link ready in the address bar.')
    }
  }
  const exportTrip = () => {
    const canvas = document.createElement('canvas')
    canvas.width = 1080
    canvas.height = 1920
    const context = canvas.getContext('2d')
    context.fillStyle = '#F2F5EF'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#1F4D3A'
    context.font = '700 64px "Bricolage Grotesque", sans-serif'
    context.fillText('CAMBODIA', 76, 130)
    context.fillStyle = '#F2A33A'
    context.font = '700 28px "Bricolage Grotesque", sans-serif'
    context.fillText('MY TRIP', 80, 182)
    context.fillStyle = '#1F4D3A'
    context.font = '600 34px "Bricolage Grotesque", sans-serif'
    context.fillText(`${days} days · ${itinerary.length} stops`, 80, 270)
    context.fillStyle = '#4F6358'
    context.font = '26px "Figtree", sans-serif'
    context.fillText('A plan made to be used, not just admired.', 80, 315)
    itinerary.slice(0, 12).forEach((place, index) => {
      const y = 415 + index * 100
      context.fillStyle = '#FFF3DC'
      context.beginPath()
      context.arc(100, y - 8, 22, 0, Math.PI * 2)
      context.fill()
      context.fillStyle = '#1F4D3A'
      context.font = '700 22px "Bricolage Grotesque", sans-serif'
      context.fillText(String(index + 1), 93, y)
      context.font = '700 28px "Bricolage Grotesque", sans-serif'
      context.fillText(place.name.slice(0, 38), 150, y - 5)
      context.fillStyle = '#4F6358'
      context.font = '22px "Figtree", sans-serif'
      context.fillText(`${place.city} · ${formatMoney(place.cost, currency)} est.`, 150, y + 28)
    })
    context.fillStyle = '#1F4D3A'
    context.font = '600 36px "Bricolage Grotesque", sans-serif'
    context.fillText('Pack lightly. Leave room for the unexpected.', 80, 1720)
    canvas.toBlob(blob => {
      if (!blob) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = 'cambodia-explorer-trip.png'
      link.click()
      URL.revokeObjectURL(link.href)
      setAnnouncement('Trip image downloaded.')
    }, 'image/png')
  }

  const isAdmin = user?.role === 'admin' || Boolean(user?.isAdmin)
  const currentStep = isTripRoute
    ? 'saved'
    : isPlanOpen
      ? 'review'
      : itinerary.length > 0 || isTripPanelOpen || isPlanWizardOpen
        ? 'build'
        : 'explore'

  const handleStepNavigation = useCallback(stepId => {
    if (stepId === 'explore') {
      setIsPlanOpen(false)
      setIsTripPanelOpen(false)
      setIsPlanWizardOpen(false)
      if (routeState.page !== 'home') navigateTo('/')
      setTimeout(() => document.querySelector('#explore')?.scrollIntoView({ behavior: 'smooth' }), 30)
      return
    }
    if (stepId === 'build') {
      setIsPlanOpen(false)
      if (routeState.page !== 'home') navigateTo('/')
      if (itinerary.length > 0) setIsTripPanelOpen(true)
      else setIsPlanWizardOpen(true)
      return
    }
    if (stepId === 'review') {
      if (itinerary.length > 0) {
        if (routeState.page !== 'home') navigateTo('/')
        setIsPlanOpen(true)
      } else {
        setIsPlanWizardOpen(true)
      }
      return
    }
    if (stepId === 'saved') {
      if (activeTripId) openTripPage(activeTripId)
      else if (window.localStorage.getItem('ce-saved-local-trip')) openTripPage('local')
      else setIsAccountOpen(true)
    }
  }, [routeState.page, navigateTo, itinerary.length, activeTripId, openTripPage])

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
        <button type="button" onClick={() => { setIsMobileNavOpen(false); if (routeState.page !== 'home') navigateTo('/'); setCommunityOnly(true); document.querySelector('#explore')?.scrollIntoView({ behavior: 'smooth' }) }}>Community picks</button>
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
      <FlowStepper currentStep={currentStep} onNavigateStep={handleStepNavigation} />
    )}
    {!isOnline && <div className="offline-banner" role="status"><WifiOff size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /> Offline mode: your trip is still available on this device.</div>}
    <main id="top">
      {isAdminRoute ? (
        <Suspense fallback={<p className="plan-loading" role="status">Loading admin dashboard…</p>}>
          <AdminDashboard
            user={user}
            onBack={() => navigateTo('/')}
            onOpenSignIn={() => setIsAccountOpen(true)}
            onPlacesChanged={refreshCommunity}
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
              clearItinerary()
              navigateTo('/')
            }}
            onBackToExplore={() => navigateTo('/')}
            onOpenAccount={() => setIsAccountOpen(true)}
            onNotify={setAnnouncement}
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
                <button type="button" className="hero-secondary-btn" onClick={() => document.querySelector('#routes')?.scrollIntoView({ behavior: 'smooth' })}>
                  Start with a route <ArrowRight size={17} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                </button>
                <a href="#explore">Explore the map</a>
              </div>
              <div className="hero-proof">
                <span><b>1 min</b> to a first draft</span>
                <span><b>{catalogPlaces.length}</b> handpicked places</span>
                <span><b>$</b> clear costs</span>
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
                <p>Steal one of these, then swap anything out — or answer 5 quick questions.</p>
                <button type="button" className="suggest-secondary" onClick={() => setIsPlanWizardOpen(true)}>
                  <Sparkles size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /> Plan my trip for me
                </button>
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
            <div className="explore-layout">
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
              />
              <div className="place-panel">
                <div className="place-panel__top">
                  <div>
                    <p>{activeCity}</p>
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
                    placeholder={`Search places in ${activeCity}`}
                    aria-label="Search places"
                  />
                </div>
                <div className="place-list">
                  {filteredPlaces.map(place => {
                    const CategoryIcon = CATEGORY_ICONS[place.category] || Landmark
                    return (
                      <article
                        key={place.id}
                        className={`place-card${focusedPlace?.id === place.id ? ' is-focused' : ''}`}
                        style={{ '--category-color': CATEGORY_COLORS[place.category] }}
                        onClick={() => setFocusedPlace(place)}
                      >
                        <span className="place-card__icon-tile" aria-hidden="true">
                          <CategoryIcon size={24} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                        </span>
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
      lowData={lowData}
      currency={currency}
    />
    {!isAdminRoute && !isTripRoute && (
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
      onClose={() => setIsAccountOpen(false)}
      user={user}
      onAuthChange={setUser}
      items={itinerary}
      days={days}
      tier={tier}
      currency={currency}
      partySize={partySize}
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
    />
    <PlanMyTripModal
      open={isPlanWizardOpen}
      initialPreferences={wizardPrefs}
      catalog={allPlaces}
      onApplyGeneratedTrip={handleApplyGeneratedTrip}
      onClose={() => setIsPlanWizardOpen(false)}
    />
    {isPlanOpen && (
      <Suspense fallback={<p className="plan-loading" role="status">Preparing your checklist...</p>}>
        <GeneratePlanModal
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
          onReopenWizard={() => {
            setIsPlanOpen(false)
            setIsPlanWizardOpen(true)
          }}
          onSaveAndView={performSaveAndView}
          isSaving={isSavingTrip}
          tripName={tripName}
          onChangeTripName={setTripName}
          allPlaces={allPlaces}
          onClose={closePlan}
          onReorder={reorderItinerary}
        />
      </Suspense>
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
        onRequestSignIn={() => { setIsSuggestOpen(false); setIsAccountOpen(true) }}
      />
    )}
    {!isAdminRoute && !isTripRoute && (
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
  </div>
}
