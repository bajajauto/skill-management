import { buildXlsx, downloadBlob, type Cell } from '../lib/xlsx'
import { STEPS_PER_PERSON, countStatuses, evalState, owes, progressOf, testDone } from './logic'
import type { BuPerson, PublishedBu } from './types'

const SELF = { submitted: 'Submitted', draft: 'In draft', none: 'Not started' }
const EVALUATION = { done: 'Done', progress: 'In progress', none: 'Not started' }
const SKILL = { cleared: 'Cleared', gap: 'Development gap', incomplete: 'Awaiting' }

// Percentages go in as fractions, so Excel shows them as 75% and can still sort and total them.
const percent = (n: number | null | undefined): Cell => ({ percent: n == null ? null : Math.round(n * 100) / 10000 })
const day = (iso: string | undefined) => (iso ? iso.slice(0, 10) : '')

/** Columns before the per-skill blocks: the first two (ID and name) stay in view when scrolling across. */
const FROZEN_COLUMNS = 2

/**
 * One row per person with who they are, the level they are at, how far they are through each part of the cycle,
 * and then a block of columns for every skill: its result, the self score, the manager score and %, and the objective test score and %.
 */
export function exportRows(data: PublishedBu, people: BuPerson[]): Cell[][] {
  const head: Cell[] = [
    'Employee ID', 'Name', 'Email', 'Designation', 'Job profile', 'Job level', 'Function', 'Business unit', 'Location', 'Reporting manager', 'Skip manager', 'Joined', 'Exception',
    'Cycle', 'Framework version', 'Current level',
    'Overall progress', 'Steps done', 'Cycle complete',
    'Self assessment', 'Skills self-rated', 'Objective test', 'Test sections scored', 'Manager evaluation', 'Skills evaluated',
    'Skills cleared', 'Development gaps', 'Awaiting', 'Still to do', 'Last reminded',
    ...data.skills.flatMap((s) => [`${s.name}: result`, `${s.name}: self score`, `${s.name}: manager score`, `${s.name}: manager %`, `${s.name}: objective score`, `${s.name}: test %`]),
  ]
  const body = people.map((p): Cell[] => {
    const e = p.employee
    const { progress, steps, complete } = progressOf(p)
    const counts = countStatuses(p)
    const evaluation = evalState(p)
    const todo = [...owes(p), evaluation !== 'done' && 'manager evaluation'].filter(Boolean).join(', ')
    const version = data.versions.find((v) => v.unit.toLowerCase() === e.businessUnit.toLowerCase())?.version
    return [
      e.employeeId, e.name, e.email, e.designation, e.jobProfile, e.jobLevel, e.function, e.businessUnit, e.location, e.manager, e.skipManager, e.joined, e.exception ?? '',
      data.cycle.name, version == null ? '' : `v${version}`, p.level,
      percent(progress), `${steps} of ${STEPS_PER_PERSON}`, complete ? 'Yes' : 'No',
      SELF[p.self], `${p.selfCount} of ${p.clusters.length}`, testDone(p) ? 'Taken' : 'Not taken', `${p.tests.taken} of ${p.tests.total}`, EVALUATION[evaluation], `${p.validation.done} of ${p.validation.total}`,
      counts.cleared, counts.gap, counts.incomplete, todo || 'Nothing', day(data.reminders[p.id]),
      ...data.skills.flatMap((s): Cell[] => {
        const c = p.clusters.find((x) => x.id === s.id)
        // A skill this person doesn't take (for instance, one already cleared last year) is left blank.
        return c ? [SKILL[c.status], c.self, c.manager, percent(c.managerPct), c.test, percent(c.testPct)] : ['Not assigned', null, null, null, null, null]
      }),
    ]
  })
  return [head, ...body]
}

/** Downloads the progress workbook for these people. */
export function exportPeople(data: PublishedBu, people: BuPerson[], unit: string) {
  const today = new Date().toISOString().slice(0, 10)
  const name = `${data.scope.organization}-${unit}-skills-progress-${today}.xlsx`.toLowerCase().replace(/\s+/g, '-')
  downloadBlob(name, buildXlsx('Skills progress', exportRows(data, people), { freezeColumns: FROZEN_COLUMNS }))
}

/** The business unit a file is named after: the one filtered to, the only one in scope, or all of them. */
export const exportUnit = (data: PublishedBu, filtered: string) => filtered || (data.scope.businessUnits.length === 1 ? data.scope.businessUnits[0] : 'all-units')
