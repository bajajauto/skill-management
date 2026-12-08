// Each cohort has its own assessment cycle, with a start and an end date. After the end date the cohort counts as
// completed. When the same organization and business unit later begins another cycle, what its people did in the old
// one is filed in cycle_archive and they start afresh.
import { query, tx } from '../db.js'
import { findEmployeeDoc, loadCalibrationRecords, loadEvaluations } from '../repo/employeeRepo.js'
import { CYCLE, EMPLOYEES, PEOPLE, profileOf } from './demoEmployee.js'

export const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10) // India time

/** The financial year around today, 1 April to 31 March: what a new cohort starts out with. */
export function financialYear(date = today()) {
  const year = Number(date.slice(0, 4)) - (date.slice(5) < '04-01' ? 1 : 0)
  return { cycleStartDate: `${year}-04-01`, cycleEndDate: `${year + 1}-03-31` }
}

/** What people see about a cycle. It is named after the financial year it starts in. */
export function describeCycle(id, config) {
  const opens = config?.cycleStartDate || CYCLE.opens
  const year = Number(financialYear(opens).cycleStartDate.slice(0, 4)) + 1
  return { id, name: `FY${String(year % 100).padStart(2, '0')} Skills Cycle`, opens, due: config?.cycleEndDate || CYCLE.due }
}

const norm = (s) => String(s ?? '').trim().toLowerCase()

/**
 * Files away what everyone in a business unit did in the cycle that is closing: their results as they stood, for the
 * history screens, along with the answers behind them. `framework` is the closing cycle's.
 */
export async function fileAwayCycle(framework) {
  // Loaded here because history.js works through modules that import this one.
  const { resultOf } = await import('./history.js')
  const closing = framework.cycle.id
  const { organization, businessUnit } = framework.state.config
  const rows = await query('SELECT employee_id FROM employee_assessments UNION SELECT employee_id FROM evaluations UNION SELECT employee_id FROM calibrations')
  const stored = new Set(rows.map((r) => r.employee_id))
  const ids = [...new Set([...stored, ...Object.keys(EMPLOYEES), ...Object.keys(PEOPLE)])].filter((id) => {
    const p = profileOf(id)
    return p && norm(p.organization) === norm(organization) && norm(p.businessUnit) === norm(businessUnit)
  })
  if (!ids.length) return
  const archive = []
  const earlier = []
  for (const id of ids) {
    const result = await resultOf(id, framework)
    const doc = stored.has(id) ? await findEmployeeDoc(id) : null
    archive.push([closing, id, JSON.stringify({ result: result?.record ?? null, self: doc?.self ?? null, reflection: doc?.reflection ?? null, evaluations: await loadEvaluations(id), calibrations: await loadCalibrationRecords(id) })])
    if (result?.earlier) earlier.push([result.earlier.cycleId, id, JSON.stringify({ result: result.earlier })])
  }
  await tx(async (conn) => {
    for (const row of archive) await conn.query('REPLACE INTO cycle_archive (cycle_id, employee_id, data) VALUES (?, ?, ?)', row)
    for (const row of earlier) await conn.query('INSERT IGNORE INTO cycle_archive (cycle_id, employee_id, data) VALUES (?, ?, ?)', row)
    await conn.query("UPDATE employee_assessments SET self_scale = NULL, self_submitted_at = NULL, reflection_proud = '', reflection_focus = '', reflection_support = '', reflection_saved_at = NULL, extra = NULL WHERE employee_id IN (?)", [ids])
    for (const table of ['self_ratings', 'evaluations', 'calibrations']) await conn.query(`DELETE FROM ${table} WHERE employee_id IN (?)`, [ids])
    await conn.query('DELETE FROM reminders WHERE target IN (?)', [ids])
  })
}
