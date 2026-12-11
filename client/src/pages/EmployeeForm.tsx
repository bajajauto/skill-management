import { useEffect, useState } from 'react'
import { Plus, Save, X } from 'lucide-react'
import { Badge, Button, Card, Field, useToast } from '../components/ui'
import { orgApi, type EmployeeRecord } from '../api'
import { EMPLOYEE_LABELS, employeeProblems, type EmployeeField } from '../lib/masterUpload'

type Spec = { field: EmployeeField; type?: string; list?: 'businessUnits' | 'locations'; required?: boolean; hint?: string }

const GROUPS: { title: string; fields: Spec[] }[] = [
  {
    title: 'Employee',
    fields: [
      { field: 'ticketId', required: true, hint: 'An existing ticket ID updates that person' },
      { field: 'name', required: true },
      { field: 'hireDate', type: 'date' },
      { field: 'level', required: true },
      { field: 'email', type: 'email', required: true },
    ],
  },
  {
    title: 'Where they work',
    fields: [
      { field: 'company' },
      { field: 'sector' },
      { field: 'businessUnit', list: 'businessUnits', required: true },
      { field: 'function' },
      { field: 'department', required: true },
      { field: 'location', list: 'locations', required: true, hint: 'With the business unit, this decides their team' },
    ],
  },
  {
    title: 'Reporting',
    fields: [
      { field: 'managerTicketId' },
      { field: 'managerName' },
      { field: 'managerEmail', type: 'email' },
      { field: 'buHeadName' },
      { field: 'buhrTicketId' },
      { field: 'buhrName' },
      { field: 'buhrEmail', type: 'email' },
    ],
  },
]

const blank = (): Record<EmployeeField, string> => Object.fromEntries(GROUPS.flatMap((g) => g.fields.map((s) => [s.field, '']))) as Record<EmployeeField, string>

/** Adds employees by form instead of by file: fill in a person, add them to the list, repeat, then save the list together. Same rules as a sheet row. */
export function EmployeeForm({ onSaved }: { onSaved: () => void }) {
  const toast = useToast()
  const [v, setV] = useState(blank)
  const [queue, setQueue] = useState<EmployeeRecord[]>([])
  const [failed, setFailed] = useState<Record<string, string>>({})
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const [lists, setLists] = useState<{ businessUnits: string[]; locations: string[] }>({ businessUnits: [], locations: [] })

  const loadLists = () =>
    orgApi
      .picklists()
      .then((p) => setLists({ businessUnits: p.businessUnits.map((x) => x.name), locations: p.locations.map((x) => x.name) }))
      .catch(() => undefined)
  useEffect(() => {
    void loadLists()
  }, [])

  const trimmed = () => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.trim()])) as unknown as EmployeeRecord
  const problems = [...employeeProblems(v), ...(queue.some((q) => q.ticketId.toLowerCase() === v.ticketId.trim().toLowerCase() && v.ticketId.trim()) ? ['This ticket ID is already in the list below'] : [])]
  const set = (f: EmployeeField, value: string) => setV((s) => ({ ...s, [f]: value }))

  const add = () => {
    setTried(true)
    if (problems.length) return
    setQueue((q) => [...q, trimmed()])
    setV(blank())
    setTried(false)
    document.getElementById('emp-ticketId')?.focus()
  }

  const save = async () => {
    if (!queue.length) return
    setSaving(true)
    try {
      const r = await orgApi.importEmployees(queue)
      // A person the server refused stays in the list with the reason, so it can be corrected.
      const refused: Record<string, string> = {}
      for (const e of r.errors) {
        const at = e.indexOf(': ')
        if (at > 0) refused[e.slice(0, at)] = e.slice(at + 2)
      }
      setFailed(refused)
      setQueue((q) => q.filter((p) => refused[p.ticketId]))
      toast(
        `Added to the employee list: ${r.created} new, ${r.updated} updated${Object.keys(refused).length ? `. ${Object.keys(refused).length} could not be saved and stay in the list` : ''}`,
        Object.keys(refused).length ? 'error' : undefined,
      )
      void loadLists() // a business unit or location that is new now shows up in the suggestions
      onSaved()
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save these employees. Try again", 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Card title="Add employees" description="The same details as a row in the Excel file. Fill in a person, add them to the list, then save the list. They join the existing directory. Fields marked * are needed">
        <form
          className="emp-form"
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
        >
          {GROUPS.map((g) => (
            <fieldset key={g.title} className="emp-form-group">
              <legend>{g.title}</legend>
              <div className="emp-form-grid">
                {g.fields.map((s) => {
                  const id = `emp-${s.field}`
                  const empty = tried && s.required && !v[s.field].trim()
                  return (
                    <Field key={s.field} label={`${EMPLOYEE_LABELS[s.field]}${s.required ? ' *' : ''}`} htmlFor={id} hint={s.hint}>
                      <input
                        id={id}
                        className="input"
                        type={s.type ?? 'text'}
                        value={v[s.field]}
                        list={s.list ? `${id}-options` : undefined}
                        aria-invalid={empty || undefined}
                        style={empty ? { borderColor: 'var(--bad, #c0392b)' } : undefined}
                        onChange={(e) => set(s.field, e.target.value)}
                      />
                      {s.list && (
                        <datalist id={`${id}-options`}>
                          {lists[s.list].map((n) => (
                            <option key={n} value={n} />
                          ))}
                        </datalist>
                      )}
                    </Field>
                  )
                })}
              </div>
            </fieldset>
          ))}
          {tried && problems.length > 0 && (
            <ul className="notes notes-error">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <div className="row-between" style={{ justifyContent: 'center' }}>
            <Button variant="primary" type="submit">
              <Plus size={14} /> Add to list
            </Button>
          </div>
        </form>
      </Card>

      {queue.length > 0 && (
        <Card title={`${queue.length} ${queue.length === 1 ? 'employee' : 'employees'} ready to save`} description="Nothing is saved until you save the list">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Ticket ID</th>
                  <th>Name</th>
                  <th>Business unit</th>
                  <th>Base location</th>
                  <th />
                  <th />
                </tr>
              </thead>
              <tbody>
                {queue.map((p) => (
                  <tr key={p.ticketId}>
                    <td>{p.ticketId}</td>
                    <td className="cell-text">{p.name}</td>
                    <td className="cell-text">{p.businessUnit}</td>
                    <td className="cell-text">{p.location}</td>
                    <td className="cell-text">{failed[p.ticketId] && <Badge tone="warn">{failed[p.ticketId]}</Badge>}</td>
                    <td>
                      <button type="button" className="icon-btn" aria-label={`Remove ${p.name}`} onClick={() => setQueue((q) => q.filter((x) => x !== p))}>
                        <X size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row-between" style={{ justifyContent: 'center' }}>
            <Button variant="primary" disabled={saving} onClick={() => void save()}>
              <Save size={14} /> {saving ? 'Saving…' : `Save ${queue.length} ${queue.length === 1 ? 'employee' : 'employees'}`}
            </Button>
          </div>
        </Card>
      )}
    </>
  )
}
