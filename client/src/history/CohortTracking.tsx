import { Fragment, useEffect, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { historyApi, type CohortCycle, type CycleRecord } from '../api'
import { Dialog } from '../components/ui'
import { fmtDate, outOf } from '../employee/logic'
import { cohortLabel } from '../cohorts/CohortsContext'
import type { CohortSummary } from '../types'
import { CycleResults, STATE_BADGE } from './CycleHistory'

const average = (r: CycleRecord, key: 'self' | 'manager' | 'test') => {
  const given = r.skills.map((s) => s[key]).filter((v): v is number => v != null)
  return given.length ? (given.reduce((n, v) => n + v, 0) / given.length).toFixed(1) : '–'
}

/** A cohort's progress and results, cycle by cycle. */
export function CohortTracking({ cohort, onClose }: { cohort: CohortSummary | null; onClose: () => void }) {
  return (
    <Dialog open={cohort !== null} onClose={onClose} title={cohort ? `${cohortLabel(cohort)} · tracking` : ''} wide>
      {cohort && <Tracking key={cohort.id} id={cohort.id} />}
    </Dialog>
  )
}

function Tracking({ id }: { id: string }) {
  const [cycles, setCycles] = useState<CohortCycle[] | null>(null)
  const [error, setError] = useState('')
  const [chosen, setChosen] = useState('')
  const [open, setOpen] = useState('')

  useEffect(() => {
    let stale = false
    historyApi
      .cohort(id)
      .then((c) => !stale && setCycles(c))
      .catch((e: Error) => !stale && setError(e.message))
    return () => {
      stale = true
    }
  }, [id])

  if (error) return <p className="callout callout-bad">{error}</p>
  if (!cycles) return <p className="muted">Loading…</p>
  const cycle = cycles.find((c) => c.cycleId === chosen) ?? cycles[0]
  if (!cycle) return <p className="muted">No one has been assessed in this cohort yet.</p>

  const n = cycle.people.length
  const count = (test: (r: CycleRecord) => boolean) => cycle.people.filter((p) => test(p.record)).length

  return (
    <div className="stack">
      <label className="field">
        <span className="field-label">Cycle</span>
        <select className="input" style={{ width: 'auto' }} value={cycle.cycleId} onChange={(e) => (setChosen(e.target.value), setOpen(''))}>
          {cycles.map((c) => (
            <option key={c.cycleId} value={c.cycleId}>
              {c.name} · {fmtDate(c.opens)} to {fmtDate(c.due)} · {STATE_BADGE[c.state].label}
            </option>
          ))}
        </select>
      </label>
      <p className="muted">
        {fmtDate(cycle.opens)} to {fmtDate(cycle.due)} · {n} {n === 1 ? 'person' : 'people'} · self assessment {outOf(count((r) => r.skills.some((s) => s.self != null)), n)} · objective test {outOf(count((r) => r.skills.some((s) => s.test != null)), n)} · manager evaluation {outOf(count((r) => r.skills.some((s) => s.manager != null)), n)}
      </p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Employee</th>
              <th>Self (avg)</th>
              <th>Manager (avg)</th>
              <th>Test (avg)</th>
              <th>Skills cleared</th>
            </tr>
          </thead>
          <tbody>
            {cycle.people.map((p) => (
              <Fragment key={p.id}>
                <tr>
                  <td>
                    <button type="button" className="link-btn" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? '' : p.id)}>
                      {open === p.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {p.name}
                    </button>
                    <p className="muted">{p.employeeId}</p>
                  </td>
                  <td>{average(p.record, 'self')}</td>
                  <td>{average(p.record, 'manager')}</td>
                  <td>{average(p.record, 'test')}</td>
                  <td>{outOf(p.record.skills.filter((s) => s.status === 'cleared').length, p.record.skills.length)}</td>
                </tr>
                {open === p.id && (
                  <tr>
                    <td colSpan={5}>
                      <CycleResults record={p.record} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
