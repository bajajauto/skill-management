// Marking an objective test, whether the person submits it or its time simply runs out.
import { percentToScore } from './demoEmployee.js'

/** The attempt's questions with what was chosen and what was right, in the order they were asked. */
export function review(setup, attempt) {
  const byId = new Map(setup.questions.map((q) => [q.id, q]))
  const skillName = new Map(setup.nodes.filter((n) => n.type === 'skill').map((n) => [n.id, n.name]))
  return attempt.questionIds
    .filter((id) => byId.has(id))
    .map((id) => {
      const q = byId.get(id)
      const chosen = attempt.answers?.[id] ?? null
      return { id, skillId: q.skillId, skill: skillName.get(q.skillId) ?? '', text: q.text, options: q.options, difficulty: q.difficulty, chosen, correct: q.correct, isCorrect: chosen === q.correct, explanation: q.explanation }
    })
}

/** Only A-D answers to questions that are in this attempt. */
export function cleanAnswers(attempt, answers) {
  const asked = new Set(attempt.questionIds)
  return Object.fromEntries(Object.entries(answers ?? {}).filter(([id, a]) => asked.has(id) && ['A', 'B', 'C', 'D'].includes(a)))
}

/** Scores the attempt and marks it submitted. Weighted overall, and per skill so every skill gets its own result. */
export function grade(setup, attempt, answers, more = {}) {
  const { weights, test: bands } = setup.config.scoring
  const clean = cleanAnswers(attempt, answers)
  let earned = 0
  let possible = 0
  let correct = 0
  const per = {}
  for (const q of review(setup, { ...attempt, answers: clean })) {
    const w = weights[q.difficulty] ?? 1
    const s = (per[q.skillId] ??= { earned: 0, possible: 0, correct: 0, total: 0 })
    s.possible += w
    s.total++
    possible += w
    if (q.isCorrect) {
      earned += w
      correct++
      s.earned += w
      s.correct++
    }
  }
  const pct = possible ? (earned / possible) * 100 : 0
  const perSkill = Object.fromEntries(
    Object.entries(per).map(([id, s]) => {
      const p = s.possible ? (s.earned / s.possible) * 100 : 0
      return [id, { pct: p, score: percentToScore(p, bands), correct: s.correct, total: s.total, earned: s.earned, possible: s.possible }]
    }),
  )
  Object.assign(attempt, { answers: clean, status: 'submitted', submittedAt: new Date().toISOString(), pct, score: percentToScore(pct, bands), correct, earned, possible, perSkill, timedOut: false, autoSubmitted: false, ...more })
}
