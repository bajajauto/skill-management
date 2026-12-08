import { Router } from 'express'
import { getUpload, listUploads, removeUpload, renameUpload, saveUpload, setFavourite } from '../repo/uploadRepo.js'

export const uploadsRouter = Router()

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true })

// Demo identity: only TD admins upload data. Real authorisation must replace this.
uploadsRouter.use((req, _res, next) => {
  if (req.get('x-user-id') !== 'u4') return next(fail(403, 'Only TD admins can upload data.'))
  req.userId = 'u4'
  next()
})

const KINDS = new Set(['questions', 'skill-mapping', 'employees', 'bolt-courses'])
const MAX_SHEETS = 50
const MAX_ROWS = 200000

uploadsRouter.get('/', async (req, res) => {
  const kind = String(req.query.kind ?? '')
  if (!KINDS.has(kind)) throw fail(400, 'Unknown kind of upload.')
  res.json({ uploads: await listUploads(kind) })
})

uploadsRouter.get('/:id', async (req, res) => {
  const upload = /^\d+$/.test(req.params.id) ? await getUpload(Number(req.params.id)) : null
  if (!upload) throw fail(404, 'Upload not found.')
  res.json({ upload })
})

uploadsRouter.post('/', async (req, res) => {
  const { kind, fileName, sheets } = req.body ?? {}
  if (!KINDS.has(kind)) throw fail(400, 'Unknown kind of upload.')
  if (typeof fileName !== 'string' || !fileName.trim() || fileName.length > 255) throw fail(400, 'The file needs a name.')
  if (!Array.isArray(sheets) || !sheets.length || sheets.length > MAX_SHEETS) throw fail(400, `Send between 1 and ${MAX_SHEETS} sheets.`)
  const clean = sheets.map((s) => {
    const ok = s && typeof s.name === 'string' && s.name && s.name.length <= 120 && Array.isArray(s.headers) && Array.isArray(s.rows) && s.rows.length <= MAX_ROWS && Number.isInteger(s.records) && s.records >= 0
    if (!ok || !s.rows.every(Array.isArray)) throw fail(400, 'A sheet is not in the expected shape.')
    return { name: s.name, headers: s.headers.map((h) => String(h ?? '')), rows: s.rows, records: s.records }
  })
  const saved = await saveUpload({ kind, fileName: fileName.trim(), userId: req.userId, sheets: clean })
  res.status(201).json({ id: saved.id, records: saved.records, version: saved.version })
})

// Names a saved upload (or clears the name with an empty one).
uploadsRouter.patch('/:id', async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : null
  if (name === null || name.length > 120) throw fail(400, 'Enter a name of up to 120 characters.')
  if (!/^\d+$/.test(req.params.id) || !(await renameUpload(Number(req.params.id), name))) throw fail(404, 'Upload not found.')
  res.json({ ok: true, name: name || null })
})

uploadsRouter.put('/:id/favourite', async (req, res) => {
  const { favourite } = req.body ?? {}
  if (typeof favourite !== 'boolean') throw fail(400, 'Say whether it is a favourite.')
  if (!/^\d+$/.test(req.params.id) || !(await setFavourite(Number(req.params.id), favourite))) throw fail(404, 'Upload not found.')
  res.json({ ok: true })
})

uploadsRouter.delete('/:id', async (req, res) => {
  if (!/^\d+$/.test(req.params.id) || !(await removeUpload(Number(req.params.id)))) throw fail(404, 'Upload not found.')
  res.json({ ok: true })
})
