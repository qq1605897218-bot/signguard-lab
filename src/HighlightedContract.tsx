import { useEffect, useMemo, useRef } from 'react'
import { AlertTriangle, ShieldAlert } from 'lucide-react'
import type { RiskFinding } from './types'

type Props = {
  text: string
  findings: RiskFinding[]
  activeFindingId: string | null
  onSelectFinding: (id: string) => void
}

type Segment =
  | { kind: 'text'; value: string }
  | { kind: 'mark'; value: string; finding: RiskFinding }

export function HighlightedContract({ text, findings, activeFindingId, onSelectFinding }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)

  const segments = useMemo<Segment[]>(() => {
    if (!text) return []
    const sorted = [...findings]
      .filter(f => f.start >= 0 && f.end > f.start && f.end <= text.length)
      .sort((a, b) => a.start - b.start || b.end - a.end)

    const out: Segment[] = []
    let cursor = 0
    for (const f of sorted) {
      if (f.start < cursor) continue
      if (f.start > cursor) {
        out.push({ kind: 'text', value: text.slice(cursor, f.start) })
      }
      out.push({ kind: 'mark', value: text.slice(f.start, f.end), finding: f })
      cursor = f.end
    }
    if (cursor < text.length) {
      out.push({ kind: 'text', value: text.slice(cursor) })
    }
    return out
  }, [text, findings])

  useEffect(() => {
    if (!activeFindingId || !containerRef.current) return
    const mark = containerRef.current.querySelector<HTMLElement>(`[data-finding-id="${CSS.escape(activeFindingId)}"]`)
    mark?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [activeFindingId])

  if (!text.trim()) {
    return (
      <div className="sg-highlight-empty">
        粘贴合同正文、上传文档，或点击上方「真实踩坑样本」，即可在此查看逐句红黄高亮排雷定位。
      </div>
    )
  }

  return (
    <div className="sg-highlight-doc" ref={containerRef} aria-label="高亮批注原文">
      <div className="sg-highlight-legend">
        <span><ShieldAlert size={13} className="sev-high" />红底：高危必改陷阱</span>
        <span><AlertTriangle size={13} className="sev-warn" />黄底：注意协商条款</span>
        <small>点击任意高亮句，右侧自动展开条款对比与微信谈判话术</small>
      </div>
      <div className="sg-highlight-body">
        {segments.map((seg, i) =>
          seg.kind === 'text' ? (
            <span key={i}>{seg.value}</span>
          ) : (
            <mark
              key={seg.finding.id}
              data-finding-id={seg.finding.id}
              className={
                'sg-mark sev-' +
                seg.finding.severity +
                (activeFindingId === seg.finding.id ? ' is-active' : '')
              }
              title={`${seg.finding.tag}：${seg.finding.title}`}
              onClick={() => onSelectFinding(seg.finding.id)}
            >
              {seg.value}
            </mark>
          ),
        )}
      </div>
    </div>
  )
}
