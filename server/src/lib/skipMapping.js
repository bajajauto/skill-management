import { readDoc, writeDoc } from '../storage.js'

// Skip-level managers a BU HR has filled in for people who had none, and people they have chosen to let through without one.
// Kept in memory so profile lookups stay synchronous, and written to disk on every change.
const DOC = 'buhr/skip-mapping'
let state = {}

export async function loadSkipMapping() {
  state = (await readDoc(DOC)) ?? {}
}

/** The skip manager a BU HR mapped for this person, or '' when none was. */
export const mappedSkipManager = (id) => state[id]?.skipManager ?? ''
export const skipWaived = (id) => Boolean(state[id]?.waivedAt)

async function update(id, patch) {
  state = { ...state, [id]: { ...state[id], ...patch } }
  await writeDoc(DOC, state)
}

export const mapSkipManager = (id, skipManager, by) => update(id, { skipManager, mappedBy: by, mappedAt: new Date().toISOString(), waivedAt: null })
export const setSkipWaived = (id, waived, by) => update(id, waived ? { waivedAt: new Date().toISOString(), waivedBy: by } : { waivedAt: null, waivedBy: null })
