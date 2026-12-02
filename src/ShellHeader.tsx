import { useEffect, useRef, useState } from 'react'
import { CircleDot, Cloud, Ellipsis, ImageDown, Monitor, Smartphone } from 'lucide-react'

type Props = {
  mini: boolean
  onSwitch: () => void
  onReset: () => void
  onVault: () => void
  onExport: () => void
  exportDisabled: boolean
  progress: string
}

export function ShellHeader({ mini, onSwitch, onReset, onVault, onExport, exportDisabled, progress }: Props) {
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const dismiss = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) setOpen(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  const runAction = (action: () => void) => {
    setOpen(false)
    trigger.current?.focus()
    action()
  }

  return (
    <header className="sg-header">
      <div className="sg-header-inner">
        <div className="sg-brand">
          <img src="./signguard.svg" width="32" height="32" alt="" />
          <h1>签前排雷</h1>
          <button type="button" className="sg-shell-switch" onClick={onSwitch}>
            {mini ? <Monitor size={13} /> : <Smartphone size={13} />}
            {mini ? '宽屏' : '小程序'}
          </button>
        </div>
        <div className="sg-capsule" ref={menu} onBlur={e => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
        }}>
          <button type="button" aria-label="更多操作" title="更多操作" aria-expanded={open}
            aria-controls="sg-more-actions" ref={trigger} onClick={() => setOpen(v => !v)}>
            <Ellipsis size={21} strokeWidth={2.8} />
          </button>
          <button type="button" aria-label="回到报告顶部" title="回到报告顶部" onClick={() => runAction(onReset)}>
            <CircleDot size={18} strokeWidth={2.2} />
          </button>
          {open && (
            <div className="sg-more-actions" id="sg-more-actions">
              <button type="button" disabled={exportDisabled} onClick={() => runAction(onExport)}>
                <ImageDown size={16} />导出长图 PNG
              </button>
              <button type="button" onClick={() => runAction(onVault)}><Cloud size={16} />云端档案</button>
            </div>
          )}
        </div>
      </div>
      {progress && <div className="sg-ocr-progress" role="status">{progress}</div>}
    </header>
  )
}
