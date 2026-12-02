import { useEffect, useState } from 'react'
import {
  AlertTriangle, Bot, Check, ChevronDown, ChevronUp, ClipboardList, Copy, Download,
  ImageDown, LocateFixed, MessageSquareQuote, ShieldAlert, ShieldCheck, Sparkles,
} from 'lucide-react'
import { CATEGORY_META } from './samples'
import type { AiDeepReview, AuditReport, ScriptTone } from './types'

type Props = {
  title: string
  report: AuditReport
  linkedFinding: { id: string } | null
  onSelectFinding: (id: string) => void
  aiReview: AiDeepReview | null
  aiLoading: boolean
  onRunAiReview: () => void
  onCopyText: (value: string, label: string) => void
  onDownloadSupplement: () => void
  onDownloadImage: () => void
  exporting: boolean
}

const TONES: { id: ScriptTone; label: string; hint: string }[] = [
  { id: 'gentle', label: '温和商量版', hint: '不伤和气、适合首轮沟通' },
  { id: 'professional', label: '专业规范版', hint: '援引规范、有理有据' },
  { id: 'firm', label: '底线原则版', hint: '明确红线、不改不签' },
]

export function RiskReportPanel({
  title,
  report,
  linkedFinding,
  onSelectFinding,
  aiReview,
  aiLoading,
  onRunAiReview,
  onCopyText,
  onDownloadSupplement,
  onDownloadImage,
  exporting,
}: Props) {
  const [tone, setTone] = useState<ScriptTone>('gentle')
  const [expandedId, setExpandedId] = useState<string | null>(report.findings[0]?.id ?? null)

  useEffect(() => {
    if (linkedFinding) setExpandedId(linkedFinding.id)
  }, [linkedFinding])

  useEffect(() => {
    setExpandedId(prev => (prev && report.findings.some(f => f.id === prev) ? prev : (report.findings[0]?.id ?? null)))
  }, [report.findings])

  const scoreTone = report.score < 45 ? 'high' : report.score < 70 ? 'warn' : 'ok'
  const toneIndex = TONES.findIndex(t => t.id === tone)

  return (
    <div className="sg-report-stack">
      {/* Score & Verdict Card */}
      <section className={'sg-card sg-score-card tone-' + scoreTone}>
        <div className="sg-report-title">
          <span>{CATEGORY_META[report.category].shortLabel} · 体检报告</span>
          <h2>{title || `未命名${CATEGORY_META[report.category].shortLabel}`}</h2>
        </div>
        <div className="sg-score-top">
          <div className="sg-score-ring" style={{ ['--pct' as string]: `${report.score}%` }}>
            <div>
              <strong className="num">{report.score}</strong>
              <span>安全分</span>
            </div>
          </div>
          <div className="sg-score-meta">
            <h3>{report.verdict}</h3>
            <div className="sg-counts">
              <span>高危 <b>{report.highCount}</b></span>
              <span>注意 <b>{report.warnCount}</b></span>
              <span>缺失 <b>{report.missingCount}</b></span>
            </div>
          </div>
        </div>

        {report.metrics.length > 0 && (
          <div className="sg-metric-grid">
            {report.metrics.map(m => (
              <div key={m.label} className={'sg-metric-pill status-' + m.status}>
                <small>{m.label}</small>
                <strong className="num">{m.value}</strong>
                <span>{m.detail}</span>
              </div>
            ))}
          </div>
        )}

        <div className="sg-report-actions">
          <button type="button" className="sg-btn primary" disabled={aiLoading || report.charCount < 30} onClick={onRunAiReview}>
            <Sparkles size={14} />
            {aiLoading ? 'Workers AI 精审中…' : aiReview ? '重新 AI 深度精审' : 'AI 深度精审（Workers AI）'}
          </button>
          <button type="button" className="sg-btn" onClick={() => onCopyText(report.supplementMarkdown, '《补充协议》修改清单')}>
            <ClipboardList size={14} />复制补充协议
          </button>
          <button type="button" className="sg-btn" onClick={onDownloadSupplement}>
            <Download size={14} />导出 MD
          </button>
          <button type="button" className="sg-btn" disabled={exporting} onClick={onDownloadImage}>
            <ImageDown size={14} />{exporting ? '正在生成长图…' : '导出长图 PNG'}
          </button>
        </div>
      </section>

      {/* Global WeChat Script Tone Selector */}
      <section className="sg-card sg-tone-card">
        <div className="sg-tone-head">
          <span><MessageSquareQuote size={14} />微信谈判话术语气</span>
          <small>{TONES[toneIndex]?.hint}</small>
        </div>
        <div className="sg-segmented ios-segmented" role="tablist" aria-label="微信话术语气">
          <span
            className="ios-seg-thumb"
            aria-hidden="true"
            style={{ width: 'calc((100% - 6px) / 3)', transform: `translateX(${toneIndex * 100}%)` }}
          />
          {TONES.map(t => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tone === t.id}
              className={tone === t.id ? 'active' : ''}
              onClick={() => setTone(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      {/* Layer 2: Cloudflare Workers AI Deep Review Result */}
      {aiReview && (
        <section className="sg-card sg-ai-card">
          <div className="sg-section-head">
            <div>
              <strong><Bot size={15} />第二层 · AI 深度精审发现</strong>
              <small>{aiReview.provider} · {aiReview.model}</small>
            </div>
            <span className="sg-ai-badge">已脱敏安全审阅</span>
          </div>
          <p className="sg-ai-comment">{aiReview.overallComment}</p>

          {aiReview.hiddenRisks.length > 0 && (
            <div className="sg-ai-list">
              {aiReview.hiddenRisks.map((item, idx) => (
                <article key={idx} className={'sg-ai-item sev-' + item.severity}>
                  <div className="sg-ai-item-head">
                    <span className={'sg-sev-chip sev-' + item.severity}>{item.severity === 'high' ? '隐蔽高危' : '隐蔽注意'}</span>
                    <h4>{item.title}</h4>
                  </div>
                  {item.quote && <blockquote className="sg-quote">「{item.quote}」</blockquote>}
                  <p>{item.analysis}</p>
                  {item.rewrite && (
                    <div className="sg-diff-after">
                      <span>AI 建议改写</span>
                      <p>{item.rewrite}</p>
                    </div>
                  )}
                  {item.wechatScript && (
                    <div className="sg-wechat-box">
                      <div>
                        <small>AI 定制微信话术</small>
                        <p>{item.wechatScript}</p>
                      </div>
                      <button type="button" className="sg-btn compact" onClick={() => onCopyText(item.wechatScript, 'AI 谈判话术')}>
                        <Copy size={12} />复制
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          {aiReview.negotiationStrategy.length > 0 && (
            <div className="sg-strategy-box">
              <strong>推荐谈判推进顺序</strong>
              <ol>
                {aiReview.negotiationStrategy.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          )}
        </section>
      )}

      {/* Layer 1: Detected Trap Clauses */}
      <section className="sg-section-group">
        <div className="sg-group-title">
          <h3>已检出的风险条款 ({report.findings.length})</h3>
          <span>点标题定位原文，展开查看修改建议</span>
        </div>

        {report.findings.length === 0 ? (
          <div className="sg-card sg-pass-box">
            <ShieldCheck size={20} />
            <div>
              <strong>未命中内置高危霸王条款</strong>
              <p>可点击上方「AI 深度精审」排查复杂上下文组合陷阱，并核对下方缺失保护条款清单。</p>
            </div>
          </div>
        ) : (
          report.findings.map(f => {
            const isOpen = expandedId === f.id
            const active = linkedFinding?.id === f.id
            return (
              <article
                key={f.id}
                data-card-id={f.id}
                tabIndex={-1}
                className={'sg-card sg-risk-card sev-' + f.severity + (active ? ' is-selected' : '')}
              >
                <div className="sg-risk-row">
                  <button type="button" className="sg-risk-head" title="定位原文" onClick={() => onSelectFinding(f.id)}>
                    <span className={'sg-risk-icon sev-' + f.severity}>
                      {f.severity === 'high' ? <ShieldAlert size={15} /> : <AlertTriangle size={15} />}
                    </span>
                    <span className="sg-risk-headline">
                      <span className="sg-risk-tags">
                        <span className={'sg-sev-chip sev-' + f.severity}>{f.severity === 'high' ? '高危必改' : '注意协商'}</span>
                        <span className="sg-tag-chip">{f.tag}</span>
                      </span>
                      <strong>{f.title}</strong>
                    </span>
                    <LocateFixed size={15} />
                  </button>
                  <button type="button" className="sg-expand-risk" aria-expanded={isOpen}
                    aria-label={`${isOpen ? '收起' : '展开'}修改建议 · ${f.title}`}
                    onClick={() => setExpandedId(isOpen ? null : f.id)}>
                    {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>
                </div>

                {isOpen && (
                  <div className="sg-risk-body">
                    <p className="sg-why">{f.whyRisk}</p>
                    <div className="sg-law-ref">参考红线：{f.lawRef}</div>

                    <div className="sg-diff-grid">
                      <div className="sg-diff-before">
                        <span>原合同摘录（有风险）</span>
                        <p>{f.beforeClause}</p>
                      </div>
                      <div className="sg-diff-after">
                        <span>建议修改为</span>
                        <p>{f.afterClause}</p>
                      </div>
                    </div>

                    <div className="sg-wechat-box">
                      <div>
                        <small>发给对方的微信话术 · {TONES[toneIndex]?.label}</small>
                        <p>{f.scripts[tone]}</p>
                      </div>
                      <button
                        type="button"
                        className="sg-btn compact primary"
                        onClick={() => onCopyText(f.scripts[tone], '微信谈判话术')}
                      >
                        <Copy size={12} />复制发微信
                      </button>
                    </div>
                  </div>
                )}
              </article>
            )
          })
        )}
      </section>

      {/* Missing Protective Clauses */}
      <section className="sg-section-group">
        <div className="sg-group-title">
          <h3>缺失保护条款 ({report.missingClauses.length})</h3>
          <span>合同里“没写进去”但最容易扯皮的关键兜底</span>
        </div>

        {report.missingClauses.length === 0 ? (
          <div className="sg-card sg-pass-box">
            <Check size={18} />
            <div>
              <strong>核心保护条款已基本覆盖</strong>
              <p>建议签约前再核对「留证」页的签前清单与关键履约节点。</p>
            </div>
          </div>
        ) : (
          report.missingClauses.map(m => (
            <article key={m.id} className={'sg-card sg-missing-card sev-' + m.severity}>
              <div className="sg-missing-head">
                <span className={'sg-sev-chip sev-' + m.severity}>{m.severity === 'high' ? '强烈建议补写' : '建议补入协议'}</span>
                <h4>{m.title}</h4>
              </div>
              <p className="sg-why">{m.whyMissingMatters}</p>
              <div className="sg-diff-after">
                <span>可直接补入《补充协议》</span>
                <p>{m.suggestedAddition}</p>
              </div>
              <div className="sg-wechat-box">
                <div>
                  <small>沟通补写话术 · {TONES[toneIndex]?.label}</small>
                  <p>{m.scripts[tone]}</p>
                </div>
                <button
                  type="button"
                  className="sg-btn compact"
                  onClick={() => onCopyText(m.scripts[tone], '补写沟通话术')}
                >
                  <Copy size={12} />复制
                </button>
              </div>
            </article>
          ))
        )}
      </section>

      <p className="sg-disclaimer">
        合规提示：SignGuard 签前排雷仅提供签前风险自查、条款改写思路与沟通话术参考，不构成正式执业律师法律意见；涉及大额标的或复杂争议请咨询专业执业律师。
      </p>
    </div>
  )
}
