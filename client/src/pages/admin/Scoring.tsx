import { useState } from 'react'
import { PencilLine } from 'lucide-react'
import { useDispatch, useStore } from '../../store'
import { Card, Field, Segmented, SetupGuide } from '../../components/ui'
import { percentToScore } from '../../lib/scale'
import { ReviewChoice } from './ReviewChoice'
import type { Bands, Difficulty, ScoringConfig } from '../../types'

export function Scoring() {
  const { config } = useStore()
  const dispatch = useDispatch()
  const s = config.scoring
  const set = (patch: Partial<ScoringConfig>) => dispatch({ type: 'config', update: (c) => ({ ...c, scoring: { ...c.scoring, ...patch } }) })

  return (
    <div className="stack">
      <SetupGuide step="Step 4 of 5 · Set calculation rules" title="Define how assessment results are interpreted" icon="scoring">
        Confirm score bands, question difficulty weights, development-gap triggers and the minimum result needed for progression. Use the simulator to test the rules before publishing.
      </SetupGuide>
      <ReviewChoice area="scoring" subject="scoring rules" />
      <Card
        title="Score bands"
        description="Convert a 0–100% result into a 1–4 proficiency score: named as set on the Framework step. 0 is reserved for “not assessed”."
      >
        <div className="bands">
          <BandEditor
            title="Manager evaluation"
            hint={config.scale.type === 'binary' ? 'Share of applicable tasks marked positive.' : 'Average rating, normalised to 0–100%.'}
            bands={s.manager}
            onChange={(manager) => set({ manager })}
          />
          <BandEditor title="Objective test" hint="Weighted test score as a percentage." bands={s.test} onChange={(test) => set({ test })} />
        </div>
        <Simulator />
      </Card>

      <Card title="Gap & progression rules" description="Applied to the manager and test scores. Self-rating is reflection only and never counts.">
        <Field label="A skill is cleared when both scores reach" hint="If either the manager score or the test score is below this, the skill is a development gap.">
          <Segmented
            label="Target score"
            value={s.progressionMin}
            // The same bar decides gaps and clearing, so the older separate gap threshold is kept in step with it.
            onChange={(v) => set({ progressionMin: v, courseTriggerBelow: v })}
            options={[1, 2, 3, 4].map((v) => ({ value: v as 1 | 2 | 3 | 4, label: String(v) }))}
          />
        </Field>
        <Field label="A different target for a level" hint="Optional. Where a proficiency level needs a higher or lower bar than the one above, set it here.">
          <div className="stack-xs">
            {config.levels.map((l) => (
              <label key={l.id} className="row-between">
                <span>{l.name}</span>
                <select
                  className="input"
                  style={{ width: 'auto' }}
                  value={s.levelTargets?.[l.id] ?? ''}
                  onChange={(e) => {
                    const { [l.id]: _drop, ...rest } = s.levelTargets ?? {}
                    set({ levelTargets: e.target.value ? { ...rest, [l.id]: Number(e.target.value) as 1 | 2 | 3 | 4 } : rest })
                  }}
                >
                  <option value="">Same as above ({s.progressionMin})</option>
                  {[1, 2, 3, 4].map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </Field>
        <Field label="When a score is missing" hint="Strict rule: no gap decision fires until both inputs exist, unless you choose otherwise.">
          <Segmented
            label="Missing input"
            value={s.missingInput}
            onChange={(v) => set({ missingInput: v })}
            options={[
              { value: 'incomplete', label: 'Mark incomplete and wait' },
              { value: 'treat-as-zero', label: 'Treat as 0' },
            ]}
          />
        </Field>
      </Card>

      <Card title="Deadlines" description="Employees fill in the self assessment and take the test up to their dates. Managers evaluate their team up to the evaluation date, and the skip-level manager can then review and change the answers up to the calibration date. Until the end of that last day employees do not see their manager's scores. After it, every score is shown, as given or as calibrated.">
        <Field label="Self assessment deadline" htmlFor="self-deadline" hint="Optional. The last day employees can fill in and submit the self assessment.">
          <input id="self-deadline" className="input" style={{ width: 'auto' }} type="date" value={config.selfAssessmentDeadline ?? ''} onChange={(e) => dispatch({ type: 'config', update: (c) => ({ ...c, selfAssessmentDeadline: e.target.value }) })} />
        </Field>
        <Field label="Objective test deadline" htmlFor="test-deadline" hint="Optional. The last day employees can start the objective test.">
          <input id="test-deadline" className="input" style={{ width: 'auto' }} type="date" value={config.testDeadline ?? ''} onChange={(e) => dispatch({ type: 'config', update: (c) => ({ ...c, testDeadline: e.target.value }) })} />
        </Field>
        <Field label="Manager evaluation deadline" htmlFor="eval-deadline" hint="The last day managers can evaluate or change an evaluation.">
          <input
            id="eval-deadline"
            className="input"
            style={{ width: 'auto' }}
            type="date"
            value={config.evaluationDeadline ?? ''}
            onChange={(e) => dispatch({ type: 'config', update: (c) => ({ ...c, evaluationDeadline: e.target.value }) })}
          />
        </Field>
        <Field label="Calibration deadline" htmlFor="cal-deadline" hint="The last day calibration is open. It must be after the evaluation deadline.">
          <input
            id="cal-deadline"
            className="input"
            style={{ width: 'auto' }}
            type="date"
            value={config.calibrationDeadline ?? ''}
            onChange={(e) => dispatch({ type: 'config', update: (c) => ({ ...c, calibrationDeadline: e.target.value }) })}
          />
        </Field>
      </Card>

      <Card title="Question difficulty weights" description="Points per correct answer when computing the weighted test score.">
        <div className="grid-3">
          {(['easy', 'medium', 'hard'] as Difficulty[]).map((d) => (
            <Field key={d} label={d[0].toUpperCase() + d.slice(1)} htmlFor={`w-${d}`}>
              <input
                id={`w-${d}`}
                className="input"
                type="number"
                min={0.1}
                step={0.5}
                value={s.weights[d]}
                onChange={(e) => set({ weights: { ...s.weights, [d]: Number(e.target.value) } })}
              />
            </Field>
          ))}
        </div>
      </Card>
    </div>
  )
}

function BandEditor({ title, hint, bands, onChange }: { title: string; hint: string; bands: Bands; onChange: (b: Bands) => void }) {
  const names = useStore().config.scoreNames
  const clamp = (n: number) => Math.max(0, Math.min(99, Math.round(Number.isFinite(n) ? n : 0)))
  const invalid = !(bands.s1Max < bands.s2Max && bands.s2Max < bands.s3Max && bands.s3Max < 100)
  const rows = [
    { score: 1, name: names[0], key: 's1Max', from: 0 },
    { score: 2, name: names[1], key: 's2Max', from: bands.s1Max + 1 },
    { score: 3, name: names[2], key: 's3Max', from: bands.s2Max + 1 },
  ] as const
  return (
    <div className="band-editor">
      <div className="band-editor-head">
        <div><p className="strong">{title}</p><p className="field-hint">{hint}</p></div>
        <span className="editable-badge"><PencilLine size={12} /> Editable</span>
      </div>
      <div className="band-bar" aria-hidden>
        <span style={{ flexGrow: bands.s1Max + 1 }} data-score="1" />
        <span style={{ flexGrow: Math.max(0, bands.s2Max - bands.s1Max) }} data-score="2" />
        <span style={{ flexGrow: Math.max(0, bands.s3Max - bands.s2Max) }} data-score="3" />
        <span style={{ flexGrow: Math.max(0, 100 - bands.s3Max) }} data-score="4" />
      </div>
      <p className="band-instruction">Set the highest percentage for Scores 1, 2 and 3. The next range updates automatically.</p>
      <div className="band-rows">
        {rows.map((r) => (
          <div key={r.score} className="band-row">
            <span className="band-chip" data-score={r.score}>{r.score}</span>
            <span className="band-range-label"><strong>Score {r.score} · {r.name}</strong><small>{r.from}% through</small></span>
            <label className="threshold-input"><input type="number" min={0} max={99} aria-label={`${title}: score ${r.score} maximum percentage`} value={bands[r.key]} onChange={(e) => onChange({ ...bands, [r.key]: clamp(e.target.valueAsNumber) })} /><span>% max</span></label>
          </div>
        ))}
        <div className="band-row">
          <span className="band-chip" data-score="4">4</span>
          <span className="band-range-label"><strong>Score 4 · {names[3]}</strong><small>{bands.s3Max + 1}% through 100%</small></span>
          <span className="auto-value">Calculated automatically</span>
        </div>
      </div>
      {invalid && <p className="field-error">Each band must end above the previous one and below 100%.</p>}
    </div>
  )
}

function Simulator() {
  const { config } = useStore()
  const { scoring: s } = config
  const [mgr, setMgr] = useState(70)
  const [test, setTest] = useState(55)
  const m = percentToScore(mgr, s.manager)
  const t = percentToScore(test, s.test)
  const cleared = m >= s.progressionMin && t >= s.progressionMin

  return (
    <div className="sim">
      <p className="preview-eyebrow">Try it</p>
      <div className="sim-grid">
        <label className="sim-input">
          <span>Manager %</span>
          <input type="range" min={0} max={100} value={mgr} onChange={(e) => setMgr(Number(e.target.value))} />
          <output>
            {mgr}% → <b data-score={m}>{m}</b>
          </output>
        </label>
        <label className="sim-input">
          <span>Test %</span>
          <input type="range" min={0} max={100} value={test} onChange={(e) => setTest(Number(e.target.value))} />
          <output>
            {test}% → <b data-score={t}>{t}</b>
          </output>
        </label>
        <div className="sim-result" data-state={cleared ? 'cleared' : 'gap'}>
          {cleared ? 'Skill cleared' : 'Development gap'}
        </div>
      </div>
    </div>
  )
}

