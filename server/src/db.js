import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'

// Connection settings come from the environment (see .env.example).
export const dbConfig = () => ({
  host: process.env.DB_HOST ?? '127.0.0.1',
  port: Number(process.env.DB_PORT ?? 3306),
  user: process.env.DB_USER ?? 'skills',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'skills_platform',
  // DB_SSL=true for a server that requires TLS. DB_ALLOW_PUBLIC_KEY=true is only for a local server without TLS.
  ...(process.env.DB_SSL === 'true' ? { ssl: { rejectUnauthorized: process.env.DB_SSL_VERIFY !== 'false' } } : {}),
  ...(process.env.DB_ALLOW_PUBLIC_KEY === 'true' ? { allowPublicKeyRetrieval: true } : {}),
})

let pool
export function getPool() {
  pool ??= mysql.createPool({
    ...dbConfig(),
    charset: 'utf8mb4',
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_POOL ?? 10),
    // Dates come back as text, so nothing shifts with the server's time zone. Times are stored in UTC.
    dateStrings: true,
    decimalNumbers: true,
  })
  return pool
}

export async function closePool() {
  await pool?.end()
  pool = undefined
}

export const query = async (sql, params) => (await getPool().query(sql, params))[0]

/** Runs `fn` with one connection inside a transaction: committed if it returns, rolled back if it throws. */
export async function tx(fn) {
  const conn = await getPool().getConnection()
  try {
    await conn.beginTransaction()
    const out = await fn(conn)
    await conn.commit()
    return out
  } catch (e) {
    await conn.rollback()
    throw e
  } finally {
    conn.release()
  }
}

/** INSERT many rows with one statement. `conn` is a connection from tx(), or omit it to use the pool. */
export async function insertMany(conn, table, columns, rows) {
  if (!rows.length) return
  await (conn ?? getPool()).query(`INSERT INTO ${table} (${columns.join(', ')}) VALUES ?`, [rows])
}

/** Creates any missing tables. The schema file is idempotent. */
export async function ensureSchema() {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'db', 'schema.sql')
  const sql = (await readFile(file, 'utf8')).split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')
  for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) await getPool().query(statement)
  await addMissingColumns('org_employees', {"hire_date":"VARCHAR(20) NOT NULL DEFAULT ''","company":"VARCHAR(160) NOT NULL DEFAULT ''","sector":"VARCHAR(160) NOT NULL DEFAULT ''","function_name":"VARCHAR(200) NOT NULL DEFAULT ''","email":"VARCHAR(190) NOT NULL DEFAULT ''","department":"VARCHAR(160) NOT NULL DEFAULT ''","manager_name":"VARCHAR(160) NOT NULL DEFAULT ''","manager_email":"VARCHAR(190) NOT NULL DEFAULT ''","buhr_ticket_id":"VARCHAR(40) NOT NULL DEFAULT ''","buhr_name":"VARCHAR(160) NOT NULL DEFAULT ''","buhr_email":"VARCHAR(190) NOT NULL DEFAULT ''","bu_head_ticket_id":"VARCHAR(40) NOT NULL DEFAULT ''","bu_head_name":"VARCHAR(160) NOT NULL DEFAULT ''","bu_head_email":"VARCHAR(190) NOT NULL DEFAULT ''"})
}

/** CREATE TABLE IF NOT EXISTS leaves an older table as it was, so columns added later are added here. */
async function addMissingColumns(table, columns) {
  const [have] = await getPool().query('SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [table])
  const present = new Set(have.map((r) => r.name))
  for (const [name, type] of Object.entries(columns)) if (!present.has(name)) await getPool().query(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`)
}

/* ------------------------------ value helpers ------------------------------ */

/** An ISO timestamp (or null) as a UTC DATETIME(3) value. */
export const toDt = (iso) => {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 23).replace('T', ' ')
}
/** A DATETIME(3) value back to the ISO string the app uses. */
export const fromDt = (s) => (s ? `${String(s).replace(' ', 'T').slice(0, 23).padEnd(23, '0')}Z` : null)
/** A 'YYYY-MM-DD' string ('' for none) as a DATE value, and back. */
export const toDate = (s) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null)
export const fromDate = (s) => (s ? String(s).slice(0, 10) : '')

/** Splits an object into the keys that have columns and everything else, which goes to the `extra` column as JSON. */
export function splitExtra(obj, known) {
  const rest = Object.fromEntries(Object.entries(obj ?? {}).filter(([k]) => !known.includes(k)))
  return Object.keys(rest).length ? JSON.stringify(rest) : null
}
export const jsonOf = (v) => (v === undefined || v === null ? null : JSON.stringify(v))
