import { useDispatch, useStore } from '../../store'
import { Card, Field, SetupGuide } from '../../components/ui'
import { cycleErrors } from '../../lib/cycle'
import type { CohortDeadlines } from '../../types'

type DateField = { key: keyof CohortDeadlines; label: string; hint: string }

const CYCLE_FIELDS: DateField[] = [
  { key: 'cycleStartDate', label: 'Cycle start date', hint: 'Employees can see the cohort from this day.' },
  { key: 'cycleEndDate', label: 'Cycle end date', hint: 'The cohort is marked completed after this day. Move it forward to extend the cycle.' },
]

const STEP_FIELDS: DateField[] = [
  { key: 'selfAssessmentDeadline', label: 'Self assessment', hint: 'Optional. Last day employees can rate themselves.' },
  { key: 'testDeadline', label: 'Objective test', hint: 'Optional. Last day to take the test. Correct answers are shown after it.' },
  { key: 'evaluationDeadline', label: 'Manager evaluation', hint: 'Last day managers can evaluate their team.' },
  { key: 'calibrationDeadline', label: 'Skip manager calibration', hint: 'Last day the skip manager can review those evaluations. Employees see their scores after it.' },
]

export function Deadlines() {
  const { config } = useStore()
  const dispatch = useDispatch()
  // Only once the dates are filled in: an empty form doesn't need telling off.
  const problems = config.cycleStartDate && config.cycleEndDate ? cycleErrors(config) : []

  const field = ({ key, label, hint }: DateField) => (
    <Field key={key} label={label} htmlFor={key} hint={hint}>
      <input id={key} className="input" style={{ width: 'auto' }} type="date" value={config[key] ?? ''} onChange={(e) => dispatch({ type: 'config', update: (c) => ({ ...c, [key]: e.target.value }) })} />
    </Field>
  )

  return (
    <div className="stack">
      <SetupGuide step="Step 1 of 6 · Plan the cycle" title="Set when the assessment runs" icon="assessment-cycles">
        Choose when the cycle starts and ends, then the last day for each part of it. On a published cohort, changes here apply when you publish again.
      </SetupGuide>
      <Card title="Assessment cycle" description="How long this cohort is open.">
        <div className="stack">{CYCLE_FIELDS.map(field)}</div>
      </Card>
      <Card title="Stage deadlines" description="Each date is the last open day and must fall within the cycle.">
        <div className="stack">
          {STEP_FIELDS.map(field)}
        {problems.map((p) => (
          <p key={p} className="field-error">
            {p}
          </p>
        ))}
        </div>
      </Card>
    </div>
  )
}
