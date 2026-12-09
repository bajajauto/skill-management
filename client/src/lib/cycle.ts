import type { CohortDeadlines } from '../types'

/** Today in India, as YYYY-MM-DD, which is how the server decides whether a date has passed. */
export const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)

const INSIDE: [keyof CohortDeadlines, string][] = [
  ['selfAssessmentDeadline', 'self assessment'],
  ['testDeadline', 'objective test'],
  ['evaluationDeadline', 'manager evaluation'],
  ['calibrationDeadline', 'calibration'],
]

/** What is wrong with the dates that have been filled in, by field. The server checks the same things. */
export function dateProblems(c: CohortDeadlines): Partial<Record<keyof CohortDeadlines, string>> {
  const { cycleStartDate: start, cycleEndDate: end, evaluationDeadline: evaluation, calibrationDeadline: calibration } = c
  const out: Partial<Record<keyof CohortDeadlines, string>> = {}
  if (start && end && end <= start) out.cycleEndDate = 'The cycle must end after it starts.'
  else if (end && end < today()) out.cycleEndDate = 'The cycle end date has passed.'
  for (const [key, label] of INSIDE) {
    if (c[key] && ((start && c[key] < start) || (end && c[key] > end))) out[key] = `The ${label} deadline must fall within the cycle.`
  }
  if (evaluation && calibration && calibration <= evaluation) out.calibrationDeadline = 'Skip manager calibration must close after manager evaluations do.'
  else if (calibration && calibration === end) out.calibrationDeadline = 'Calibration must close before the cycle ends, so employees can see their results.'
  return out
}

/** The same problems as a list, including a missing cycle date. */
export function cycleErrors(c: CohortDeadlines): string[] {
  const missing = !c.cycleStartDate || !c.cycleEndDate ? ['Set the cycle start date and end date.'] : []
  return [...missing, ...Object.values(dateProblems(c))]
}
