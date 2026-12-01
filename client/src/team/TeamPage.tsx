import { useState } from 'react'
import { evaluationOf } from '../employee/logic'
import { NotPublished, PageHead } from '../employee/shared'
import { useTeam } from './TeamContext'
import { isPublished } from './logic'
import { TeamOverview } from './pages/Overview'
import { Evaluations } from './pages/Evaluations'
import { Tracking } from './pages/Tracking'
import { MemberDetail } from './pages/MemberDetail'
import { EvaluationEditor } from './pages/EvaluationEditor'
import { SkipCalibration, SkipCalibrationPerson } from './pages/SkipCalibration'

export type TeamRoute =
  | { view: 'overview' | 'validations' | 'tracking' }
  | { view: 'calibration'; empId?: string }
  | { view: 'member'; empId: string }
  | { view: 'validate'; empId: string }

const TABS = [
  { key: 'overview', label: 'Overview', href: '#/team', hint: "See how your whole team is doing at a glance: what's done and where the gaps are." },
  { key: 'validations', label: 'Evaluations', href: '#/team/validations', hint: 'Rate each person on their tasks. Your view is where their development starts.' },
  { key: 'tracking', label: 'Employee tracking', href: '#/team/tracking', hint: 'Check who has finished each step, and nudge anyone still pending.' },
  { key: 'calibration', label: 'Manager calibration', href: '#/team/calibration', hint: 'Find out what your manager had to say about your ratings, and why.' },
] as const

export function TeamPage({ route }: { route: TeamRoute }) {
  const { members, error, refresh } = useTeam()
  // The helper text for the tab being pointed at, and where along the bar to show it.
  const [hint, setHint] = useState<{ key: string; text: string; x: number } | null>(null)
  const showHint = (t: (typeof TABS)[number], el: HTMLElement) => setHint({ key: t.key, text: t.hint, x: el.offsetLeft + el.offsetWidth / 2 - (el.parentElement?.scrollLeft ?? 0) })

  if (error) {
    return (
      <div className="stack">
        <PageHead title="My team" />
        <p className="callout callout-bad">{error}</p>
        <div>
          <button className="btn btn-primary" onClick={() => void refresh()}>
            Try again
          </button>
        </div>
      </div>
    )
  }
  if (!members) return <p className="muted">Loading your team…</p>

  const published = members.filter(isPublished)
  // One evaluation per person: those not finished yet.
  const pending = published.filter((m) => evaluationOf(m.snapshot).state !== 'done').length

  // Focused screens: no tab bar.
  if (route.view === 'validate') return <EvaluationEditor empId={route.empId} />
  if (route.view === 'member') return <MemberDetail id={route.empId} />
  // A person's calibration is a screen of its own, with a back link to the tiles.
  if (route.view === 'calibration' && route.empId) return <SkipCalibrationPerson members={published} id={route.empId} />

  return (
    <>
      <header className="team-head">
        <h1 className="team-title">Team Development</h1>
        <p className="team-count">
          <span className="team-faces" aria-hidden>
            {members.slice(0, 5).map((m) => (
              <span key={m.id}>
                {m.snapshot.employee.name
                  .split(' ')
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)}
              </span>
            ))}
            {members.length > 5 && <span>+{members.length - 5}</span>}
          </span>
          <span>
            <strong>{members.length}</strong> direct report{members.length === 1 ? '' : 's'}
          </span>
        </p>
      </header>
      <div className="tab-bar" onMouseLeave={() => setHint(null)}>
        <nav className="journey journey-tinted" aria-label="Team sections">
          {TABS.map((t) => (
            <a
              key={t.key}
              href={t.href}
              className="journey-step"
              data-tab={t.key}
              aria-current={route.view === t.key ? 'page' : undefined}
              aria-describedby={hint?.key === t.key ? 'tab-hint' : undefined}
              onMouseEnter={(e) => showHint(t, e.currentTarget)}
              onFocus={(e) => showHint(t, e.currentTarget)}
              onBlur={() => setHint(null)}
              onClick={() => setHint(null)}
            >
              {t.label}
              {t.key === 'validations' && pending > 0 && (
                <span className="tab-count" aria-label={`${pending} pending`}>
                  {pending}
                </span>
              )}
            </a>
          ))}
        </nav>
        {hint && (
          // Kept inside the bar's width, so the end tabs' text doesn't run off the page.
          <p className="tab-hint" id="tab-hint" role="tooltip" data-tab={hint.key} style={{ left: `clamp(130px, ${hint.x}px, calc(100% - 130px))` }}>
            {hint.text}
          </p>
        )}
      </div>
      {published.length === 0 ? (
        <NotPublished />
      ) : (
        <>
          {route.view === 'overview' && <TeamOverview members={published} />}
          {route.view === 'validations' && <Evaluations members={published} />}
          {route.view === 'tracking' && <Tracking members={published} />}
          {route.view === 'calibration' && <SkipCalibration members={published} />}
        </>
      )}
    </>
  )
}
