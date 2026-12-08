import { useEffect, useState } from 'react'
import { cohortApi } from '../api'
import { Button, Dialog, useToast } from '../components/ui'
import { cycleErrors, today } from '../lib/cycle'
import { useCohortId, useDispatchMaybe } from '../store'
import type { CohortDeadlines, CohortSummary } from '../types'
import { cohortLabel, useCohorts } from './CohortsContext'

const FIELDS: { key: keyof CohortDeadlines; label: string; hint: string }[] = [
  { key: 'cycleStartDate', label: 'Cycle start', hint: 'The first day employees can see this cohort.' },
  { key: 'cycleEndDate', label: 'Cycle end', hint: 'The cohort is marked completed after this day. Move it forward to extend the cycle.' },
  { key: 'selfAssessmentDeadline', label: 'Self assessment', hint: 'Last day employees can fill in and submit it. Leave empty for no deadline.' },
  { key: 'testDeadline', label: 'Objective test', hint: 'Last day employees can take the test. Correct answers are shown after it; with no date, as soon as a test is submitted.' },
  { key: 'evaluationDeadline', label: 'Manager evaluation', hint: 'Last day managers can evaluate or change an evaluation.' },
  { key: 'calibrationDeadline', label: 'Skip manager calibration', hint: 'Last day calibration is open. It must be after the manager evaluation date.' },
]

const EMPTY: CohortDeadlines = { cycleStartDate: '', cycleEndDate: '', selfAssessmentDeadline: '', testDeadline: '', evaluationDeadline: '', calibrationDeadline: '' }

/** Change a cohort's cycle dates and deadlines on their own, without going through the setup steps or publishing a new version. */
export function DeadlinesDialog({ cohort, onClose }: { cohort: CohortSummary | null; onClose: () => void }) {
  const toast = useToast()
  const { refresh } = useCohorts()
  const openId = useCohortId()
  const dispatch = useDispatchMaybe()
  const [loaded, setLoaded] = useState<{ id: string; values: CohortDeadlines; savedEnd: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const id = cohort?.id

  useEffect(() => {
    if (!id) return
    let stale = false
    cohortApi
      .get(id)
      .then((s) => {
        if (stale) return
        const c = s.config
        setLoaded({ id, savedEnd: c.cycleEndDate ?? '', values: { cycleStartDate: c.cycleStartDate ?? '', cycleEndDate: c.cycleEndDate ?? '', selfAssessmentDeadline: c.selfAssessmentDeadline ?? '', testDeadline: c.testDeadline ?? '', evaluationDeadline: c.evaluationDeadline ?? '', calibrationDeadline: c.calibrationDeadline ?? '' } })
      })
      .catch((e) => toast(e instanceof Error ? e.message : 'Could not load the deadlines', 'error'))
    return () => {
      stale = true
    }
  }, [id, toast])

  const ready = loaded !== null && loaded.id === id
  const values = ready ? loaded.values : EMPTY
  const missing = !values.evaluationDeadline || !values.calibrationDeadline
  const outOfOrder = !missing && values.calibrationDeadline <= values.evaluationDeadline
  const problem = ready && !missing && !outOfOrder ? cycleErrors(values)[0] : undefined
  // Starting after the last cycle ended begins a new one.
  const fresh = ready && cohort?.status !== 'draft' && !!loaded.savedEnd && loaded.savedEnd < today() && values.cycleStartDate > loaded.savedEnd
  const close = () => {
    setLoaded(null)
    onClose()
  }

  const save = async () => {
    if (!id) return
    setBusy(true)
    try {
      await cohortApi.setDeadlines(id, values)
      // The cohort open in setup holds its own copy: bring it up to date so a later auto-save keeps these dates.
      if (openId === id) dispatch?.({ type: 'config', update: (c) => ({ ...c, ...values }) })
      toast('Deadlines updated')
      close()
      await refresh()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save the deadlines', 'error')
    }
    setBusy(false)
  }

  return (
    <Dialog
      open={cohort !== null}
      onClose={close}
      title="Edit dates and deadlines"
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!ready || busy || missing || outOfOrder || !!problem} onClick={() => void save()}>
            {fresh ? 'Start new cycle' : 'Save dates'}
          </Button>
        </>
      }
    >
      {cohort && (
        <p className="muted">
          {cohortLabel(cohort)}.{cohort.status === 'draft' ? ' These apply once the cohort is published.' : ' Changes apply straight away.'} Each date is the last open day.
        </p>
      )}
      {!ready ? (
        <p className="muted">Loading…</p>
      ) : (
        FIELDS.map((f) => (
          <div key={f.key} className="field">
            <label className="field-label" htmlFor={`dl-${f.key}`}>
              {f.label}
            </label>
            <input id={`dl-${f.key}`} className="input" type="date" value={values[f.key]} onChange={(e) => setLoaded({ ...loaded, values: { ...values, [f.key]: e.target.value } })} />
            <p className="field-hint">{f.hint}</p>
          </div>
        ))
      )}
      {ready && cohort?.ended && <p className="callout callout-warn">This cycle ended on {loaded.savedEnd}. To reopen it, move the end date forward. To start the next cycle, set a start date after {loaded.savedEnd} too.</p>}
      {fresh && <p className="callout callout-warn">This starts a new cycle. Self assessments, tests, evaluations and calibrations for this business unit begin again from nothing. The old ones are kept in the database but no longer shown.</p>}
      {problem && <p className="field-error">{problem}</p>}
      {ready && missing && <p className="field-error">Set both the manager evaluation and the calibration date.</p>}
      {ready && outOfOrder && <p className="field-error">Skip manager calibration must close after manager evaluations do.</p>}
    </Dialog>
  )
}
