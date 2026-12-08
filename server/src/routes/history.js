import { Router } from 'express'
import { personInBu } from '../lib/buTracking.js'
import { loadCohort } from '../lib/cohorts.js'
import { BUHRS, EMPLOYEES, TEAMS, profileOf, skipReportIds } from '../lib/demoEmployee.js'
import { cohortHistory, historyOf } from '../lib/history.js'
import { isReal, realTeam } from '../lib/realData.js'

export const historyRouter = Router()

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true })
const ADMIN = 'u4' // Demo identity: real authorisation must replace this.

// Your own past results.
historyRouter.get('/me', async (req, res) => {
  const id = req.get('x-user-id')
  if (!id || !(EMPLOYEES[id] || isReal(id))) throw fail(404, 'No employee profile for this account.')
  res.json({ cycles: await historyOf(id, { hideManager: true }) })
})

// Someone else's: for their manager, skip manager, BU HR or a TD admin.
historyRouter.get('/people/:empId', async (req, res) => {
  const viewer = req.get('x-user-id')
  const { empId } = req.params
  const me = EMPLOYEES[viewer]
  const allowed =
    viewer === ADMIN ||
    (TEAMS[viewer] ?? realTeam(viewer) ?? []).includes(empId) ||
    (me && skipReportIds(me.name).includes(empId)) ||
    (BUHRS.includes(viewer) && personInBu(viewer, empId))
  if (!allowed || !profileOf(empId)) throw fail(404, 'You can’t see that person’s history.')
  res.json({ cycles: await historyOf(empId) })
})

// One cohort, cycle by cycle.
historyRouter.get('/cohorts/:cohortId', async (req, res) => {
  if (req.get('x-user-id') !== ADMIN) throw fail(403, 'Only TD admins can track cohorts.')
  const c = await loadCohort(req.params.cohortId)
  if (!c) throw fail(404, 'Cohort not found.')
  const config = (c.versions.at(-1)?.state ?? c.draft).config
  res.json({ cycles: await cohortHistory(config.organization, config.businessUnit) })
})
