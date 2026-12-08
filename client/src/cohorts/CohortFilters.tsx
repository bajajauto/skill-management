import { useEffect, useRef, useState } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { Button } from '../components/ui'
import type { CohortSummary } from '../types'

export const STATUS_LABEL: Record<CohortSummary['status'], string> = { live: 'Live', draft: 'Draft', completed: 'Completed' }

export type DateKey = 'updatedAt' | keyof CohortSummary['deadlines']

export const DATE_FIELDS: { key: DateKey; label: string }[] = [
  { key: 'updatedAt', label: 'Last edited' },
  { key: 'cycleStartDate', label: 'Cycle start date' },
  { key: 'cycleEndDate', label: 'Cycle end date' },
  { key: 'selfAssessmentDeadline', label: 'Self assessment deadline' },
  { key: 'testDeadline', label: 'Objective test deadline' },
  { key: 'evaluationDeadline', label: 'Manager evaluation deadline' },
  { key: 'calibrationDeadline', label: 'Calibration deadline' },
]

/** The filters where any number of options can be ticked. */
type Group = 'status' | 'organization' | 'businessUnit'

export const NO_FILTERS = { search: '', status: [] as string[], organization: [] as string[], businessUnit: [] as string[], dateKey: 'updatedAt' as DateKey, from: '', to: '' }
export type Filters = typeof NO_FILTERS

/** The day (YYYY-MM-DD) a cohort has for a date filter. Last edited is a moment, so it is read in local time. */
export function dayOf(c: CohortSummary, key: DateKey) {
  if (key !== 'updatedAt') return c.deadlines[key]
  const d = new Date(c.updatedAt)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}

/** Ticks within one filter widen it (any of them); different filters narrow each other (all of them). */
export function filterCohorts(cohorts: CohortSummary[], f: Filters) {
  const words = f.search.toLowerCase().split(/\s+/).filter(Boolean)
  const any = (picked: string[], value: string) => picked.length === 0 || picked.includes(value)
  return cohorts.filter((c) => {
    const text = `${STATUS_LABEL[c.status]} ${c.organization} ${c.businessUnit}`.toLowerCase()
    const day = dayOf(c, f.dateKey)
    return (
      words.every((w) => text.includes(w)) &&
      any(f.status, c.status) &&
      any(f.organization, c.organization) &&
      any(f.businessUnit, c.businessUnit) &&
      (!(f.from || f.to) || (day !== '' && (!f.from || day >= f.from) && (!f.to || day <= f.to)))
    )
  })
}

const unique = (list: string[]) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b))
const shortDate = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString()

/** The search box and the one Filter button above the cohort table, with what is currently ticked listed underneath. */
export function CohortFilters({ cohorts, filters, onChange }: { cohorts: CohortSummary[]; filters: Filters; onChange: (f: Filters) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', key)
    }
  }, [open])

  const unitsIn = (orgs: string[]) => unique(cohorts.filter((c) => !orgs.length || orgs.includes(c.organization)).map((c) => c.businessUnit))
  const groups: { key: Group; title: string; options: { value: string; label: string }[] }[] = [
    { key: 'status', title: 'Status', options: Object.entries(STATUS_LABEL).filter(([value]) => value !== 'draft').map(([value, label]) => ({ value, label })) },
    { key: 'organization', title: 'Organization', options: unique(cohorts.map((c) => c.organization)).map((o) => ({ value: o, label: o })) },
    // Only the units of the ticked organizations are offered.
    { key: 'businessUnit', title: 'Business unit', options: unitsIn(filters.organization).map((u) => ({ value: u, label: u })) },
  ]

  const toggle = (key: Group, value: string) => {
    const picked = filters[key].includes(value) ? filters[key].filter((v) => v !== value) : [...filters[key], value]
    const next = { ...filters, [key]: picked }
    // A ticked unit that the ticked organizations no longer offer is dropped, so it can't hide everything unseen.
    if (key === 'organization') next.businessUnit = next.businessUnit.filter((u) => unitsIn(picked).includes(u))
    onChange(next)
  }

  const dated = Boolean(filters.from || filters.to)
  const dateText = `${DATE_FIELDS.find((d) => d.key === filters.dateKey)?.label}: ${filters.from ? shortDate(filters.from) : 'any'} to ${filters.to ? shortDate(filters.to) : 'any'}`
  const chips = [
    ...groups.flatMap((g) => filters[g.key].map((value) => ({ id: `${g.key}:${value}`, label: g.options.find((o) => o.value === value)?.label ?? value, remove: () => toggle(g.key, value) }))),
    ...(dated ? [{ id: 'date', label: dateText, remove: () => onChange({ ...filters, from: '', to: '' }) }] : []),
  ]

  return (
    <div className="manage-filters" role="search">
      <div className="manage-bar" ref={box}>
        <div className="input-icon manage-search">
          <Search size={17} aria-hidden />
          <input type="search" className="input" placeholder="Search by organization, business unit or status" aria-label="Search cohorts" value={filters.search} onChange={(e) => onChange({ ...filters, search: e.target.value })} />
        </div>
        <button type="button" className="manage-filter-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <SlidersHorizontal size={16} aria-hidden /> Filter
          {chips.length > 0 && <span className="manage-filter-count">{chips.length}</span>}
        </button>
        {open && (
          <div className="manage-menu" role="group" aria-label="Filters">
            <div className="manage-menu-groups">
              {groups.map((g) => (
                <fieldset key={g.key} data-group={g.key}>
                  <legend>{g.title}</legend>
                  <div className="manage-options">
                    {g.options.map((o) => (
                      <label key={o.value}>
                        <input type="checkbox" checked={filters[g.key].includes(o.value)} onChange={() => toggle(g.key, o.value)} />
                        {o.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
            <fieldset className="manage-dates">
              <legend>Date</legend>
              <select className="input" aria-label="Which date" value={filters.dateKey} onChange={(e) => onChange({ ...filters, dateKey: e.target.value as DateKey })}>
                {DATE_FIELDS.map((d) => (
                  <option key={d.key} value={d.key}>
                    {d.label}
                  </option>
                ))}
              </select>
              <label>
                From
                <input type="date" className="input" value={filters.from} max={filters.to || undefined} onChange={(e) => onChange({ ...filters, from: e.target.value })} />
              </label>
              <label>
                To
                <input type="date" className="input" value={filters.to} min={filters.from || undefined} onChange={(e) => onChange({ ...filters, to: e.target.value })} />
              </label>
            </fieldset>
            <div className="manage-menu-foot">
              <Button size="sm" disabled={chips.length === 0} onClick={() => onChange({ ...NO_FILTERS, search: filters.search })}>
                Clear filters
              </Button>
              <Button size="sm" variant="primary" onClick={() => setOpen(false)}>
                Done
              </Button>
            </div>
          </div>
        )}
      </div>
      {chips.length > 0 && (
        <ul className="manage-chips" aria-label="Filters applied">
          {chips.map((c) => (
            <li key={c.id}>
              {c.label}
              <button type="button" onClick={c.remove} aria-label={`Remove filter ${c.label}`}>
                <X size={13} aria-hidden />
              </button>
            </li>
          ))}
          <li className="manage-chips-clear">
            <button type="button" onClick={() => onChange({ ...NO_FILTERS, search: filters.search })}>
              Clear all
            </button>
          </li>
        </ul>
      )}
    </div>
  )
}
