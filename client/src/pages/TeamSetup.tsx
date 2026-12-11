import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react'
import { Badge, Button, Card, ConfirmDialog, Empty, Field, useToast } from '../components/ui'
import { orgApi, type OrgEmployee, type OrgTeam } from '../api'

type Draft = { businessUnits: string[]; locations: string[]; jobProfiles: string[] }
const blank: Draft = { businessUnits: [], locations: [], jobProfiles: [] }

/** A list of names built by typing or picking from what already exists. Names that are new are added to the lists when saved. */
function Chips({
  id,
  label,
  hint,
  values,
  options,
  onChange,
  onlyOptions,
  refusal,
}: {
  id: string
  label: string
  hint: string
  values: string[]
  options: string[]
  onChange: (v: string[]) => void
  /** Only the names offered can be added; anything else typed is refused with `refusal`. */
  onlyOptions?: boolean
  refusal?: (name: string) => string
}) {
  const [text, setText] = useState('')
  const [refused, setRefused] = useState('')
  const add = () => {
    const v = text.trim().replace(/\s+/g, ' ')
    setText('')
    if (!v || values.some((x) => x.toLowerCase() === v.toLowerCase())) return
    const match = options.find((o) => o.toLowerCase() === v.toLowerCase())
    if (onlyOptions && !match) return setRefused(refusal?.(v) ?? `"${v}" isn't one of the choices`)
    setRefused('')
    onChange([...values, match ?? v])
  }
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      {values.length > 0 && (
        <div className="tsu-chips">
          {values.map((v) => (
            <span key={v} className="tsu-chip">
              {v}
              <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}>
                <X size={12} aria-hidden />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="tsu-add">
        <input
          id={id}
          className="input"
          list={`${id}-options`}
          value={text}
          placeholder="Type or pick, then press Enter"
          onChange={(e) => (setText(e.target.value), setRefused(''))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              add()
            }
          }}
          onBlur={add}
        />
        <datalist id={`${id}-options`}>
          {options.filter((o) => !values.includes(o)).map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
        <Button size="sm" onClick={add} disabled={!text.trim()}>
          <Plus size={14} /> Add
        </Button>
      </div>
      {refused && <p className="field-error">{refused}</p>}
    </Field>
  )
}

/** A saved team at a glance: its business units, locations and job profiles, with what can be done to it. */
function TeamSummary({ team, compact, onOpen, onEdit, onDelete }: { team: OrgTeam; compact?: boolean; onOpen?: () => void; onEdit?: () => void; onDelete: () => void }) {
  const title = team.name
  const description = `${team.employees} ${team.employees === 1 ? 'person' : 'people'} in this team`
  const action = (
    <span className="saved-actions">
      {onOpen && (
        <Button size="sm" variant="primary" onClick={onOpen}>
          <Users size={14} /> People
        </Button>
      )}
      {onEdit && (
        <Button size="sm" onClick={onEdit}>
          <Pencil size={14} /> Edit
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={onDelete}>
        <Trash2 size={14} /> Delete
      </Button>
    </span>
  )
  // In the list a team is one line: its name, how many people, and what can be done to it.
  if (compact) {
    return (
      <section className="card tsu-row">
        <header className="card-head">
          <div>
            <h2 className="card-title">{title}</h2>
            <p className="card-desc">{description}</p>
          </div>
          {action}
        </header>
      </section>
    )
  }
  return (
    <Card title={title} description={description} action={action}>
      <dl className="tsu-summary">
        {(
          [
            ['Business units', team.businessUnits],
            ['Locations', team.locations],
            ['Job profiles', team.jobProfiles.map((p) => p.name)],
          ] as const
        ).map(([label, values]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {values.length ? (
                <div className="tsu-chips">
                  {values.map((v) => (
                    <span key={v} className="tsu-chip">
                      {v}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="muted">None yet</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

/**
 * Data uploads · Team and job profile setup. The TD admin groups business units and locations into teams, gives each
 * team the job profiles it can have, then picks one for each person the employee directory put in that team.
 */
export function TeamSetup({ onChanged }: { onChanged?: () => void } = {}) {
  const toast = useToast()
  const [teams, setTeams] = useState<OrgTeam[] | null>(null)
  const [everyone, setEveryone] = useState<OrgEmployee[]>([])
  const [lists, setLists] = useState({ businessUnits: [] as string[], locations: [] as string[], jobProfiles: [] as string[] })
  const [selected, setSelected] = useState<number | 'new' | null>(null)
  const [draft, setDraft] = useState<Draft>(blank)
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState<OrgTeam | null>(null)
  // A saved team is shown as a summary; Edit opens the form. A new team opens straight on the form.
  const [editing, setEditing] = useState(false)
  // The list page shows the teams, or the people no team covers yet.
  const [tab, setTab] = useState<'teams' | 'uncovered'>('teams')

  const load = useCallback(async () => {
    try {
      const [t, p, e] = await Promise.all([orgApi.teams(), orgApi.picklists(), orgApi.employees()])
      setTeams(t)
      setEveryone(e)
      setLists({ businessUnits: p.businessUnits.map((x) => x.name), locations: p.locations.map((x) => x.name), jobProfiles: p.jobProfiles.map((x) => x.name) })
      onChanged?.()
    } catch (e) {
      setTeams([])
      toast(e instanceof Error ? e.message : "Couldn't load the teams", 'error')
    }
  }, [toast, onChanged])
  useEffect(() => {
    void load()
  }, [load])

  const team = typeof selected === 'number' ? teams?.find((t) => t.id === selected) : undefined
  const open = (t: OrgTeam | 'new', preset?: Draft) => {
    setSelected(t === 'new' ? 'new' : t.id)
    setEditing(t === 'new')
    setDraft(t === 'new' ? (preset ?? blank) : { businessUnits: t.businessUnits, locations: t.locations, jobProfiles: t.jobProfiles.map((p) => p.name) })
  }

  // People whose business unit and location no team covers yet, grouped so a team can be started from them.
  const uncovered = useMemo(() => {
    const groups = new Map<string, { unit: string; location: string; n: number }>()
    for (const p of everyone) {
      if (p.teamId) continue
      const unit = p.businessUnit ?? ''
      const location = p.location ?? ''
      const key = `${unit}|${location}`
      groups.set(key, { unit, location, n: (groups.get(key)?.n ?? 0) + 1 })
    }
    return [...groups.values()].sort((a, b) => `${a.unit}${a.location}`.localeCompare(`${b.unit}${b.location}`))
  }, [everyone])

  // A team's locations are the places where people of its business units actually work, and not ones another team already covers for them.
  const placesFor = useMemo(() => {
    const units = new Set(draft.businessUnits.map((u) => u.toLowerCase()))
    const found = new Set<string>()
    for (const p of everyone) if (p.businessUnit && p.location && units.has(p.businessUnit.toLowerCase())) found.add(p.location)
    const taken = new Set<string>()
    for (const o of teams ?? []) {
      if (o.id === selected || !o.businessUnits.some((u) => units.has(u.toLowerCase()))) continue
      for (const l of o.locations) taken.add(l.toLowerCase())
    }
    return [...found].filter((l) => !taken.has(l.toLowerCase())).sort((a, b) => a.localeCompare(b))
  }, [draft.businessUnits, everyone, teams, selected])
  const noPeople = draft.locations.filter((l) => !everyone.some((p) => p.location?.toLowerCase() === l.toLowerCase() && draft.businessUnits.some((u) => u.toLowerCase() === p.businessUnit?.toLowerCase())))

  const problem = !draft.businessUnits.length ? 'Add at least one business unit' : !draft.locations.length ? 'Add at least one location' : null

  const save = async () => {
    if (problem) return
    setSaving(true)
    try {
      const id = selected === 'new' ? (await orgApi.createTeam(draft)).id : (await orgApi.updateTeam(selected as number, draft)).id
      toast(selected === 'new' ? 'Team created' : 'Team saved')
      await load()
      setSelected(id)
      setEditing(false)
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save the team", 'error')
    } finally {
      setSaving(false)
    }
  }

  // Drops what was typed: back to the saved team, or to the list for one that was never saved.
  const cancel = () => {
    if (team) {
      setDraft({ businessUnits: team.businessUnits, locations: team.locations, jobProfiles: team.jobProfiles.map((p) => p.name) })
      setEditing(false)
    } else setSelected(null)
  }

  const remove = async () => {
    const gone = removing
    if (!gone) return
    setRemoving(null)
    try {
      await orgApi.deleteTeam(gone.id)
      toast('Team removed. Its people stay in the employee table with no team')
      setSelected(null)
      await load()
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't remove the team", 'error')
    }
  }

  return (
    <div className="stack">
      <header className="upl-head">
        <div>
          <h2>Team and job profile setup</h2>
          <p className="muted">Group business units and locations into teams and choose the job profiles each team has. Everyone in that business unit and location then appears under the team, ready to be given a job profile</p>
        </div>
      </header>

      {selected === null ? (
        <div className="stack">
          <div className="row-between">
            <div className="segmented" role="tablist" aria-label="Teams">
              <button type="button" role="tab" aria-selected={tab === 'teams'} aria-checked={tab === 'teams'} className="segmented-item" onClick={() => setTab('teams')}>
                Teams{teams ? ` (${teams.length})` : ''}
              </button>
              <button type="button" role="tab" aria-selected={tab === 'uncovered'} aria-checked={tab === 'uncovered'} className="segmented-item" onClick={() => setTab('uncovered')}>
                Not in a team yet{uncovered.length ? ` (${uncovered.reduce((n, g) => n + g.n, 0)})` : ''}
              </button>
            </div>
            <Button size="sm" variant="primary" onClick={() => open('new')}>
              <Plus size={14} /> New team
            </Button>
          </div>
          {tab === 'teams' ? (
            teams === null ? (
              <p className="muted">Loading…</p>
            ) : teams.length === 0 ? (
              <Card>
                <Empty title="No teams yet">Create one, or start from the people under Not in a team yet</Empty>
              </Card>
            ) : (
              teams.map((tm) => (
                <TeamSummary
                  key={tm.id}
                  team={tm}
                  compact
                  onOpen={() => open(tm)}
                  onEdit={() => {
                    open(tm)
                    setEditing(true)
                  }}
                  onDelete={() => setRemoving(tm)}
                />
              ))
            )
          ) : uncovered.length === 0 ? (
            <Card>
              <Empty title="Everyone is in a team">Every person in the employee directory is covered by a team</Empty>
            </Card>
          ) : (
            <Card title="Not in a team yet" description="People from the employee directory whose business unit and location no team covers">
              <ul className="tsu-teams">
                {uncovered.map((g) => (
                  <li key={`${g.unit}|${g.location}`}>
                    <button
                      type="button"
                      className="tsu-team"
                      disabled={!g.unit || !g.location}
                      title={g.unit && g.location ? 'Start a team with this business unit and location' : 'These people are missing a business unit or location in the directory'}
                      onClick={() => open('new', { businessUnits: g.unit ? [g.unit] : [], locations: g.location ? [g.location] : [], jobProfiles: [] })}
                    >
                      <span className="strong">{g.unit || 'No business unit'} · {g.location || 'No location'}</span>
                      <span className="muted">
                        {g.n} {g.n === 1 ? 'person' : 'people'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      ) : (
        <div className="stack">
          <div>
            <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
              <ArrowLeft size={14} /> All teams
            </Button>
          </div>
          {team && <TeamSummary team={team} onEdit={editing ? undefined : () => setEditing(true)} onDelete={() => setRemoving(team)} />}
          {editing || !team ? (
            <Card
              title={selected === 'new' ? 'New team' : 'Edit team'}
              description="A business unit and location can belong to only one team"
            >
              <div className="stack">
                <Chips id="tsu-bu" label="Business units" hint="The business units this team covers" values={draft.businessUnits} options={lists.businessUnits} onChange={(v) => setDraft({ ...draft, businessUnits: v })} />
                <Chips
                  id="tsu-loc"
                  label="Locations"
                  hint={draft.businessUnits.length ? 'Where people in these business units work. The team covers each business unit above at each location you add' : 'Add the business units first. Only locations where their employees work are offered'}
                  values={draft.locations}
                  options={placesFor}
                  onlyOptions
                  refusal={(n) => (draft.businessUnits.length ? `No one in ${draft.businessUnits.join(', ')} works at ${n}, or another team already covers it` : 'Add the business units first')}
                  onChange={(v) => setDraft({ ...draft, locations: v })}
                />
                {noPeople.length > 0 && (
                  <p className="field-error">
                    No one in these business units works at {noPeople.join(', ')}. Remove {noPeople.length === 1 ? 'it' : 'them'} unless you are planning ahead
                  </p>
                )}
                <Chips id="tsu-jp" label="Job profiles" hint="What the people in this team can be assigned. Taking one away leaves anyone who had it not assigned" values={draft.jobProfiles} options={lists.jobProfiles} onChange={(v) => setDraft({ ...draft, jobProfiles: v })} />
                {problem && <p className="field-error">{problem}</p>}
                <div>
                  <span className="saved-actions" style={{ justifyContent: 'flex-start' }}>
                    <Button variant="primary" onClick={save} disabled={saving || !!problem}>
                      {saving ? 'Saving…' : selected === 'new' ? 'Create team' : 'Save team'}
                    </Button>
                    <Button onClick={cancel} disabled={saving}>
                      Cancel
                    </Button>
                  </span>
                </div>
              </div>
            </Card>
          ) : null}

          {team && <TeamPeople key={team.id} team={team} onChanged={load} />}

        </div>
      )}

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="Delete this team?"
        message={removing ? `${removing.name}: its people stay in the employee table, but with no team and no job profile` : ''}
        confirmLabel="Delete team"
        danger
        onConfirm={() => void remove()}
      />
    </div>
  )
}

/** Everyone the directory placed in this team, with a picklist of the team's job profiles. Status follows from the choice and can't be edited. */
function TeamPeople({ team, onChanged }: { team: OrgTeam; onChanged: () => void }) {
  const toast = useToast()
  const [people, setPeople] = useState<OrgEmployee[] | null>(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'all' | 'assigned' | 'not assigned'>('all')

  const reload = useCallback(async () => {
    try {
      setPeople(await orgApi.employees(team.id))
    } catch {
      setPeople([])
    }
  }, [team.id])
  useEffect(() => {
    void reload()
  }, [reload, team.jobProfiles])

  const choose = async (p: OrgEmployee, jobProfile: string) => {
    try {
      await orgApi.setJobProfile(p.ticketId, jobProfile)
      await reload()
      onChanged()
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save that", 'error')
      await reload()
    }
  }

  const shown = (people ?? []).filter((p) => (status === 'all' || p.tag === status) && `${p.ticketId} ${p.name} ${p.manager ?? ''} ${p.jobProfile ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()))
  const assigned = (people ?? []).filter((p) => p.tag === 'assigned').length

  return (
    <Card title="People in this team" description={people ? `${assigned} of ${people.length} assigned a job profile` : undefined}>
      {people === null ? (
        <p className="muted">Loading…</p>
      ) : people.length === 0 ? (
        <Empty title="No one in this team yet">Upload the employee directory under Data uploads. Anyone in {team.businessUnits.join(', ')} at {team.locations.join(', ')} shows up here</Empty>
      ) : (
        <div className="stack">
          {team.jobProfiles.length === 0 && <p className="field-error">This team has no job profiles yet. Add some above, then choose one for each person</p>}
          <div className="tsu-filters">
            <div className="input-icon">
              <Search size={17} aria-hidden />
              <input type="search" className="input" placeholder="Search by name, ticket ID or manager" aria-label="Search people" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className="input" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="all">All statuses</option>
              <option value="not assigned">Not assigned</option>
              <option value="assigned">Assigned</option>
            </select>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Ticket ID</th>
                  <th>Name</th>
                  <th>Level</th>
                  <th>Business unit</th>
                  <th>Location</th>
                  <th>Manager</th>
                  <th>Job profile</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.ticketId}>
                    <td>{p.ticketId}</td>
                    <td className="strong">{p.name}</td>
                    <td>{p.level || '–'}</td>
                    <td>{p.businessUnit}</td>
                    <td>{p.location}</td>
                    <td>{p.manager ?? '–'}</td>
                    <td>
                      <select className="input" aria-label={`Job profile for ${p.name}`} value={p.jobProfile ?? ''} onChange={(e) => void choose(p, e.target.value)}>
                        <option value="">Select a job profile</option>
                        {p.validJobProfiles.map((j) => (
                          <option key={j} value={j}>
                            {j}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <Badge tone={p.tag === 'assigned' ? 'good' : 'warn'}>{p.tag === 'assigned' ? 'Assigned' : 'Not assigned'}</Badge>
                    </td>
                  </tr>
                ))}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={8} className="muted">
                      No one matches
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Card>
  )
}
