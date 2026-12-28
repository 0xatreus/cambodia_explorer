import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import Toast from './Toast'
import FlowStepper from './FlowStepper'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Toast', () => {
  it('shows the message, runs an action then dismisses', () => {
    const onDismiss = vi.fn()
    const onUndo = vi.fn()
    render(<Toast toast={{ id: 1, message: 'Angkor Wat added', actions: [{ label: 'Undo', onClick: onUndo }] }} onDismiss={onDismiss} />)

    expect(screen.getByText('Angkor Wat added')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(onUndo).toHaveBeenCalledTimes(1)
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('auto-dismisses, but pauses while hovered', () => {
    vi.useFakeTimers()
    const onDismiss = vi.fn()
    render(<Toast toast={{ id: 2, message: 'Saved', actions: [] }} onDismiss={onDismiss} />)

    const toast = screen.getByText('Saved').parentElement
    fireEvent.mouseEnter(toast)
    act(() => { vi.advanceTimersByTime(10000) })
    expect(onDismiss).not.toHaveBeenCalled()

    fireEvent.mouseLeave(toast)
    act(() => { vi.advanceTimersByTime(5000) })
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('renders nothing without a toast', () => {
    const { container } = render(<Toast toast={null} onDismiss={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('FlowStepper', () => {
  it('only lets users jump to steps that are enabled', () => {
    const onNavigateStep = vi.fn()
    render(<FlowStepper currentStep="build" onNavigateStep={onNavigateStep} enabledSteps={['explore', 'build', 'review']} />)

    fireEvent.click(screen.getByRole('button', { name: /Review/ }))
    expect(onNavigateStep).toHaveBeenCalledWith('review')
    // "Saved" is not unlocked yet, so it is not a button.
    expect(screen.queryByRole('button', { name: /Saved/ })).toBeNull()
  })

  it('falls back to completed/current steps when nothing is specified', () => {
    render(<FlowStepper currentStep="review" onNavigateStep={vi.fn()} />)
    expect(screen.getByRole('button', { name: /Explore/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Saved/ })).toBeNull()
  })
})
