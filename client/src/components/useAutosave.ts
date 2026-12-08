import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Saves `value` shortly after it changes, one save at a time, retrying if it fails. It also saves when the page is
 * left inside the app, and has the browser warn before the tab is closed with something unsaved.
 *
 * With `enabled` false nothing is saved on its own, but the closing warning still applies.
 */
export function useAutosave<T>(value: T, save: (value: T) => Promise<unknown>, { enabled = true, delay = 1200 } = {}) {
  const key = JSON.stringify(value)
  const saved = useRef(key)
  const latest = useRef({ key, value, save, enabled })
  latest.current = { key, value, save, enabled }
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const paused = useRef(false)
  const [status, setStatus] = useState<'saved' | 'saving' | 'error'>('saved')
  const [resumed, setResumed] = useState(0)

  const flush = useCallback(() => {
    const run = queue.current.then(async () => {
      const { key, value, save } = latest.current
      if (key === saved.current) {
        setStatus('saved')
        return true
      }
      setStatus('saving')
      try {
        await save(value)
        saved.current = key
        setStatus('saved')
        return true
      } catch {
        setStatus('error')
        return false
      }
    })
    queue.current = run
    return run
  }, [])

  useEffect(() => {
    if (!enabled || paused.current || key === saved.current) return
    const t = setTimeout(() => void flush(), delay)
    return () => clearTimeout(t)
  }, [key, enabled, delay, flush, resumed])

  useEffect(() => {
    if (status !== 'error' || !enabled) return
    const t = setTimeout(() => !paused.current && void flush(), 5000)
    return () => clearTimeout(t)
  }, [status, enabled, flush])

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (latest.current.key !== saved.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      if (latest.current.enabled && !paused.current) void flush()
    }
  }, [flush])

  return {
    status,
    dirty: key !== saved.current,
    flush,
    /** Before a submit: stop saving by itself and let any save already on its way finish, so it can't land afterwards. */
    pause: () => {
      paused.current = true
      return queue.current
    },
    /** The submit went through, so there is nothing left to save. */
    done: () => {
      saved.current = latest.current.key
      setStatus('saved')
    },
    resume: () => {
      paused.current = false
      setResumed((n) => n + 1)
    },
  }
}
