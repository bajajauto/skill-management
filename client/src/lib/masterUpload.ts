import readXlsxFile from 'read-excel-file/browser'
import { defaultConfig } from './defaults'
import { QUESTION_TEMPLATE_HEAD, parseQuestionRows, parseSkillRows, readTable, type Row } from './importers'

/**
 * Master upload: one workbook, several sheets, each sheet a different kind of data.
 * This reads and checks the workbook. Where each kind of sheet is written to is added per kind (see KINDS).
 */

export interface SheetTable {
  name: string
  rows: Row[]
  /** Index of the heading row (the first row with two or more filled cells in the first ten). */
  headerRow: number
  headers: string[]
  /** Rows under the heading that are not blank. */
  dataRows: number
}

const str = (v: Row[number]) => (v == null ? '' : String(v).trim())
export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

function tableOf(name: string, all: Row[]): SheetTable {
  const rows = all.filter((r) => r.some((c) => str(c) !== ''))
  let headerRow = rows.findIndex((r, i) => i < 10 && r.filter((c) => str(c) !== '').length >= 2)
  if (headerRow < 0) headerRow = 0
  const headers = (rows[headerRow] ?? []).map(str)
  return { name, rows, headerRow, headers, dataRows: Math.max(0, rows.length - headerRow - 1) }
}

/** Every sheet of an .xlsx workbook, or the one sheet of a .csv. */
export async function readWorkbook(file: File): Promise<SheetTable[]> {
  if (/\.csv$/i.test(file.name)) return [tableOf(file.name.replace(/\.csv$/i, ''), await readTable(file))]
  const sheets = await readXlsxFile(file)
  return sheets.map((s) => tableOf(s.sheet, s.data as Row[]))
}

export interface SheetCheck {
  /** Records that would be brought in from this sheet. */
  records: number
  errors: string[]
  warnings: string[]
}

export interface UploadKind {
  id: string
  label: string
  description: string
  /** What one record is called, singular and plural: 'question', 'questions'. */
  noun: [string, string]
  /** Column headings of the blank template people download for this kind; none until its template is settled. */
  templateHead?: string[]
  /** True when these headings look like this kind of sheet. */
  detect: (headers: Set<string>) => boolean
  /** Reads the sheet the way it will be imported, without saving anything. */
  check: (table: SheetTable) => SheetCheck
}

const has = (h: Set<string>, ...names: string[]) => names.some((n) => h.has(n))

const COURSE_HEADERS = ['course', 'coursename', 'coursetitle', 'coursecode', 'courseid', 'boltcourse', 'boltcoursename', 'boltcoursecode']

/** The kinds of sheet a master upload can hold. More are added here as their templates arrive. */
export const KINDS: UploadKind[] = [
  {
    id: 'questions',
    label: 'Questionnaire',
    noun: ['question', 'questions'],
    description: 'Your question bank for assessments: multiple-choice questions with options, answer key and explanation. Use one sheet per role or skill.',
    templateHead: QUESTION_TEMPLATE_HEAD,
    detect: (h) => has(h, 'questiontext', 'question') && has(h, 'key', 'correctanswer', 'correctanswerabcd', 'correctoption', 'correctoptionabcd', 'optiona'),
    check: (t) => {
      const r = parseQuestionRows(t.rows, { skills: [], config: defaultConfig(), defaultSkillId: null, defaultLevelId: null })
      return { records: r.items.length, errors: r.errors, warnings: r.warnings }
    },
  },
  {
    id: 'skill-mapping',
    label: 'Skill cluster mapping',
    noun: ['skill cluster', 'skill clusters'],
    description: 'How capabilities are organised: each skill cluster with its sub-skills or tasks and the proficiency level they belong to.',
    detect: (h) => has(h, 'skill', 'skillcluster') && has(h, 'subskill', 'task', 'tasks'),
    check: (t) => {
      const r = parseSkillRows(t.rows, defaultConfig(), [])
      return { records: r.items.filter((n) => n.type === 'skill').length, errors: r.errors, warnings: r.warnings }
    },
  },
  {
    id: 'employees',
    label: 'Employee directory',
    noun: ['employee', 'employees'],
    description: 'Your people records in one place: one row per employee, each identified by a unique employee ID.',
    detect: (h) => has(h, 'employeeid', 'empid', 'employeecode', 'empcode', 'personnelnumber', 'pernr'),
    check: (t) => {
      const idCol = t.headers.findIndex((c) => ['employeeid', 'empid', 'employeecode', 'empcode', 'personnelnumber', 'pernr'].includes(norm(c)))
      const out: SheetCheck = { records: 0, errors: [], warnings: [] }
      const seen = new Set<string>()
      t.rows.slice(t.headerRow + 1).forEach((row, i) => {
        const id = str(row[idCol])
        if (!id) return void out.warnings.push(`Row ${t.headerRow + i + 2}: no employee ID, skipped.`)
        if (seen.has(id.toLowerCase())) return void out.warnings.push(`Row ${t.headerRow + i + 2}: employee ID ${id} appears again, skipped.`)
        seen.add(id.toLowerCase())
        out.records++
      })
      if (!out.records) out.errors.push('No employees found under the employee ID column.')
      return out
    },
  },
  {
    id: 'bolt-courses',
    label: 'BOLT course mappings',
    noun: ['course', 'courses'],
    description: 'Learning that closes skill gaps: each BOLT course matched to the skills and proficiency levels it builds.',
    detect: (h) => has(h, ...COURSE_HEADERS),
    check: (t) => {
      const idCol = t.headers.findIndex((c) => COURSE_HEADERS.includes(norm(c)))
      const out: SheetCheck = { records: 0, errors: [], warnings: [] }
      if (idCol < 0) return { ...out, errors: ['Could not find a course name or code column.'] }
      if (!t.headers.some((c) => ['skill', 'skillname', 'skillcluster', 'level', 'proficiencylevel'].includes(norm(c)))) {
        out.warnings.push('No skill or level column found, so courses are not tied to a skill yet.')
      }
      const seen = new Set<string>()
      t.rows.slice(t.headerRow + 1).forEach((row, i) => {
        const line = t.headerRow + i + 2
        if (!str(row[idCol])) return void out.warnings.push(`Row ${line}: no course, skipped.`)
        // A course can appear on several rows when it maps to several skills, so only an identical whole row is a repeat.
        const key = row.map((c) => str(c).toLowerCase()).join('|')
        if (seen.has(key)) return void out.warnings.push(`Row ${line}: repeats an earlier row, skipped.`)
        seen.add(key)
        out.records++
      })
      if (!out.records) out.errors.push('No courses found under the course column.')
      return out
    },
  },
]

export const kindOf = (id: string) => KINDS.find((k) => k.id === id)

/** True when the sheet's headings look like this kind of data. */
export const looksLike = (k: UploadKind, t: SheetTable) => k.detect(new Set(t.headers.map(norm).filter(Boolean)))
