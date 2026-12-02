import { useMemo } from 'react'
import { AlertTriangle, ShieldAlert } from 'lucide-react'
import type { RiskFinding } from './types'

type Props = {
  text: string
  findings: RiskFinding[]
  activeFindingId: string | null
  onSelectFinding: (id: string) => void
}

export function HighlightedContract({ text, findings, activeFindingId, onSelectFinding }: Props) {
  const segments = useMemo(() => {
    const valid = findings.filter(f => f.start >= 0 && f.end > f.start && f.end <= text.length)
    // Split at every boundary so two rules can point to the same words.
    const edges = [...new Set([0, text.length, ...valid.flatMap(f => [f.start, f.end])])].sort((a, b) => a - b)
    return edges.slice(0, -1).map((start, i) => ({
      start,
      value: text.slice(start, edges[i + 1]),
      matches: valid.filter(f => f.start <= start && start < f.end),
    }))
  }, [text, findings])

  if (!text.trim()) {
    return (
      <div className="sg-highlight-empty">
        粘贴合同正文、上传文档，或点击上方「真实踩坑样本」，即可在此查看逐句红黄高亮排雷定位。
      </div>
    )
  }

  return (
    <div className="sg-highlight-doc" aria-label="高亮批注原文">
      <div className="sg-highlight-legend">
        <span><ShieldAlert size={13} className="sev-high" />红底：高危必改陷阱</span>
        <span><AlertTriangle size={13} className="sev-warn" />黄底：注意协商条款</span>
        <small>点击高亮原句，查看对应的修改建议与谈判话术。</small>
      </div>
      <div className="sg-highlight-body">
        {segments.map(seg => {
          const finding = seg.matches.find(f => f.id === activeFindingId) ?? seg.matches[0]
          if (!finding) return <span key={seg.start}>{seg.value}</span>
          return (
            <mark
              key={seg.start}
              role="button"
              tabIndex={0}
              data-finding-id={finding.id}
              className={`sg-mark sev-${finding.severity}${activeFindingId === finding.id ? ' is-active' : ''}`}
              title={finding.title}
              onClick={() => onSelectFinding(finding.id)}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelectFinding(finding.id)
                }
              }}
            >
              {seg.value}
            </mark>
          )
        })}
      </div>
    </div>
  )
}
