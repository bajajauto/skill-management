// Results cycle by cycle: the one running now, any that has ended, and the ones filed away when a new cycle started.
import { query } from '../db.js'
import { clusterStatusOf } from './buTracking.js'
import { latestVersion, listCohorts, statusOf } from './cohorts.js'
import { describeCycle, today } from './cycle.js'
import { CYCLE, EMPLOYEES, PEOPLE, PREVIOUS_CYCLE, percentToScore, profileOf } from './demoEmployee.js'
import { buildSnapshot, loadDoc } from './employeeData.js'

const norm = (s) => String(s ?? '').trim().toLowerCase()
const sameUnit = (a, b) => norm(a?.organization) === norm(b?.organization) && norm(a?.businessUnit) === norm(b?.businessUnit)

export const frameworkOfCohort = (c) => {
  const l = latestVersion(c)
  return { cohortId: c.id, version: l.version, at: l.at, state: l.state, cycle: describeCycle(c.cycleId ?? CYCLE.id, l.state.config) }
}

/**
 * One person's results in the cycle of the framework given, worked out from what is stored now. `earlier` is last
 * year's result where the demo data has one, for the skills the person is taking again.
 */
export async function resultOf(empId, fw, { hideManager = false } = {}) {
  const snap = await buildSnapshot(empId, { fw, hideManager })
  if (!snap.published) return null
  const { organization, businessUnit } = fw.state.config
  const common = { organization, businessUnit, cohortId: fw.cohortId, level: snap.levels.find((l) => l.id === snap.currentLevelId)?.name ?? '' }
  const { reflection } = EMPLOYEES[empId] ? await loadDoc(empId) : {}
  const held = snap.calibration.managerHidden
  const skills = snap.clusters.map((c) => ({
    id: c.id,
    name: c.name,
    self: c.self?.rating ?? null,
    selfComment: c.self?.comment ?? '',
    manager: held || c.manager.status === 'pending' ? null : c.manager.calibrated,
    managerComment: c.manager.comment ?? '',
    notMet: c.tasks.filter((t) => t.managerAnswer === 'no').map((t) => t.name),
    test: c.test.latest?.score ?? null,
    testPct: c.test.latest?.pct ?? null,
    status: held ? 'incomplete' : clusterStatusOf(c, snap.scoring),
  }))
  const record = { ...snap.cycle, cycleId: snap.cycle.id, ...common, managerHeld: held, reflection: reflection?.savedAt ? reflection : null, skills }

  const before = snap.clusters.filter((c) => c.previous.managerPct != null || c.previous.testPct != null)
  const earlier = before.length
    ? {
        cycleId: PREVIOUS_CYCLE.id,
        name: PREVIOUS_CYCLE.name,
        opens: '2025-04-01',
        due: PREVIOUS_CYCLE.closed,
        ...common,
        level: '',
        managerHeld: false,
        reflection: null,
        skills: before.map((c) => {
          const manager = c.previous.managerPct == null ? null : percentToScore(c.previous.managerPct, snap.scoring.manager)
          const test = c.previous.testPct == null ? null : percentToScore(c.previous.testPct, snap.scoring.test)
          const status = clusterStatusOf({ manager: { status: manager == null ? 'pending' : 'calibrated', calibrated: manager }, test: { latest: test == null ? null : { score: test } } }, snap.scoring)
          return { id: c.id, name: c.name, self: null, selfComment: '', manager, managerComment: '', notMet: [], test, testPct: c.previous.testPct, status }
        }),
      }
    : null
  return { record, earlier }
}

/** Every cycle there is a result for, newest first. `state` is current, ended (closed, not yet replaced) or past. */
export async function historyOf(empId, { hideManager = false, cohorts } = {}) {
  const found = new Map()
  const rows = await query('SELECT cycle_id, data FROM cycle_archive WHERE employee_id = ?', [empId])
  for (const r of rows) {
    const result = r.data?.result
    if (result) found.set(r.cycle_id, { ...result, state: 'past' })
  }

  const profile = profileOf(empId)
  // Live cohorts first, so a cycle shared with a closed cohort is read from the one in use.
  const mine = (cohorts ?? (await listCohorts()))
    .filter((c) => latestVersion(c) && sameUnit(latestVersion(c).state.config, profile) && !(latestVersion(c).state.config.cycleStartDate > today()))
    .sort((a, b) => (statusOf(a) === 'live' ? 0 : 1) - (statusOf(b) === 'live' ? 0 : 1))
  for (const c of mine) {
    const fw = frameworkOfCohort(c)
    if (found.has(fw.cycle.id)) continue
    const result = await resultOf(empId, fw, { hideManager })
    if (!result) continue
    found.set(fw.cycle.id, { ...result.record, state: statusOf(c) === 'live' ? 'current' : 'ended' })
    if (result.earlier && !found.has(result.earlier.cycleId)) found.set(result.earlier.cycleId, { ...result.earlier, state: 'past' })
  }
  return [...found.values()].sort((a, b) => String(b.opens).localeCompare(String(a.opens)))
}

/** A business unit's cycles, each with everyone who has a result in it. */
export async function cohortHistory(organization, businessUnit) {
  const unit = { organization, businessUnit }
  const stored = await query('SELECT employee_id FROM employee_assessments UNION SELECT employee_id FROM cycle_archive')
  const ids = [...new Set([...Object.keys(EMPLOYEES), ...Object.keys(PEOPLE), ...stored.map((r) => r.employee_id)])].filter((id) => profileOf(id))
  const cohorts = await listCohorts()
  const cycles = new Map()
  for (const id of ids) {
    const profile = profileOf(id)
    // Someone who has moved on still belongs to the cycles they did here.
    const records = (await historyOf(id, { cohorts })).filter((r) => sameUnit(r, unit))
    for (const record of records) {
      if (!cycles.has(record.cycleId)) cycles.set(record.cycleId, { cycleId: record.cycleId, name: record.name, opens: record.opens, due: record.due, state: record.state, people: [] })
      cycles.get(record.cycleId).people.push({ id, name: profile.name, employeeId: profile.employeeId, record })
    }
  }
  return [...cycles.values()]
    .sort((a, b) => String(b.opens).localeCompare(String(a.opens)))
    .map((c) => ({ ...c, people: c.people.sort((a, b) => a.name.localeCompare(b.name)) }))
}
