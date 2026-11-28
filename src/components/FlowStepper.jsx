import { Check } from 'lucide-react'

const STEPS = [
  { id: 'explore', label: 'Explore' },
  { id: 'build', label: 'Build trip' },
  { id: 'review', label: 'Review' },
  { id: 'saved', label: 'Saved' },
]

export default function FlowStepper({ currentStep = 'explore', onNavigateStep }) {
  const currentIndex = Math.max(0, STEPS.findIndex(step => step.id === currentStep))

  return (
    <nav className="flow-stepper" aria-label="Trip planning progress">
      <ol className="flow-stepper__list">
        {STEPS.map((step, index) => {
          const isCompleted = index < currentIndex
          const isCurrent = index === currentIndex
          const canClick = Boolean(onNavigateStep) && (isCompleted || isCurrent)
          return (
            <li
              key={step.id}
              className={`flow-stepper__item${isCurrent ? ' is-current' : ''}${isCompleted ? ' is-completed' : ''}`}
            >
              {canClick ? (
                <button
                  type="button"
                  className="flow-stepper__btn"
                  aria-current={isCurrent ? 'step' : undefined}
                  onClick={() => onNavigateStep(step.id)}
                >
                  <span className="flow-stepper__badge" aria-hidden="true">
                    {isCompleted ? <Check size={12} strokeWidth={2.5} /> : index + 1}
                  </span>
                  <span className="flow-stepper__label">{step.label}</span>
                </button>
              ) : (
                <span className="flow-stepper__static" aria-current={isCurrent ? 'step' : undefined}>
                  <span className="flow-stepper__badge" aria-hidden="true">
                    {isCompleted ? <Check size={12} strokeWidth={2.5} /> : index + 1}
                  </span>
                  <span className="flow-stepper__label">{step.label}</span>
                </span>
              )}
              {index < STEPS.length - 1 && <span className="flow-stepper__line" aria-hidden="true" />}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
