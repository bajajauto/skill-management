import { useEffect, useState } from 'react'
import { uploadApi, uploadTitle, type SavedUpload } from '../../api'
import { Badge, Button, Dialog, useToast } from '../../components/ui'
import { parseQuestionRows } from '../../lib/importers'
import { useDispatch, useStore } from '../../store'
import type { Question } from '../../types'

/**
 * Loads one saved questionnaire upload (a version) into this cohort's question bank.
 * The cohort gets its own copy, so choosing or changing a version here never touches another cohort.
 */
export function SavedQuestionnaire({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { config, nodes, questions } = useStore()
  const dispatch = useDispatch()
  const toast = useToast()
  const [list, setList] = useState<SavedUpload[] | null>(null)
  const [pick, setPick] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setPick(null)
    setList(null)
    uploadApi
      .list('questions')
      .then((l) => (setList(l), setPick(l[0]?.id ?? null)))
      .catch(() => setList([]))
  }, [open])

  const chosen = list?.find((u) => u.id === pick)

  const use = async (mode: 'replace' | 'add') => {
    if (!chosen) return
    setBusy(true)
    try {
      const upload = await uploadApi.get(chosen.id)
      const skills = nodes.filter((n) => n.type === 'skill')
      // Every sheet of the workbook is read like an uploaded question file; the same question on two sheets is kept once.
      const seen = new Set(mode === 'add' ? questions.map((q) => q.text.trim().toLowerCase()) : [])
      const items: Question[] = []
      for (const sheet of upload.sheets) {
        const parsed = parseQuestionRows([sheet.headers, ...sheet.rows] as Parameters<typeof parseQuestionRows>[0], { skills, config, defaultSkillId: null, defaultLevelId: null })
        for (const q of parsed.items) {
          const key = q.text.trim().toLowerCase()
          if (seen.has(key)) continue
          seen.add(key)
          items.push(q)
        }
      }
      if (!items.length) {
        toast('No questions could be read from that version.', 'error')
        return
      }
      if (mode === 'replace' && questions.length) dispatch({ type: 'questions/delete', ids: questions.map((q) => q.id) })
      dispatch({ type: 'questions/add', questions: items })
      const unmapped = items.filter((q) => !q.skillId || !q.levelId).length
      toast(`Loaded ${items.length} question${items.length === 1 ? '' : 's'} from ${uploadTitle(upload)}${unmapped ? ` · ${unmapped} still to map to a skill and level` : ''}`)
      onClose()
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't load that version. Try again.", 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title="Use a saved questionnaire"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {questions.length > 0 && (
            <Button disabled={!chosen || busy} onClick={() => void use('add')}>
              Add to the {questions.length} existing
            </Button>
          )}
          <Button variant="primary" disabled={!chosen || busy} onClick={() => void use('replace')}>
            {busy ? 'Loading…' : questions.length > 0 ? `Replace with ${chosen ? uploadTitle(chosen) : 'this version'}` : `Use ${chosen ? uploadTitle(chosen) : 'this version'}`}
          </Button>
        </>
      }
    >
      <p className="muted">
        Pick the saved version to use for this cohort. {questions.length > 0 ? 'Replace swaps this cohort’s questions for the version; add keeps them and brings in the rest. ' : ''}Other cohorts are not changed.
      </p>
      {list === null ? (
        <p className="muted">Loading…</p>
      ) : list.length === 0 ? (
        <p className="muted">Nothing saved yet. Upload a questionnaire in Data Uploads first.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th className="col-check" />
                <th>Version</th>
                <th>File</th>
                <th>Sheets</th>
                <th>Questions</th>
                <th>Saved</th>
              </tr>
            </thead>
            <tbody>
              {list.map((u, i) => (
                <tr key={u.id}>
                  <td className="col-check">
                    <input type="radio" name="saved-version" aria-label={uploadTitle(u)} checked={pick === u.id} onChange={() => setPick(u.id)} />
                  </td>
                  <td>
                    <strong>{uploadTitle(u)}</strong> {u.name && <span className="muted">v{u.version}</span>} {i === 0 && <Badge tone="good">Latest</Badge>}
                  </td>
                  <td className="cell-text">{u.fileName}</td>
                  <td>{u.sheets}</td>
                  <td>{u.records}</td>
                  <td>{new Date(u.uploadedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  )
}
