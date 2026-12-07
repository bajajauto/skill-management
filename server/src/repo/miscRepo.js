import { fromDt, query, tx, toDt } from '../db.js'

/* ------------------------------ Reminders ------------------------------ */

/** { target: ISO time } of everything this manager or BU HR has reminded. Targets are employee ids, or "mgr:<name>". */
export async function loadReminders(ownerId) {
  const rows = await query('SELECT target, reminded_at FROM reminders WHERE owner_id = ?', [ownerId])
  return Object.fromEntries(rows.map((r) => [r.target, fromDt(r.reminded_at)]))
}

export async function saveReminders(ownerId, targets, at = new Date().toISOString()) {
  if (!targets.length) return
  await query('INSERT INTO reminders (owner_id, target, reminded_at) VALUES ? ON DUPLICATE KEY UPDATE reminded_at = VALUES(reminded_at)', [targets.map((t) => [ownerId, t, toDt(at)])])
}

/* ------------------------------ Skip manager mapping ------------------------------ */

export async function loadSkipMappings() {
  const rows = await query('SELECT * FROM skip_manager_mappings')
  return Object.fromEntries(
    rows.map((r) => [r.employee_id, { skipManager: r.skip_manager ?? undefined, mappedBy: r.mapped_by, mappedAt: fromDt(r.mapped_at), waivedAt: fromDt(r.waived_at), waivedBy: r.waived_by }]),
  )
}

export async function saveSkipMapping(employeeId, m) {
  await query(
    `INSERT INTO skip_manager_mappings (employee_id, skip_manager, mapped_by, mapped_at, waived_at, waived_by) VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE skip_manager = VALUES(skip_manager), mapped_by = VALUES(mapped_by), mapped_at = VALUES(mapped_at), waived_at = VALUES(waived_at), waived_by = VALUES(waived_by)`,
    [employeeId, m.skipManager ?? null, m.mappedBy ?? null, toDt(m.mappedAt), toDt(m.waivedAt), m.waivedBy ?? null],
  )
}

/* ------------------------------ One-time markers ------------------------------ */

export async function hasMeta(name) {
  return (await query('SELECT 1 FROM app_meta WHERE name = ?', [name])).length > 0
}
export const setMeta = (name, value = { at: new Date().toISOString() }) =>
  query('INSERT INTO app_meta (name, value, updated_at) VALUES (?, ?, UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)', [name, JSON.stringify(value)])

export { tx }
