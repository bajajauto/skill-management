// One change at a time per person. Their record is read, changed and written back whole, so two requests arriving
// together (an answer being saved while a strike is recorded) would otherwise overwrite each other.
// This holds within one server process; running several would need the lock in the database.
import { AsyncLocalStorage } from 'node:async_hooks'

const held = new AsyncLocalStorage()
const queues = new Map()

export function withLock(key, fn) {
  if (held.getStore()?.has(key)) return fn()
  const run = (queues.get(key) ?? Promise.resolve()).then(() => held.run(new Set([...(held.getStore() ?? []), key]), fn))
  const settled = run.then(() => {}, () => {})
  queues.set(key, settled)
  void settled.then(() => queues.get(key) === settled && queues.delete(key))
  return run
}
