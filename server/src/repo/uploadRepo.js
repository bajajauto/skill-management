import { fromDt, insertMany, query, toDt, tx } from '../db.js'

/** Uploads of a kind are numbered in the order they were saved: version 1 is the first. */
const versionOf = async (conn, kind, id) => (await conn.query('SELECT COUNT(*) AS n FROM upload_batches WHERE kind = ? AND id <= ?', [kind, id]))[0][0].n

/** Keeps an uploaded workbook as it arrived: one batch, and one row per sheet holding its headings and rows. */
export async function saveUpload({ kind, fileName, userId, sheets }) {
  return tx(async (conn) => {
    const records = sheets.reduce((n, s) => n + s.records, 0)
    const [{ insertId }] = await conn.query(
      'INSERT INTO upload_batches (kind, file_name, uploaded_by, uploaded_at, sheet_count, record_count) VALUES (?, ?, ?, ?, ?, ?)',
      [kind, fileName, userId, toDt(new Date().toISOString()), sheets.length, records],
    )
    await insertMany(conn, 'upload_sheets', ['batch_id', 'sheet_order', 'name', 'headers', 'data_rows', 'record_count'], sheets.map((s, i) => [insertId, i, s.name, JSON.stringify(s.headers), JSON.stringify(s.rows), s.records]))
    return { id: insertId, records, version: await versionOf(conn, kind, insertId) }
  })
}

const present = async (id) => (await query('SELECT 1 FROM upload_batches b WHERE b.id = ? AND NOT EXISTS (SELECT 1 FROM upload_removed r WHERE r.batch_id = b.id)', [id])).length > 0

/** Every upload of one kind, newest first (without their rows). Nothing replaces an earlier upload. */
export async function listUploads(kind) {
  // Numbered before deleted ones are left out, so a version keeps its number.
  const rows = await query(
    `SELECT v.*, l.label, f.batch_id IS NOT NULL AS favourite, d.batch_id IS NOT NULL AS is_current
     FROM (SELECT id, kind, file_name, uploaded_by, uploaded_at, sheet_count, record_count, ROW_NUMBER() OVER (ORDER BY id) AS version FROM upload_batches WHERE kind = ?) v
     LEFT JOIN upload_labels l ON l.batch_id = v.id
     LEFT JOIN upload_favourites f ON f.batch_id = v.id
     LEFT JOIN org_directory_source d ON d.batch_id = v.id AND v.kind = 'employees'
     WHERE NOT EXISTS (SELECT 1 FROM upload_removed r WHERE r.batch_id = v.id)
     ORDER BY v.id DESC LIMIT 500`,
    [kind],
  )
  return rows.map((r) => ({ id: r.id, version: Number(r.version), name: r.label ?? null, favourite: Boolean(r.favourite), current: Boolean(r.is_current), kind: r.kind, fileName: r.file_name, uploadedBy: r.uploaded_by, uploadedAt: fromDt(r.uploaded_at), sheets: r.sheet_count, records: r.record_count }))
}

/** Marks or unmarks a version as a favourite. Returns false when there is no such upload. */
export async function setFavourite(id, favourite) {
  if (!(await present(id))) return false
  if (favourite) await query('INSERT IGNORE INTO upload_favourites (batch_id) VALUES (?)', [id])
  else await query('DELETE FROM upload_favourites WHERE batch_id = ?', [id])
  return true
}

/** Deletes a version's contents, name and favourite mark. Cohorts that copied questions from it keep them. */
export async function removeUpload(id) {
  if (!(await present(id))) return false
  await tx(async (conn) => {
    await conn.query('INSERT INTO upload_removed (batch_id, removed_at) VALUES (?, ?)', [id, toDt(new Date().toISOString())])
    for (const table of ['upload_sheets', 'upload_labels', 'upload_favourites']) await conn.query(`DELETE FROM ${table} WHERE batch_id = ?`, [id])
  })
  return true
}

/** One upload with its sheets (headings and rows as they were saved), or null. */
export async function getUpload(id) {
  const [b] = await query('SELECT b.id, b.kind, b.file_name, b.uploaded_by, b.uploaded_at, b.sheet_count, b.record_count, l.label FROM upload_batches b LEFT JOIN upload_labels l ON l.batch_id = b.id WHERE b.id = ?', [id])
  if (!b || !(await present(id))) return null
  const sheets = await query('SELECT name, headers, data_rows, record_count FROM upload_sheets WHERE batch_id = ? ORDER BY sheet_order', [id])
  const [{ n }] = await query('SELECT COUNT(*) AS n FROM upload_batches WHERE kind = ? AND id <= ?', [b.kind, id])
  return {
    id: b.id,
    version: Number(n),
    name: b.label ?? null,
    kind: b.kind,
    fileName: b.file_name,
    uploadedBy: b.uploaded_by,
    uploadedAt: fromDt(b.uploaded_at),
    sheets: sheets.map((s) => ({ name: s.name, headers: typeof s.headers === 'string' ? JSON.parse(s.headers) : s.headers, rows: JSON.parse(s.data_rows), records: s.record_count })),
  }
}

/** Gives an upload a name; an empty name goes back to showing its version number. Returns false when there is no such upload. */
export async function renameUpload(id, name) {
  if (!(await present(id))) return false
  if (!name) await query('DELETE FROM upload_labels WHERE batch_id = ?', [id])
  else await query('INSERT INTO upload_labels (batch_id, label) VALUES (?, ?) ON DUPLICATE KEY UPDATE label = VALUES(label)', [id, name])
  return true
}
