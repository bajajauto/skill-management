import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Download, FileSpreadsheet, Save, Upload } from 'lucide-react'
import { Badge, Button, Card, ConfirmDialog, useToast } from '../components/ui'
import { SavedUploads } from '../components/SavedUploads'
import { orgApi, uploadApi, uploadTitle, type EmployeeRecord, type SavedUpload } from '../api'
import { buildXlsx, downloadBlob } from '../lib/xlsx'
import { employeeRecords, kindOf, looksLike, readEmployees, readWorkbook, type RowIssue, type SheetCheck, type SheetTable } from '../lib/masterUpload'
import { EmployeeForm } from './EmployeeForm'

/** A cell as plain data for saving: dates become ISO text, empty cells stay empty. */
const plain = (c: unknown) => (c instanceof Date ? c.toISOString() : c === undefined ? null : c)

/** What the check found for one sheet: errors, or Ready with any warnings. */
function SheetResult({ c }: { c: SheetCheck }) {
  return c.errors.length ? (
    <ul className="notes notes-error">
      {c.errors.slice(0, 3).map((e, i) => (
        <li key={i}>
          <AlertTriangle size={14} /> {e}
        </li>
      ))}
    </ul>
  ) : (
    <>
      <Badge tone="good">Ready</Badge>
      {c.issues && c.issues.some((i) => i.left) && <Badge tone="warn">{c.issues.filter((i) => i.left).length} left out</Badge>}
      {c.issues && c.issues.some((i) => !i.left) && <Badge>{c.issues.filter((i) => !i.left).length} to check</Badge>}
      {c.warnings.length > 0 && (
        <details className="notes notes-warn">
          <summary>
            {c.warnings.length} warning{c.warnings.length > 1 ? 's' : ''}
          </summary>
          <ul>
            {c.warnings.slice(0, 20).map((w, i) => (
              <li key={i}>{w}</li>
            ))}
            {c.warnings.length > 20 && <li>…and {c.warnings.length - 20} more</li>}
          </ul>
        </details>
      )}
    </>
  )
}

/** Rows that have something to fix: which are left out, which are in but disagree with the rest. Downloadable so they can be corrected and uploaded again. */
function Issues({ issues, headers }: { issues: RowIssue[]; headers: string[] }) {
  const left = issues.filter((i) => i.left).length
  const download = () => {
    const cols = headers.filter(Boolean)
    const idx = headers.map((h, i) => (h ? i : -1)).filter((i) => i >= 0)
    const cell = (v: unknown) => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v))
    downloadBlob(
      'employees-to-fix.xlsx',
      buildXlsx('To fix', [[...cols, 'Row', 'What to fix', 'Status'], ...issues.map((i) => [...idx.map((x) => cell(i.row[x])), String(i.line), i.problems.join('. '), i.left ? 'Left out' : 'Brought in, please check'])]),
    )
  }
  return (
    <div className="upl-issues">
      <div className="row-between">
        <div>
          <strong>
            {issues.length} row{issues.length === 1 ? '' : 's'} to look at
          </strong>
          <p className="muted">
            {left > 0 && `${left} ${left === 1 ? 'is' : 'are'} left out and the rest go in. `}
            {issues.length - left > 0 && `${issues.length - left} ${issues.length - left === 1 ? 'goes' : 'go'} in but disagree${issues.length - left === 1 ? 's' : ''} with other rows. `}
            Fix them in the file and upload it again
          </p>
        </div>
        <Button onClick={download}>
          <Download size={14} /> Download these rows
        </Button>
      </div>
      <div className="table-wrap upl-issues-table">
        <table className="table">
          <thead>
            <tr>
              <th>Row</th>
              <th>Ticket ID</th>
              <th>Name</th>
              <th>What to fix</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {issues.slice(0, 100).map((i) => (
              <tr key={i.line}>
                <td>{i.line}</td>
                <td>{i.ticketId || '—'}</td>
                <td className="cell-text">{i.name || '—'}</td>
                <td className="cell-text">{i.problems.join('. ')}</td>
                <td>{i.left ? <Badge tone="warn">Left out</Badge> : <Badge>Check</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {issues.length > 100 && <p className="muted">Showing the first 100. Download to see all {issues.length}</p>}
    </div>
  )
}

/** One section of Data uploads: a workbook of one kind of data (questionnaire, skill cluster mapping, employee directory), one sheet or many. */
export function Uploads({ kind, onSaved }: { kind: string; onSaved?: () => void }) {
  const k = kindOf(kind)
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [sheets, setSheets] = useState<SheetTable[] | null>(null)
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [drag, setDrag] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [stage, setStage] = useState('')
  const [saved, setSaved] = useState<SavedUpload[] | null>(null)
  // The employee directory is either replaced by a whole new file, or added to by file or by form.
  const [action, setAction] = useState<'replace' | 'add'>('add')
  const [how, setHow] = useState<'file' | 'form'>('file')
  const [confirm, setConfirm] = useState<{ removed: number; stay: number; added: number; what: string; run: () => void } | null>(null)
  const [applying, setApplying] = useState('')

  const loadSaved = useCallback(async () => {
    try {
      setSaved(await uploadApi.list(kind))
    } catch {
      setSaved([])
    }
  }, [kind])
  useEffect(() => {
    void loadSaved()
  }, [loadSaved])

  const pick = async (f: File | undefined) => {
    if (!f || !k) return
    if (!/\.(xlsx|csv)$/i.test(f.name)) return toast('Use an .xlsx or .csv file', 'error')
    setLoading(true)
    try {
      const tables = await readWorkbook(f)
      setSheets(tables)
      setFile(f)
      // A sheet that doesn't look like this kind of data starts unticked, so it can't slip in by accident.
      setSkipped(new Set(tables.filter((t) => !looksLike(k, t)).map((t) => t.name)))
    } catch {
      toast("Couldn't read that file. Check it isn't password-protected or open elsewhere", 'error')
    } finally {
      setLoading(false)
    }
  }

  const checks = useMemo(() => {
    const out: Record<string, SheetCheck> = {}
    for (const t of sheets ?? []) out[t.name] = k!.check(t)
    return out
  }, [sheets, k])

  if (!k) return null
  const included = (sheets ?? []).filter((t) => !skipped.has(t.name))
  const ready = included.reduce((n, t) => n + (checks[t.name]?.errors.length ? 0 : (checks[t.name]?.records ?? 0)), 0)
  const blocked = included.some((t) => checks[t.name]?.errors.length)
  const noun = (n: number) => k.noun[n === 1 ? 0 : 1]
  // An employee directory is one list, so a single sheet is shown as the file itself rather than as a sheet to pick.
  const onlyOne = k.id === 'employees' && sheets?.length === 1

  // Keeps the included sheets exactly as uploaded, so each can be mapped to its destination later.
  const replacing = k.id === 'employees' && action === 'replace'
  const adding = k.id === 'employees' && action === 'add'
  // People whose rows were held back for fixing are not removed by a replace.
  const heldBack = included.flatMap((t) => (checks[t.name]?.issues ?? []).filter((i) => i.left && i.ticketId).map((i) => i.ticketId))

  // Replacing removes people, so say how many first. `run` happens once it is confirmed.
  const confirmReplace = async (records: EmployeeRecord[], held: string[], what: string, run: () => void) => {
    try {
      const have = await orgApi.employees()
      const incoming = new Set([...records.map((r) => r.ticketId), ...held].map((x) => x.toLowerCase()))
      const removed = have.filter((e) => !incoming.has(e.ticketId.toLowerCase())).length
      const current = new Set(have.map((e) => e.ticketId.toLowerCase()))
      const added = records.filter((r) => !current.has(r.ticketId.toLowerCase())).length
      setConfirm({ removed, stay: have.length - removed, added, what, run })
    } catch {
      toast("Couldn't read the current directory. Try again", 'error')
    }
  }
  const askReplace = () => {
    if (!ready || blocked) return
    void confirmReplace(included.flatMap(employeeRecords), heldBack, 'this file', () => void save())
  }

  // Makes a saved version the whole directory.
  const useVersion = async (u: SavedUpload) => {
    try {
      const full = await uploadApi.get(u.id)
      const reads = full.sheets.map((s) => readEmployees({ name: s.name, rows: [s.headers, ...s.rows] as SheetTable['rows'], headerRow: 0, headers: s.headers.map((h) => String(h ?? '')), dataRows: s.rows.length }))
      if (reads.some((r) => r.missing.length)) return toast('That version is missing columns the directory needs', 'error')
      const records = reads.flatMap((r) => r.records)
      const held = reads.flatMap((r) => r.issues.filter((i) => i.left && i.ticketId).map((i) => i.ticketId))
      if (!records.length) return toast('That version has no employees that can be brought in', 'error')
      void confirmReplace(records, held, uploadTitle(u), async () => {
        setApplying('Updating the employee table…')
        try {
          const r = await orgApi.importEmployees(records, { replace: true, keep: held, sourceId: u.id, onProgress: (d, n) => setApplying(`Updating the employee table… ${d.toLocaleString()} of ${n.toLocaleString()}`) })
          toast(`Directory replaced with ${uploadTitle(u)}: ${r.created} added, ${r.updated} updated${r.removed ? `, ${r.removed} removed` : ''}${r.errors.length ? `. ${r.errors.length} could not be saved, starting with ${r.errors[0]}` : ''}`, r.errors.length ? 'error' : undefined)
          void loadSaved()
          onSaved?.()
        } catch (e) {
          toast(e instanceof Error ? e.message : "Couldn't replace the directory. Try again", 'error')
        } finally {
          setApplying('')
        }
      })
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't open that version", 'error')
    }
  }

  const save = async () => {
    if (!file || !ready || blocked) return
    setConfirm(null)
    setSaving(true)
    setStage('Saving…')
    let sourceId: number | undefined
    try {
      // A file that adds to the directory goes straight in; one that replaces it is also kept as a version.
      if (!adding) {
        const saved = await uploadApi.save(
          k.id,
          file.name,
          included.map((t) => ({ name: t.name, headers: t.headers, rows: t.rows.slice(t.headerRow + 1).map((r) => r.map(plain)), records: checks[t.name].records })),
        )
        sourceId = saved.id
        toast(`Saved as version ${saved.version}: ${saved.records} ${noun(saved.records)} from ${included.length} sheet${included.length === 1 ? '' : 's'}`)
      }
      // The employee directory also fills the employee table, which Team and job profile setup works from.
      if (k.id === 'employees') {
        setStage('Updating the employee table…')
        try {
          const r = await orgApi.importEmployees(included.flatMap(employeeRecords), { replace: replacing, keep: heldBack, sourceId, onProgress: (d, n) => setStage(`Updating the employee table… ${d.toLocaleString()} of ${n.toLocaleString()}`) })
          toast(`Employee directory ${replacing ? 'replaced' : 'updated'}: ${r.created} added, ${r.updated} updated${r.removed ? `, ${r.removed} removed` : ''}${r.errors.length ? `. ${r.errors.length} could not be saved, starting with ${r.errors[0]}` : ''}${r.warnings.length ? `. ${r.warnings[0]}` : ''}`, r.errors.length ? 'error' : undefined)
        } catch (e) {
          toast(e instanceof Error ? e.message : "The upload was saved but the employee table couldn't be updated", 'error')
        }
      }
      setFile(null)
      setSheets(null)
      setSkipped(new Set())
      void loadSaved()
      onSaved?.()
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save the upload. Try again", 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="stack">
      <header className="upl-head">
        <div>
          <h2>{k.label}</h2>
          <p className="muted">{k.description}</p>
        </div>
        {k.templateHead && (
          <Button
            variant="primary"
            title="A blank workbook with the column headings. Add more sheets to it if you need them"
            onClick={() => downloadBlob(`${k.id}-template.xlsx`, buildXlsx(k.label, [k.templateHead!]))}
          >
            <Download size={14} /> Download {k.label.toLowerCase()} template
          </Button>
        )}
      </header>

      {k.id === 'employees' && (
        <div className="upl-modes">
          <div className="segmented" role="radiogroup" aria-label="What to do with the directory">
            {(
              [
                ['replace', 'Replace the whole directory'],
                ['add', 'Add to the directory'],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={action === id} className="segmented-item" onClick={() => setAction(id)}>
                {label}
              </button>
            ))}
          </div>
          {action === 'add' && (
            <div className="segmented" role="radiogroup" aria-label="How to add">
              {(
                [
                  ['file', 'From an Excel file'],
                  ['form', 'By form'],
                ] as const
              ).map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={how === id} className="segmented-item" onClick={() => setHow(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <p className="muted">
            {action === 'add'
              ? 'New people are added to the employees already there. A ticket ID that is already there is updated, and nobody is removed'
              : 'The file becomes the whole directory. Anyone who is not in it is removed, and you are told how many before anything changes'}
          </p>
        </div>
      )}

      {k.id === 'employees' && action === 'add' && how === 'form' && <EmployeeForm onSaved={() => onSaved?.()} />}

      {!(adding && how === 'form') && <Card title={replacing ? 'Upload the full directory' : adding ? 'Add employees to existing directory' : `Upload ${k.label.toLowerCase()}`} description={k.id === 'employees' ? 'An .xlsx or .csv with one row per employee' : 'An .xlsx with one or more sheets. A .csv counts as a single sheet'}>
        <div
          className={`drop ${drag ? 'drop-active' : ''}`}
          style={{ cursor: 'pointer' }}
          role="button"
          tabIndex={0}
          aria-label={file ? 'Choose a different file' : 'Choose a file to upload'}
          onClick={() => input.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              input.current?.click()
            }
          }}
          onDragOver={(e) => (e.preventDefault(), setDrag(true))}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDrag(false)
            void pick(e.dataTransfer.files[0])
          }}
        >
          <input ref={input} type="file" accept=".xlsx,.csv" hidden onClick={(e) => e.stopPropagation()} onChange={(e) => void pick(e.target.files?.[0])} />
          {file ? <FileSpreadsheet size={20} /> : <Upload size={20} />}
          <p className="strong">{loading ? 'Reading file…' : file ? file.name : 'Click to choose a file, or drop it here'}</p>
          <p className="muted">{file ? 'Click to choose a different file' : '.xlsx or .csv'}</p>
        </div>
      </Card>}

      {sheets && !(adding && how === 'form') && (
        <Card
          title={`${ready} ${noun(ready)} ready`}
          description={onlyOne ? undefined : `${sheets.length} sheet${sheets.length === 1 ? '' : 's'} found · ${included.length} included. Untick a sheet to leave it out`}
        >
          {onlyOne && file && (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Date</th>
                    <th>{k.noun[1][0].toUpperCase() + k.noun[1].slice(1)}</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="cell-text">
                      <strong>{file.name}</strong>
                      <details>
                        <summary className="muted">{sheets[0].headers.filter(Boolean).length} columns</summary>
                        <p className="muted">{sheets[0].headers.filter(Boolean).join(' · ')}</p>
                      </details>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }} title="When the file was last changed">
                      {new Date(file.lastModified).toLocaleDateString(undefined, { dateStyle: 'medium' })}
                    </td>
                    <td>{checks[sheets[0].name].errors.length ? '—' : checks[sheets[0].name].records}</td>
                    <td className="cell-text">
                      <SheetResult c={checks[sheets[0].name]} />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          {!onlyOne && <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th className="col-check" />
                  <th>Sheet</th>
                  <th>{k.noun[1][0].toUpperCase() + k.noun[1].slice(1)}</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {sheets.map((t) => {
                  const c = checks[t.name]
                  const off = skipped.has(t.name)
                  return (
                    <tr key={t.name} data-inactive={off}>
                      <td className="col-check">
                        <input
                          type="checkbox"
                          aria-label={`Include ${t.name}`}
                          checked={!off}
                          onChange={() =>
                            setSkipped((s) => {
                              const n = new Set(s)
                              if (!n.delete(t.name)) n.add(t.name)
                              return n
                            })
                          }
                        />
                      </td>
                      <td className="cell-text">
                        <strong>{t.name}</strong>
                        {!looksLike(k, t) && <Badge tone="warn">Doesn’t look like {k.label.toLowerCase()}</Badge>}
                        <details>
                          <summary className="muted">{t.headers.filter(Boolean).length} columns</summary>
                          <p className="muted">{t.headers.filter(Boolean).join(' · ')}</p>
                        </details>
                      </td>
                      <td>{c.errors.length ? '—' : c.records}</td>
                      <td className="cell-text">
                        {off ? <Badge>Left out</Badge> : <SheetResult c={c} />}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>}
          {included.map((t) =>
            checks[t.name]?.issues?.length ? <Issues key={t.name} issues={checks[t.name].issues!} headers={t.headers} /> : null,
          )}
          <div className="row-between" style={{ justifyContent: 'center' }}>
            <Button
              variant="primary"
              disabled={!ready || blocked || saving}
              title={blocked ? 'Fix or untick the sheets with errors first' : undefined}
              onClick={() => (replacing ? askReplace() : void save())}
            >
              <Save size={14} /> {saving ? stage : replacing ? `Replace with ${ready} ${noun(ready)}` : adding ? `Add ${ready} ${noun(ready)}` : `Save ${ready} ${noun(ready)}`}
            </Button>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={!!confirm}
        title="Replace the whole directory?"
        message={
          confirm &&
          (confirm.removed
            ? `${confirm.removed} current ${confirm.removed === 1 ? 'employee is' : 'employees are'} not in ${confirm.what} and will be removed, along with their job profile and skill history. The other ${confirm.stay} are updated with what ${confirm.what === 'this file' ? 'the file' : 'it'} says${confirm.added ? `, and ${confirm.added} new ${confirm.added === 1 ? 'person is' : 'people are'} added` : ''}`
            : `Nobody will be removed. All ${confirm.stay} current employees are in ${confirm.what} and are updated with what it says${confirm.added ? `, and ${confirm.added} new ${confirm.added === 1 ? 'person is' : 'people are'} added` : ''}`)
        }
        confirmLabel={confirm?.removed ? `Replace and remove ${confirm.removed}` : 'Replace'}
        danger={!!confirm?.removed}
        onConfirm={() => {
          const run = confirm?.run
          setConfirm(null)
          run?.()
        }}
        onClose={() => setConfirm(null)}
      />

      {applying && (
        <p className="notes" role="status">
          {applying}
        </p>
      )}
      {saved && saved.length > 0 && <SavedUploads kind={k} uploads={saved} onChange={setSaved} onUse={k.id === 'employees' ? (u) => void useVersion(u) : undefined} busy={!!applying || saving} />}
    </div>
  )
}
