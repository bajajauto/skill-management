import readXlsxFile from 'read-excel-file/browser'
import { defaultConfig } from './defaults'
import type { EmployeeRecord } from '../api'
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

/** One row of a sheet that has something to fix. A row that is left out is not imported; the others are flagged for a second look. */
export interface RowIssue {
  /** The row's number in the sheet, as Excel shows it. */
  line: number
  ticketId: string
  name: string
  problems: string[]
  left: boolean
  row: Row
}

export interface SheetCheck {
  /** Records that would be brought in from this sheet. */
  records: number
  errors: string[]
  warnings: string[]
  /** Rows with problems, where the sheet is checked row by row. */
  issues?: RowIssue[]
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

/** Column headings (lower case, letters and digits only) that each employee field may come under. */
const EMPLOYEE_COLUMNS = {
  ticketId: ['employeeticketid', 'ticketid', 'ticketno', 'ticketnumber', 'employeeid', 'empid', 'employeecode', 'empcode', 'personnelnumber', 'pernr'],
  name: ['employeename', 'name', 'fullname'],
  hireDate: ['hiredate', 'dateofjoining', 'joiningdate', 'doj'],
  level: ['positionlevel', 'level', 'joblevel', 'grade'],
  company: ['company', 'legalentity'],
  sector: ['sector'],
  businessUnit: ['businessunit', 'bu'],
  function: ['function'],
  department: ['department', 'dept'],
  location: ['baselocation', 'location', 'plantlocation', 'worklocation'],
  email: ['employeeemailid', 'email', 'emailid', 'emailaddress', 'employeeemail', 'mail'],
  managerTicketId: ['managerticketid', 'managerticketno', 'managerid', 'manageremployeeid', 'managercode'],
  managerName: ['managername'],
  managerEmail: ['manageremailid', 'manageremail', 'manageremailaddress'],
  buHeadName: ['buheadname'],
  buhrTicketId: ['buhrticketid', 'buhrticketno', 'buhrid', 'buhremployeeid'],
  buhrName: ['buhrmappedname', 'buhrname'],
  buhrEmail: ['buhremailid', 'buhremail', 'buhremailaddress'],
} as const
export type EmployeeField = keyof typeof EMPLOYEE_COLUMNS
/** How each column is headed in the template, in its order. It follows the employee dump. */
export const EMPLOYEE_LABELS: Record<EmployeeField, string> = {
  ticketId: 'Employee Ticket ID',
  name: 'Employee Name',
  hireDate: 'Hire Date',
  level: 'Position Level',
  company: 'Company',
  sector: 'Sector',
  businessUnit: 'Business Unit',
  function: 'Function',
  department: 'Department',
  location: 'Base Location',
  email: 'Employee Email ID',
  managerTicketId: 'Manager Ticket ID',
  managerName: 'Manager Name',
  managerEmail: 'Manager Email ID',
  buHeadName: 'BU-Head Name',
  buhrTicketId: 'BUHR Ticket ID',
  buhrName: 'BU-HR Mapped Name',
  buhrEmail: 'BUHR Email ID',
}
export const EMPLOYEE_FIELDS = Object.keys(EMPLOYEE_COLUMNS) as EmployeeField[]
export const EMPLOYEE_TEMPLATE_HEAD = EMPLOYEE_FIELDS.map((f) => EMPLOYEE_LABELS[f])

/** A date cell as yyyy-mm-dd, whether the sheet holds a real date, an Excel serial number or text. */
function dateText(v: Row[number]): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  const n = typeof v === 'number' ? v : /^\d{5}$/.test(str(v)) ? Number(v) : NaN
  if (!Number.isNaN(n) && n > 20000 && n < 80000) return new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10)
  return str(v)
}

const columnOf = (t: SheetTable, field: EmployeeField) => t.headers.findIndex((c) => (EMPLOYEE_COLUMNS[field] as readonly string[]).includes(norm(c)))

const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DATE_OK = /^\d{4}-\d{2}-\d{2}$/
/** What has to be filled in for someone to be placed in a team and reached. */
const REQUIRED: EmployeeField[] = ['ticketId', 'name', 'level', 'businessUnit', 'department', 'location', 'email']

/** What is wrong with one person's details, as plain sentences. The same rules apply to a sheet row and to the form. */
export function employeeProblems(r: Partial<Record<EmployeeField, string>>): string[] {
  const out: string[] = []
  const missing = REQUIRED.filter((f) => !(r[f] ?? '').trim())
  if (missing.length) out.push(`Missing ${missing.map((f) => EMPLOYEE_LABELS[f]).join(', ')}`)
  for (const f of ['email', 'managerEmail', 'buhrEmail'] as const) {
    const v = (r[f] ?? '').trim()
    if (v && !EMAIL_OK.test(v)) out.push(`${EMPLOYEE_LABELS[f]} "${v}" is not a valid email address`)
  }
  const hire = (r.hireDate ?? '').trim()
  if (hire && !DATE_OK.test(hire)) out.push(`Hire Date "${hire}" is not a date`)
  const id = (r.ticketId ?? '').trim().toLowerCase()
  if (id && id === (r.managerTicketId ?? '').trim().toLowerCase()) out.push('Manager Ticket ID is the same as the employee’s own')
  return out
}

export interface EmployeeRead {
  /** The people who can be brought in. */
  records: EmployeeRecord[]
  /** Every row with something to fix; `left` ones are not in `records`. */
  issues: RowIssue[]
  /** Columns the sheet doesn't have. */
  missing: EmployeeField[]
  /** Rows with a person on them, good or not. */
  rows: number
}

/** Reads an employee directory sheet row by row: who can be brought in, and which rows to fix or look at again. */
export function readEmployees(t: SheetTable): EmployeeRead {
  const col = Object.fromEntries(EMPLOYEE_FIELDS.map((f) => [f, columnOf(t, f)])) as Record<EmployeeField, number>
  const missing = EMPLOYEE_FIELDS.filter((f) => col[f] < 0)
  const body = t.rows.slice(t.headerRow + 1)
  const people = body.map((row, i) => {
    const get = (f: EmployeeField) => (col[f] < 0 ? '' : f === 'hireDate' ? dateText(row[col[f]]) : str(row[col[f]]))
    return { row, line: t.headerRow + i + 2, rec: Object.fromEntries(EMPLOYEE_FIELDS.map((f) => [f, get(f)])) as unknown as EmployeeRecord }
  })
  const lineOf = new Map<string, number>()
  const byTicket = new Map<string, EmployeeRecord>()
  for (const p of people) {
    const id = p.rec.ticketId.toLowerCase()
    if (id && !lineOf.has(id)) (lineOf.set(id, p.line), byTicket.set(id, p.rec))
  }
  // For BU HR, the name and email that most rows give for each ticket ID: a row that says otherwise is flagged.
  const usual = (key: 'buhrName' | 'buhrEmail') => {
    const count = new Map<string, Map<string, number>>()
    for (const { rec } of people) {
      if (!rec.buhrTicketId || !rec[key]) continue
      const m = count.get(rec.buhrTicketId) ?? new Map<string, number>()
      m.set(rec[key]!.toLowerCase(), (m.get(rec[key]!.toLowerCase()) ?? 0) + 1)
      count.set(rec.buhrTicketId, m)
    }
    return new Map([...count].map(([id, m]) => [id, [...m].sort((x, y) => y[1] - x[1])[0][0]]))
  }
  const usualName = usual('buhrName')
  const usualEmail = usual('buhrEmail')

  const records: EmployeeRecord[] = []
  const issues: RowIssue[] = []
  for (const { row, line, rec } of people) {
    const problems = employeeProblems(rec)
    const id = rec.ticketId.toLowerCase()
    if (id && lineOf.get(id) !== line) problems.push(`Ticket ID ${rec.ticketId} is already on row ${lineOf.get(id)}`)
    const left = problems.length > 0
    // Mismatches: the row is fine to import, but what it says about other people disagrees with the rest of the file.
    const notes: string[] = []
    const boss = rec.managerTicketId ? byTicket.get(rec.managerTicketId.toLowerCase()) : undefined
    if (boss && rec.managerName && rec.managerName.toLowerCase() !== boss.name.toLowerCase()) notes.push(`Manager Name "${rec.managerName}" doesn't match ticket ${rec.managerTicketId}, who is "${boss.name}" in this file`)
    if (boss && rec.managerEmail && boss.email && rec.managerEmail.toLowerCase() !== boss.email.toLowerCase()) notes.push(`Manager Email ID "${rec.managerEmail}" doesn't match ticket ${rec.managerTicketId}, whose email is "${boss.email}" in this file`)
    if (rec.buhrTicketId && rec.buhrName && usualName.get(rec.buhrTicketId) !== rec.buhrName.toLowerCase()) notes.push(`BUHR ticket ${rec.buhrTicketId} is named "${rec.buhrName}" here but most rows say another name`)
    if (rec.buhrTicketId && rec.buhrEmail && usualEmail.get(rec.buhrTicketId) !== rec.buhrEmail.toLowerCase()) notes.push(`BUHR ticket ${rec.buhrTicketId} has email "${rec.buhrEmail}" here but most rows say another`)
    if (left || notes.length) issues.push({ line, ticketId: rec.ticketId, name: rec.name, problems: [...problems, ...(left ? [] : notes)], left, row })
    if (!left) records.push(rec)
  }
  return { records, issues, missing, rows: people.length }
}

/** The people in an employee directory sheet, as the employee table takes them. Rows with something wrong are left out. */
export const employeeRecords = (t: SheetTable): EmployeeRecord[] => readEmployees(t).records

const COURSE_HEADERS = ['course', 'coursename', 'coursetitle', 'coursecode', 'courseid', 'boltcourse', 'boltcoursename', 'boltcoursecode']

/** The kinds of sheet a master upload can hold. More are added here as their templates arrive. */
export const KINDS: UploadKind[] = [
  {
    id: 'questions',
    label: 'Questionnaire',
    noun: ['question', 'questions'],
    description: 'Your question bank for assessments: multiple-choice questions with options, answer key and explanation. Use one sheet per role or skill',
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
    description: 'How capabilities are organised: each skill cluster with its sub-skills or tasks and the proficiency level they belong to',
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
    description: 'Employees in one place: one row per employee, with their manager, BU HR and BU head',
    templateHead: EMPLOYEE_TEMPLATE_HEAD,
    detect: (h) => EMPLOYEE_COLUMNS.ticketId.some((n) => h.has(n)) && EMPLOYEE_COLUMNS.name.some((n) => h.has(n)),
    check: (t) => {
      const read = readEmployees(t)
      const out: SheetCheck = { records: read.records.length, errors: [], warnings: [], issues: read.issues }
      if (read.missing.length) {
        out.errors.push(`Missing column${read.missing.length === 1 ? '' : 's'}: ${read.missing.map((f) => EMPLOYEE_LABELS[f]).join(', ')}`)
        return out
      }
      if (!read.records.length) out.errors.push(read.rows ? 'Every row has something to fix, so none can be brought in' : 'No employees found under the ticket ID column')
      // Whoever has no manager or BU head on file (the top of a chain) is expected to leave those blank.
      const known = new Set(read.records.map((r) => r.ticketId.toLowerCase()))
      const away = new Set(read.records.filter((r) => r.managerTicketId && !known.has(r.managerTicketId.toLowerCase())).map((r) => r.managerTicketId))
      if (away.size) out.warnings.push(`${away.size} manager${away.size === 1 ? ' is' : 's are'} not in this file (${[...away].slice(0, 5).join(', ')}${away.size > 5 ? ', …' : ''}). Their reports will have no skip manager until they are added`)
      return out
    },
  },
  {
    id: 'bolt-courses',
    label: 'BOLT course mappings',
    noun: ['course', 'courses'],
    description: 'Learning that closes skill gaps: each BOLT course matched to the skills and proficiency levels it builds',
    detect: (h) => has(h, ...COURSE_HEADERS),
    check: (t) => {
      const idCol = t.headers.findIndex((c) => COURSE_HEADERS.includes(norm(c)))
      const out: SheetCheck = { records: 0, errors: [], warnings: [] }
      if (idCol < 0) return { ...out, errors: ['Could not find a course name or code column'] }
      if (!t.headers.some((c) => ['skill', 'skillname', 'skillcluster', 'level', 'proficiencylevel'].includes(norm(c)))) {
        out.warnings.push('No skill or level column found, so courses are not tied to a skill yet')
      }
      const seen = new Set<string>()
      t.rows.slice(t.headerRow + 1).forEach((row, i) => {
        const line = t.headerRow + i + 2
        if (!str(row[idCol])) return void out.warnings.push(`Row ${line}: no course, skipped`)
        // A course can appear on several rows when it maps to several skills, so only an identical whole row is a repeat.
        const key = row.map((c) => str(c).toLowerCase()).join('|')
        if (seen.has(key)) return void out.warnings.push(`Row ${line}: repeats an earlier row, skipped`)
        seen.add(key)
        out.records++
      })
      if (!out.records) out.errors.push('No courses found under the course column')
      return out
    },
  },
]

export const kindOf = (id: string) => KINDS.find((k) => k.id === id)

/** True when the sheet's headings look like this kind of data. */
export const looksLike = (k: UploadKind, t: SheetTable) => k.detect(new Set(t.headers.map(norm).filter(Boolean)))
