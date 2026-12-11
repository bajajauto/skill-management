// TD admin API over teams, job profiles, skill clusters and employees. The rules live in lib/org.js.
import { Router } from 'express'
import * as org from '../lib/org.js'

export const orgRouter = Router()

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true })

// Demo identity: only TD admins manage the organisation tables. Real authorisation must replace this.
orgRouter.use((req, _res, next) => {
  if (req.get('x-user-id') !== 'u4') return next(fail(403, 'Only TD admins can manage teams and employees'))
  next()
})

const id = (value) => {
  if (!/^\d+$/.test(value)) throw fail(404, 'Not found')
  return Number(value)
}

// Business units, locations, job profiles and skill clusters to pick from.
orgRouter.get('/picklists', async (_req, res) => res.json(await org.picklists()))
orgRouter.post('/picklists/:list', async (req, res) => res.status(201).json(await org.addToList(req.params.list, req.body?.name)))

orgRouter.get('/teams', async (_req, res) => res.json({ teams: await org.listTeams() }))
orgRouter.post('/teams', async (req, res) => res.status(201).json(await org.createTeam(req.body ?? {})))
orgRouter.put('/teams/:id', async (req, res) => res.json(await org.updateTeam(id(req.params.id), req.body ?? {})))
orgRouter.delete('/teams/:id', async (req, res) => res.json(await org.deleteTeam(id(req.params.id))))

orgRouter.get('/job-profiles', async (_req, res) => res.json({ jobProfiles: await org.listJobProfiles() }))
orgRouter.put('/job-profiles/:id', async (req, res) => res.json(await org.renameProfile(id(req.params.id), req.body?.name)))
orgRouter.put('/job-profiles/:id/skill-clusters', async (req, res) => res.json(await org.setProfileClusters(id(req.params.id), req.body?.skillClusters)))
orgRouter.delete('/job-profiles/:id', async (req, res) => res.json(await org.deleteProfile(id(req.params.id))))

orgRouter.get('/employees', async (req, res) => res.json({ employees: await org.listEmployees({ teamId: req.query.teamId ? id(String(req.query.teamId)) : undefined }) }))
orgRouter.get('/employees/export', async (_req, res) => {
  res.attachment('employees.csv').type('text/csv; charset=utf-8').send(`﻿${await org.exportEmployees()}`)
})
orgRouter.post('/employees/import', async (req, res) => res.status(202).json(org.startImport(req.body?.rows, { replace: req.body?.replace === true, keep: req.body?.keep, sourceId: Number.isInteger(req.body?.sourceId) ? req.body.sourceId : undefined })))
orgRouter.get('/employees/import/:jobId', async (req, res) => res.json(org.importStatus(req.params.jobId)))
orgRouter.put('/employees/:ticketId', async (req, res) => {
  const { name, level, businessUnit, location, jobProfile, managerTicketId } = req.body ?? {}
  const details = Object.fromEntries(org.DETAIL_FIELDS.filter((k) => req.body?.[k] !== undefined).map((k) => [k, req.body[k]]))
  res.json(await org.saveEmployee(req.params.ticketId, { name, level, businessUnit, location, jobProfile, managerTicketId, ...details }))
})
orgRouter.delete('/employees/:ticketId', async (req, res) => res.json(await org.deleteEmployee(req.params.ticketId)))

orgRouter.get('/employees/:ticketId/skill-card', async (req, res) => res.json(await org.skillCard(req.params.ticketId)))
orgRouter.put('/employees/:ticketId/skill-clusters/:id', async (req, res) => res.json(await org.setClusterLevel(req.params.ticketId, id(req.params.id), req.body?.level)))
