import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'

export interface MultiOption {
  value: string
  label: string
}

/**
 * A dropdown where several options can be ticked at once. Nothing ticked means "all", which is what a filter wants.
 * `noun` is the plural used when more than one is ticked ("3 skills").
 */
export function MultiSelect({
  label,
  allLabel,
  noun,
  options,
  value,
  onChange,
}: {
  label: string
  allLabel: string
  noun: string
  options: MultiOption[]
  value: string[]
  onChange: (value: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const menu = useId()

  // Closes on a click anywhere else, or Escape.
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])
  const summary = value.length === 0 ? allLabel : value.length === 1 ? (options.find((o) => o.value === value[0])?.label ?? allLabel) : `${value.length} ${noun}`

  return (
    <div className="multi" ref={root}>
      <button type="button" className="input multi-btn" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={menu} data-active={value.length > 0} onClick={() => setOpen((o) => !o)}>
        <span className="multi-text">{summary}</span>
        <ChevronDown size={16} aria-hidden />
      </button>
      {open && (
        <div className="multi-menu" id={menu} role="listbox" aria-multiselectable="true" aria-label={label}>
          <div className="multi-list">
            {options.map((o) => {
              const on = value.includes(o.value)
              return (
                <button key={o.value} type="button" role="option" aria-selected={on} className="multi-opt" data-on={on} onClick={() => toggle(o.value)}>
                  <span className="multi-box">{on && <Check size={12} strokeWidth={3} />}</span>
                  <span className="multi-opt-text">{o.label}</span>
                </button>
              )
            })}
            {options.length === 0 && <p className="muted multi-empty">Nothing to choose yet.</p>}
          </div>
          {value.length > 0 && (
            <button type="button" className="multi-clear" onClick={() => onChange([])}>
              Clear selection
            </button>
          )}
        </div>
      )}
    </div>
  )
}
