// Teams, job profiles, skill clusters and employees.
//
//   team          = one or more business units across one or more locations
//   team          -> the job profiles it can have (its employees' picklist)
//   job profile   -> the skill clusters it carries (what its people are assessed on)
//   employee      -> a business unit and location (which decide the team), one job profile out of that team's list, one manager
//
// Rules that hold everywhere below:
//   - A business unit + location pair belongs to one team at most, so everyone's team is decided by theirs. Changing
//     what a team covers moves people in and out of it.
//   - A job profile that the person's team doesn't have is never kept: it is cleared, and the tag reads "not assigned".
//   - A person's clusters always follow their job profile. A cluster they have never had starts at Basic; one they have
//     had before (including one shared by the old and new job profile) keeps the level they reached.
//   - Nothing about the past is deleted: a cluster that no longer applies goes inactive, and every change is logged.
//   - The skip manager is not stored. It is the manager's manager in the employee table.
import { query, tx, toDt, fromDt } from '../db.js'

export const PROFICIENCY = ['Basic', 'Intermediate', 'Advanced']

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true })
const now = () => toDt(new Date().toISOString())
const rows = async (conn, sql, params) => (await conn.query(sql, params))[0]
const one = async (conn, sql, params) => (await rows(conn, sql, params))[0] ?? null

const clean = (value, what, max = 160) => {
  const text = String(value ?? '').trim().replace(/\s+/g, ' ')
  if (!text) throw fail(400, `${what} is required`)
  if (text.length > max) throw fail(400, `${what} is too long`)
  return text
}
const cleanList = (list, what) => {
  if (!Array.isArray(list)) throw fail(400, `${what} must be a list`)
  const seen = new Map()
  for (const v of list) {
    const name = clean(v, what)
    seen.set(name.toLowerCase(), name)
  }
  return [...seen.values()]
}

/* ------------------------------ named lists ------------------------------ */

const LISTS = {
  businessUnits: { table: 'org_business_units', what: 'Business unit', max: 120 },
  locations: { table: 'org_locations', what: 'Location', max: 120 },
  jobProfiles: { table: 'org_job_profiles', what: 'Job profile', max: 160 },
  skillClusters: { table: 'org_skill_clusters', what: 'Skill cluster', max: 190 },
}

/** The id for a name in one of the lists, adding it if it isn't there yet (names match regardless of case). */
async function idFor(conn, list, value, cache) {
  const { table, what, max } = LISTS[list]
  const name = clean(value, what, max)
  const key = `${list}:${name.toLowerCase()}`
  if (cache?.has(key)) return cache.get(key)
  await conn.query(`INSERT IGNORE INTO ${table} (name) VALUES (?)`, [name])
  const id = (await one(conn, `SELECT id FROM ${table} WHERE name = ?`, [name])).id
  cache?.set(key, id)
  return id
}

export async function picklists() {
  const out = {}
  for (const [key, { table }] of Object.entries(LISTS)) out[key] = await query(`SELECT id, name FROM ${table} ORDER BY name`)
  return out
}

export const addToList = (list, name) => {
  if (!LISTS[list]) throw fail(404, 'Unknown list')
  return tx(async (conn) => ({ id: await idFor(conn, list, name) }))
}

/* ------------------------------ cluster assignment ------------------------------ */

const log = (conn, ticketId, event, detail) => conn.query('INSERT INTO org_employee_history (ticket_id, at, event, detail) VALUES (?, ?, ?, ?)', [ticketId, now(), event, JSON.stringify(detail)])

/** Brings one person's clusters in line with their job profile. Safe to call after any change. */
async function syncClusters(conn, ticketId) {
  const wanted = await rows(
    conn,
    `SELECT c.id, c.name FROM org_employees e
       JOIN org_job_profile_clusters m ON m.job_profile_id = e.job_profile_id
       JOIN org_skill_clusters c ON c.id = m.cluster_id
     WHERE e.ticket_id = ?`,
    [ticketId],
  )
  const held = await rows(conn, 'SELECT ec.cluster_id AS id, c.name, ec.proficiency, ec.active FROM org_employee_clusters ec JOIN org_skill_clusters c ON c.id = ec.cluster_id WHERE ec.ticket_id = ?', [ticketId])
  const heldById = new Map(held.map((h) => [h.id, h]))
  const wantedIds = new Set(wanted.map((w) => w.id))

  for (const h of held) {
    if (!h.active || wantedIds.has(h.id)) continue
    await conn.query('UPDATE org_employee_clusters SET active = 0, updated_at = ? WHERE ticket_id = ? AND cluster_id = ?', [now(), ticketId, h.id])
    await log(conn, ticketId, 'cluster_ended', { cluster: h.name, level: PROFICIENCY[h.proficiency - 1] })
  }
  for (const w of wanted) {
    const h = heldById.get(w.id)
    if (!h) {
      await conn.query('INSERT INTO org_employee_clusters (ticket_id, cluster_id, proficiency, active, first_assigned_at, updated_at) VALUES (?, ?, 1, 1, ?, ?)', [ticketId, w.id, now(), now()])
      await log(conn, ticketId, 'cluster_assigned', { cluster: w.name, level: PROFICIENCY[0] })
    } else if (!h.active) {
      await conn.query('UPDATE org_employee_clusters SET active = 1, updated_at = ? WHERE ticket_id = ? AND cluster_id = ?', [now(), ticketId, w.id])
      await log(conn, ticketId, 'cluster_resumed', { cluster: w.name, level: PROFICIENCY[h.proficiency - 1] })
    }
  }
}

const profileName = async (conn, id) => (id ? ((await one(conn, 'SELECT name FROM org_job_profiles WHERE id = ?', [id]))?.name ?? null) : null)
const COVERAGE =
  'SELECT c.team_id, b.id AS unit_id, b.name AS unit, l.id AS location_id, l.name AS location FROM org_team_coverage c JOIN org_business_units b ON b.id = c.business_unit_id JOIN org_locations l ON l.id = c.location_id'

/** Teams from their coverage rows: { id, name: 'Sales - Delhi, Pune', businessUnits, locations }. */
function teamsFrom(coverage) {
  const teams = new Map()
  for (const r of coverage) {
    const t = teams.get(r.team_id) ?? { units: new Set(), locations: new Set() }
    t.units.add(r.unit)
    t.locations.add(r.location)
    teams.set(r.team_id, t)
  }
  return new Map(
    [...teams].map(([id, t]) => {
      const businessUnits = [...t.units].sort()
      const locations = [...t.locations].sort()
      return [id, { id, name: `${businessUnits.join(', ')} - ${locations.join(', ')}`, businessUnits, locations }]
    }),
  )
}

const teamName = async (conn, id) => (id ? (teamsFrom(await rows(conn, `${COVERAGE} WHERE c.team_id = ?`, [id])).get(id)?.name ?? null) : null)

async function setJobProfile(conn, ticketId, fromId, toId) {
  if ((fromId ?? null) === (toId ?? null)) return
  await conn.query('UPDATE org_employees SET job_profile_id = ?, updated_at = ? WHERE ticket_id = ?', [toId, now(), ticketId])
  await log(conn, ticketId, 'job_profile_changed', { from: await profileName(conn, fromId), to: await profileName(conn, toId) })
}

const teamHas = async (conn, teamId, profileId) => Boolean(teamId && profileId && (await one(conn, 'SELECT 1 AS ok FROM org_team_job_profiles WHERE team_id = ? AND job_profile_id = ?', [teamId, profileId])))

/** Clears job profiles a team no longer offers, for everyone in these rows, and re-syncs their clusters. */
async function dropInvalidProfiles(conn, people) {
  for (const p of people) {
    if (p.job_profile_id && !(await teamHas(conn, p.team_id, p.job_profile_id))) await setJobProfile(conn, p.ticket_id, p.job_profile_id, null)
    await syncClusters(conn, p.ticket_id)
  }
}

const peopleIn = (conn, where, params) => rows(conn, `SELECT ticket_id, team_id, job_profile_id FROM org_employees WHERE ${where}`, params)

const teamFor = async (conn, unitId, locationId) =>
  unitId && locationId ? ((await one(conn, 'SELECT team_id FROM org_team_coverage WHERE business_unit_id = ? AND location_id = ?', [unitId, locationId]))?.team_id ?? null) : null

/** Moves one person to another team (or none): logged, and a job profile the new team lacks is cleared. */
async function moveToTeam(conn, ticketId, fromId, fromName, toId) {
  await conn.query('UPDATE org_employees SET team_id = ?, updated_at = ? WHERE ticket_id = ?', [toId, now(), ticketId])
  if (fromId) await log(conn, ticketId, 'team_changed', { from: fromName, to: await teamName(conn, toId) })
  const { job_profile_id: profile } = await one(conn, 'SELECT job_profile_id FROM org_employees WHERE ticket_id = ?', [ticketId])
  if (profile && !(await teamHas(conn, toId, profile))) await setJobProfile(conn, ticketId, profile, null)
}

/** After what teams cover has changed: puts everyone in the team that now covers them. `names` are the team names from before. */
async function regroup(conn, names) {
  const moved = await rows(
    conn,
    `SELECT e.ticket_id, e.team_id, c.team_id AS next FROM org_employees e
     LEFT JOIN org_team_coverage c ON c.business_unit_id = e.business_unit_id AND c.location_id = e.location_id
     WHERE NOT (e.team_id <=> c.team_id)`,
  )
  for (const p of moved) {
    await moveToTeam(conn, p.ticket_id, p.team_id, names.get(p.team_id)?.name ?? null, p.next)
    await syncClusters(conn, p.ticket_id)
  }
}

const teamNames = async (conn) => teamsFrom(await rows(conn, COVERAGE))

/* ------------------------------ teams ------------------------------ */

export async function listTeams() {
  const teams = teamsFrom(await query(COVERAGE))
  const counts = new Map((await query('SELECT team_id, COUNT(*) AS n FROM org_employees WHERE team_id IS NOT NULL GROUP BY team_id')).map((r) => [r.team_id, r.n]))
  const links = await query('SELECT tp.team_id, p.id, p.name FROM org_team_job_profiles tp JOIN org_job_profiles p ON p.id = tp.job_profile_id ORDER BY p.name')
  return [...teams.values()]
    .map((t) => ({ ...t, employees: counts.get(t.id) ?? 0, jobProfiles: links.filter((l) => l.team_id === t.id).map(({ id, name }) => ({ id, name })) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

async function setTeamProfiles(conn, teamId, names) {
  const ids = []
  for (const n of names) ids.push(await idFor(conn, 'jobProfiles', n))
  await conn.query('DELETE FROM org_team_job_profiles WHERE team_id = ?', [teamId])
  for (const id of ids) await conn.query('INSERT INTO org_team_job_profiles (team_id, job_profile_id) VALUES (?, ?)', [teamId, id])
}

const namesFor = (list, what) => {
  const names = cleanList(list, what)
  if (!names.length) throw fail(400, `A team needs at least one ${what.toLowerCase()}`)
  return names
}

/** A team covers each of its business units at each of its locations. A pair already in another team is refused. */
async function setCoverage(conn, teamId, units, locations) {
  const unitIds = []
  for (const n of units) unitIds.push(await idFor(conn, 'businessUnits', n))
  const locationIds = []
  for (const n of locations) locationIds.push(await idFor(conn, 'locations', n))
  const [taken] = await rows(conn, `${COVERAGE} WHERE c.team_id <> ? AND c.business_unit_id IN (?) AND c.location_id IN (?) LIMIT 1`, [teamId, unitIds, locationIds])
  if (taken) throw fail(409, `${taken.unit} at ${taken.location} already belongs to another team`)
  await conn.query('DELETE FROM org_team_coverage WHERE team_id = ?', [teamId])
  await conn.query('INSERT INTO org_team_coverage (business_unit_id, location_id, team_id) VALUES ?', [unitIds.flatMap((u) => locationIds.map((l) => [u, l, teamId]))])
}

export function createTeam({ businessUnits, locations, jobProfiles = [] }) {
  const units = namesFor(businessUnits, 'Business unit')
  const places = namesFor(locations, 'Location')
  const profiles = cleanList(jobProfiles, 'Job profile')
  return tx(async (conn) => {
    const names = await teamNames(conn)
    const [{ insertId }] = await conn.query('INSERT INTO org_teams () VALUES ()')
    await setCoverage(conn, insertId, units, places)
    await setTeamProfiles(conn, insertId, profiles)
    await regroup(conn, names)
    return { id: insertId }
  })
}

/**
 * Changes what a team covers or which job profiles it has. People move in or out as the coverage changes, and anyone
 * whose job profile is no longer offered becomes "not assigned".
 */
export function updateTeam(id, { businessUnits, locations, jobProfiles }) {
  const units = businessUnits === undefined ? undefined : namesFor(businessUnits, 'Business unit')
  const places = locations === undefined ? undefined : namesFor(locations, 'Location')
  const profiles = jobProfiles === undefined ? undefined : cleanList(jobProfiles, 'Job profile')
  return tx(async (conn) => {
    const names = await teamNames(conn)
    const team = names.get(Number(id))
    if (!team) throw fail(404, 'Team not found')
    if (units || places) await setCoverage(conn, team.id, units ?? team.businessUnits, places ?? team.locations)
    if (profiles !== undefined) await setTeamProfiles(conn, team.id, profiles)
    await regroup(conn, names)
    if (profiles !== undefined) await dropInvalidProfiles(conn, await peopleIn(conn, 'team_id = ?', [team.id]))
    return { id: team.id }
  })
}

/** Removes a team. Its people stay in the employee table with no team and no job profile. */
export function deleteTeam(id) {
  return tx(async (conn) => {
    if (!(await one(conn, 'SELECT 1 AS ok FROM org_teams WHERE id = ?', [id]))) throw fail(404, 'Team not found')
    const names = await teamNames(conn)
    await conn.query('DELETE FROM org_team_coverage WHERE team_id = ?', [id])
    await regroup(conn, names)
    await conn.query('DELETE FROM org_teams WHERE id = ?', [id])
    return { ok: true }
  })
}

/* ------------------------------ job profiles and their skill clusters ------------------------------ */

export async function listJobProfiles() {
  const profiles = await query('SELECT id, name FROM org_job_profiles ORDER BY name')
  const links = await query('SELECT m.job_profile_id, c.id, c.name FROM org_job_profile_clusters m JOIN org_skill_clusters c ON c.id = m.cluster_id ORDER BY c.name')
  return profiles.map((p) => ({ ...p, skillClusters: links.filter((l) => l.job_profile_id === p.id).map(({ id, name }) => ({ id, name })) }))
}

/** Sets which skill clusters a job profile carries, and updates everyone who holds that profile. */
export function setProfileClusters(profileId, clusterNames) {
  const names = cleanList(clusterNames, 'Skill cluster')
  return tx(async (conn) => {
    if (!(await one(conn, 'SELECT 1 AS ok FROM org_job_profiles WHERE id = ?', [profileId]))) throw fail(404, 'Job profile not found')
    const ids = []
    for (const n of names) ids.push(await idFor(conn, 'skillClusters', n))
    await conn.query('DELETE FROM org_job_profile_clusters WHERE job_profile_id = ?', [profileId])
    for (const id of ids) await conn.query('INSERT INTO org_job_profile_clusters (job_profile_id, cluster_id) VALUES (?, ?)', [profileId, id])
    for (const p of await peopleIn(conn, 'job_profile_id = ?', [profileId])) await syncClusters(conn, p.ticket_id)
    return { ok: true }
  })
}

export function renameProfile(profileId, value) {
  const name = clean(value, 'Job profile')
  return tx(async (conn) => {
    if (!(await one(conn, 'SELECT 1 AS ok FROM org_job_profiles WHERE id = ?', [profileId]))) throw fail(404, 'Job profile not found')
    const other = await one(conn, 'SELECT id FROM org_job_profiles WHERE name = ?', [name])
    if (other && other.id !== Number(profileId)) throw fail(409, 'Another job profile already has that name')
    await conn.query('UPDATE org_job_profiles SET name = ? WHERE id = ?', [name, profileId])
    return { ok: true }
  })
}

export function deleteProfile(profileId) {
  return tx(async (conn) => {
    if (!(await one(conn, 'SELECT 1 AS ok FROM org_job_profiles WHERE id = ?', [profileId]))) throw fail(404, 'Job profile not found')
    for (const p of await peopleIn(conn, 'job_profile_id = ?', [profileId])) {
      await setJobProfile(conn, p.ticket_id, p.job_profile_id, null)
      await syncClusters(conn, p.ticket_id)
    }
    await conn.query('DELETE FROM org_job_profiles WHERE id = ?', [profileId])
    return { ok: true }
  })
}

/* ------------------------------ employees ------------------------------ */

/**
 * The employee table. `tag` follows the job profile and can't be edited; `skipManager` is the manager's manager in this
 * table; `validJobProfiles` is the picklist for the person's team.
 */
export async function listEmployees({ ticketId, teamId } = {}) {
  const where = []
  const params = []
  if (ticketId) (where.push('e.ticket_id = ?'), params.push(ticketId))
  if (teamId) (where.push('e.team_id = ?'), params.push(teamId))
  const people = await query(
    `SELECT e.ticket_id, e.name, e.level, e.team_id, e.job_profile_id, e.manager_ticket_id, e.email, e.department, e.hire_date, e.company, e.sector, e.function_name, e.manager_name AS given_manager_name, e.manager_email AS given_manager_email, e.buhr_ticket_id, e.buhr_name, e.buhr_email, e.bu_head_ticket_id, e.bu_head_name, e.bu_head_email,
            p.name AS job_profile, b.name AS business_unit, l.name AS location,
            m.name AS manager_name, m.manager_ticket_id AS skip_ticket_id, s.name AS skip_name
     FROM org_employees e
     LEFT JOIN org_business_units b ON b.id = e.business_unit_id
     LEFT JOIN org_locations l ON l.id = e.location_id
     LEFT JOIN org_job_profiles p ON p.id = e.job_profile_id
     LEFT JOIN org_employees m ON m.ticket_id = e.manager_ticket_id
     LEFT JOIN org_employees s ON s.ticket_id = m.manager_ticket_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY e.name, e.ticket_id`,
    params,
  )
  const teams = teamsFrom(await query(COVERAGE))
  const options = await query('SELECT tp.team_id, p.name FROM org_team_job_profiles tp JOIN org_job_profiles p ON p.id = tp.job_profile_id ORDER BY p.name')
  return people.map((r) => {
    // Nobody is their own skip manager, which a loop in the reporting lines would otherwise produce.
    const skip = r.skip_name && r.skip_ticket_id !== r.ticket_id && r.skip_ticket_id !== r.manager_ticket_id
    return {
      ticketId: r.ticket_id,
      name: r.name,
      level: r.level,
      teamId: r.team_id,
      team: teams.get(r.team_id)?.name ?? null,
      businessUnit: r.business_unit,
      location: r.location,
      jobProfile: r.job_profile,
      tag: r.job_profile_id ? 'assigned' : 'not assigned',
      validJobProfiles: options.filter((o) => o.team_id === r.team_id).map((o) => o.name),
      managerTicketId: r.manager_ticket_id,
      manager: r.manager_name || r.given_manager_name || null,
      email: r.email,
      department: r.department,
      hireDate: r.hire_date,
      company: r.company,
      sector: r.sector,
      function: r.function_name,
      managerEmail: r.given_manager_email || null,
      buhrTicketId: r.buhr_ticket_id,
      buhrName: r.buhr_name,
      buhrEmail: r.buhr_email,
      buHeadTicketId: r.bu_head_ticket_id,
      buHeadName: r.bu_head_name,
      buHeadEmail: r.bu_head_email,
      skipManagerTicketId: skip ? r.skip_ticket_id : null,
      skipManager: skip ? r.skip_name : null,
    }
  })
}

/**
 * Adds a person or changes one. Only the fields given are changed. The team follows from business unit + location. A move
 * to a team that doesn't offer their job profile clears it; naming a job profile the team doesn't offer is refused.
 * `conn` is a transaction.
 */
// Contact and reporting details kept as given in the employee directory.
const DETAILS = {"email":["email",190],"department":["department",160],"hireDate":["hire_date",20],"company":["company",160],"sector":["sector",160],"function":["function_name",200],"managerName":["manager_name",160],"managerEmail":["manager_email",190],"buhrTicketId":["buhr_ticket_id",40],"buhrName":["buhr_name",160],"buhrEmail":["buhr_email",190],"buHeadTicketId":["bu_head_ticket_id",40],"buHeadName":["bu_head_name",160],"buHeadEmail":["bu_head_email",190]}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const DETAIL_FIELDS = Object.keys(DETAILS)

async function writeEmployee(conn, ticket, { name, level, businessUnit, location, jobProfile, managerTicketId, ...details }, cache) {
  const ticketId = clean(ticket, 'Ticket ID', 40)
  const before = await one(conn, 'SELECT * FROM org_employees WHERE ticket_id = ?', [ticketId])
  if (!before) await conn.query('INSERT INTO org_employees (ticket_id, name, updated_at) VALUES (?, ?, ?)', [ticketId, clean(name, 'Name'), now()])

  // Everything plain goes in one UPDATE.
  const set = {}
  if (before && name !== undefined) set.name = clean(name, 'Name')
  for (const [key, [column, max]] of Object.entries(DETAILS)) {
    if (details[key] === undefined) continue
    const value = String(details[key] ?? '').trim().slice(0, max)
    if (value && key.toLowerCase().endsWith('email') && !EMAIL.test(value)) throw fail(400, `${value} is not a valid email address`)
    set[column] = value
  }
  if (level !== undefined) set.level = String(level ?? '').trim().slice(0, 60)
  if (managerTicketId !== undefined) {
    const manager = String(managerTicketId ?? '').trim() || null
    if (manager && manager.toLowerCase() === ticketId.toLowerCase()) throw fail(400, 'A person cannot be their own manager')
    set.manager_ticket_id = manager
  }
  let unitId = before?.business_unit_id ?? null
  let locationId = before?.location_id ?? null
  if (businessUnit !== undefined) unitId = businessUnit ? await idFor(conn, 'businessUnits', businessUnit, cache) : null
  if (location !== undefined) locationId = location ? await idFor(conn, 'locations', location, cache) : null
  set.business_unit_id = unitId
  set.location_id = locationId
  set.updated_at = now()
  await conn.query(`UPDATE org_employees SET ${Object.keys(set).map((c) => `${c} = ?`).join(', ')} WHERE ticket_id = ?`, [...Object.values(set), ticketId])

  const team = await teamFor(conn, unitId, locationId)
  const was = before?.team_id ?? null
  if (team !== was) await moveToTeam(conn, ticketId, was, await teamName(conn, was), team)
  const profile = (await one(conn, 'SELECT job_profile_id FROM org_employees WHERE ticket_id = ?', [ticketId])).job_profile_id
  if (jobProfile !== undefined) {
    let next = null
    if (jobProfile) {
      next = (await one(conn, 'SELECT id FROM org_job_profiles WHERE name = ?', [String(jobProfile).trim()]))?.id ?? null
      if (!next || !(await teamHas(conn, team, next))) throw fail(400, `"${jobProfile}" is not a job profile of this person's team`)
    }
    await setJobProfile(conn, ticketId, profile, next)
  }
  await syncClusters(conn, ticketId)
  return { ticketId, created: !before }
}

export const saveEmployee = (ticketId, fields) => tx((conn) => writeEmployee(conn, ticketId, fields ?? {}))

export async function deleteEmployee(ticketId) {
  const { affectedRows } = await query('DELETE FROM org_employees WHERE ticket_id = ?', [ticketId])
  if (!affectedRows) throw fail(404, 'Employee not found')
  return { ok: true }
}

/**
 * Excel upload: rows of { ticketId, name, level, businessUnit, location, jobProfile, managerTicketId }. The team is
 * derived from business unit + location. Where no team covers them yet, the person goes in without one (reported), and
 * joins as soon as a team is set up to cover them. A blank cell leaves that detail as it is. Each row stands alone: a bad
 * one is reported and the rest still go in. A job profile the team doesn't offer is reported and left unassigned.
 */
export async function importEmployees(list, { replace = false, keep = [], sourceId, onProgress } = {}) {
  if (!Array.isArray(list) || !list.length) throw fail(400, 'There are no rows to import')
  if (list.length > 50000) throw fail(400, 'Import at most 50,000 rows at a time')
  const out = { created: 0, updated: 0, removed: 0, errors: [], warnings: [] }
  const managers = new Map()
  const uncovered = new Map()
  const names = new Map()
  // Rows go in 100 at a time in one transaction (committing each separately is slow); a bad row is rolled back alone.
  for (let start = 0; start < list.length; start += 100) {
    await tx(async (conn) => {
      for (let i = start; i < Math.min(start + 100, list.length); i++) {
        const raw = list[i]
        const row = i + 1
        const text = (key) => String(raw?.[key] ?? '').trim()
        await conn.query('SAVEPOINT import_row')
        try {
          const fields = {}
          for (const key of ['name', 'level', 'businessUnit', 'location', 'managerTicketId', ...DETAIL_FIELDS]) if (text(key)) fields[key] = text(key)
          const saved = await writeEmployee(conn, text('ticketId'), fields, names)
          const placed = await one(conn, 'SELECT e.team_id, b.name AS unit, l.name AS location FROM org_employees e LEFT JOIN org_business_units b ON b.id = e.business_unit_id LEFT JOIN org_locations l ON l.id = e.location_id WHERE e.ticket_id = ?', [saved.ticketId])
          if (!placed.team_id) {
            const where = placed.unit && placed.location ? `${placed.unit} at ${placed.location}` : 'people missing a business unit or location'
            uncovered.set(where, (uncovered.get(where) ?? 0) + 1)
          }
          if (text('jobProfile')) {
            const person = await one(conn, 'SELECT team_id FROM org_employees WHERE ticket_id = ?', [saved.ticketId])
            const profile = await one(conn, 'SELECT id FROM org_job_profiles WHERE name = ?', [text('jobProfile')])
            if (profile && (await teamHas(conn, person.team_id, profile.id))) await writeEmployee(conn, saved.ticketId, { jobProfile: text('jobProfile') })
            else out.warnings.push(`Row ${row}: "${text('jobProfile')}" is not a job profile of this team, so none was assigned from this row`)
          }
          saved.created ? out.created++ : out.updated++
          onProgress?.(i + 1)
          if (text('managerTicketId')) managers.set(text('managerTicketId').toLowerCase(), text('managerTicketId'))
        } catch (e) {
          if (!e.expose) throw e
          await conn.query('ROLLBACK TO SAVEPOINT import_row')
          names.clear() // ids the failed row created are gone
          out.errors.push(`${text('ticketId') || `row ${row}`}: ${e.message}`)
        }
      }
    })
  }
  // Replacing the directory removes whoever is not in the file. Anyone whose row was refused or held back stays, so a typo never removes a person.
  if (replace) {
    const stay = new Set([...list.map((r) => String(r?.ticketId ?? '').trim().toLowerCase()), ...(Array.isArray(keep) ? keep : []).map((k) => String(k).trim().toLowerCase())])
    const gone = (await query('SELECT ticket_id FROM org_employees')).map((r) => r.ticket_id).filter((id) => !stay.has(id.toLowerCase()))
    for (let i = 0; i < gone.length; i += 500) await query('DELETE FROM org_employees WHERE ticket_id IN (?)', [gone.slice(i, i + 500)])
    out.removed = gone.length
    // Remember which saved upload the directory now comes from.
    if (Number.isInteger(sourceId)) await query('INSERT INTO org_directory_source (id, batch_id, applied_at) VALUES (1, ?, ?) ON DUPLICATE KEY UPDATE batch_id = VALUES(batch_id), applied_at = VALUES(applied_at)', [sourceId, now()])
  }
  for (const [where, n] of uncovered) out.warnings.push(`No team covers ${where}: ${n} ${n === 1 ? 'person has' : 'people have'} no team yet`)
  if (managers.size) {
    const known = new Set((await query('SELECT ticket_id FROM org_employees WHERE ticket_id IN (?)', [[...managers.values()]])).map((r) => r.ticket_id.toLowerCase()))
    for (const [key, id] of managers) if (!known.has(key)) out.warnings.push(`Manager ${id} is not in the employee table, so their reports have no manager name or skip manager`)
  }
  return out
}

/**
 * Imports run in the background: starting one returns at once with an id, and the screen asks how far it has got. A big file
 * therefore never holds a request open, and a page refreshed mid-import doesn't stop it.
 */
const jobs = new Map()
export function startImport(list, opts = {}) {
  if (!Array.isArray(list) || !list.length) throw fail(400, 'There are no rows to import')
  if (list.length > 50000) throw fail(400, 'Import at most 50,000 rows at a time')
  for (const [id, j] of jobs) if (Date.now() - j.at > 3600_000 && j.state !== 'running') jobs.delete(id)
  if ([...jobs.values()].some((j) => j.state === 'running')) throw fail(409, 'Another employee import is still running. Wait for it to finish')
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  const job = { state: 'running', done: 0, total: list.length, at: Date.now() }
  jobs.set(id, job)
  importEmployees(list, { ...opts, onProgress: (n) => (job.done = n) })
    .then((result) => Object.assign(job, { state: 'done', done: job.total, result, at: Date.now() }))
    .catch((e) => Object.assign(job, { state: 'failed', error: e?.expose ? e.message : 'The import failed. Nothing from the failed batch was saved', at: Date.now() }))
  return { jobId: id, total: job.total }
}

export function importStatus(id) {
  const job = jobs.get(id)
  if (!job) throw fail(404, 'That import is no longer on record. Check the employee list to see what was saved')
  const { state, done, total, result, error } = job
  return { state, done, total, ...(result ? { result } : {}), ...(error ? { error } : {}) }
}

/** Excel export: the employee table as CSV, which Excel opens directly. */
export async function exportEmployees() {
  const people = await listEmployees()
  const clusters = await query('SELECT ec.ticket_id, c.name, ec.proficiency FROM org_employee_clusters ec JOIN org_skill_clusters c ON c.id = ec.cluster_id WHERE ec.active = 1 ORDER BY c.name')
  // A cell starting like a formula is quoted so Excel shows it as text.
  const cell = (v) => {
    let s = String(v ?? '')
    if (/^[=+\-@]/.test(s)) s = `'${s}`
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const head = ['Employee Ticket ID', 'Employee Name', 'Hire Date', 'Position Level', 'Company', 'Sector', 'Business Unit', 'Function', 'Department', 'Base Location', 'Employee Email ID', 'Manager Ticket ID', 'Manager Name', 'Manager Email ID', 'BU-Head Name', 'BUHR Ticket ID', 'BU-HR Mapped Name', 'BUHR Email ID', 'Job Profile', 'Tag', 'Skip Manager Ticket ID', 'Skip Manager', 'Skill Clusters']
  const body = people.map((p) => [
    p.ticketId, p.name, p.hireDate, p.level, p.company, p.sector, p.businessUnit, p.function, p.department, p.location, p.email, p.managerTicketId, p.manager, p.managerEmail, p.buHeadName, p.buhrTicketId, p.buhrName, p.buhrEmail, p.jobProfile, p.tag, p.skipManagerTicketId, p.skipManager,
    clusters.filter((c) => c.ticket_id === p.ticketId).map((c) => `${c.name} (${PROFICIENCY[c.proficiency - 1]})`).join('; '),
  ])
  return [head, ...body].map((r) => r.map(cell).join(',')).join('\r\n')
}

/* ------------------------------ skill card ------------------------------ */

/** What a person is assessed on now, what they held before, and the history of how they got there. */
export async function skillCard(ticketId) {
  const [employee] = await listEmployees({ ticketId })
  if (!employee) throw fail(404, 'Employee not found')
  const held = await query('SELECT ec.cluster_id, c.name, ec.proficiency, ec.active, ec.first_assigned_at FROM org_employee_clusters ec JOIN org_skill_clusters c ON c.id = ec.cluster_id WHERE ec.ticket_id = ? ORDER BY c.name', [ticketId])
  const history = await query('SELECT at, event, detail FROM org_employee_history WHERE ticket_id = ? ORDER BY id', [ticketId])
  const view = (h) => ({ id: h.cluster_id, name: h.name, level: PROFICIENCY[h.proficiency - 1], since: fromDt(h.first_assigned_at) })
  return {
    employee,
    current: held.filter((h) => h.active).map(view),
    previous: held.filter((h) => !h.active).map(view),
    history: history.map((h) => ({ at: fromDt(h.at), event: h.event, ...(typeof h.detail === 'string' ? JSON.parse(h.detail) : h.detail) })),
  }
}

/** Records the level someone has reached in a cluster they hold. The assessment flow will call this once it is connected. */
export function setClusterLevel(ticketId, clusterId, level) {
  const proficiency = PROFICIENCY.indexOf(level) + 1
  if (!proficiency) throw fail(400, `Level must be one of ${PROFICIENCY.join(', ')}`)
  return tx(async (conn) => {
    const held = await one(conn, 'SELECT ec.proficiency, c.name FROM org_employee_clusters ec JOIN org_skill_clusters c ON c.id = ec.cluster_id WHERE ec.ticket_id = ? AND ec.cluster_id = ? AND ec.active = 1', [ticketId, clusterId])
    if (!held) throw fail(404, 'This person does not currently hold that skill cluster')
    if (held.proficiency !== proficiency) {
      await conn.query('UPDATE org_employee_clusters SET proficiency = ?, updated_at = ? WHERE ticket_id = ? AND cluster_id = ?', [proficiency, now(), ticketId, clusterId])
      await log(conn, ticketId, 'cluster_level_changed', { cluster: held.name, from: PROFICIENCY[held.proficiency - 1], level })
    }
    return { ok: true }
  })
}
