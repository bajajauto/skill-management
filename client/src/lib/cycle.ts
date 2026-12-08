import type { CohortDeadlines } from '../types'

/** Today in India, as YYYY-MM-DD, which is how the server decides whether a date has passed. */
export const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)

const INSIDE: [keyof CohortDeadlines, string][] = [
  ['selfAssessmentDeadline', 'self assessment'],
  ['testDeadline', 'objective test'],
  ['evaluationDeadline', 'manager evaluation'],
  ['calibrationDeadline', 'calibration'],
]

/** What is wrong with a cohort's cycle dates. The server checks the same things. */
export function cycleErrors(c: CohortDeadlines): string[] {
  const { cycleStartDate: start, cycleEndDate: end } = c
  if (!start || !end) return ['Set the cycle start date and end date.']
  if (end <= start) return ['The cycle must end after it starts.']
  if (end < today()) return ['The cycle end date has passed.']
  const errors = INSIDE.filter(([key]) => c[key] && (c[key] < start || c[key] > end)).map(([, label]) => `The ${label} deadline must fall within the cycle.`)
  if (c.calibrationDeadline === end) errors.push('Calibration must close before the cycle ends, so employees can see their results.')
  return errors
}
