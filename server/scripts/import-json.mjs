// Moves the data from the old JSON files (server/data) into MySQL. Safe to run again: it overwrites what it finds.
//   npm run db:import --prefix server            (reads server/data)
//   node scripts/import-json.mjs <data folder>   (reads another folder)
// The imported HRMS people (data/real/people.json) stay as a file; everything else the app stores goes to the database.
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { closePool, ensureSchema } from '../src/db.js'
import { saveCohort } from '../src/repo/cohortRepo.js'
import { saveCalibrationRecords, saveEmployeeDoc, saveEvaluations } from '../src/repo/employeeRepo.js'
import { saveReminders, saveSkipMapping, setMeta } from '../src/repo/miscRepo.js'

const root = process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data')

async function docs(dir) {
  try {
    const names = (await readdir(path.join(root, dir))).filter((f) => f.endsWith('.json'))
    return Promise.all(names.map(async (f) => [f.slice(0, -5), JSON.parse(await readFile(path.join(root, dir, f), 'utf8'))]))
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
}

await ensureSchema()
const counts = {}
const count = (k) => (counts[k] = (counts[k] ?? 0) + 1)

for (const [, c] of await docs('cohorts')) (await saveCohort(c), count('cohorts'))
for (const [id, d] of await docs('employees')) (await saveEmployeeDoc(id, d), count('employee records'))
for (const [id, v] of await docs('validations')) (await saveEvaluations(id, v), count('evaluations'))
for (const [id, v] of await docs('calibrations')) (await saveCalibrationRecords(id, v), count('calibrations'))
for (const [owner, map] of await docs('reminders')) {
  for (const [target, at] of Object.entries(map)) (await saveReminders(owner, [target], at), count('reminders'))
}
for (const [, map] of await docs('buhr')) {
  for (const [id, m] of Object.entries(map)) (await saveSkipMapping(id, m), count('skip manager mappings'))
}
for (const [name, value] of await docs('meta')) (await setMeta(name, value), count('markers'))

console.log('Imported from', root)
console.table(counts)
await closePool()
