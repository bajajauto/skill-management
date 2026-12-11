import { useEffect, useMemo, useState } from 'react'
import { Eye, Pencil, RefreshCw, Search, Star, Trash2 } from 'lucide-react'
import { uploadApi, uploadTitle, type SavedUpload } from '../api'
import { readQuestionSheet, type Row } from '../lib/importers'
import type { kindOf } from '../lib/masterUpload'
import { Badge, Button, Card, ConfirmDialog, Dialog, useToast } from './ui'

type Kind = NonNullable<ReturnType<typeof kindOf>>
type OpenUpload = Awaited<ReturnType<typeof uploadApi.get>>

const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)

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
      toast(message(e, "Couldn't rename it. Try again"), 'error')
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

/** What is inside one version: its questions (or rows), a sheet at a time, with a search over them. */
function VersionViewer({ upload, kind, onClose }: { upload: SavedUpload; kind: Kind; onClose: () => void }) {
  const [full, setFull] = useState<OpenUpload | null>(null)
  const [failed, setFailed] = useState('')
  const [sheet, setSheet] = useState(0)
  const [find, setFind] = useState('')

  useEffect(() => {
    uploadApi
      .get(upload.id)
      .then(setFull)
      .catch((e) => setFailed(message(e, "Couldn't open that version")))
  }, [upload.id])

  const current = full?.sheets[sheet]
  const questions = useMemo(
    () => (current && kind.id === 'questions' ? readQuestionSheet([current.headers, ...current.rows] as Row[]) : null),
    [current, kind.id],
  )
  const needle = find.trim().toLowerCase()
  const has = (values: unknown[]) => !needle || values.some((v) => String(v ?? '').toLowerCase().includes(needle))
  const shownQuestions = questions?.filter((q) => has([q.text, ...q.options, q.explanation, q.skill, q.subSkill, q.topic]))
  const shownRows = questions ? [] : (current?.rows.filter(has) ?? [])
  const shown = shownQuestions?.length ?? shownRows.length
  const total = questions?.length ?? current?.rows.length ?? 0

  return (
    <Dialog open onClose={onClose} wide title={`${uploadTitle(upload)} · ${upload.fileName}`}>
      {!full ? (
        <p className="muted">{failed || 'Loading…'}</p>
      ) : (
        <>
          <div className="viewer-bar">
            <select className="input" aria-label="Sheet" value={sheet} onChange={(e) => setSheet(Number(e.target.value))}>
              {full.sheets.map((s, i) => (
                <option key={s.name} value={i}>
                  {s.name} ({s.records})
                </option>
              ))}
            </select>
            <input className="input" type="search" aria-label="Search this sheet" placeholder={`Search ${kind.noun[1]}`} value={find} onChange={(e) => setFind(e.target.value)} />
          </div>
          <p className="muted">
            Showing {shown} of {total}
          </p>
          {shownQuestions ? (
            <ol className="viewer-list">
              {shownQuestions.map((q, i) => {
                const key = q.correct.trim().toLowerCase()
                return (
                  <li key={i} className="viewer-item">
                    <p className="strong">
                      {i + 1}. {q.text}
                    </p>
                    <ul>
                      {q.options.map((o, n) => {
                        const right = !!o && (key === 'abcd'[n] || key === o.trim().toLowerCase())
                        return (
                          o && (
                            <li key={n} data-right={right}>
                              {'ABCD'[n]}. {o}
                              {right && <Badge tone="good">Answer</Badge>}
                            </li>
                          )
                        )
                      })}
                    </ul>
                    {q.explanation && <p className="muted">{q.explanation}</p>}
                    <p className="viewer-tags">
                      {[q.skill, q.subSkill, q.difficulty, q.score && `Score ${q.score}`, q.topic].filter(Boolean).map((t, n) => (
                        <Badge key={n}>{t}</Badge>
                      ))}
                    </p>
                  </li>
                )
              })}
            </ol>
          ) : (
            current && (
              <div className="table-wrap viewer-table">
                <table className="table">
                  <thead>
                    <tr>
                      {current.headers.map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shownRows.slice(0, 500).map((r, i) => (
                      <tr key={i}>
                        {current.headers.map((_, c) => (
                          <td key={c}>{String(r[c] ?? '')}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
          {!shownQuestions && shownRows.length > 500 && <p className="muted">The first 500 rows are shown. Search to narrow them down</p>}
          {shown === 0 && <p className="muted">{needle ? 'Nothing matches that search' : 'This sheet is empty'}</p>}
        </>
      )}
    </Dialog>
  )
}

/** The saved versions of one kind of upload: search them, mark favourites, open one, rename or delete it. */
export function SavedUploads({
  kind,
  uploads,
  onChange,
  onUse,
  busy,
}: {
  kind: Kind
  uploads: SavedUpload[]
  onChange: (uploads: SavedUpload[]) => void
  /** Makes a version the whole employee directory. Only the employee directory has this. */
  onUse?: (u: SavedUpload) => void
  busy?: boolean
}) {
  const toast = useToast()
  const [find, setFind] = useState('')
  const [favouritesOnly, setFavouritesOnly] = useState(false)
  const [viewing, setViewing] = useState<SavedUpload | null>(null)
  const [deleting, setDeleting] = useState<SavedUpload | null>(null)

  // The employee directory has an extra button, so its rows are tighter: the file and date sit under the version and count.
  const compact = !!onUse
  const needle = find.trim().toLowerCase()
  const shown = uploads.filter((u) => (!favouritesOnly || u.favourite) && (!needle || [u.name ?? '', `v${u.version}`, u.fileName].some((v) => v.toLowerCase().includes(needle))))
  const change = (id: number, patch: Partial<SavedUpload>) => onChange(uploads.map((u) => (u.id === id ? { ...u, ...patch } : u)))

  const toggle = async (u: SavedUpload) => {
    change(u.id, { favourite: !u.favourite })
    try {
      await uploadApi.setFavourite(u.id, !u.favourite)
    } catch (e) {
      change(u.id, { favourite: u.favourite })
      toast(message(e, "Couldn't update favourites. Try again"), 'error')
    }
  }

  const remove = async (u: SavedUpload) => {
    setDeleting(null)
    try {
      await uploadApi.remove(u.id)
      onChange(uploads.filter((x) => x.id !== u.id))
      toast(`Deleted ${uploadTitle(u)}`)
    } catch (e) {
      toast(message(e, "Couldn't delete it. Try again"), 'error')
    }
  }

  return (
    <Card title="Saved uploads" description={onUse ? 'Every file that replaced the directory is kept as a version. Use one as the directory to bring it back' : 'Every upload is kept as its own version. Pick the one to use for a cohort in Skill Framework Setup'}>
      <div className="viewer-bar">
        <label className="saved-search">
          <Search size={16} aria-hidden />
          <input className="input" type="search" aria-label="Search saved uploads" placeholder="Search by name, version or file" value={find} onChange={(e) => setFind(e.target.value)} />
        </label>
        <Button variant={favouritesOnly ? 'primary' : 'secondary'} aria-pressed={favouritesOnly} onClick={() => setFavouritesOnly((v) => !v)}>
          <Star size={14} fill={favouritesOnly ? 'currentColor' : 'none'} /> Favourites ({uploads.filter((u) => u.favourite).length})
        </Button>
      </div>
      {shown.length === 0 ? (
        <p className="muted">{favouritesOnly && !needle ? 'No favourites yet. Click the star beside a version to add it' : 'No saved version matches'}</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th className="col-check" />
                <th>Version</th>
                {!compact && <th>File</th>}
                {!compact && <th>Sheets</th>}
                <th>{kind.noun[1][0].toUpperCase() + kind.noun[1].slice(1)}</th>
                {!compact && <th>Saved</th>}
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((u) => (
                <tr key={u.id}>
                  <td className="col-check">
                    <button type="button" className="icon-btn fav-btn" data-on={u.favourite} aria-pressed={u.favourite} aria-label={`Favourite ${uploadTitle(u)}`} title={u.favourite ? 'Remove from favourites' : 'Add to favourites'} onClick={() => void toggle(u)}>
                      <Star size={16} fill={u.favourite ? 'currentColor' : 'none'} />
                    </button>
                  </td>
                  <td>
                    <RenameVersion upload={u} onRenamed={(name) => change(u.id, { name })} />
                    {compact && <div className="muted saved-sub">{u.fileName}</div>}
                    {u.current && <Badge tone="good">Current directory</Badge>}
                  </td>
                  {!compact && <td className="cell-text saved-file">{u.fileName}</td>}
                  {!compact && <td>{u.sheets}</td>}
                  <td style={{ whiteSpace: 'nowrap' }} title={new Date(u.uploadedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}>
                    {u.records}
                    {compact && <div className="muted saved-sub">{new Date(u.uploadedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}</div>}
                  </td>
                  {!compact && (
                    <td style={{ whiteSpace: 'nowrap' }} title={new Date(u.uploadedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}>
                      {new Date(u.uploadedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                    </td>
                  )}
                  <td>
                    <span className="saved-actions">
                      {onUse && (
                        <Button size="sm" disabled={busy || u.current} title={u.current ? 'The directory was last replaced from this version' : 'Replace the whole directory with this version'} onClick={() => onUse(u)}>
                          <RefreshCw size={14} /> Use as directory
                        </Button>
                      )}
                      <Button size="sm" onClick={() => setViewing(u)}>
                        <Eye size={14} /> Open
                      </Button>
                      <button type="button" className="icon-btn delete-btn" aria-label={`Delete ${uploadTitle(u)}`} title="Delete" onClick={() => setDeleting(u)}>
                        <Trash2 size={19} />
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {viewing && <VersionViewer upload={viewing} kind={kind} onClose={() => setViewing(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        title="Delete this version?"
        message={deleting ? `${uploadTitle(deleting)} (${deleting.fileName}, ${deleting.records} ${kind.noun[1]}) will be deleted for good. Cohorts that already use its contents keep their copy` : ''}
        confirmLabel="Delete"
        danger
        onConfirm={() => deleting && void remove(deleting)}
        onClose={() => setDeleting(null)}
      />
    </Card>
  )
}
