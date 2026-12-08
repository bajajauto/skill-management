import { useEffect, useState } from 'react'
import { ArrowLeft, Printer } from 'lucide-react'
import { historyApi, type CycleRecord } from '../../api'
import { DevelopmentIcon } from '../DevelopmentIcon'
import { StrengthIcon } from '../StrengthIcon'
import { Button } from '../../components/ui'
import { useMe } from '../MeContext'
import { STATUS_COPY, fmtDate, managerScore, nameOf, summarize, testScore, type ClusterStatus } from '../logic'
import { NotPublished, PageHead, ProgressBar, ScoreChip } from '../shared'
import type { MeSnapshot, PublishedMe } from '../types'

/** The employee's own card. */
export function SkillCard() {
  const { me } = useMe()
  return <SkillCardView m={me} title="Skill card" sub="A one-page summary of your strengths and development areas." />
}

/** What one card shows, whether it is for the running cycle or an earlier one. */
interface CardData {
  cycleName: string
  version?: number
  level: string
  nextLevel?: string
  skillLabel: string
  rows: { id: string; name: string; manager: number | null; test: number | null; status: ClusterStatus }[]
}

const fromSnapshot = (m: PublishedMe): CardData => {
  const s = summarize(m)
  return {
    cycleName: m.cycle.name,
    version: m.version,
    level: s.level?.name ?? '',
    nextLevel: s.nextLevel?.name,
    skillLabel: m.labels.skill,
    rows: s.rows.map(({ c, status }) => ({ id: c.id, name: c.name, manager: managerScore(c), test: testScore(c), status })),
  }
}

const fromRecord = (r: CycleRecord): CardData => ({
  cycleName: r.name,
  level: r.level,
  skillLabel: 'Skill',
  rows: r.skills,
})

/**
 * One person's skill card, for themselves or for a manager or BUHR looking at someone in their scope (give `empId`
 * then). Earlier cycles' cards can be opened from the same page.
 */
export function SkillCardView({ m, empId, title, sub, back }: { m: MeSnapshot; empId?: string; title: string; sub: string; back?: { href: string; label: string } }) {
  const [earlier, setEarlier] = useState<CycleRecord[] | null>(null)
  const [chosen, setChosen] = useState('')
  const current = m.published ? m : null
  const currentId = current?.cycle.id

  useEffect(() => {
    let stale = false
    historyApi
      .person(empId)
      .then((cycles) => !stale && setEarlier(cycles.filter((c) => c.cycleId !== currentId)))
      .catch(() => !stale && setEarlier([]))
    return () => {
      stale = true
    }
  }, [empId, currentId])

  const record = earlier?.find((c) => c.cycleId === chosen) ?? (current ? undefined : earlier?.[0])
  const card = record ? fromRecord(record) : current ? fromSnapshot(current) : null
  const e = m.employee

  const head = (
    <>
      {back && (
        <a className="back-link back-link-block" href={back.href}>
          <ArrowLeft size={14} /> {back.label}
        </a>
      )}
      <PageHead
        title={title}
        sub={sub}
        action={
          card && (
            <Button onClick={() => window.print()}>
              <Printer size={14} /> Print or save as PDF
            </Button>
          )
        }
      />
      {earlier && (
        <div className="card-cycles">
          {earlier.length ? (
            <label>
              <span className="field-label">Showing the card for</span>
              <select className="input" value={record?.cycleId ?? ''} onChange={(ev) => setChosen(ev.target.value)}>
                {current && <option value="">{current.cycle.name} (current)</option>}
                {earlier.map((c) => (
                  <option key={c.cycleId} value={c.cycleId}>
                    {c.name} · {fmtDate(c.opens)} to {fmtDate(c.due)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="muted">No earlier skill cards yet.</p>
          )}
        </div>
      )}
    </>
  )

  if (!card) {
    return (
      <>
        {head}
        {earlier && <NotPublished />}
      </>
    )
  }

  // A skill is only judged once both its manager evaluation and its objective test result are in.
  // Until then it is neither a strength nor a development area, however the one result that exists looks.
  const ready = card.rows.filter((r) => r.manager != null && r.test != null)
  const waiting = card.rows.length - ready.length
  const cleared = card.rows.filter((r) => r.status === 'cleared')
  const strengths = ready.filter((r) => r.status === 'cleared')
  const devAreas = ready.filter((r) => r.status === 'gap')
  const waitingText = record ? 'No complete results in this cycle.' : 'Appears once your manager evaluation and objective test results are in.'
  const initials = e.name.split(' ').map((p) => p[0]).join('').slice(0, 2)

  return (
    <>
      {head}
      <article className="skillcard" aria-label="Skill card">
        <header className="skillcard-head">
          <span className="demo-avatar avatar-lg">{initials}</span>
          <div>
            <h2>{e.name}</h2>
            <p>
              {e.jobProfile} · {e.businessUnit}
            </p>
            <p className="skillcard-meta">
              {e.employeeId} · {e.location}
            </p>
          </div>
          <div className="skillcard-level">
            <small>{record ? 'Level then' : 'Current level'}</small>
            <strong>{card.level || '–'}</strong>
          </div>
        </header>

        <section>
          <div className="row-between">
            <h3>Level progress</h3>
            <span className="muted">
              {cleared.length} of {card.rows.length} skills cleared
            </span>
          </div>
          <ProgressBar value={cleared.length} max={card.rows.length} label="Skills cleared" />
          {card.nextLevel && <p className="field-hint">Clear every skill at {card.level} to unlock {card.nextLevel}.</p>}
        </section>

        <div className="skillcard-cols">
          <section data-tone="strength">
            <h3>
              <StrengthIcon size={44} /> Strengths
            </h3>
            {strengths.length ? (
              <ul>
                {strengths.map((c) => (
                  <li key={c.id}>{c.name}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">{waiting === card.rows.length ? waitingText : record ? 'No skill was cleared in this cycle.' : 'Your strengths are taking shape. Each skill you clear will show up here.'}</p>
            )}
          </section>
          <section data-tone="develop">
            <h3>
              <DevelopmentIcon size={44} /> Development areas
            </h3>
            {devAreas.length ? (
              <ul>
                {devAreas.map((c) => (
                  <li key={c.id}>{c.name}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">{waiting === card.rows.length ? waitingText : 'None right now.'}</p>
            )}
          </section>
        </div>
        {waiting > 0 && waiting < card.rows.length && (
          <p className="field-hint">
            {waiting} of {card.rows.length} skill{card.rows.length === 1 ? '' : 's'} still waiting for results, so {waiting === 1 ? 'it isn’t' : 'they aren’t'} counted above yet.
          </p>
        )}

        <section>
          <h3>Skill by skill</h3>
          <table className="table skillcard-table">
            <thead>
              <tr>
                <th>{card.skillLabel}</th>
                <th>Manager</th>
                <th>Test</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {card.rows.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>
                    <ScoreChip score={c.manager} /> {nameOf(m, c.manager)}
                  </td>
                  <td>
                    <ScoreChip score={c.test} /> {nameOf(m, c.test)}
                  </td>
                  <td>
                    <span className="status-pill" data-status={c.status}>
                      {STATUS_COPY[c.status].label}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <footer className="skillcard-foot">
          {card.cycleName}{card.version ? ` · Framework v${card.version}` : ''} · Generated {fmtDate(new Date().toISOString())}
        </footer>
      </article>
    </>
  )
}
