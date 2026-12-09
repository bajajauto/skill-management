import { useDispatch, useStore } from '../../store'
import { Card, SetupGuide } from '../../components/ui'
import { dateProblems } from '../../lib/cycle'
import type { CohortDeadlines } from '../../types'

type DateField = { key: keyof CohortDeadlines; label: string; hint: string }

const CYCLE_FIELDS: DateField[] = [
  { key: 'cycleStartDate', label: 'Cycle start date', hint: 'Employees can see the cohort from this day.' },
  { key: 'cycleEndDate', label: 'Cycle end date', hint: 'The cohort is marked completed after this day. Move it forward to extend the cycle.' },
]

const STEP_FIELDS: DateField[] = [
  { key: 'selfAssessmentDeadline', label: 'Self assessment', hint: 'Last day employees can rate themselves.' },
  { key: 'testDeadline', label: 'Objective test', hint: 'Last day to take the test. Correct answers are shown after it.' },
  { key: 'evaluationDeadline', label: 'Manager evaluation', hint: 'Last day managers can evaluate their team.' },
  { key: 'calibrationDeadline', label: 'Skip manager calibration', hint: 'Last day the skip manager can review those evaluations. Employees see their scores after it.' },
]

export function Deadlines() {
  const { config } = useStore()
  const dispatch = useDispatch()
  // Shown under the date that is wrong, as soon as it is picked.
  const problems = dateProblems(config)
  const next = (date: string) => (date ? new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10) : '')
  // The calendar greys out days that would not be accepted.
  const limits = (key: keyof CohortDeadlines) => {
    if (key === 'cycleStartDate') return {}
    if (key === 'cycleEndDate') return { min: next(config.cycleStartDate) }
    const after = key === 'calibrationDeadline' ? next(config.evaluationDeadline) : ''
    return { min: after > (config.cycleStartDate ?? '') ? after : config.cycleStartDate, max: config.cycleEndDate }
  }

  const field = ({ key, label, hint }: DateField) => (
    <div key={key} className="field">
      <label className="field-label" htmlFor={key}>
        {label}
      </label>
      <p className="field-hint" id={`${key}-hint`}>
        {hint}
      </p>
      <input id={key} aria-describedby={`${key}-hint`} aria-invalid={!!problems[key]} {...limits(key)} className="input" style={{ width: 'auto' }} type="date" value={config[key] ?? ''} onChange={(e) => dispatch({ type: 'config', update: (c) => ({ ...c, [key]: e.target.value }) })} />
      {problems[key] && (
        <p className="field-error" role="alert">
          {problems[key]}
        </p>
      )}
    </div>
  )

  return (
    <div className="stack">
      <SetupGuide step="Step 1 of 6 · Plan the cycle" title="Set when the assessment runs" icon="assessment-cycles">
        Choose when the cycle starts and ends, then the last day for each part of it. On a published cohort, changes here apply when you publish again.
      </SetupGuide>
      <Card title="Assessment cycle" description="The period during which this cohort’s assessment runs.">
        <div className="stack">{CYCLE_FIELDS.map(field)}</div>
      </Card>
      <Card title="Stage deadlines" description="All are required. Each date is the last open day and must fall within the cycle.">
        <div className="stack">
          {STEP_FIELDS.map(field)}
        </div>
      </Card>
    </div>
  )
}
