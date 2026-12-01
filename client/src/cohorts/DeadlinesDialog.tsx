import { useEffect, useState } from 'react'
import { cohortApi } from '../api'
import { Button, Dialog, useToast } from '../components/ui'
import { useCohortId, useDispatchMaybe } from '../store'
import type { CohortDeadlines, CohortSummary } from '../types'
import { cohortLabel, useCohorts } from './CohortsContext'

const FIELDS: { key: keyof CohortDeadlines; label: string; hint: string }[] = [
  { key: 'selfAssessmentDeadline', label: 'Self assessment', hint: 'Last day employees can fill in and submit it. Leave empty for no deadline.' },
  { key: 'testDeadline', label: 'Objective test', hint: 'Last day employees can start the test. Leave empty for no deadline.' },
  { key: 'evaluationDeadline', label: 'Manager evaluation', hint: 'Last day managers can evaluate or change an evaluation.' },
  { key: 'calibrationDeadline', label: 'Skip manager calibration', hint: 'Last day calibration is open. It must be after the manager evaluation date.' },
]

const EMPTY: CohortDeadlines = { selfAssessmentDeadline: '', testDeadline: '', evaluationDeadline: '', calibrationDeadline: '' }

/** Change a cohort's four deadlines on their own, without going through the setup steps or publishing a new version. */
export function DeadlinesDialog({ cohort, onClose }: { cohort: CohortSummary | null; onClose: () => void }) {
  const toast = useToast()
  const { refresh } = useCohorts()
  const openId = useCohortId()
  const dispatch = useDispatchMaybe()
  const [loaded, setLoaded] = useState<{ id: string; values: CohortDeadlines } | null>(null)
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
        setLoaded({ id, values: { selfAssessmentDeadline: c.selfAssessmentDeadline ?? '', testDeadline: c.testDeadline ?? '', evaluationDeadline: c.evaluationDeadline ?? '', calibrationDeadline: c.calibrationDeadline ?? '' } })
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
      title="Edit deadlines"
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!ready || busy || missing || outOfOrder} onClick={() => void save()}>
            Save deadlines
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
            <input id={`dl-${f.key}`} className="input" type="date" value={values[f.key]} onChange={(e) => setLoaded({ id: loaded.id, values: { ...values, [f.key]: e.target.value } })} />
            <p className="field-hint">{f.hint}</p>
          </div>
        ))
      )}
      {ready && missing && <p className="field-error">Set both the manager evaluation and the calibration date.</p>}
      {ready && outOfOrder && <p className="field-error">Skip manager calibration must close after manager evaluations do.</p>}
    </Dialog>
  )
}
