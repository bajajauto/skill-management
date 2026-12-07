// Everything stored about one employee: self assessment, test attempts, reflection, the manager's evaluation and the
// skip-level calibration. Each save replaces what was stored for that person in one transaction.
import { fromDt, insertMany, jsonOf, query, splitExtra, toDt, tx } from '../db.js'

// mysql2 already turns JSON columns into values.
const parse = (v) => v
const group = (rows, key) => {
  const m = new Map()
  for (const r of rows) {
    const k = r[key]
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(r)
  }
  return m
}

/* ------------------------- Self assessment, tests, reflection ------------------------- */

const DOC_KEYS = ['currentLevelId', 'self', 'attempts', 'reflection']
const SELF_KEYS = ['ratings', 'submittedAt', 'scale']
const RATING_KEYS = ['rating', 'comment']
const REFLECTION_KEYS = ['proud', 'focus', 'support', 'savedAt']
const ATTEMPT_KEYS = ['id', 'levelId', 'cycleId', 'cohortId', 'version', 'skillId', 'status', 'startedAt', 'submittedAt', 'pct', 'score', 'correct', 'earned', 'possible', 'timedOut', 'autoSubmitted', 'questionIds', 'answers', 'violations', 'perSkill']
const SKILL_RESULT_KEYS = ['pct', 'score', 'correct', 'total', 'earned', 'possible']

/** The stored document for a person, or null if nothing has been saved for them yet. */
export async function findEmployeeDoc(id) {
  const [rows, ratings, attempts] = await Promise.all([
    query('SELECT * FROM employee_assessments WHERE employee_id = ?', [id]),
    query('SELECT * FROM self_ratings WHERE employee_id = ? ORDER BY skill_id', [id]),
    query('SELECT * FROM test_attempts WHERE employee_id = ? ORDER BY seq', [id]),
  ])
  const r = rows[0]
  if (!r) return null
  const [questions, skills, violations] = attempts.length
    ? await Promise.all([
        query('SELECT * FROM test_attempt_questions WHERE employee_id = ? ORDER BY attempt_id, position', [id]),
        query('SELECT * FROM test_attempt_skills WHERE employee_id = ?', [id]),
        query('SELECT * FROM test_attempt_violations WHERE employee_id = ? ORDER BY attempt_id, seq', [id]),
      ])
    : [[], [], []]
  const qBy = group(questions, 'attempt_id')
  const sBy = group(skills, 'attempt_id')
  const vBy = group(violations, 'attempt_id')
  const num = (v) => (v == null ? undefined : v)

  return {
    currentLevelId: r.current_level_id,
    self: {
      ratings: Object.fromEntries(ratings.map((x) => [x.skill_id, { rating: x.rating, comment: x.comment ?? '', ...(parse(x.extra) ?? {}) }])),
      submittedAt: fromDt(r.self_submitted_at),
      ...(r.self_scale != null ? { scale: r.self_scale } : {}),
      ...(parse(r.extra)?.self ?? {}),
    },
    attempts: attempts.map((a) => {
      const qs = qBy.get(a.id) ?? []
      const answers = Object.fromEntries(qs.filter((q) => q.chosen != null).map((q) => [q.question_id, q.chosen]))
      const extra = parse(a.extra) ?? {}
      const { answersExtra, ...rest } = extra
      const per = sBy.get(a.id)
      return {
        id: a.id,
        levelId: a.level_id,
        cycleId: a.cycle_id,
        ...(a.cohort_id != null ? { cohortId: a.cohort_id } : {}),
        ...(a.version != null ? { version: a.version } : {}),
        ...(a.skill_id != null ? { skillId: a.skill_id } : {}),
        questionIds: qs.map((q) => q.question_id),
        ...(a.started_at ? { startedAt: fromDt(a.started_at) } : {}),
        status: a.status,
        timedOut: Boolean(a.timed_out),
        ...(Object.keys(answers).length || a.status === 'submitted' ? { answers: { ...answers, ...(answersExtra ?? {}) } } : {}),
        ...(a.submitted_at ? { submittedAt: fromDt(a.submitted_at) } : {}),
        ...(a.pct != null ? { pct: a.pct } : {}),
        ...(a.score != null ? { score: a.score } : {}),
        ...(a.correct != null ? { correct: a.correct } : {}),
        ...(a.earned != null ? { earned: a.earned } : {}),
        ...(a.possible != null ? { possible: a.possible } : {}),
        ...(per ? { perSkill: Object.fromEntries(per.map((s) => [s.skill_id, { pct: s.pct, score: s.score, correct: s.correct, total: s.total, earned: s.earned, possible: s.possible }])) } : {}),
        ...((vBy.get(a.id) ?? []).length ? { violations: vBy.get(a.id).map((v) => ({ type: v.type, at: fromDt(v.at) })) } : {}),
        autoSubmitted: Boolean(a.auto_submitted),
        ...rest,
      }
    }),
    reflection: { proud: r.reflection_proud ?? '', focus: r.reflection_focus ?? '', support: r.reflection_support ?? '', savedAt: fromDt(r.reflection_saved_at), ...(parse(r.extra)?.reflection ?? {}) },
    ...(parse(r.extra)?.doc ?? {}),
  }
}

export async function saveEmployeeDoc(id, doc) {
  const self = doc.self ?? {}
  const reflection = doc.reflection ?? {}
  const docExtra = splitExtra(doc, DOC_KEYS)
  const reflectionExtra = splitExtra(reflection, REFLECTION_KEYS)
  const extra = docExtra || reflectionExtra ? JSON.stringify({ ...(docExtra ? { doc: JSON.parse(docExtra) } : {}), ...(reflectionExtra ? { reflection: JSON.parse(reflectionExtra) } : {}), ...(splitExtra(self, SELF_KEYS) ? { self: JSON.parse(splitExtra(self, SELF_KEYS)) } : {}) }) : null
  await tx(async (conn) => {
    await conn.query(
      `INSERT INTO employee_assessments (employee_id, current_level_id, self_scale, self_submitted_at, reflection_proud, reflection_focus, reflection_support, reflection_saved_at, extra)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE current_level_id = VALUES(current_level_id), self_scale = VALUES(self_scale), self_submitted_at = VALUES(self_submitted_at), reflection_proud = VALUES(reflection_proud),
         reflection_focus = VALUES(reflection_focus), reflection_support = VALUES(reflection_support), reflection_saved_at = VALUES(reflection_saved_at), extra = VALUES(extra)`,
      [id, doc.currentLevelId ?? null, self.scale ?? null, toDt(self.submittedAt), reflection.proud ?? '', reflection.focus ?? '', reflection.support ?? '', toDt(reflection.savedAt), extra],
    )
    await conn.query('DELETE FROM self_ratings WHERE employee_id = ?', [id])
    await conn.query('DELETE FROM test_attempts WHERE employee_id = ?', [id])
    await insertMany(conn, 'self_ratings', ['employee_id', 'skill_id', 'rating', 'comment', 'extra'], Object.entries(self.ratings ?? {}).map(([skillId, r]) => [id, skillId, r.rating, r.comment ?? '', splitExtra(r, RATING_KEYS)]))

    const attempts = doc.attempts ?? []
    await insertMany(
      conn,
      'test_attempts',
      ['id', 'employee_id', 'seq', 'level_id', 'cycle_id', 'cohort_id', 'version', 'skill_id', 'status', 'started_at', 'submitted_at', 'pct', 'score', 'correct', 'earned', 'possible', 'timed_out', 'auto_submitted', 'extra'],
      attempts.map((a, i) => {
        // Answers to questions that aren't in the attempt's own list can't go in a row of their own; they stay in `extra`.
        const listed = new Set(a.questionIds ?? [])
        const stray = Object.fromEntries(Object.entries(a.answers ?? {}).filter(([q]) => !listed.has(q)))
        const extra = { ...JSON.parse(splitExtra(a, ATTEMPT_KEYS) ?? '{}'), ...(Object.keys(stray).length ? { answersExtra: stray } : {}) }
        return [a.id, id, i, a.levelId ?? null, a.cycleId ?? null, a.cohortId ?? null, a.version ?? null, a.skillId ?? null, a.status, toDt(a.startedAt), toDt(a.submittedAt), a.pct ?? null, a.score ?? null, a.correct ?? null, a.earned ?? null, a.possible ?? null, a.timedOut ? 1 : 0, a.autoSubmitted ? 1 : 0, Object.keys(extra).length ? JSON.stringify(extra) : null]
      }),
    )
    await insertMany(conn, 'test_attempt_questions', ['employee_id', 'attempt_id', 'position', 'question_id', 'chosen'], attempts.flatMap((a) => (a.questionIds ?? []).map((q, p) => [id, a.id, p, q, a.answers?.[q] ?? null])))
    await insertMany(conn, 'test_attempt_skills', ['employee_id', 'attempt_id', 'skill_id', 'pct', 'score', 'correct', 'total', 'earned', 'possible'], attempts.flatMap((a) => Object.entries(a.perSkill ?? {}).map(([s, r]) => [id, a.id, s, r.pct ?? null, r.score ?? null, r.correct ?? null, r.total ?? null, r.earned ?? null, r.possible ?? null])))
    await insertMany(conn, 'test_attempt_violations', ['employee_id', 'attempt_id', 'seq', 'type', 'at'], attempts.flatMap((a) => (a.violations ?? []).map((v, s) => [id, a.id, s, v.type, toDt(v.at)])))
  })
}

/* ------------------------------ Manager evaluation ------------------------------ */

const EVAL_KEYS = ['status', 'answers', 'comment', 'at', 'by']

/** { skillId: { status, answers: { taskId: 'yes' | 'no' | 'na' }, comment, at, by } } */
export async function loadEvaluations(empId) {
  const [rows, answers] = await Promise.all([query('SELECT * FROM evaluations WHERE employee_id = ?', [empId]), query('SELECT * FROM evaluation_answers WHERE employee_id = ?', [empId])])
  const by = group(answers, 'skill_id')
  return Object.fromEntries(
    rows.map((r) => [r.skill_id, { status: r.status, answers: Object.fromEntries((by.get(r.skill_id) ?? []).map((a) => [a.task_id, a.answer])), comment: r.comment ?? '', at: fromDt(r.evaluated_at), ...(r.evaluated_by ? { by: r.evaluated_by } : {}), ...(parse(r.extra) ?? {}) }]),
  )
}

export async function saveEvaluations(empId, records) {
  await tx(async (conn) => {
    await conn.query('DELETE FROM evaluations WHERE employee_id = ?', [empId])
    const entries = Object.entries(records ?? {})
    await insertMany(conn, 'evaluations', ['employee_id', 'skill_id', 'status', 'comment', 'evaluated_at', 'evaluated_by', 'extra'], entries.map(([skill, r]) => [empId, skill, r.status, r.comment ?? '', toDt(r.at), r.by ?? null, splitExtra(r, EVAL_KEYS)]))
    await insertMany(conn, 'evaluation_answers', ['employee_id', 'skill_id', 'task_id', 'answer'], entries.flatMap(([skill, r]) => Object.entries(r.answers ?? {}).map(([task, a]) => [empId, skill, task, a])))
  })
}

/* ------------------------------ Skip-level calibration ------------------------------ */

const CAL_KEYS = ['answers', 'reason', 'taskReasons', 'by', 'byName', 'at', 'basedOn']

/** { skillId: { answers, reason, taskReasons, by, byName, at, basedOn } } */
export async function loadCalibrationRecords(empId) {
  const [rows, tasks] = await Promise.all([query('SELECT * FROM calibrations WHERE employee_id = ?', [empId]), query('SELECT * FROM calibration_answers WHERE employee_id = ?', [empId])])
  const by = group(tasks, 'skill_id')
  return Object.fromEntries(
    rows.map((r) => {
      const mine = by.get(r.skill_id) ?? []
      return [
        r.skill_id,
        {
          answers: Object.fromEntries(mine.filter((t) => t.answer != null).map((t) => [t.task_id, t.answer])),
          reason: r.reason ?? '',
          taskReasons: Object.fromEntries(mine.filter((t) => t.task_reason != null).map((t) => [t.task_id, t.task_reason])),
          by: r.by_user,
          byName: r.by_name,
          at: fromDt(r.calibrated_at),
          basedOn: r.based_on,
          ...(parse(r.extra) ?? {}),
        },
      ]
    }),
  )
}

export async function saveCalibrationRecords(empId, records) {
  await tx(async (conn) => {
    await conn.query('DELETE FROM calibrations WHERE employee_id = ?', [empId])
    const entries = Object.entries(records ?? {})
    await insertMany(conn, 'calibrations', ['employee_id', 'skill_id', 'reason', 'by_user', 'by_name', 'calibrated_at', 'based_on', 'extra'], entries.map(([skill, r]) => [empId, skill, r.reason ?? '', r.by ?? null, r.byName ?? null, toDt(r.at), r.basedOn ?? null, splitExtra(r, CAL_KEYS)]))
    await insertMany(
      conn,
      'calibration_answers',
      ['employee_id', 'skill_id', 'task_id', 'answer', 'task_reason'],
      entries.flatMap(([skill, r]) => {
        const tasks = new Set([...Object.keys(r.answers ?? {}), ...Object.keys(r.taskReasons ?? {})])
        return [...tasks].map((t) => [empId, skill, t, r.answers?.[t] ?? null, r.taskReasons?.[t] ?? null])
      }),
    )
  })
}
