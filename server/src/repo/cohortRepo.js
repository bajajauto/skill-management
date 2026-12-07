// Cohorts: one organization + business unit each, with a working draft (version 0) and published versions.
import { fromDate, fromDt, insertMany, jsonOf, query, splitExtra, toDate, toDt, tx } from '../db.js'

const CONFIG_KEYS = ['organization', 'businessUnit', 'structure', 'ratedAt', 'labels', 'levels', 'scale', 'evidence', 'scoring', 'scoreNames', 'selfNames', 'reviewed', 'selfAssessmentDeadline', 'testDeadline', 'evaluationDeadline', 'calibrationDeadline']
const NODE_KEYS = ['id', 'type', 'parentId', 'levelId', 'name', 'description', 'jobProfile', 'sourceName', 'critical']
const QUESTION_KEYS = ['id', 'text', 'options', 'correct', 'explanation', 'difficulty', 'topic', 'skillId', 'levelId', 'active']
const COHORT_KEYS = ['id', 'createdAt', 'updatedAt', 'closedAt', 'draft', 'versions']

const VERSION_COLUMNS = ['cohort_id', 'version', 'published_at', 'organization', 'business_unit', 'structure', 'rated_at', 'label_skill', 'label_subskill', 'label_task', 'self_assessment_deadline', 'test_deadline', 'evaluation_deadline', 'calibration_deadline', 'levels', 'scale', 'evidence', 'scoring', 'score_names', 'self_names', 'reviewed', 'extra']
const NODE_COLUMNS = ['cohort_id', 'version', 'id', 'sort_order', 'type', 'parent_id', 'level_id', 'name', 'description', 'job_profile', 'source_name', 'critical', 'extra']
const QUESTION_COLUMNS = ['cohort_id', 'version', 'id', 'sort_order', 'skill_id', 'level_id', 'text', 'option_a', 'option_b', 'option_c', 'option_d', 'correct', 'explanation', 'difficulty', 'topic', 'active', 'extra']

const versionRow = (cohortId, version, publishedAt, state) => {
  const c = state.config ?? {}
  const labels = c.labels ?? {}
  return [
    cohortId, version, toDt(publishedAt), c.organization ?? '', c.businessUnit ?? '', c.structure ?? 'skill-subskill-task', c.ratedAt ?? 'task',
    labels.skill ?? 'Skill', labels.subskill ?? 'Sub-skill', labels.task ?? 'Task',
    toDate(c.selfAssessmentDeadline), toDate(c.testDeadline), toDate(c.evaluationDeadline), toDate(c.calibrationDeadline),
    JSON.stringify(c.levels ?? []), jsonOf(c.scale), jsonOf(c.evidence), jsonOf(c.scoring), jsonOf(c.scoreNames), jsonOf(c.selfNames), jsonOf(c.reviewed),
    splitExtra(c, CONFIG_KEYS),
  ]
}

const nodeRows = (cohortId, version, nodes) =>
  (nodes ?? []).map((n, i) => [cohortId, version, n.id, i, n.type, n.parentId ?? null, n.levelId ?? null, n.name ?? '', n.description ?? '', n.jobProfile ?? null, n.sourceName ?? null, n.critical ? 1 : 0, splitExtra(n, NODE_KEYS)])

const questionRows = (cohortId, version, questions) =>
  (questions ?? []).map((q, i) => {
    const options = Array.isArray(q.options) ? q.options : []
    // Anything other than four options is kept whole in `extra`, so nothing is lost.
    const odd = options.length !== 4
    const extra = { ...JSON.parse(splitExtra(q, QUESTION_KEYS) ?? '{}'), ...(odd ? { options } : {}) }
    return [cohortId, version, q.id, i, q.skillId ?? null, q.levelId ?? null, q.text ?? '', options[0] ?? null, options[1] ?? null, options[2] ?? null, options[3] ?? null, q.correct ?? '', q.explanation ?? '', q.difficulty ?? 'medium', q.topic ?? '', q.active === false ? 0 : 1, Object.keys(extra).length ? JSON.stringify(extra) : null]
  })

/** Writes a cohort in one transaction, replacing whatever was stored for it. */
export async function saveCohort(c) {
  await tx(async (conn) => {
    await conn.query(
      'INSERT INTO cohorts (id, created_at, updated_at, closed_at, extra) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE created_at = VALUES(created_at), updated_at = VALUES(updated_at), closed_at = VALUES(closed_at), extra = VALUES(extra)',
      [c.id, toDt(c.createdAt), toDt(c.updatedAt), toDt(c.closedAt), splitExtra(c, COHORT_KEYS)],
    )
    await conn.query('DELETE FROM cohort_versions WHERE cohort_id = ?', [c.id])
    const states = [[0, null, c.draft], ...(c.versions ?? []).map((v) => [v.version, v.at, v.state])]
    await insertMany(conn, 'cohort_versions', VERSION_COLUMNS, states.map(([n, at, state]) => versionRow(c.id, n, at, state)))
    await insertMany(conn, 'framework_nodes', NODE_COLUMNS, states.flatMap(([n, , state]) => nodeRows(c.id, n, state.nodes)))
    await insertMany(conn, 'questions', QUESTION_COLUMNS, states.flatMap(([n, , state]) => questionRows(c.id, n, state.questions)))
  })
}

// mysql2 already turns JSON columns into values.
const parse = (v) => v

function configOf(v) {
  const extra = parse(v.extra) ?? {}
  const config = {
    ...(v.reviewed != null ? { reviewed: parse(v.reviewed) } : {}),
    organization: v.organization,
    businessUnit: v.business_unit,
    structure: v.structure,
    ratedAt: v.rated_at,
    labels: { skill: v.label_skill, subskill: v.label_subskill, task: v.label_task },
    levels: parse(v.levels),
    ...(v.scale != null ? { scale: parse(v.scale) } : {}),
    ...(v.evidence != null ? { evidence: parse(v.evidence) } : {}),
    ...(v.scoring != null ? { scoring: parse(v.scoring) } : {}),
    ...(v.score_names != null ? { scoreNames: parse(v.score_names) } : {}),
    ...(v.self_names != null ? { selfNames: parse(v.self_names) } : {}),
    selfAssessmentDeadline: fromDate(v.self_assessment_deadline),
    testDeadline: fromDate(v.test_deadline),
    evaluationDeadline: fromDate(v.evaluation_deadline),
    calibrationDeadline: fromDate(v.calibration_deadline),
    ...extra,
  }
  return config
}

const nodeOf = (r) => ({
  id: r.id,
  type: r.type,
  parentId: r.parent_id,
  name: r.name,
  description: r.description ?? '',
  levelId: r.level_id,
  critical: Boolean(r.critical),
  ...(r.job_profile != null ? { jobProfile: r.job_profile } : {}),
  ...(r.source_name != null ? { sourceName: r.source_name } : {}),
  ...(parse(r.extra) ?? {}),
})

function questionOf(r) {
  const extra = parse(r.extra) ?? {}
  const { options: oddOptions, ...rest } = extra
  return {
    id: r.id,
    text: r.text,
    options: oddOptions ?? [r.option_a, r.option_b, r.option_c, r.option_d],
    correct: r.correct,
    explanation: r.explanation ?? '',
    difficulty: r.difficulty,
    topic: r.topic ?? '',
    skillId: r.skill_id,
    levelId: r.level_id,
    active: Boolean(r.active),
    ...rest,
  }
}

/** Loads cohorts in four queries and puts them back together in the shape the rest of the app uses. */
async function loadMany(ids) {
  const where = ids ? 'WHERE cohort_id IN (?)' : ''
  const cohortWhere = ids ? 'WHERE id IN (?)' : ''
  const args = ids ? [ids] : []
  if (ids && !ids.length) return []
  const [cohorts, versions, nodes, questions] = await Promise.all([
    query(`SELECT * FROM cohorts ${cohortWhere} ORDER BY created_at, id`, args),
    query(`SELECT * FROM cohort_versions ${where} ORDER BY cohort_id, version`, args),
    query(`SELECT * FROM framework_nodes ${where} ORDER BY cohort_id, version, sort_order`, args),
    query(`SELECT * FROM questions ${where} ORDER BY cohort_id, version, sort_order`, args),
  ])
  const group = (rows) => {
    const m = new Map()
    for (const r of rows) {
      const k = `${r.cohort_id}|${r.version}`
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(r)
    }
    return m
  }
  const nodesBy = group(nodes)
  const questionsBy = group(questions)
  const stateOf = (v) => ({ config: configOf(v), nodes: (nodesBy.get(`${v.cohort_id}|${v.version}`) ?? []).map(nodeOf), questions: (questionsBy.get(`${v.cohort_id}|${v.version}`) ?? []).map(questionOf) })
  return cohorts.map((c) => {
    const mine = versions.filter((v) => v.cohort_id === c.id)
    const draft = mine.find((v) => v.version === 0)
    return {
      id: c.id,
      createdAt: fromDt(c.created_at),
      updatedAt: fromDt(c.updated_at),
      draft: draft ? stateOf(draft) : { config: {}, nodes: [], questions: [] },
      versions: mine.filter((v) => v.version > 0).map((v) => ({ version: v.version, at: fromDt(v.published_at), state: stateOf(v) })),
      closedAt: fromDt(c.closed_at),
      ...(parse(c.extra) ?? {}),
    }
  })
}

export const listAllCohorts = () => loadMany(null)
export const loadCohortRow = async (id) => (await loadMany([id]))[0] ?? null
export const cohortIds = async () => (await query('SELECT id FROM cohorts')).map((r) => r.id)
export const deleteCohortRow = (id) => query('DELETE FROM cohorts WHERE id = ?', [id])
