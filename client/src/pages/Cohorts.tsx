import { useState } from 'react'
import { ArrowRight, BarChart3, CalendarClock, Check, ChevronRight, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { cohortApi } from '../api'
import { Badge, Button, Card, ConfirmDialog, Empty, useToast } from '../components/ui'
import { cohortLabel, isBlankDraft, useCohorts } from '../cohorts/CohortsContext'
import { useNewCohort } from '../cohorts/useNewCohort'
import { DeadlinesDialog } from '../cohorts/DeadlinesDialog'
import { CohortTracking } from '../history/CohortTracking'
import { CohortFilters, DATE_FIELDS, NO_FILTERS, STATUS_LABEL, dayOf, filterCohorts } from '../cohorts/CohortFilters'
import type { CohortSummary } from '../types'

export type CohortView = 'all' | 'drafts' | 'manage'

const HEAD: Record<CohortView, { title: string; sub: string }> = {
  all: { title: 'Live cohorts', sub: 'Cohorts that are in use now, and ones that have finished their cycle. Employees see the published version that matches their organization and business unit.' },
  drafts: { title: 'Draft cohorts', sub: "Still being set up. Employees can't see these until they are published." },
  manage: { title: 'Manage cohorts', sub: 'A cohort is marked completed after its cycle end date. Extend the date to keep it running, or delete cohorts you no longer need.' },
}

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : '–')

function Identity({ c }: { c: CohortSummary }) {
  return (
    <>
      <td className="strong">{c.organization || <Badge tone="warn">Not set</Badge>}</td>
      <td>{c.businessUnit || <Badge tone="warn">Not set</Badge>}</td>
    </>
  )
}

/** Simple read-only table used by All and Drafts. `kind` decides which columns make sense. */
function CohortTable({ rows, kind, onDelete, onTrack }: { rows: CohortSummary[]; kind: 'live' | 'completed' | 'draft'; onDelete?: (c: CohortSummary) => void; onTrack?: (c: CohortSummary) => void }) {
  const { select } = useCohorts()
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Organization</th>
            <th>Business unit</th>
            {kind !== 'draft' && <th>Version</th>}
            {kind === 'live' && <th>Published</th>}
            {kind === 'completed' && <th>Completed</th>}
            <th>Skills</th>
            <th>Tasks</th>
            <th>Questions</th>
            <th className="col-actions" />
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <Identity c={c} />
              {kind !== 'draft' && (
                <td>
                  <Badge tone={kind === 'live' ? 'good' : 'accent'}>v{c.version}</Badge>
                  {kind === 'live' && c.dirty && (
                    <>
                      {' '}
                      <Badge tone="warn">Unpublished changes</Badge>
                    </>
                  )}
                </td>
              )}
              {kind === 'live' && <td className="muted">{fmt(c.publishedAt)}</td>}
              {kind === 'completed' && <td className="muted">{fmt(c.closedAt)}</td>}
              <td>{c.skills}</td>
              <td>{c.tasks}</td>
              <td>{c.questions}</td>
              <td className="col-actions">
                {kind === 'draft' ? (
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    <a className="icon-btn" href="#/admin/deadlines" onClick={() => select(c.id)} aria-label="Continue this draft" title="Continue this draft">
                      <Pencil size={16} aria-hidden />
                    </a>
                    <button type="button" className="icon-btn" onClick={() => onDelete?.(c)} aria-label="Delete this draft" title="Delete this draft">
                      <Trash2 size={16} aria-hidden />
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    <Button size="sm" onClick={() => onTrack?.(c)}>
                      <BarChart3 size={13} /> Track
                    </Button>
                    <a className="btn btn-sm" href="#/admin/deadlines" onClick={() => select(c.id)}>
                      Open <ArrowRight size={13} />
                    </a>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function AllView({ cohorts }: { cohorts: CohortSummary[] }) {
  const live = cohorts.filter((c) => c.status === 'live')
  const completed = cohorts.filter((c) => c.status === 'completed')
  const [tracking, setTracking] = useState<CohortSummary | null>(null)
  return (
    <>
      <CohortTracking cohort={tracking} onClose={() => setTracking(null)} />
      <Card title={`Live (${live.length})`} description="Published and in use. Employees in these cohorts are being assessed against them.">
        {live.length ? <CohortTable rows={live} kind="live" onTrack={setTracking} /> : <p className="muted">Nothing is live right now.{cohorts.some((c) => c.status === 'draft') ? ' Finish a draft and publish it.' : ''}</p>}
      </Card>
      <Card title={`Completed (${completed.length})`} description="Cycle finished. Results and history are kept, but employees are no longer assessed against these.">
        {completed.length ? <CohortTable rows={completed} kind="completed" onTrack={setTracking} /> : <p className="muted">No cohort has been completed yet.</p>}
      </Card>
    </>
  )
}

function NewCohortButton() {
  const { start, busy } = useNewCohort()
  return (
    <Button variant="primary" disabled={busy} onClick={start}>
      <Plus size={14} /> New cohort
    </Button>
  )
}

function DraftsView({ cohorts, refresh }: { cohorts: CohortSummary[]; refresh: () => Promise<void> }) {
  const toast = useToast()
  const [deleting, setDeleting] = useState<CohortSummary | null>(null)
  const drafts = cohorts.filter((c) => c.status === 'draft')
  const remove = async () => {
    if (!deleting) return
    try {
      await cohortApi.remove(deleting.id)
      toast('Draft deleted')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not delete', 'error')
    }
    await refresh()
  }
  return (
    <Card title={`Drafts (${drafts.length})`}>
      <ConfirmDialog
        open={deleting !== null}
        danger
        title="Delete this draft?"
        confirmLabel="Delete"
        message={deleting ? `${cohortLabel(deleting)} and everything set up in it is removed. This cannot be undone.` : ''}
        onConfirm={remove}
        onClose={() => setDeleting(null)}
      />
      {drafts.length ? (
        <CohortTable rows={drafts} kind="draft" onDelete={setDeleting} />
      ) : (
        <Empty title="No drafts">
          Every cohort has been published.
          <div className="btn-row center">
            <NewCohortButton />
          </div>
        </Empty>
      )}
    </Card>
  )
}

type Pending = { kind: 'complete' | 'reopen' | 'delete'; cohort: CohortSummary }

/** Manage lists live cohorts first, then completed ones. Drafts have their own section. */
const STATUS_ORDER: Record<CohortSummary['status'], number> = { live: 0, draft: 1, completed: 2 }

function ManageView({ cohorts: all, refresh }: { cohorts: CohortSummary[]; refresh: () => Promise<void> }) {
  const cohorts = all.filter((c) => c.status !== 'draft')
  const toast = useToast()
  const { select } = useCohorts()
  const [pending, setPending] = useState<Pending | null>(null)
  const [dating, setDating] = useState<CohortSummary | null>(null)
  const [filters, setFilters] = useState(NO_FILTERS)
  const rows = filterCohorts(cohorts, filters).sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status])
  const byDate = Boolean(filters.from || filters.to)
  const filtering = rows.length !== cohorts.length
  const dateLabel = DATE_FIELDS.find((d) => d.key === filters.dateKey)?.label

  const run = async (p: Pending) => {
    try {
      if (p.kind === 'complete') await cohortApi.complete(p.cohort.id)
      else if (p.kind === 'reopen') await cohortApi.reopen(p.cohort.id)
      else await cohortApi.remove(p.cohort.id)
      await refresh()
      toast(p.kind === 'complete' ? 'Cohort marked completed' : p.kind === 'reopen' ? 'Cohort reopened' : 'Cohort deleted')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'That did not work', 'error')
    }
  }

  const copy = {
    complete: { title: 'Mark as completed?', confirm: 'Mark completed', danger: false, msg: 'Employees will stop being assessed against it. Results and history are kept, and you can reopen it later.' },
    reopen: { title: 'Reopen this cohort?', confirm: 'Reopen', danger: false, msg: 'It goes back to live and employees are assessed against its latest published version again.' },
    delete: { title: 'Delete this cohort?', confirm: 'Delete', danger: true, msg: 'The cohort, its draft and every published version are removed. This cannot be undone.' },
  }

  return (
    <>
      <Card title={filtering ? `Cohorts (${rows.length} of ${cohorts.length})` : `All cohorts (${cohorts.length})`}>
        <CohortFilters cohorts={cohorts} filters={filters} onChange={setFilters} />
        <div className="table-wrap">
          <table className="table manage-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Organization</th>
                <th>Business unit</th>
                {byDate && <th>{dateLabel}</th>}
                <th className="manage-act">Edit deadlines</th>
                <th className="manage-act">Delete</th>
                <th className="manage-act">Reopen / Complete</th>
                <th className="manage-act" aria-label="Open" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr className="manage-none">
                  <td colSpan={byDate ? 8 : 7}>{cohorts.length ? 'No cohort matches these filters.' : 'Nothing has been published yet. Drafts are under Draft cohorts.'}</td>
                </tr>
              )}
              {rows.map((c) => (
                  <tr
                    key={c.id}
                    data-status={c.status}
                    onClick={(e) => {
                      // A click anywhere on the row opens the cohort; the buttons and the arrow handle their own.
                      if ((e.target as HTMLElement).closest('a, button')) return
                      select(c.id)
                      location.hash = '/admin/deadlines'
                    }}
                  >
                    <td>
                      <span className="manage-status">{STATUS_LABEL[c.status]}</span>
                    </td>
                    <td>
                      <span className="manage-org" data-org={c.organization}>
                        {c.organization || '–'}
                      </span>
                    </td>
                    <td className="strong">{c.businessUnit || '–'}</td>
                    {byDate && <td>{new Date(`${dayOf(c, filters.dateKey)}T00:00:00`).toLocaleDateString()}</td>}
                    <td className="manage-act">
                      {(c.status !== 'completed' || c.ended) && (
                        <button type="button" className="icon-btn" data-tool="dates" onClick={() => setDating(c)} aria-label="Edit deadlines" title="Edit deadlines">
                          <CalendarClock size={16} aria-hidden />
                        </button>
                      )}
                    </td>
                    <td className="manage-act">
                      {c.status !== 'live' && (
                        <button type="button" className="icon-btn" data-tool="delete" onClick={() => setPending({ kind: 'delete', cohort: c })} aria-label="Delete" title="Delete">
                          <Trash2 size={16} aria-hidden />
                        </button>
                      )}
                    </td>
                    <td className="manage-act">
                      {c.status === 'completed' && (
                        <button type="button" className="icon-btn" data-tool="reopen" onClick={() => (c.ended ? setDating(c) : setPending({ kind: 'reopen', cohort: c }))} aria-label="Reopen" title="Reopen">
                          <RotateCcw size={16} aria-hidden />
                        </button>
                      )}
                      {c.status === 'live' && (
                        <button type="button" className="icon-btn" data-tool="complete" onClick={() => setPending({ kind: 'complete', cohort: c })} aria-label="Mark completed" title="Mark completed">
                          <Check size={16} aria-hidden />
                        </button>
                      )}
                    </td>
                    <td className="manage-act">
                      <a className="icon-btn manage-go" href="#/admin/deadlines" onClick={() => select(c.id)} aria-label={`Open ${cohortLabel(c)}`} title="Open">
                        <ChevronRight size={18} aria-hidden />
                      </a>
                    </td>
                  </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="field-hint">A live cohort has to be marked completed before it can be deleted.</p>
      </Card>

      <DeadlinesDialog cohort={dating} onClose={() => setDating(null)} />

      <ConfirmDialog
        open={pending !== null}
        title={pending ? `${copy[pending.kind].title}` : ''}
        confirmLabel={pending ? copy[pending.kind].confirm : 'Confirm'}
        danger={pending ? copy[pending.kind].danger : false}
        message={pending ? (<><strong>{cohortLabel(pending.cohort)}</strong>. {copy[pending.kind].msg}</>) : ''}
        onConfirm={() => pending && run(pending)}
        onClose={() => setPending(null)}
      />
    </>
  )
}

export function Cohorts({ view }: { view: CohortView }) {
  const { cohorts: all, refresh } = useCohorts()
  // A cohort with nothing chosen yet is not a draft, so no list shows it.
  const cohorts = all?.filter((c) => !isBlankDraft(c))
  const head = HEAD[view]

  return (
    <>
      <header className="page-head">
        <h1>{head.title}</h1>
        <p className="muted">{head.sub}</p>
      </header>
      <div className="page stack" key={view}>
        {!cohorts ? (
          <p className="muted">Loading…</p>
        ) : cohorts.length === 0 ? (
          <Card>
            <Empty title="No cohorts yet">
              Create one to start building its skill framework.
              <div className="btn-row center">
                <NewCohortButton />
              </div>
            </Empty>
          </Card>
        ) : (
          <>
            {view === 'all' && <AllView cohorts={cohorts} />}
            {view === 'drafts' && <DraftsView cohorts={cohorts} refresh={refresh} />}
            {view === 'manage' && <ManageView cohorts={cohorts} refresh={refresh} />}
          </>
        )}
      </div>
    </>
  )
}
