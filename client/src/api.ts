import type { AppState, CohortDeadlines, CohortSummary } from './types'
import type { BuPersonDetail, BuTracking } from './buhr/types'

import type { SkipMember } from './skip/SkipContext'
import type { MeSnapshot, Reflection, TaskAnswer, TeamMember, TestResult, TestStart } from './employee/types'

// Demo identity header; real authentication must replace this.
let apiUser: string | null = null
export const setApiUser = (id: string | null) => {
  apiUser = id
}

async function request(path: string, init?: RequestInit) {
  const res = await fetch(`/api${path}`, { headers: { 'Content-Type': 'application/json', ...(apiUser ? { 'x-user-id': apiUser } : {}) }, ...init })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.error ?? `Request failed (${res.status})`)
  }
  return res
}

export interface User {
  id: string
  name: string
  initials: string
  role: 'employee' | 'manager' | 'buhr' | 'td-admin'
  roleLabel: string
  email: string
  /** Also reviews the evaluations of the people one level below. */
  skipLevel?: boolean
}
export type DemoUser = User & { password: string }
/** An imported real person, found by name or employee id. */
export type RealUser = User & { detail: string }

const json = async <T>(p: Promise<Response>) => (await p).json() as Promise<T>
const send = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) })

export interface CycleRecord {
  cycleId: string
  name: string
  opens: string
  due: string
  state: 'current' | 'ended' | 'past'
  businessUnit: string
  level: string
  /** Manager scores are still with the skip manager. */
  managerHeld: boolean
  reflection: { proud: string; focus: string; support: string } | null
  skills: { id: string; name: string; self: number | null; selfComment: string; manager: number | null; managerComment: string; notMet: string[]; test: number | null; testPct: number | null; status: 'cleared' | 'gap' | 'incomplete' }[]
}

export interface CohortCycle extends Pick<CycleRecord, 'cycleId' | 'name' | 'opens' | 'due' | 'state'> {
  people: { id: string; name: string; employeeId: string; record: CycleRecord }[]
}

export const historyApi = {
  /** With no id, your own. */
  person: (empId?: string) => json<{ cycles: CycleRecord[] }>(request(empId ? `/history/people/${empId}` : '/history/me')).then((r) => r.cycles),
  cohort: (cohortId: string) => json<{ cycles: CohortCycle[] }>(request(`/history/cohorts/${cohortId}`)).then((r) => r.cycles),
}

export const meApi = {
  get: () => json<MeSnapshot>(request('/me')),
  saveSelf: (ratings: Record<string, { rating: number; comment: string }>, submit: boolean) => json<MeSnapshot>(request('/me/self-assessment', send('PUT', { ratings, submit }))),
  startTest: () => json<TestStart>(request('/me/tests/start', send('POST'))),
  submitTest: (attemptId: string, answers: Record<string, string>, reason?: 'violations' | 'time') => json<TestResult>(request(`/me/tests/attempts/${attemptId}/submit`, send('POST', { answers, reason }))),
  reportViolation: (attemptId: string, type: string) => json<{ count: number; max: number; autoSubmit: boolean }>(request(`/me/tests/attempts/${attemptId}/violation`, send('POST', { type }))),
  saveAnswers: (attemptId: string, answers: Record<string, string>) => json<{ ok: true }>(request(`/me/tests/attempts/${attemptId}/answers`, send('PUT', { answers }))),
  getAttempt: (attemptId: string) => json<TestResult>(request(`/me/tests/attempts/${attemptId}`)),
  saveReflection: (r: Omit<Reflection, 'savedAt'>) => json<Reflection>(request('/me/reflection', send('PUT', r))),
  reset: () => json<MeSnapshot>(request('/me/reset', send('POST'))),
}

export const teamApi = {
  list: () => json<{ members: TeamMember[] }>(request('/team')),
  saveEvaluation: (empId: string, answers: Record<string, TaskAnswer>, comments: Record<string, string>, submit: boolean) =>
    json<{ snapshot: MeSnapshot }>(request('/team/' + empId + '/evaluation', send('PUT', { answers, comments, submit }))),
  remind: (empId: string) => json<{ remindedAt: string }>(request(`/team/${empId}/remind`, send('POST'))),
}

export const skipApi = {
  list: () => json<{ members: SkipMember[] }>(request('/skip')),
  calibrate: (empId: string, body: { agreeAll?: boolean; skills?: Record<string, { answers: Record<string, TaskAnswer>; reason: string } | null> }) =>
    json<{ snapshot: MeSnapshot }>(request(`/skip/${empId}/calibration`, send('PUT', body))),
}

export const buhrApi = {
  tracking: () => json<BuTracking>(request('/buhr/tracking')),
  person: (id: string) => json<BuPersonDetail>(request(`/buhr/people/${id}`)),
  mapSkipManager: (id: string, skipManager: string) => json<{ ok: true }>(request(`/buhr/people/${id}/skip-manager`, send('POST', { skipManager }))),
  waiveSkipManager: (id: string, waived: boolean) => json<{ ok: true }>(request(`/buhr/people/${id}/skip-waiver`, send('POST', { waived }))),
  remind: (ids: string[], managers: string[]) => json<{ remindedAt: string; count: number }>(request('/buhr/remind', send('POST', { ids, managers }))),
}

export const cohortApi = {
  list: () => json<{ cohorts: CohortSummary[] }>(request('/cohorts')).then((r) => r.cohorts),
  /** Removes cohorts left with no organization, business unit or content. Returns how many went. */
  discardBlank: () => json<{ removed: number }>(request('/cohorts/discard-blank', send('POST', {}))).then((r) => r.removed),
  create: (organization: string, businessUnit: string) => json<{ cohort: CohortSummary }>(request('/cohorts', send('POST', { organization, businessUnit }))).then((r) => r.cohort),
  get: (id: string) => json<{ state: AppState }>(request(`/cohorts/${id}`)).then((r) => r.state),
  save: async (id: string, state: AppState) => {
    await request(`/cohorts/${id}`, send('PUT', { config: state.config, nodes: state.nodes, questions: state.questions }))
  },
  publish: (id: string) => json<{ state: AppState; cohort: CohortSummary }>(request(`/cohorts/${id}/publish`, send('POST'))),
  setDeadlines: (id: string, deadlines: CohortDeadlines) => json<{ cohort: CohortSummary }>(request(`/cohorts/${id}/deadlines`, send('PUT', deadlines))).then((r) => r.cohort),
  complete: (id: string) => json<{ cohort: CohortSummary }>(request(`/cohorts/${id}/complete`, send('POST'))).then((r) => r.cohort),
  reopen: (id: string) => json<{ cohort: CohortSummary }>(request(`/cohorts/${id}/reopen`, send('POST'))).then((r) => r.cohort),
  remove: async (id: string) => {
    await request(`/cohorts/${id}`, send('DELETE'))
  },
}

export interface SavedUpload {
  id: number
  /** 1 for the first upload of a kind, counting up in the order saved. */
  version: number
  /** A name the person gave this version; null shows it by its number. */
  name: string | null
  favourite: boolean
  /** The version the employee directory was last replaced from. */
  current?: boolean
  kind: string
  fileName: string
  uploadedBy: string
  uploadedAt: string
  sheets: number
  records: number
}

/** What a saved upload is called: its name, or "v3" when it has none. */
export const uploadTitle = (u: { name: string | null; version: number }) => u.name ?? `v${u.version}`

export const uploadApi = {
  setFavourite: (id: number, favourite: boolean) => json<{ ok: true }>(request(`/uploads/${id}/favourite`, send('PUT', { favourite }))),
  /** Deletes a saved version for good. */
  remove: (id: number) => json<{ ok: true }>(request(`/uploads/${id}`, send('DELETE'))),
  /** Names a saved upload; an empty name goes back to its version number. Returns the name as kept. */
  rename: (id: number, name: string) => json<{ ok: true; name: string | null }>(request(`/uploads/${id}`, send('PATCH', { name }))).then((r) => r.name),
  list: (kind: string) => json<{ uploads: SavedUpload[] }>(request(`/uploads?kind=${encodeURIComponent(kind)}`)).then((r) => r.uploads),
  /** One saved upload with its sheets: headings and rows as they were saved. */
  get: (id: number) =>
    json<{ upload: SavedUpload & { sheets: { name: string; headers: string[]; rows: unknown[][]; records: number }[] } }>(request(`/uploads/${id}`)).then((r) => r.upload),
  /** Keeps the sheets as uploaded. Each has its headings, its rows and how many records it holds. */
  save: (kind: string, fileName: string, sheets: { name: string; headers: string[]; rows: unknown[][]; records: number }[]) =>
    json<{ id: number; records: number; version: number }>(request('/uploads', send('POST', { kind, fileName, sheets }))),
}

export interface OrgTeam {
  id: number
  name: string
  businessUnits: string[]
  locations: string[]
  employees: number
  jobProfiles: { id: number; name: string }[]
}

export interface OrgEmployee {
  ticketId: string
  name: string
  level: string | null
  teamId: number | null
  team: string | null
  businessUnit: string | null
  location: string | null
  jobProfile: string | null
  /** Set by the server from whether a job profile is chosen. It can't be edited. */
  tag: 'assigned' | 'not assigned'
  validJobProfiles: string[]
  manager: string | null
  managerTicketId: string | null
  email: string
  department: string
}

export interface EmployeeRecord {
  ticketId: string
  name: string
  email?: string
  hireDate?: string
  company?: string
  sector?: string
  function?: string
  businessUnit?: string
  department?: string
  level?: string
  location?: string
  managerTicketId?: string
  managerName?: string
  managerEmail?: string
  buhrTicketId?: string
  buhrName?: string
  buhrEmail?: string
  buHeadName?: string
}

export interface ImportResult {
  created: number
  updated: number
  removed: number
  errors: string[]
  warnings: string[]
}

export const orgApi = {
  picklists: () => json<{ businessUnits: { id: number; name: string }[]; locations: { id: number; name: string }[]; jobProfiles: { id: number; name: string }[] }>(request('/org/picklists')),
  teams: () => json<{ teams: OrgTeam[] }>(request('/org/teams')).then((r) => r.teams),
  createTeam: (t: { businessUnits: string[]; locations: string[]; jobProfiles: string[] }) => json<{ id: number }>(request('/org/teams', send('POST', t))),
  updateTeam: (id: number, t: { businessUnits: string[]; locations: string[]; jobProfiles: string[] }) => json<{ id: number }>(request(`/org/teams/${id}`, send('PUT', t))),
  deleteTeam: (id: number) => json<{ ok: true }>(request(`/org/teams/${id}`, send('DELETE'))),
  /** With no team, everyone. */
  employees: (teamId?: number) => json<{ employees: OrgEmployee[] }>(request(`/org/employees${teamId ? `?teamId=${teamId}` : ''}`)).then((r) => r.employees),
  /** An empty name takes the job profile away. */
  setJobProfile: (ticketId: string, jobProfile: string) => json<{ ticketId: string }>(request(`/org/employees/${encodeURIComponent(ticketId)}`, send('PUT', { jobProfile }))),
  /** Adds one employee, or changes them if the ticket ID is already there. */
  saveEmployee: (ticketId: string, fields: Omit<EmployeeRecord, 'ticketId'>) => json<{ ticketId: string; created: boolean }>(request(`/org/employees/${encodeURIComponent(ticketId)}`, send('PUT', fields))),
  /** Adds to the directory, updating anyone already there. With `replace`, whoever is not in the rows (or in `keep`) is removed. */
  importEmployees: async (rows: EmployeeRecord[], opts: { replace?: boolean; keep?: string[]; sourceId?: number; onProgress?: (done: number, total: number) => void } = {}) => {
    const { onProgress, ...body } = opts
    const { jobId } = await json<{ jobId: string; total: number }>(request('/org/employees/import', send('POST', { rows, ...body })))
    // The import runs on the server; ask how far it has got until it finishes.
    let misses = 0
    for (;;) {
      await new Promise((r) => setTimeout(r, 600))
      let s: { state: 'running' | 'done' | 'failed'; done: number; total: number; result?: ImportResult; error?: string } | null = null
      try {
        s = await json(request(`/org/employees/import/${jobId}`))
        misses = 0
      } catch (e) {
        // A dropped poll is tried again; the server forgetting the job is not.
        if (e instanceof Error && /no longer on record/.test(e.message)) throw e
        if (++misses > 20) throw new Error('Lost touch with the server while the import was running. Check the employee list to see what was saved')
      }
      if (!s) continue
      onProgress?.(s.done, s.total)
      if (s.state === 'failed') throw new Error(s.error ?? 'The import failed')
      if (s.state === 'done' && s.result) return s.result
    }
  },
}

export const api = {
  async login(email: string, password: string): Promise<User> {
    return ((await (await request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })).json()) as { user: User }).user
  },
  async demoUsers(): Promise<DemoUser[]> {
    return (await request('/auth/demo')).json()
  },
  async realUsers(q: string): Promise<RealUser[]> {
    return (await request(`/auth/real?q=${encodeURIComponent(q)}`)).json()
  },
  async realLogin(id: string): Promise<User> {
    return ((await (await request('/auth/real-login', { method: 'POST', body: JSON.stringify({ id }) })).json()) as { user: User }).user
  },
}
