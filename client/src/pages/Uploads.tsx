import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, ArrowRight, Download, FileSpreadsheet, Pencil, Save, Upload } from 'lucide-react'
import { AppIcon, Badge, Button, Card, useToast, type AppIconName } from '../components/ui'
import { uploadApi, uploadTitle, type SavedUpload } from '../api'
import { buildXlsx, downloadBlob } from '../lib/xlsx'
import { KINDS, kindOf, looksLike, readWorkbook, type SheetCheck, type SheetTable } from '../lib/masterUpload'

const ICONS: Record<string, AppIconName> = {
  questions: 'questions',
  'skill-mapping': 'framework',
  employees: 'department',
  'bolt-courses': 'learning-actions',
}

/** The start of Data uploads: a tile for each kind of upload. */
export function UploadsHome() {
  return (
    <div className="page stack">
      <header className="page-head">
        <h1>Data uploads</h1>
        <p className="muted">Choose what you are uploading. Each kind has its own workbook, and a workbook can hold several sheets.</p>
      </header>
      <div className="module-grid module-grid-home module-grid-uploads">
        {KINDS.map((k) => {
          return (
            <a key={k.id} href={`#/admin/uploads/${k.id}`} className="module-card">
              <span className="module-top">
                <span className="module-status module-status-live">Available</span>
                <AppIcon name={ICONS[k.id] ?? 'skills'} size={104} className="module-icon-right" />
              </span>
              <span>
                <strong className="module-title">{k.label}</strong>
                <span className="module-description">{k.description}</span>
              </span>
              <span className="module-action">
                Upload <ArrowRight size={14} />
              </span>
            </a>
          )
        })}
      </div>
    </div>
  )
}

/** A cell as plain data for saving: dates become ISO text, empty cells stay empty. */
const plain = (c: unknown) => (c instanceof Date ? c.toISOString() : c === undefined ? null : c)

/** A saved upload's name with a pencil to change it. Enter keeps the change, Escape drops it, and an empty name goes back to "v3". */
function RenameVersion({ upload, onRenamed }: { upload: SavedUpload; onRenamed: (name: string | null) => void }) {
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)

  const commit = async () => {
    if (busy) return
    const next = value.trim().replace(/\s+/g, ' ')
    if (next === (upload.name ?? '')) return setEditing(false)
    setBusy(true)
    try {
      onRenamed(await uploadApi.rename(upload.id, next))
      setEditing(false)
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't rename it. Try again.", 'error')
    } finally {
      setBusy(false)
    }
  }

  if (editing) {
    return (
      <input
        className="input"
        autoFocus
        maxLength={120}
        aria-label={`Name for version ${upload.version}`}
        placeholder={`v${upload.version}`}
        value={value}
        disabled={busy}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void commit()
          if (e.key === 'Escape') setEditing(false)
        }}
      />
    )
  }
  return (
    <span className="row-actions" style={{ justifyContent: 'flex-start', gap: 6 }}>
      <strong>{uploadTitle(upload)}</strong>
      {upload.name && <span className="muted">v{upload.version}</span>}
      <button
        type="button"
        className="icon-btn"
        aria-label={`Rename version ${upload.version}`}
        title="Rename"
        onClick={() => {
          setValue(upload.name ?? '')
          setEditing(true)
        }}
      >
        <Pencil size={14} />
      </button>
    </span>
  )
}

/** One section of Data uploads: a workbook of one kind of data (questionnaire, skill cluster mapping, employee directory), one sheet or many. */
export function Uploads({ kind }: { kind: string }) {
  const k = kindOf(kind)
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [sheets, setSheets] = useState<SheetTable[] | null>(null)
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [drag, setDrag] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<SavedUpload[] | null>(null)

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
    if (!/\.(xlsx|csv)$/i.test(f.name)) return toast('Use an .xlsx or .csv file.', 'error')
    setLoading(true)
    try {
      const tables = await readWorkbook(f)
      setSheets(tables)
      setFile(f)
      // A sheet that doesn't look like this kind of data starts unticked, so it can't slip in by accident.
      setSkipped(new Set(tables.filter((t) => !looksLike(k, t)).map((t) => t.name)))
    } catch {
      toast("Couldn't read that file. Check it isn't password-protected or open elsewhere.", 'error')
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

  // Keeps the included sheets exactly as uploaded, so each can be mapped to its destination later.
  const save = async () => {
    if (!file || !ready || blocked) return
    setSaving(true)
    try {
      const saved = await uploadApi.save(
        k.id,
        file.name,
        included.map((t) => ({ name: t.name, headers: t.headers, rows: t.rows.slice(t.headerRow + 1).map((r) => r.map(plain)), records: checks[t.name].records })),
      )
      toast(`Saved as version ${saved.version}: ${saved.records} ${noun(saved.records)} from ${included.length} sheet${included.length === 1 ? '' : 's'}`)
      setFile(null)
      setSheets(null)
      setSkipped(new Set())
      void loadSaved()
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save the upload. Try again.", 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page stack">
      <header className="page-head page-head-row">
        <div>
          <a className="link-btn" href="#/admin/uploads">
            <ArrowLeft size={14} /> Data uploads
          </a>
          <h1>{k.label}</h1>
          <p className="muted">{k.description}</p>
        </div>
        {k.templateHead && (
          <Button
            variant="primary"
            title="A blank workbook with the column headings. Add more sheets to it if you need them."
            onClick={() => downloadBlob(`${k.id}-template.xlsx`, buildXlsx(k.label, [k.templateHead!]))}
          >
            <Download size={14} /> Download {k.label.toLowerCase()} template
          </Button>
        )}
      </header>

      <Card title={`Upload ${k.label.toLowerCase()}`} description="An .xlsx with one or more sheets. A .csv counts as a single sheet.">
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
      </Card>

      {sheets && (
        <Card
          title={`${ready} ${noun(ready)} ready`}
          description={`${sheets.length} sheet${sheets.length === 1 ? '' : 's'} found · ${included.length} included. Untick a sheet to leave it out.`}
        >
          <div className="table-wrap">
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
                        {off ? (
                          <Badge>Left out</Badge>
                        ) : c.errors.length ? (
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
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="row-between" style={{ justifyContent: 'center' }}>
            <Button
              variant="primary"
              disabled={!ready || blocked || saving}
              title={blocked ? 'Fix or untick the sheets with errors first.' : undefined}
              onClick={() => void save()}
            >
              <Save size={14} /> {saving ? 'Saving…' : `Save ${ready} ${noun(ready)}`}
            </Button>
          </div>
        </Card>
      )}

      {saved && saved.length > 0 && (
        <Card title="Saved uploads" description="Every upload is kept as its own version. Pick the one to use for a cohort in Skill Framework Setup.">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Version</th>
                  <th>File</th>
                  <th>Sheets</th>
                  <th>{k.noun[1][0].toUpperCase() + k.noun[1].slice(1)}</th>
                  <th>Saved</th>
                </tr>
              </thead>
              <tbody>
                {saved.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <RenameVersion upload={u} onRenamed={(name) => setSaved((l) => l?.map((x) => (x.id === u.id ? { ...x, name } : x)) ?? l)} />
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
        </Card>
      )}
    </div>
  )
}
