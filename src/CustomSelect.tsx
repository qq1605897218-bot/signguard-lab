import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'

export type SelectOption = { value: string; label: string; hint?: string }

type Props = {
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  ariaLabel: string
  compact?: boolean
}

export function CustomSelect({ value, options, onChange, ariaLabel, compact }: Props) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listboxId = useId()
  const active = options.find(o => o.value === value) ?? options[0]

  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={rootRef} className={'sg-select' + (compact ? ' is-compact' : '') + (open ? ' is-open' : '')}>
      <button
        type="button"
        className="sg-select-trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        onClick={() => setOpen(v => !v)}
      >
        <span>{active?.label ?? ''}</span>
        <ChevronDown size={14} className="sg-select-chevron" />
      </button>
      {open && (
        <div id={listboxId} role="listbox" aria-label={ariaLabel} className="sg-select-menu">
          {options.map(opt => {
            const selected = opt.value === value
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                className={'sg-select-option' + (selected ? ' is-selected' : '')}
                onClick={() => {
                  onChange(opt.value)
                  setOpen(false)
                }}
              >
                <span className="sg-select-label">
                  {opt.label}
                  {opt.hint && <small>{opt.hint}</small>}
                </span>
                {selected && <Check size={13} />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
