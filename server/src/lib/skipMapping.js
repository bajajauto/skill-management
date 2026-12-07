import { loadSkipMappings, saveSkipMapping } from '../repo/miscRepo.js'

// Skip-level managers a BU HR has filled in for people who had none, and people they have chosen to let through without one.
// Held in memory so profile lookups stay synchronous; every change is written to the skip_manager_mappings table.
let state = {}

export async function loadSkipMapping() {
  state = await loadSkipMappings()
}

/** The skip manager a BU HR mapped for this person, or '' when none was. */
export const mappedSkipManager = (id) => state[id]?.skipManager ?? ''
export const skipWaived = (id) => Boolean(state[id]?.waivedAt)

async function update(id, patch) {
  const next = { ...state[id], ...patch }
  await saveSkipMapping(id, next)
  state = { ...state, [id]: next }
}

export const mapSkipManager = (id, skipManager, by) => update(id, { skipManager, mappedBy: by, mappedAt: new Date().toISOString(), waivedAt: null })
export const setSkipWaived = (id, waived, by) => update(id, waived ? { waivedAt: new Date().toISOString(), waivedBy: by } : { waivedAt: null, waivedBy: null })
