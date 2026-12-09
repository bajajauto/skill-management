// What has to be right before a cohort can be published. Mirrors the errors in client/src/lib/validate.ts, so an
// out-of-date or hand-made request can't publish a setup the editor would refuse.
import { normalizeEvidence } from './evidence.js'

const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? '')

const INSIDE = [['selfAssessmentDeadline', 'self assessment'], ['testDeadline', 'objective test'], ['evaluationDeadline', 'manager evaluation'], ['calibrationDeadline', 'calibration']]

/** What is wrong with a cohort's cycle dates. Mirrors client/src/lib/cycle.ts. */
export function cycleErrors(config, today) {
  const { cycleStartDate: start, cycleEndDate: end, evaluationDeadline: evaluation, calibrationDeadline: calibration } = config
  const errors = []
  if (!isDate(start) || !isDate(end)) errors.push('Set the cycle start date and end date.')
  if (start && end && end <= start) errors.push('The cycle must end after it starts.')
  else if (end && end < today) errors.push('The cycle end date has passed.')
  for (const [key, label] of INSIDE) {
    if (config[key] && ((start && config[key] < start) || (end && config[key] > end))) errors.push(`The ${label} deadline must fall within the cycle.`)
  }
  if (evaluation && calibration && calibration <= evaluation) errors.push('Skip manager calibration must close after manager evaluations do.')
  else if (calibration && calibration === end) errors.push('Calibration must close before the cycle ends, so employees can see their results.')
  return errors
}

export function setupErrors({ config, nodes, questions }) {
  const errors = []
  const add = (message) => errors.push(message)

  if (!config.organization) add('Select the organization this assessment applies to.')
  if (!config.businessUnit?.trim()) add('Enter the business unit this assessment applies to.')
  if (!config.levels.length) add('Define at least one proficiency level.')
  const levelNames = config.levels.map((l) => String(l.name ?? '').trim().toLowerCase())
  if (levelNames.some((n) => !n)) add('A proficiency level has no name.')
  if (new Set(levelNames).size !== levelNames.length) add('Proficiency level names must be unique.')
  if (config.scale?.type === 'likert' && config.scale.labels.some((l) => !l.trim())) add('Every Likert point needs a label.')
  const evidence = normalizeEvidence(config.evidence)
  if (evidence.always && !(evidence.lowest && evidence.highest)) add('Always required must include both the lowest and the highest rating.')

  const of = (type) => nodes.filter((n) => n.type === type)
  const skills = of('skill')
  if (!skills.length) add('Add at least one skill.')
  if (config.structure === 'skill-subskill' && skills.length && !of('subskill').length) add('Add sub-skills under your skills.')
  if (config.structure !== 'skill-subskill' && skills.length && !of('task').length) add('Add tasks under your skills.')
  if (nodes.some((n) => n.type === config.ratedAt && !n.levelId)) add('Some items have no proficiency level.')

  const live = questions.filter((q) => q.active)
  if (live.some((q) => !q.skillId || !q.levelId)) add('Some active questions are not mapped to a skill and level.')
  if (live.some((q) => !q.correct || !q.options?.[['A', 'B', 'C', 'D'].indexOf(q.correct)]?.trim())) add('Some active questions have a missing or invalid correct answer.')

  const named = (list) => list?.length === 4 && list.every((n) => n.trim())
  if (!named(config.scoreNames) || !named(config.selfNames)) add('Name all four points on the result scale and the self assessment scale.')

  if (!isDate(config.selfAssessmentDeadline)) add('Set the last day for the self assessment.')
  if (!isDate(config.testDeadline)) add('Set the last day for the objective test.')
  if (!isDate(config.evaluationDeadline)) add('Set the last day for manager evaluations.')
  if (!isDate(config.calibrationDeadline)) add('Set the last day for skip-level calibration.')
  // India time.
  for (const message of cycleErrors(config, new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10))) add(message)
  const { manager, test, weights } = config.scoring ?? {}
  for (const [label, b] of [['Manager', manager], ['Test', test]]) {
    if (!(b && b.s1Max >= 0 && b.s1Max < b.s2Max && b.s2Max < b.s3Max && b.s3Max < 100)) add(`${label} score bands must increase and stay below 100%.`)
  }
  if (!weights || Object.values(weights).some((w) => !(w > 0))) add('Difficulty weights must be greater than zero.')
  return errors
}
