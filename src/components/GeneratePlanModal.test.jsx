import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import GeneratePlanModal from './GeneratePlanModal'

afterEach(() => {
  cleanup()
})

// Mock react-leaflet to avoid canvas/DOM map overhead in unit tests
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="route-map">{children}</div>,
  TileLayer: () => null,
  Polyline: () => null,
  CircleMarker: ({ children }) => <div>{children}</div>,
  Tooltip: ({ children }) => <span>{children}</span>,
  useMap: () => ({ invalidateSize: vi.fn() }),
}))

const sampleItems = [
  { id: 'angkor-wat', name: 'Angkor Wat at sunrise', city: 'Siem Reap', cost: 37, time: 4, tip: 'Go early.' },
  { id: 'romdeng', name: 'Romdeng lunch', city: 'Phnom Penh', cost: 14, time: 1.5, tip: 'Try amok.' },
  { id: 'kampot-pepper', name: 'Kampot pepper farm', city: 'Kampot', cost: 12, time: 3, tip: 'Book tuk-tuk.' },
  { id: 'bamboo-island', name: 'Bamboo Island boat day', city: 'Koh Rong', cost: 22, time: 6, tip: 'Sunscreen.' },
]

describe('GeneratePlanModal transport selector', () => {
  it('renders each intercity leg as a fieldset radiogroup with clickable label cards and updates total immediately', () => {
    const onSelectTransport = vi.fn()
    render(
      <GeneratePlanModal
        open
        items={sampleItems}
        tripDays={7}
        currency="USD"
        onSelectTransport={onSelectTransport}
        onClose={vi.fn()}
        onReorder={vi.fn()}
      />
    )

    // Initial transport total: Siem Reap -> Phnom Penh ($15) + Phnom Penh -> Kampot ($7.5 -> rounds) + Kampot -> Koh Rong ($27.5) = $50
    expect(screen.getByText('$50 est. transport')).toBeInTheDocument()

    // Check radio groups exist for each intercity leg
    const leg1 = screen.getByRole('radiogroup', { name: 'Siem Reap to Phnom Penh' })
    const leg2 = screen.getByRole('radiogroup', { name: 'Phnom Penh to Kampot' })
    const leg3 = screen.getByRole('radiogroup', { name: 'Kampot to Koh Rong' })
    expect(leg1.tagName).toBe('FIELDSET')
    expect(leg2.tagName).toBe('FIELDSET')
    expect(leg3.tagName).toBe('FIELDSET')

    // Leg 1: click Private car ($75-120 -> avg $97.5). Total becomes 97.5 + 7.5 + 27.5 = $132.5
    const leg1Radios = within(leg1).getAllByRole('radio')
    expect(leg1Radios[0]).toBeChecked()
    fireEvent.click(within(leg1).getByText('Private driver or shared taxi'))
    expect(leg1Radios[2]).toBeChecked()
    expect(screen.getByText('$132.5 est. transport')).toBeInTheDocument()

    // Leg 2: use keyboard ArrowRight from radio 0 to select Day bus ($8-15 -> avg $11.5). Total becomes 97.5 + 11.5 + 27.5 = $136.5
    const leg2Radios = within(leg2).getAllByRole('radio')
    expect(leg2Radios[0]).toBeChecked()
    fireEvent.keyDown(leg2Radios[0], { key: 'ArrowRight' })
    expect(leg2Radios[1]).toBeChecked()
    expect(screen.getByText('$136.5 est. transport')).toBeInTheDocument()

    // Leg 3: click Shared minivan ($8-15 -> avg $11.5). Total becomes 97.5 + 11.5 + 11.5 = $120.5
    const leg3Radios = within(leg3).getAllByRole('radio')
    fireEvent.click(within(leg3).getByText('Kampot to Sihanoukville minivan'))
    expect(leg3Radios[2]).toBeChecked()
    expect(screen.getByText('$120.5 est. transport')).toBeInTheDocument()

    // Reorder cities: Move Siem Reap later (order: Phnom Penh -> Siem Reap -> Kampot -> Koh Rong):
    // Phnom Penh -> Siem Reap preserves the Private car ($97.5) selection, plus Kampot -> Koh Rong ($11.5) = $109
    fireEvent.click(screen.getByRole('button', { name: 'Move Siem Reap later' }))
    expect(screen.getByText('$109 est. transport')).toBeInTheDocument()

    // Change Phnom Penh to Siem Reap after reordering to Night bus ($15-25 -> avg $20): 20 + 11.5 = $31.5
    const reorderedLeg1 = screen.getByRole('radiogroup', { name: 'Phnom Penh to Siem Reap' })
    fireEvent.click(within(reorderedLeg1).getByText('Sleeper bus'))
    expect(screen.getByText('$31.5 est. transport')).toBeInTheDocument()
  })

  it('renders collapsible checklist dropdowns with first group expanded, Expand/Collapse all, live progress counts, and stable scroll', () => {
    render(
      <GeneratePlanModal
        open
        items={sampleItems}
        tripDays={7}
        currency="USD"
        onClose={vi.fn()}
        onReorder={vi.fn()}
      />
    )

    // Total count starts at 0/21 done (8 general + 4 Siem Reap + 3 Phnom Penh + 3 Kampot + 3 Koh Rong)
    expect(screen.getByText('0/21 done')).toBeInTheDocument()

    // Group headers are buttons with aria-expanded and aria-controls
    const generalBtn = screen.getByRole('button', { name: /Every Cambodia trip\s*0\/8 done/i })
    const siemReapBtn = screen.getByRole('button', { name: /Siem Reap\s*0\/4 done/i })
    const phnomPenhBtn = screen.getByRole('button', { name: /Phnom Penh\s*0\/3 done/i })
    const kampotBtn = screen.getByRole('button', { name: /Kampot\s*0\/3 done/i })
    const kohRongBtn = screen.getByRole('button', { name: /Koh Rong\s*0\/3 done/i })

    // Collapsed by default except the first group
    expect(generalBtn).toHaveAttribute('aria-expanded', 'true')
    expect(generalBtn).toHaveAttribute('aria-controls', 'prep-panel-general')
    expect(siemReapBtn).toHaveAttribute('aria-expanded', 'false')
    expect(siemReapBtn).toHaveAttribute('aria-controls', 'prep-panel-city-siem-reap')
    expect(phnomPenhBtn).toHaveAttribute('aria-expanded', 'false')
    expect(kampotBtn).toHaveAttribute('aria-expanded', 'false')
    expect(kohRongBtn).toHaveAttribute('aria-expanded', 'false')

    // Checking an item in the first group updates both group count and total count immediately
    const passportCheckbox = screen.getByLabelText('Check your passport has at least six months left.')
    fireEvent.click(passportCheckbox)
    expect(passportCheckbox).toBeChecked()
    expect(generalBtn).toHaveTextContent('1/8 done')
    expect(screen.getByText('1/21 done')).toBeInTheDocument()

    // Simulate modal scroll position and verify opening a section keeps scrollTop stable
    const overlay = document.querySelector('.itinerary-modal-overlay')
    overlay.scrollTop = 240
    fireEvent.click(siemReapBtn)
    expect(siemReapBtn).toHaveAttribute('aria-expanded', 'true')
    expect(overlay.scrollTop).toBe(240)

    // Check an item in Siem Reap group
    const angkorPassCheckbox = screen.getByLabelText('Choose the Angkor pass length that matches your temple days.')
    fireEvent.click(angkorPassCheckbox)
    expect(siemReapBtn).toHaveTextContent('1/4 done')
    expect(screen.getByText('2/21 done')).toBeInTheDocument()

    // Expand all opens remaining groups and switches button label to Collapse all
    const expandAllBtn = screen.getByRole('button', { name: 'Expand all' })
    fireEvent.click(expandAllBtn)
    expect(generalBtn).toHaveAttribute('aria-expanded', 'true')
    expect(siemReapBtn).toHaveAttribute('aria-expanded', 'true')
    expect(phnomPenhBtn).toHaveAttribute('aria-expanded', 'true')
    expect(kampotBtn).toHaveAttribute('aria-expanded', 'true')
    expect(kohRongBtn).toHaveAttribute('aria-expanded', 'true')
    expect(overlay.scrollTop).toBe(240)

    // Collapse all closes all groups and switches button label back to Expand all
    const collapseAllBtn = screen.getByRole('button', { name: 'Collapse all' })
    fireEvent.click(collapseAllBtn)
    expect(generalBtn).toHaveAttribute('aria-expanded', 'false')
    expect(siemReapBtn).toHaveAttribute('aria-expanded', 'false')
    expect(phnomPenhBtn).toHaveAttribute('aria-expanded', 'false')
    expect(kampotBtn).toHaveAttribute('aria-expanded', 'false')
    expect(kohRongBtn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: 'Expand all' })).toBeInTheDocument()
    expect(overlay.scrollTop).toBe(240)
  })

  it('displays why-picked reason badges, supports swapping/removing stops, and triggers Save and view trip', () => {
    const onReorder = vi.fn()
    const onSaveAndView = vi.fn()
    const allPlaces = [
      ...sampleItems,
      { id: 'bayon', name: 'Bayon Temple', city: 'Siem Reap', cost: 0, time: 2.5, tip: 'Morning light.' },
    ]
    render(
      <GeneratePlanModal
        open
        items={sampleItems}
        tripDays={5}
        currency="USD"
        placeReasons={{ 'angkor-wat': 'matches: sights, historical' }}
        allPlaces={allPlaces}
        tripName="Temple & Coast Run"
        onSaveAndView={onSaveAndView}
        onClose={vi.fn()}
        onReorder={onReorder}
      />
    )

    // Shows "why this was picked" badge
    expect(screen.getByText('matches: sights, historical')).toBeInTheDocument()

    // Swap Angkor Wat with Bayon Temple in Siem Reap
    fireEvent.click(screen.getByRole('button', { name: /Swap Angkor Wat at sunrise/i }))
    expect(onReorder).toHaveBeenCalledTimes(1)
    expect(onReorder.mock.calls[0][0][0].id).toBe('bayon')

    // Click primary action "Save and view trip"
    fireEvent.click(screen.getByRole('button', { name: /Save and view trip/i }))
    expect(onSaveAndView).toHaveBeenCalledTimes(1)
    expect(onSaveAndView.mock.calls[0][0].name).toBe('Temple & Coast Run')
  })

  it('renders as a normal page (no dialog, Back button, Shuffle) when asPage is set', () => {
    const onClose = vi.fn()
    const onRegenerate = vi.fn()
    render(
      <GeneratePlanModal
        asPage
        open
        items={sampleItems}
        tripDays={5}
        currency="USD"
        onRegenerate={onRegenerate}
        onClose={onClose}
        onReorder={vi.fn()}
      />
    )

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.querySelector('.itinerary-modal-overlay')).toBeNull()
    expect(document.body.style.overflow).not.toBe('hidden')

    fireEvent.click(screen.getByRole('button', { name: /Shuffle stops/i }))
    expect(onRegenerate).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: /Back to explore/i }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('offers next steps instead of "close this window" when the page has no stops', () => {
    const onReopenWizard = vi.fn()
    render(<GeneratePlanModal asPage open items={[]} tripDays={5} currency="USD" onReopenWizard={onReopenWizard} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /Plan my trip for me/i }))
    expect(onReopenWizard).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: /Browse places/i })).toBeInTheDocument()
  })

  it('shows the day-by-day plan before Before you go, with Maps, Driver, and Move-to-day controls', () => {
    render(<GeneratePlanModal asPage open items={sampleItems} tripDays={5} currency="USD" onClose={vi.fn()} onReorder={vi.fn()} />)
    const dayHeading = screen.getByRole('heading', { name: 'Day-by-day plan' })
    const prepHeading = screen.getByRole('heading', { name: 'Before you go' })
    expect(dayHeading.compareDocumentPosition(prepHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('link', { name: /Open Angkor Wat at sunrise in Google Maps/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Show Angkor Wat at sunrise to driver/i })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Move Angkor Wat at sunrise to day/i })).toBeInTheDocument()
  })
})
