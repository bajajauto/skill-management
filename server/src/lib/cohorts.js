// A cohort is one organization + business unit with its own skill framework.
// It keeps a working draft and an append-only list of published versions, so a published
// version never changes underneath employees until the next version is published.
import { cohortIds, deleteCohortRow, listAllCohorts, loadCohortRow, saveCohort as storeCohort } from '../repo/cohortRepo.js'
import { describeCycle, fileAwayCycle, financialYear, today } from './cycle.js'
import { CYCLE } from './demoEmployee.js'
import { cycleErrors } from './validateSetup.js'

export const ORGANIZATIONS = ['BAL', 'BACL', 'BATL', 'BAF']

export const LEVELS = [
  { id: 'lvl-basic', name: 'Basic' },
  { id: 'lvl-intermediate', name: 'Intermediate' },
  { id: 'lvl-advanced', name: 'Advanced' },
]

/** What the four scores are called, on results and on the self assessment. The TD admin can rename them in the Framework step. */
export const SCORE_NAMES = ['Basic', 'Basic', 'Intermediate', 'Advanced']
export const SELF_NAMES = ['Limited exposure', 'Beginner', 'Competent', 'Confident']

export const defaultConfig = (organization, businessUnit) => ({
  organization,
  businessUnit,
  structure: 'skill-subskill-task',
  ratedAt: 'task',
  labels: { skill: 'Skill', subskill: 'Sub-skill', task: 'Task' },
  levels: LEVELS,
  scale: { type: 'binary', yesLabel: 'Yes', noLabel: 'No', allowNA: true },
  scoreNames: [...SCORE_NAMES],
  selfNames: [...SELF_NAMES],
  evidence: { always: false, lowest: true, highest: false },
  // The cohort's assessment cycle. After the end date the cohort counts as completed.
  ...financialYear(),
  // Last day (YYYY-MM-DD) the skip-level manager can calibrate. Until then employees can't see their manager's scores.
  calibrationDeadline: '',
  // Last day (YYYY-MM-DD) managers can evaluate their team. After it the evaluations are closed.
  evaluationDeadline: '',
  // Last day employees can fill in the self assessment, and start the objective test. Empty means no deadline.
  selfAssessmentDeadline: '',
  testDeadline: '',
  scoring: {
    // Four scores: 1 and 2 are Basic, 3 Intermediate, 4 Advanced. Each score runs up to its maximum percentage.
    manager: { s1Max: 25, s2Max: 50, s3Max: 75 },
    test: { s1Max: 40, s2Max: 60, s3Max: 80 },
    // A skill is cleared at 4 (Advanced): both scores must reach it, otherwise it is a development gap.
    courseTriggerBelow: 4,
    progressionMin: 4,
    // A different target for a proficiency level, by level id. Levels not listed use progressionMin.
    levelTargets: {},
    weights: { easy: 1, medium: 1.5, hard: 2 },
    missingInput: 'incomplete',
  },
})

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true })
const clone = (x) => JSON.parse(JSON.stringify(x))
const norm = (s) => String(s ?? '').trim().toLowerCase()

/** JSON with sorted keys so two equal drafts compare equal regardless of key order. */
const stable = (v) =>
  JSON.stringify(v, (_k, val) => (val && typeof val === 'object' && !Array.isArray(val) ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => a.localeCompare(b))) : val))

/**
 * Cohorts saved before the four-score scale only have three bands. Bring them up to date as they are read, so older
 * drafts and published versions work with the same rules as new ones. Nothing here is written back.
 */
export function normalizeScoring(scoring) {
  if (!scoring) return scoring
  if (scoring.manager?.s3Max == null || scoring.test?.s3Max == null) {
    scoring.manager = { s1Max: 25, s2Max: 50, s3Max: 75 }
    scoring.test = { s1Max: 40, s2Max: 60, s3Max: 80 }
    // The bar used to be the top score, 3. On four scores the top is 4.
    scoring.progressionMin = 4
    scoring.courseTriggerBelow = 4
  }
  scoring.levelTargets ??= {}
  return scoring
}
function normalizeCohort(c) {
  if (!c) return c
  if (c.draft?.config) normalizeScoring(c.draft.config.scoring)
  for (const cfg of [c.draft?.config, ...(c.versions ?? []).map((v) => v.state?.config)]) {
    if (!cfg) continue
    if (cfg.scoreNames?.length !== 4) cfg.scoreNames = [...SCORE_NAMES]
    if (cfg.selfNames?.length !== 4 || cfg.selfNames.join('|') === 'Limited exposure|Basic|Intermediate|Advanced') cfg.selfNames = [...SELF_NAMES]
  }
  for (const v of c.versions ?? []) normalizeScoring(v.state?.config?.scoring)
  // A cohort that is already published without a calibration deadline gets the cycle's, so it isn't left without one.
  if (c.versions?.length) {
    const fallback = process.env.CALIBRATION_DEADLINE || CYCLE.calibrationDeadline
    const evalFallback = process.env.EVALUATION_DEADLINE || CYCLE.evaluationDeadline || '2026-11-28'
    for (const cfg of [c.draft?.config, ...c.versions.map((v) => v.state?.config)]) {
      if (!cfg) continue
      if (!cfg.cycleStartDate) cfg.cycleStartDate = CYCLE.opens
      if (!cfg.cycleEndDate) cfg.cycleEndDate = CYCLE.due
      if (!cfg.calibrationDeadline) cfg.calibrationDeadline = fallback
      if (!cfg.evaluationDeadline) cfg.evaluationDeadline = evalFallback
    }
  }
  return c
}
export const loadCohort = async (id) => normalizeCohort(await loadCohortRow(id))
export async function saveCohort(c) {
  c.updatedAt = new Date().toISOString()
  await storeCohort(c)
}

export async function listCohorts() {
  const all = (await listAllCohorts()).map(normalizeCohort)
  return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export const latestVersion = (c) => c.versions.at(-1) ?? null
export const isDirty = (c) => {
  const l = latestVersion(c)
  return !l || stable(c.draft) !== stable(l.state)
}

/** Whether the published cycle's end date has passed. */
const hasEnded = (c) => {
  const end = latestVersion(c)?.state.config.cycleEndDate
  return Boolean(end) && today() > end
}

/** draft: never published. live: published and in use. completed: past its end date, or closed by a TD admin. History is kept. */
export const statusOf = (c) => (!latestVersion(c) ? 'draft' : c.closedAt || hasEnded(c) ? 'completed' : 'live')

const DATE_KEYS = ['cycleStartDate', 'cycleEndDate', 'selfAssessmentDeadline', 'testDeadline', 'evaluationDeadline', 'calibrationDeadline']

export function summarize(c) {
  const l = latestVersion(c)
  const nodes = c.draft.nodes ?? []
  return {
    id: c.id,
    status: statusOf(c),
    closedAt: c.closedAt ?? (hasEnded(c) ? new Date(`${l.state.config.cycleEndDate}T23:59:59+05:30`).toISOString() : null),
    ended: hasEnded(c),
    organization: c.draft.config.organization ?? '',
    businessUnit: c.draft.config.businessUnit ?? '',
    version: l?.version ?? null,
    publishedAt: l?.at ?? null,
    dirty: l ? isDirty(c) : false,
    skills: nodes.filter((n) => n.type === 'skill').length,
    tasks: nodes.filter((n) => n.type === 'task').length,
    questions: (c.draft.questions ?? []).length,
    updatedAt: c.updatedAt,
    deadlines: Object.fromEntries(DATE_KEYS.map((k) => [k, c.draft.config[k] ?? ''])),
  }
}

/** What the TD admin editor works on: the draft plus where it stands against the published version. */
export function editorState(c) {
  const l = latestVersion(c)
  return { ...c.draft, publication: l ? { version: l.version, at: l.at } : null, dirtySincePublish: l ? isDirty(c) : false }
}

export function validateDraft(b) {
  if (!b || typeof b !== 'object') throw fail(400, 'Body must be a JSON object')
  if (!b.config || typeof b.config !== 'object') throw fail(400, 'config is required')
  if (!Array.isArray(b.config.levels)) throw fail(400, 'config.levels must be an array')
  if (!Array.isArray(b.nodes)) throw fail(400, 'nodes must be an array')
  if (!Array.isArray(b.questions)) throw fail(400, 'questions must be an array')
}

/**
 * Works out which cycle a cohort is about to run. Dates that start after the last cycle for this business unit ended
 * begin a new one, which files away what people did before. A new cycle can't begin while the last is still running:
 * until then only its end date should move.
 */
async function enterCycle(cohort, config) {
  const same = (x) => latestVersion(x) && norm(latestVersion(x).state.config.organization) === norm(config.organization) && norm(latestVersion(x).state.config.businessUnit) === norm(config.businessUnit)
  const endOf = (x) => latestVersion(x).state.config.cycleEndDate
  const last = (await listCohorts()).filter(same).sort((a, b) => endOf(b).localeCompare(endOf(a)))[0]
  if (!last) return
  const lastId = last.cycleId ?? CYCLE.id
  if (config.cycleStartDate <= endOf(last)) {
    cohort.cycleId = lastId
    return
  }
  if (today() <= endOf(last)) throw fail(409, `The current cycle runs until ${endOf(last)}. To extend it, change only the end date. A new cycle can start once it has ended.`)
  const l = latestVersion(last)
  await fileAwayCycle({ cohortId: last.id, version: l.version, at: l.at, state: l.state, cycle: describeCycle(lastId, l.state.config) })
  cohort.cycleId = `cycle-${config.cycleStartDate}`
}

/**
 * Change just the dates. They are operational, so they apply at once: they are written to the draft and to the latest
 * published version, without publishing anything else that is waiting in the draft.
 */
export async function setDeadlines(id, body) {
  const c = await loadCohort(id)
  if (!c) throw fail(404, 'Cohort not found.')
  const published = latestVersion(c)?.state.config
  const next = {}
  for (const key of DATE_KEYS) {
    // A cycle date that isn't sent stays as it is.
    const value = String(body?.[key] ?? (key.startsWith('cycle') ? ((published ?? c.draft.config)[key] ?? '') : ''))
    if (value && !(/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)))) throw fail(400, 'Dates must be in the form YYYY-MM-DD.')
    next[key] = value
  }
  if (!next.evaluationDeadline || !next.calibrationDeadline) throw fail(400, 'Set both the manager evaluation and the calibration date.')
  if (next.calibrationDeadline <= next.evaluationDeadline) throw fail(400, 'Skip manager calibration must close after manager evaluations do.')
  const [problem] = cycleErrors(next, today())
  if (problem) throw fail(400, problem)
  if (published) await enterCycle(c, { ...published, ...next })
  for (const config of [c.draft?.config, published]) if (config) Object.assign(config, next)
  await saveCohort(c)
  return c
}

export async function createCohort({ organization, businessUnit }) {
  // Both may be left blank: the draft is created first and the TD admin fills them in on the Framework step.
  // Publishing is blocked (client-side validation) until both are set.
  organization = organization ?? ''
  if (organization && !ORGANIZATIONS.includes(organization)) throw fail(400, 'Select a valid organization.')
  const bu = String(businessUnit ?? '').trim()
  const base = `${organization}-${bu}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'new-cohort'
  const taken = new Set(await cohortIds())
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
  const now = new Date().toISOString()
  const cohort = { id, createdAt: now, updatedAt: now, draft: { config: defaultConfig(organization, bu), nodes: [], questions: [] }, versions: [] }
  await saveCohort(cohort)
  return cohort
}

export async function publishCohort(id) {
  const c = await loadCohort(id)
  if (!c) throw fail(404, 'Cohort not found.')
  await enterCycle(c, c.draft.config)
  const version = (latestVersion(c)?.version ?? 0) + 1
  c.versions.push({ version, at: new Date().toISOString(), state: clone(c.draft) })
  c.closedAt = null // publishing a new version puts a completed cohort back in use
  await saveCohort(c)
  return c
}

export async function completeCohort(id) {
  const c = await loadCohort(id)
  if (!c) throw fail(404, 'Cohort not found.')
  if (statusOf(c) !== 'live') throw fail(409, 'Only a live cohort can be marked completed.')
  c.closedAt = new Date().toISOString()
  await saveCohort(c)
  return c
}

export async function reopenCohort(id) {
  const c = await loadCohort(id)
  if (!c) throw fail(404, 'Cohort not found.')
  if (statusOf(c) !== 'completed') throw fail(409, 'Only a completed cohort can be reopened.')
  if (hasEnded(c)) throw fail(409, `The cycle ended on ${latestVersion(c).state.config.cycleEndDate}. Move the end date forward to reopen it.`)
  c.closedAt = null
  await saveCohort(c)
  return c
}

export async function deleteCohort(id) {
  const c = await loadCohort(id)
  if (!c) throw fail(404, 'Cohort not found.')
  if (statusOf(c) === 'live') throw fail(409, 'Mark a live cohort completed before deleting it.')
  await deleteCohortRow(id)
}

/** Removes drafts where no organization or business unit was chosen and nothing was added: they aren't worth keeping. */
export async function discardBlankDrafts() {
  const blank = (await listCohorts()).map(summarize).filter((c) => c.status === 'draft' && !c.organization && !c.businessUnit && c.skills === 0 && c.questions === 0)
  for (const c of blank) await deleteCohortRow(c.id)
  return blank.length
}

/** The published framework that applies to a person, matched on organization and business unit. */
export async function publishedFor(profile) {
  if (!profile) return null
  for (const c of await listCohorts()) {
    const l = latestVersion(c)
    // Employees see it while it is live and its cycle has started.
    if (l && statusOf(c) === 'live' && !(l.state.config.cycleStartDate > today()) && norm(l.state.config.organization) === norm(profile.organization) && norm(l.state.config.businessUnit) === norm(profile.businessUnit)) {
      return { cohortId: c.id, version: l.version, at: l.at, state: l.state, cycle: describeCycle(c.cycleId ?? CYCLE.id, l.state.config) }
    }
  }
  return null
}

/** A specific published version, so older test attempts can still be reviewed after a newer publish. */
export async function publishedVersion(cohortId, version) {
  const c = cohortId ? await loadCohort(cohortId) : null
  const v = c?.versions.find((x) => x.version === version)
  return v ? { cohortId, version, at: v.at, state: v.state } : null
}
