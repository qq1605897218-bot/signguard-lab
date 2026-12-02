import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bookmark, CalendarClock, Camera, CheckCheck, CheckSquare, Cloud, Eye, EyeOff, FileText,
  FileUp, Home, Lock, Monitor, Plus, Shield, ShieldCheck, Smartphone, Sparkles, Square,
  Trash2, X,
} from 'lucide-react'
import { HighlightedContract } from './HighlightedContract'
import { RiskReportPanel } from './RiskReportPanel'
import { CloudVault } from './CloudVault'
import { CustomSelect } from './CustomSelect'
import {
  ApiError,
  cloudApi,
  type AuthCapabilities,
  type CloudUser,
  type SavedAuditDetail,
  type SavedAuditSummary,
} from './cloudApi'
import { extractTextFromDocument, prepareImageForOcr } from './fileParser'
import { redactContractPii } from './piiRedactor'
import { detectCategory, runDeterministicAudit } from './ruleEngine'
import { CATEGORY_META, defaultDeadlines, defaultHandoverChecks, SAMPLE_CONTRACTS } from './samples'
import type { AiDeepReview, ContractCategory, DeadlineItem, HandoverCheck } from './types'

type MiniTab = 'input' | 'report' | 'guard' | 'vault'

const LOCAL_KEY = 'signguard.workspace.v1'

async function copyToClipboard(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = value
    ta.style.cssText = 'position:fixed;left:-9999px;top:0'
    document.body.appendChild(ta)
    ta.select()
    let ok = false
    try { ok = document.execCommand('copy') } catch { ok = false }
    finally { ta.remove() }
    return ok
  }
}

function daysUntil(dateStr: string): number | null {
  if (!dateStr) return null
  const target = Date.parse(`${dateStr}T00:00:00`)
  if (!Number.isFinite(target)) return null
  const today = new Date()
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  return Math.round((target - base) / 86_400_000)
}

export default function App() {
  const initialSample = SAMPLE_CONTRACTS[0]
  const [shellMode, setShellMode] = useState<'desktop' | 'miniapp'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 860 ? 'miniapp' : 'desktop',
  )
  const [miniTab, setMiniTab] = useState<MiniTab>('report')
  const [category, setCategory] = useState<ContractCategory>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null')
      if (saved?.category && ['rent', 'employment', 'project'].includes(saved.category)) return saved.category
    } catch { /* ignore */ }
    return initialSample.category
  })
  const [rawText, setRawText] = useState<string>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null')
      if (typeof saved?.rawText === 'string' && saved.rawText.trim()) return saved.rawText
    } catch { /* ignore */ }
    return initialSample.content
  })
  const [docTitle, setDocTitle] = useState<string>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null')
      if (typeof saved?.docTitle === 'string') return saved.docTitle
    } catch { /* ignore */ }
    return initialSample.title
  })
  const [counterparty, setCounterparty] = useState<string>(initialSample.counterparty)
  const [maskPii, setMaskPii] = useState(true)
  const [editorMode, setEditorMode] = useState<'highlight' | 'edit'>('highlight')
  const [activeFindingId, setActiveFindingId] = useState<string | null>(null)

  const [aiReview, setAiReview] = useState<AiDeepReview | null>(null)
  const [aiLoading, setAiLoading] = useState(false)
  const [ocrLoading, setOcrLoading] = useState(false)
  const [fileLoading, setFileLoading] = useState(false)

  const [deadlines, setDeadlines] = useState<DeadlineItem[]>(() => defaultDeadlines(category))
  const [handover, setHandover] = useState<HandoverCheck[]>(() => defaultHandoverChecks(category))
  const [newDeadlineTitle, setNewDeadlineTitle] = useState('')
  const [newDeadlineDate, setNewDeadlineDate] = useState(() => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10))
  const [newDeadlineKind, setNewDeadlineKind] = useState<DeadlineItem['kind']>('notice')

  const [toast, setToast] = useState('')
  const [vaultOpen, setVaultOpen] = useState(false)
  const [cloudUser, setCloudUser] = useState<CloudUser | null>(null)
  const [capabilities, setCapabilities] = useState<AuthCapabilities>({
    passwordAuth: true,
    emailOtpEnabled: false,
    emailProvider: null,
    workersAiEnabled: true,
  })
  const [audits, setAudits] = useState<SavedAuditSummary[]>([])
  const [loadingAudits, setLoadingAudits] = useState(false)
  const [activeAuditId, setActiveAuditId] = useState<string | null>(null)
  const [sharedPreview, setSharedPreview] = useState<SavedAuditDetail | null>(null)

  const docInputRef = useRef<HTMLInputElement>(null)
  const ocrInputRef = useRef<HTMLInputElement>(null)

  const notify = useCallback((msg: string) => setToast(msg), [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3600)
    return () => window.clearTimeout(timer)
  }, [toast])

  const pii = useMemo(() => redactContractPii(rawText), [rawText])
  const effectiveText = maskPii ? pii.maskedText : rawText
  const report = useMemo(() => runDeterministicAudit(effectiveText, category, docTitle), [effectiveText, category, docTitle])
  const activeAudit = useMemo(() => audits.find(a => a.id === activeAuditId) ?? null, [audits, activeAuditId])

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify({ category, rawText: rawText.slice(0, 60_000), docTitle }))
    } catch { /* ignore */ }
  }, [category, rawText, docTitle])

  const refreshAudits = useCallback(async () => {
    setLoadingAudits(true)
    try {
      const res = await cloudApi.listAudits()
      setAudits(res.audits)
    } catch { /* ignore */ }
    finally { setLoadingAudits(false) }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const [caps, me] = await Promise.all([
        cloudApi.capabilities().catch(() => ({ passwordAuth: true, emailOtpEnabled: false, emailProvider: null, workersAiEnabled: true })),
        cloudApi.me().catch(() => ({ user: null, auditCount: 0 })),
      ])
      if (cancelled) return
      setCapabilities(caps)
      if (me.user) {
        setCloudUser(me.user)
        await refreshAudits()
      }
    })()
    return () => { cancelled = true }
  }, [refreshAudits])

  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get('share')?.trim()
    if (!slug) return
    let cancelled = false
    void (async () => {
      try {
        const res = await cloudApi.getSharedAudit(slug)
        if (cancelled) return
        const s = res.sharedAudit
        setSharedPreview(s)
        setCategory(s.category)
        setDocTitle(s.title)
        setCounterparty(s.counterpartyTag)
        setRawText(s.maskedText)
        setAiReview(s.aiReview)
        setDeadlines(s.deadlines.length ? s.deadlines : defaultDeadlines(s.category))
        setHandover(s.handover.length ? s.handover : defaultHandoverChecks(s.category))
        setActiveAuditId(null)
        setEditorMode('highlight')
        notify(`已载入 ${s.authorName || '好友'} 分享的脱敏合同体检报告`)
      } catch {
        if (!cancelled) notify('分享链接不存在或已关闭。')
      }
    })()
    return () => { cancelled = true }
  }, [notify])

  const switchCategory = (next: ContractCategory) => {
    setCategory(next)
    setActiveFindingId(null)
    setAiReview(null)
    setDeadlines(defaultDeadlines(next))
    setHandover(defaultHandoverChecks(next))
  }

  const loadSample = (sampleId: string) => {
    const sample = SAMPLE_CONTRACTS.find(s => s.id === sampleId)
    if (!sample) return
    setCategory(sample.category)
    setDocTitle(sample.title)
    setCounterparty(sample.counterparty)
    setRawText(sample.content)
    setAiReview(null)
    setActiveFindingId(null)
    setActiveAuditId(null)
    setSharedPreview(null)
    setDeadlines(defaultDeadlines(sample.category))
    setHandover(defaultHandoverChecks(sample.category))
    setEditorMode('highlight')
    notify(`已载入真实踩坑样本：${sample.badge}`)
  }

  const handleDocumentUpload = async (file?: File) => {
    if (!file) return
    setFileLoading(true)
    try {
      const { text, sourceType } = await extractTextFromDocument(file)
      const detected = detectCategory(text)
      setRawText(text)
      setCategory(detected)
      setDocTitle(file.name.replace(/\.[^.]+$/, ''))
      setCounterparty('')
      setAiReview(null)
      setActiveFindingId(null)
      setActiveAuditId(null)
      setDeadlines(defaultDeadlines(detected))
      setHandover(defaultHandoverChecks(detected))
      setEditorMode('highlight')
      notify(`已解析 ${sourceType}（${text.length} 字），自动识别为「${CATEGORY_META[detected].shortLabel}」`)
      if (shellMode === 'miniapp') setMiniTab('report')
    } catch (err) {
      notify(err instanceof Error ? err.message : '文档读取失败，请重试。')
    } finally {
      setFileLoading(false)
    }
  }

  const handlePhotoOcr = async (file?: File) => {
    if (!file) return
    setOcrLoading(true)
    try {
      const { dataUrl } = await prepareImageForOcr(file)
      const res = await cloudApi.ocrImage(dataUrl)
      const extracted = res.text.trim()
      const detected = detectCategory(extracted)
      setRawText(prev => (prev.trim() && prev !== initialSample.content ? `${prev}\n\n--- 拍照 OCR 追加页 ---\n${extracted}` : extracted))
      setCategory(detected)
      setDocTitle(file.name.replace(/\.[^.]+$/, '') || '拍照识别合同')
      setAiReview(null)
      setActiveFindingId(null)
      setEditorMode('highlight')
      notify(`拍照 OCR 识别完成（${extracted.length} 字 · Cloudflare Workers AI）`)
      if (shellMode === 'miniapp') setMiniTab('report')
    } catch (err) {
      notify(err instanceof ApiError ? err.message : err instanceof Error ? err.message : '拍照 OCR 识别失败，请确保照片清晰后重试。')
    } finally {
      setOcrLoading(false)
    }
  }

  const handleRunAiReview = async () => {
    if (pii.maskedText.trim().length < 30) {
      notify('请先输入或上传至少 30 字合同条款。')
      return
    }
    setAiLoading(true)
    try {
      // ALWAYS send locally redacted PII-masked text to AI!
      const res = await cloudApi.deepReview(
        pii.maskedText,
        category,
        report.findings.map(f => f.title),
      )
      setAiReview(res.aiReview)
      notify(`AI 深度精审完成（${res.aiReview.provider} · 新增 ${res.aiReview.hiddenRisks.length} 条隐蔽洞见）`)
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'AI 精审请求失败，请稍后重试。')
    } finally {
      setAiLoading(false)
    }
  }

  const handleCopy = async (value: string, label: string) => {
    if (await copyToClipboard(value)) notify(`已复制${label}`)
    else notify('浏览器未授权剪贴板，请手动选中复制。')
  }

  const handleDownloadSupplement = () => {
    const blob = new Blob([report.supplementMarkdown], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(docTitle || '合同签前排雷').replace(/[\\/:*?"<>|]/g, '-')}-补充协议清单.md`
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
    notify('已导出《补充协议》修改清单 (.md)')
  }

  const addDeadline = () => {
    if (!newDeadlineTitle.trim() || !newDeadlineDate) return
    setDeadlines(prev => [
      ...prev,
      { id: `dl-${Date.now()}`, title: newDeadlineTitle.trim(), date: newDeadlineDate, kind: newDeadlineKind, done: false, note: '' },
    ])
    setNewDeadlineTitle('')
    notify('已添加关键履约节点提醒')
  }

  const categoryIndex = category === 'rent' ? 0 : category === 'employment' ? 1 : 2

  const inputPane = (
    <div className="sg-pane-stack">
      {/* Category Selector */}
      <section className="sg-card sg-cat-card">
        <div className="sg-segmented ios-segmented" role="tablist" aria-label="合同类型">
          <span
            className="ios-seg-thumb"
            aria-hidden="true"
            style={{ width: 'calc((100% - 6px) / 3)', transform: `translateX(${categoryIndex * 100}%)` }}
          />
          {(['rent', 'employment', 'project'] as const).map(c => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={category === c}
              className={category === c ? 'active' : ''}
              onClick={() => switchCategory(c)}
            >
              {CATEGORY_META[c].shortLabel}
            </button>
          ))}
        </div>
        <p className="sg-cat-desc">{CATEGORY_META[category].desc}</p>

        {/* Quick 1-click trap samples */}
        <div className="sg-sample-row" aria-label="一键体验真实踩坑样本">
          <span className="sg-sample-label">真实踩坑样本：</span>
          {SAMPLE_CONTRACTS.map(s => (
            <button
              key={s.id}
              type="button"
              className={'sg-chip' + (docTitle === s.title ? ' is-active' : '')}
              onClick={() => loadSample(s.id)}
            >
              {s.category === 'rent' ? '上海复式租房' : s.category === 'employment' ? '大厂竞业 Offer' : '装修开口增项'}
            </button>
          ))}
        </div>
      </section>

      {/* Import Toolbar + Local PII Privacy Shield */}
      <section className="sg-card sg-editor-card">
        <div className="sg-import-bar">
          <button type="button" className="sg-btn" disabled={fileLoading} onClick={() => docInputRef.current?.click()}>
            <FileUp size={14} />{fileLoading ? '解析文档中…' : '上传 TXT/DOCX/PDF'}
          </button>
          <button type="button" className="sg-btn primary" disabled={ocrLoading} onClick={() => ocrInputRef.current?.click()}>
            <Camera size={14} />{ocrLoading ? 'AI 识图中…' : '拍照 / 图片 OCR'}
          </button>
          <button
            type="button"
            className="sg-btn ghost"
            onClick={() => {
              setRawText('')
              setDocTitle('')
              setAiReview(null)
              setActiveFindingId(null)
              setEditorMode('edit')
            }}
          >
            清空重写
          </button>
        </div>

        {/* Local PII Redaction Bar */}
        <div className={'sg-pii-bar' + (maskPii ? ' is-on' : '')}>
          <div className="sg-pii-info">
            <Lock size={14} />
            <div>
              <strong>本地隐私脱敏（仅在浏览器运行）</strong>
              <small>
                {pii.totalMasked > 0
                  ? `已自动打码 ${pii.totalMasked} 处敏感信息（身份证 ${pii.counts.idCard} · 手机 ${pii.counts.phone} · 姓名 ${pii.counts.partyName} · 门牌 ${pii.counts.address}）`
                  : '上传或粘贴含手机号、身份证、门牌的合同时自动本地脱敏'}
              </small>
            </div>
          </div>
          <button
            type="button"
            className={'sg-switch' + (maskPii ? ' is-on' : '')}
            role="switch"
            aria-checked={maskPii}
            aria-label="开关本地一键脱敏"
            onClick={() => setMaskPii(v => !v)}
          >
            <span />
          </button>
        </div>

        {/* Highlight vs Edit Switch */}
        <div className="sg-editor-head">
          <input
            type="text"
            className="sg-title-input"
            placeholder="输入合同标题（如：张江广兰路 35㎡ 复式租房合同）"
            value={docTitle}
            onChange={e => setDocTitle(e.target.value)}
          />
          <div className="sg-mode-pills">
            <button type="button" className={editorMode === 'highlight' ? 'active' : ''} onClick={() => setEditorMode('highlight')}>
              <Eye size={13} />高亮批注
            </button>
            <button type="button" className={editorMode === 'edit' ? 'active' : ''} onClick={() => setEditorMode('edit')}>
              <FileText size={13} />编辑原文
            </button>
          </div>
        </div>

        {editorMode === 'highlight' ? (
          <HighlightedContract
            text={effectiveText}
            findings={report.findings}
            activeFindingId={activeFindingId}
            onSelectFinding={id => {
              setActiveFindingId(id)
              if (shellMode === 'miniapp') setMiniTab('report')
            }}
          />
        ) : (
          <textarea
            className="sg-textarea"
            rows={16}
            placeholder="直接粘贴完整合同文本，或点击上方按钮上传 .txt / .docx / .pdf / 拍照 OCR 识别纸质合同…"
            value={rawText}
            onChange={e => {
              setRawText(e.target.value)
              setAiReview(null)
            }}
          />
        )}

        <div className="sg-editor-foot">
          <span className="num">当前 {rawText.trim().length} 字</span>
          <span>{maskPii ? <><EyeOff size={12} /> AI 精审与云端存档将严格发送脱敏文本</> : '提示：AI 精审与云端保存仍会强制使用脱敏文本保护隐私'}</span>
        </div>
      </section>
    </div>
  )

  const guardPane = (
    <div className="sg-pane-stack">
      {/* Handover / Pre-Sign Evidence Checklist */}
      <section className="sg-card">
        <div className="sg-section-head">
          <div>
            <strong><ShieldCheck size={15} />签前交割与留证清单</strong>
            <small>已完成 {handover.filter(h => h.checked).length} / {handover.length} 项（可随合同存入云端 D1）</small>
          </div>
        </div>
        <div className="sg-check-list">
          {handover.map(item => (
            <label key={item.id} className={'sg-check-row' + (item.checked ? ' is-done' : '')}>
              <button
                type="button"
                className="sg-checkbox"
                aria-pressed={item.checked}
                onClick={() => setHandover(prev => prev.map(h => (h.id === item.id ? { ...h, checked: !h.checked } : h)))}
              >
                {item.checked ? <CheckSquare size={17} /> : <Square size={17} />}
              </button>
              <div>
                <strong>{item.title}</strong>
                <p>{item.detail}</p>
              </div>
            </label>
          ))}
        </div>
      </section>

      {/* Key Contract Deadlines Countdown */}
      <section className="sg-card">
        <div className="sg-section-head">
          <div>
            <strong><CalendarClock size={15} />签后关键履约倒计时</strong>
            <small>不错过退租提前通知、押金退还、试用期转正或尾款节点</small>
          </div>
        </div>

        <div className="sg-deadline-list">
          {deadlines.map(dl => {
            const left = daysUntil(dl.date)
            const urgent = left !== null && left <= 15 && !dl.done
            return (
              <div key={dl.id} className={'sg-deadline-row' + (dl.done ? ' is-done' : '') + (urgent ? ' is-urgent' : '')}>
                <button
                  type="button"
                  className="sg-checkbox"
                  onClick={() => setDeadlines(prev => prev.map(d => (d.id === dl.id ? { ...d, done: !d.done } : d)))}
                >
                  {dl.done ? <CheckSquare size={16} /> : <Square size={16} />}
                </button>
                <div className="sg-deadline-copy">
                  <strong>{dl.title}</strong>
                  <small className="num">{dl.date}{dl.note ? ` · ${dl.note}` : ''}</small>
                </div>
                <span className={'sg-days-pill num' + (urgent ? ' is-urgent' : '')}>
                  {dl.done ? '已完成' : left === null ? '待定' : left < 0 ? `已过 ${Math.abs(left)} 天` : `剩 ${left} 天`}
                </span>
                <button
                  type="button"
                  className="sg-icon-del"
                  aria-label="删除提醒"
                  onClick={() => setDeadlines(prev => prev.filter(d => d.id !== dl.id))}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            )
          })}
        </div>

        <div className="sg-add-deadline">
          <input
            type="text"
            placeholder="新增节点（如：提前 30 天发不续租微信）"
            value={newDeadlineTitle}
            onChange={e => setNewDeadlineTitle(e.target.value)}
          />
          <div className="sg-add-deadline-row">
            <input type="date" value={newDeadlineDate} onChange={e => setNewDeadlineDate(e.target.value)} />
            <div style={{ width: 112 }}>
              <CustomSelect
                compact
                ariaLabel="节点类型"
                value={newDeadlineKind}
                options={[
                  { value: 'notice', label: '通知截止' },
                  { value: 'deposit', label: '押金退还' },
                  { value: 'probation', label: '试用转正' },
                  { value: 'payment', label: '节点付款' },
                  { value: 'renewal', label: '到期续签' },
                ]}
                onChange={v => setNewDeadlineKind(v as DeadlineItem['kind'])}
              />
            </div>
            <button type="button" className="sg-btn compact primary" onClick={addDeadline}>
              <Plus size={13} />添加
            </button>
          </div>
        </div>
      </section>
    </div>
  )

  const sharedBanner = sharedPreview && (
    <div className="sg-share-banner" role="region" aria-label="好友分享合同提示">
      <div>
        <strong>正在查看 {sharedPreview.authorName || '好友'} 分享的脱敏合同体检：{sharedPreview.title}</strong>
        <small>安全分 {sharedPreview.safetyScore} · 高危 {sharedPreview.highRiskCount} · 缺失保护 {sharedPreview.missingCount}</small>
      </div>
      <div className="sg-share-banner-actions">
        <button type="button" className="sg-btn compact primary" onClick={() => setVaultOpen(true)}>
          <Bookmark size={12} />存入我的档案
        </button>
        <button
          type="button"
          className="sg-btn compact"
          onClick={() => {
            setSharedPreview(null)
            const u = new URL(window.location.href)
            u.searchParams.delete('share')
            window.history.replaceState({}, '', u.toString())
          }}
        >
          退出分享
        </button>
      </div>
    </div>
  )

  const miniTabs = [
    { id: 'input' as const, label: '合同原文', icon: FileText },
    { id: 'report' as const, label: '排雷报告', icon: Shield },
    { id: 'guard' as const, label: '留证日历', icon: CalendarClock },
    { id: 'vault' as const, label: '云端档案', icon: Cloud },
  ]
  const miniTabIdx = miniTabs.findIndex(t => t.id === miniTab)

  return (
    <div className={'sg-app mode-' + shellMode}>
      <header className="sg-header">
        <div className="sg-header-inner">
          <div className="sg-brand">
            <img src="./signguard.svg" width="34" height="34" alt="" />
            <div>
              <h1>SignGuard <span>签前排雷</span></h1>
              <small>租房 · Offer 竞业 · 装修外包 · 本地脱敏 + Workers AI 双引擎</small>
            </div>
          </div>

          <div className="sg-header-actions">
            <a className="sg-pill-link" href="https://app.roomfit-lab.workers.dev" target="_blank" rel="noreferrer" title="前往 RoomFit 住好房">
              <Home size={13} /><span>住好房联动</span>
            </a>
            <button
              type="button"
              className="sg-btn compact"
              onClick={() => setShellMode(m => (m === 'desktop' ? 'miniapp' : 'desktop'))}
              title="切换宽屏 / 移动端小程序视图"
            >
              {shellMode === 'desktop' ? <><Smartphone size={13} /><span>便携视图</span></> : <><Monitor size={13} /><span>宽屏台</span></>}
            </button>
            <button type="button" className="sg-btn compact primary" onClick={() => setVaultOpen(true)}>
              <Cloud size={13} />
              <span>{cloudUser ? `档案库 (${audits.length})` : '云端存档'}</span>
            </button>
          </div>
        </div>
      </header>

      {sharedBanner}

      {shellMode === 'desktop' ? (
        <main className="sg-workbench">
          <div className="sg-col-left">
            {inputPane}
            {guardPane}
          </div>
          <div className="sg-col-right">
            <RiskReportPanel
              report={report}
              activeFindingId={activeFindingId}
              onSelectFinding={id => {
                setActiveFindingId(id)
                setEditorMode('highlight')
              }}
              aiReview={aiReview}
              aiLoading={aiLoading}
              onRunAiReview={() => void handleRunAiReview()}
              onCopyText={(val, label) => void handleCopy(val, label)}
              onDownloadSupplement={handleDownloadSupplement}
            />
          </div>
        </main>
      ) : (
        <main className="sg-mini-wrap">
          <div className="sg-mini-scroll">
            {miniTab === 'input' && inputPane}
            {miniTab === 'report' && (
              <RiskReportPanel
                report={report}
                activeFindingId={activeFindingId}
                onSelectFinding={setActiveFindingId}
                aiReview={aiReview}
                aiLoading={aiLoading}
                onRunAiReview={() => void handleRunAiReview()}
                onCopyText={(val, label) => void handleCopy(val, label)}
                onDownloadSupplement={handleDownloadSupplement}
              />
            )}
            {miniTab === 'guard' && guardPane}
          </div>

          <nav className="sg-mini-tabbar" aria-label="底部导航">
            <span
              className="sg-tabbar-pill"
              aria-hidden="true"
              style={{ width: 'calc((100% - 10px) / 4)', transform: `translateX(${miniTabIdx * 100}%)` }}
            />
            {miniTabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={miniTab === id}
                onClick={() => {
                  if (id === 'vault') setVaultOpen(true)
                  else setMiniTab(id)
                }}
              >
                <Icon size={18} strokeWidth={1.7} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </main>
      )}

      {toast && (
        <div role="status" className="sg-toast">
          <CheckCheck size={15} />
          <span>{toast}</span>
          <button type="button" aria-label="关闭提示" onClick={() => setToast('')}>
            <X size={13} />
          </button>
        </div>
      )}

      <input
        ref={docInputRef}
        className="sr-only"
        type="file"
        accept=".txt,.md,.docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
        onChange={e => {
          void handleDocumentUpload(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <input
        ref={ocrInputRef}
        className="sr-only"
        type="file"
        accept="image/*"
        capture="environment"
        onChange={e => {
          void handlePhotoOcr(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      <CloudVault
        open={vaultOpen}
        onClose={() => setVaultOpen(false)}
        user={cloudUser}
        capabilities={capabilities}
        audits={audits}
        loadingAudits={loadingAudits}
        activeAudit={activeAudit}
        category={category}
        maskedText={pii.maskedText}
        report={report}
        aiReview={aiReview}
        deadlines={deadlines}
        handover={handover}
        defaultTitle={docTitle}
        defaultCounterparty={counterparty}
        onAuthSuccess={user => {
          setCloudUser(user)
          void refreshAudits()
        }}
        onLogout={async () => {
          await cloudApi.logout()
          setCloudUser(null)
          setAudits([])
          setActiveAuditId(null)
          notify('已退出云端账号')
        }}
        onRefreshAudits={refreshAudits}
        onLoadAudit={detail => {
          setCategory(detail.category)
          setDocTitle(detail.title)
          setCounterparty(detail.counterpartyTag)
          setRawText(detail.maskedText)
          setAiReview(detail.aiReview)
          setDeadlines(detail.deadlines.length ? detail.deadlines : defaultDeadlines(detail.category))
          setHandover(detail.handover.length ? detail.handover : defaultHandoverChecks(detail.category))
          setActiveAuditId(detail.id)
          setSharedPreview(null)
          setEditorMode('highlight')
          notify(`已载入云端档案「${detail.title}」`)
        }}
        onSavedAudit={detail => {
          setAudits(prev => {
            const exists = prev.some(a => a.id === detail.id)
            return exists ? prev.map(a => (a.id === detail.id ? { ...a, ...detail } : a)) : [detail, ...prev]
          })
          setActiveAuditId(detail.id)
          setSharedPreview(null)
        }}
        onDeletedAudit={id => {
          setAudits(prev => prev.filter(a => a.id !== id))
          if (activeAuditId === id) setActiveAuditId(null)
        }}
        onCopyText={(val, label) => void handleCopy(val, label)}
        onNotify={notify}
      />
    </div>
  )
}
