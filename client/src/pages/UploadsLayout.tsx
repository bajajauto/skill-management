import { useCallback, useEffect, useState } from 'react'
import { orgApi, uploadApi } from '../api'
import { AppIcon, type AppIconName } from '../components/ui'
import { kindOf } from '../lib/masterUpload'
import { Uploads } from './Uploads'
import { TeamSetup } from './TeamSetup'

/** The order the steps come in: people first, then how they are grouped, then what they are assessed on, then learning. */
export const UPLOAD_STEPS = ['employees', 'teams', 'skill-mapping', 'questions', 'bolt-courses'] as const

const STEP: Record<(typeof UPLOAD_STEPS)[number], { icon: AppIconName; label?: string }> = {
  employees: { icon: 'department' },
  teams: { icon: 'validation', label: 'Teams and job profiles' },
  'skill-mapping': { icon: 'framework' },
  questions: { icon: 'questions' },
  'bolt-courses': { icon: 'learning-actions' },
}

/** What a step holds right now. These are never "done": versions are added and removed all the time. */
type Status = { text: string; flag?: string }

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** Data uploads: the steps down the left, each with what it currently holds, and the chosen step's screen on the right. */
export function UploadsLayout({ step }: { step: string }) {
  const current = ((UPLOAD_STEPS as readonly string[]).includes(step) ? step : UPLOAD_STEPS[0]) as (typeof UPLOAD_STEPS)[number]
  const [status, setStatus] = useState<Record<string, Status>>({})

  const refresh = useCallback(async () => {
    const out: Record<string, Status> = {}
    await Promise.all(
      UPLOAD_STEPS.map(async (id) => {
        try {
          if (id === 'teams') {
            const [teams, people] = await Promise.all([orgApi.teams(), orgApi.employees()])
            const open = people.filter((p) => p.teamId && p.tag !== 'assigned').length
            out[id] = { text: teams.length ? plural(teams.length, 'team', 'teams') : 'No teams yet', flag: open ? `${open.toLocaleString()} to assign` : undefined }
            return
          }
          const versions = await uploadApi.list(id)
          const latest = versions[0]
          const k = kindOf(id)!
          out[id] = { text: latest ? `${plural(latest.records, k.noun[0], k.noun[1])} · updated ${day(latest.uploadedAt)}` : 'Nothing uploaded yet' }
        } catch {
          out[id] = { text: '' }
        }
      }),
    )
    setStatus(out)
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])

  const index = UPLOAD_STEPS.indexOf(current)

  return (
    <div className="page upl-page stack">
      <header className="page-head">
        <h1>Data uploads</h1>
      </header>
      <div className="upl-layout">
        <nav className="upl-steps" aria-label="Upload steps">
          <ol>
            {UPLOAD_STEPS.map((id, i) => {
              const s = status[id]
              return (
                <li key={id}>
                  <a href={`#/admin/uploads/${id}`} className="upl-step" data-step={id} aria-current={current === id ? 'step' : undefined}>
                    <span className="upl-icon" aria-hidden>
                      <AppIcon name={STEP[id].icon} size={30} />
                    </span>
                    <span className="upl-step-text">
                      <span className="upl-kicker">Step {i + 1}</span>
                      <strong>{STEP[id].label ?? kindOf(id)!.label}</strong>
                      <span className="upl-status">
                        {s?.text ?? ' '}
                        {s?.flag && <span className="upl-flag">{s.flag}</span>}
                      </span>
                    </span>
                  </a>
                </li>
              )
            })}
          </ol>
        </nav>
        <section className="upl-panel" data-step={current}>
          <span className="upl-panel-kicker">
            Step {index + 1} of {UPLOAD_STEPS.length}
          </span>
          {current === 'teams' ? <TeamSetup onChanged={refresh} /> : <Uploads key={current} kind={current} onSaved={refresh} />}
        </section>
      </div>
    </div>
  )
}
