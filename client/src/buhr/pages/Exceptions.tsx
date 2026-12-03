import { useState } from 'react'
import { Bell, Check } from 'lucide-react'
import { buhrApi } from '../../api'
import { Badge, Button, Card, Empty, useToast } from '../../components/ui'
import { timeAgo } from '../../team/logic'
import { useBu } from '../BuContext'
import type { PublishedBu } from '../types'

export function BuExceptions({ data }: { data: PublishedBu }) {
  const { data: all, filtered, remind, refresh } = useBu()
  const toast = useToast()
  const [names, setNames] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  // Flagged automatically: no skip-level manager on record, and nobody has dealt with it yet.
  const blocked = filtered.filter((p) => p.employee.exception)
  const letThrough = filtered.filter((p) => !p.employee.skipManager.trim() && p.employee.skipWaived)
  // Names already in use as a skip manager, offered as suggestions while typing.
  const known = [...new Set((all?.published ? all.people : []).map((p) => p.employee.skipManager.trim()).filter(Boolean))].sort()

  const act = async (id: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(id)
    try {
      await fn()
      await refresh()
      toast(done)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save that', 'error')
    } finally {
      setBusy(null)
    }
  }
  // Not one thing done yet, so a reminder is the first useful step.
  const notStarted = filtered.filter((p) => !p.employee.exception && p.self === 'none' && p.tests.taken === 0 && p.validation.done === 0)

  const send = async (ids: string[], label: string) => {
    try {
      await remind(ids)
      toast(`Reminder sent to ${label}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not send reminders', 'error')
    }
  }

  return (
    <div className="stack">
      <Card
        title={`Skip manager not mapped (${blocked.length})`}
        description="These people have no skip-level manager on record, so nobody can review their results above their manager. Map one, or let them through without."
      >
        {blocked.length === 0 ? (
          <Empty title="Nothing to map">Everyone in scope has a skip-level manager.</Empty>
        ) : (
          <ul className="exception-list exception-map">
            {blocked.map((p) => {
              const name = (names[p.id] ?? '').trim()
              return (
                <li key={p.id}>
                  <span>
                    <a className="strong" href={`#/bu/person/${p.id}`}>
                      {p.employee.name}
                    </a>
                    <small className="muted">
                      {p.employee.employeeId} · {p.employee.function} · reports to {p.employee.manager}
                    </small>
                  </span>
                  <input
                    className="input"
                    list="skip-managers"
                    placeholder="Skip manager's name"
                    aria-label={`Skip manager for ${p.employee.name}`}
                    value={names[p.id] ?? ''}
                    onChange={(e) => setNames({ ...names, [p.id]: e.target.value })}
                  />
                  <Button size="sm" variant="primary" disabled={!name || busy === p.id} onClick={() => act(p.id, () => buhrApi.mapSkipManager(p.id, name), `${p.employee.name} now reports up to ${name}`)}>
                    <Check size={13} /> Map
                  </Button>
                  <Button size="sm" disabled={busy === p.id} onClick={() => act(p.id, () => buhrApi.waiveSkipManager(p.id, true), `${p.employee.name} let through without a skip manager`)}>
                    Let through
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
        <datalist id="skip-managers">
          {known.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </Card>

      {letThrough.length > 0 && (
        <Card title={`Let through (${letThrough.length})`} description="No skip manager, and you chose to carry on without one. They are no longer flagged.">
          <ul className="exception-list">
            {letThrough.map((p) => (
              <li key={p.id}>
                <span>
                  <a className="strong" href={`#/bu/person/${p.id}`}>
                    {p.employee.name}
                  </a>
                  <small className="muted">
                    {p.employee.employeeId} · {p.employee.function} · reports to {p.employee.manager}
                  </small>
                </span>
                <Badge>No skip manager</Badge>
                <Button size="sm" disabled={busy === p.id} onClick={() => act(p.id, () => buhrApi.waiveSkipManager(p.id, false), `${p.employee.name} flagged again`)}>
                  Flag again
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card
        title={`Not started (${notStarted.length})`}
        description="No self assessment, test or evaluation yet."
        action={
          notStarted.length > 0 && (
            <Button size="sm" variant="primary" onClick={() => send(notStarted.map((p) => p.id), `${notStarted.length} ${notStarted.length === 1 ? 'person' : 'people'}`)}>
              <Bell size={14} /> Remind all
            </Button>
          )
        }
      >
        {notStarted.length === 0 ? (
          <Empty title="Everyone has started">Each person in scope has done at least one part of the cycle.</Empty>
        ) : (
          <ul className="exception-list">
            {notStarted.map((p) => (
              <li key={p.id}>
                <span>
                  <a className="strong" href={`#/bu/person/${p.id}`}>
                    {p.employee.name}
                  </a>
                  <small className="muted">
                    {p.employee.function} · manager {p.employee.manager}
                  </small>
                </span>
                <span className="muted">{data.reminders[p.id] ? `Reminded ${timeAgo(data.reminders[p.id])}` : 'No reminder yet'}</span>
                <Button size="sm" onClick={() => send([p.id], p.employee.name.split(' ')[0])}>
                  <Bell size={13} /> Remind
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
