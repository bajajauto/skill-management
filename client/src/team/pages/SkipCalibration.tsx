import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Card, Empty } from '../../components/ui'
import { nameOf } from '../../employee/logic'
import { ScoreChip } from '../../employee/shared'
import type { Cluster, PublishedMe, TaskAnswer } from '../../employee/types'
import type { PublishedMember } from '../logic'

const label = (a: TaskAnswer | null | undefined, m: PublishedMe) => {
  if (a == null) return 'Not rated'
  if (a === 'na') return 'N/A'
  if (m.scale.type === 'binary') return (a === 'yes' ? m.scale.yesLabel : m.scale.noLabel) || (a === 'yes' ? 'Yes' : 'No')
  return a === 'yes' ? 'Yes' : 'No'
}

/** One skill the skip manager has looked at: what you rated, what they rated, and why they differ. */
function SkillDiff({ c, m }: { c: Cluster; m: PublishedMe }) {
  const cal = c.manager.calibration
  if (!cal) return null
  const changed = c.tasks.filter((t) => t.managerAnswer !== t.managerOriginal)
  return (
    <div className="cal-skill">
      <div className="row-between">
        <p className="strong">{c.name}</p>
        <span className="cal-scores">
          {cal.ratedBySkip ? (
            <span className="cal-pill cal-skip">Rated by {cal.by || 'skip manager'}</span>
          ) : (
            <>
              <span className="cal-pill cal-you">
                You <ScoreChip score={c.manager.original} /> {nameOf(m, c.manager.original)}
              </span>
              <ArrowRight size={14} aria-hidden />
              <span className={`cal-pill ${cal.agreed ? 'cal-agree' : 'cal-skip'}`}>
                Skip manager <ScoreChip score={c.manager.calibrated} /> {nameOf(m, c.manager.calibrated)}
              </span>
            </>
          )}
        </span>
      </div>

      {cal.agreed ? (
        <p className="muted">Your skip manager agreed with all your answers on this skill.</p>
      ) : (
        <div className="table-wrap">
          <table className="table cal-table">
            <thead>
              <tr>
                <th>Task</th>
                <th>You rated</th>
                <th>Skip manager rated</th>
                <th>Their reason</th>
              </tr>
            </thead>
            <tbody>
              {(cal.ratedBySkip ? c.tasks : changed).map((t) => (
                <tr key={t.id}>
                  <td>{t.name}</td>
                  <td>
                    <span className="cal-pill cal-you">{label(t.managerOriginal, m)}</span>
                  </td>
                  <td>
                    <span className="cal-pill cal-skip">{label(t.managerAnswer, m)}</span>
                  </td>
                  <td>{cal.ratedBySkip ? '' : cal.taskReasons?.[t.id] ? <span className="cal-reason">{cal.taskReasons[t.id]}</span> : <span className="muted">No reason recorded</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cal.ratedBySkip && cal.reason && (
        <p className="cal-reason">
          <strong>{cal.by || 'Skip manager'}'s comment:</strong> {cal.reason}
        </p>
      )}
    </div>
  )
}

const reviewedOf = (members: PublishedMember[]) =>
  members.map((m) => ({ m, clusters: m.snapshot.clusters.filter((c) => c.manager.calibration) })).filter((x) => x.clusters.length > 0)

/** Where the skip manager's ratings differ from the manager's, one square tile per person. Only managers see this. */
export function SkipCalibration({ members }: { members: PublishedMember[] }) {
  const reviewed = reviewedOf(members)
  const differences = reviewed.reduce((n, x) => n + x.clusters.filter((c) => c.manager.calibration && !c.manager.calibration.agreed).length, 0)

  return (
    <div className="stack">
      <Card
        title="Skip manager calibration"
        description="Where your skip manager rated a task differently from you, or rated a skill you did not evaluate. Open a person to see it. Your rating is shown in amber, theirs and their reasons in red, and agreement in green. Employees can't see any of this."
      >
        <div className="cal-legend" aria-label="Colour key">
          <span className="cal-pill cal-you">You rated</span>
          <span className="cal-pill cal-skip">Skip manager rated</span>
          <span className="cal-pill cal-agree">Agreed</span>
        </div>
        {reviewed.length === 0 ? (
          <Empty title="No calibration yet">When your skip manager reviews your evaluations, any differences show up here.</Empty>
        ) : (
          <p className="muted">
            {differences} {differences === 1 ? 'skill differs' : 'skills differ'} across {reviewed.length} {reviewed.length === 1 ? 'person' : 'people'}.
          </p>
        )}
      </Card>

      <div className="cal-grid">
        {reviewed.map(({ m, clusters }) => {
          const e = m.snapshot.employee
          const differs = clusters.filter((c) => c.manager.calibration && !c.manager.calibration.agreed).length
          return (
            <a key={m.id} className="cal-square" href={`#/team/calibration/${m.id}`} data-differs={differs > 0}>
              <span className="demo-avatar avatar-lg">{e.name.split(' ').map((p) => p[0]).join('').slice(0, 2)}</span>
              <strong>{e.name}</strong>
              <small className="muted">{e.designation}</small>
              {differs > 0 ? <span className="cal-pill cal-skip">{differs} differ</span> : <span className="cal-pill cal-agree">Agreed</span>}
              <small className="muted">
                {clusters.length} {clusters.length === 1 ? 'skill' : 'skills'} reviewed
              </small>
              <span className="cal-square-open">
                Open <ArrowRight size={13} />
              </span>
            </a>
          )
        })}
      </div>
    </div>
  )
}

/** The screen a tile opens: every skill the skip manager reviewed for one person, with a way back to the tiles. */
export function SkipCalibrationPerson({ members, id }: { members: PublishedMember[]; id: string }) {
  const found = reviewedOf(members).find((x) => x.m.id === id)
  const back = (
    <a className="back-link" href="#/team/calibration">
      <ArrowLeft size={14} /> Skip manager calibration
    </a>
  )
  if (!found) {
    return (
      <div className="stack">
        {back}
        <p className="muted">Your skip manager hasn't reviewed this person yet.</p>
      </div>
    )
  }
  const { m, clusters } = found
  const e = m.snapshot.employee
  const differs = clusters.filter((c) => c.manager.calibration && !c.manager.calibration.agreed).length
  return (
    <div className="stack">
      {back}
      <Card>
        <div className="profile-head">
          <span className="demo-avatar avatar-lg">{e.name.split(' ').map((p) => p[0]).join('').slice(0, 2)}</span>
          <div>
            <h2 className="card-title">{e.name}</h2>
            <p className="muted">
              {e.designation} · reviewed by {clusters[0].manager.calibration?.by || 'skip manager'}
            </p>
          </div>
          {differs > 0 ? <span className="cal-pill cal-skip">{differs} differ</span> : <span className="cal-pill cal-agree">Agreed</span>}
        </div>
        <div className="cal-legend" aria-label="Colour key">
          <span className="cal-pill cal-you">You rated</span>
          <span className="cal-pill cal-skip">Skip manager rated</span>
          <span className="cal-pill cal-agree">Agreed</span>
        </div>
        {clusters.map((c) => (
          <SkillDiff key={c.id} c={c} m={m.snapshot} />
        ))}
      </Card>
    </div>
  )
}
