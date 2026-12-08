import { useEffect, useState } from 'react'
import { History as HistoryIcon } from 'lucide-react'
import { historyApi, type CycleRecord } from '../api'
import { Badge, Button, Card, Dialog } from '../components/ui'
import { fmtDate } from '../employee/logic'
import { ScoreChip, StatusBadge } from '../employee/shared'

export const STATE_BADGE = {
  current: { label: 'Running now', tone: 'good' as const },
  ended: { label: 'Ended', tone: 'neutral' as const },
  past: { label: 'Past', tone: 'neutral' as const },
}

/** One cycle's results for one person: every skill, with what they, their manager and the test said. */
export function CycleResults({ record }: { record: CycleRecord }) {
  const notes = record.skills.filter((s) => s.selfComment || s.managerComment || s.notMet.length)
  return (
    <>
      {record.managerHeld && <p className="field-hint">Manager scores appear once calibration closes.</p>}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Skill</th>
              <th>Self</th>
              <th>Manager</th>
              <th>Objective test</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {record.skills.map((s) => (
              <tr key={s.id}>
                <td className="strong">{s.name}</td>
                <td>
                  <ScoreChip score={s.self} />
                </td>
                <td>
                  <ScoreChip score={s.manager} />
                </td>
                <td>
                  <ScoreChip score={s.test} /> {s.testPct != null && <span className="muted">{Math.round(s.testPct)}%</span>}
                </td>
                <td>
                  <StatusBadge status={s.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(notes.length > 0 || record.reflection) && (
        <details className="history-notes">
          <summary>Comments{record.reflection ? ' and reflection' : ''}</summary>
          {notes.map((s) => (
            <div key={s.id}>
              <p className="strong">{s.name}</p>
              {s.selfComment && <p>Self: {s.selfComment}</p>}
              {s.managerComment && <p>Manager: {s.managerComment}</p>}
              {s.notMet.length > 0 && <p className="muted">Not yet met: {s.notMet.join(', ')}</p>}
            </div>
          ))}
          {record.reflection && (
            <div>
              <p className="strong">Reflection</p>
              {record.reflection.proud && <p>Proud of: {record.reflection.proud}</p>}
              {record.reflection.focus && <p>Focus: {record.reflection.focus}</p>}
              {record.reflection.support && <p>Support needed: {record.reflection.support}</p>}
            </div>
          )}
        </details>
      )}
    </>
  )
}

/** All of a person's cycles, newest first. With no `empId`, the signed-in person's own. */
export function CycleHistory({ empId }: { empId?: string }) {
  const [cycles, setCycles] = useState<CycleRecord[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let stale = false
    historyApi
      .person(empId)
      .then((c) => !stale && setCycles(c))
      .catch((e: Error) => !stale && setError(e.message))
    return () => {
      stale = true
    }
  }, [empId])

  if (error) return <p className="callout callout-bad">{error}</p>
  if (!cycles) return <p className="muted">Loading…</p>
  if (!cycles.length) return <p className="muted">No assessment results yet.</p>
  return (
    <div className="stack">
      {cycles.map((r) => (
        <Card
          key={r.cycleId}
          title={r.name}
          description={`${fmtDate(r.opens)} to ${fmtDate(r.due)} · ${r.businessUnit}${r.level ? ` · ${r.level}` : ''} · ${r.skills.filter((s) => s.status === 'cleared').length} of ${r.skills.length} skills cleared`}
          action={<Badge tone={STATE_BADGE[r.state].tone}>{STATE_BADGE[r.state].label}</Badge>}
        >
          <CycleResults record={r} />
        </Card>
      ))}
    </div>
  )
}

/** Opens a person's history over the screen you are on. */
export function HistoryButton({ empId, name }: { empId: string; name: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} aria-label={`Past results for ${name}`}>
        <HistoryIcon size={13} /> History
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`${name} · results by cycle`} wide>
        {open && <CycleHistory empId={empId} />}
      </Dialog>
    </>
  )
}
