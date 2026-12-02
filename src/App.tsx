import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  Bookmark, CalendarClock, Camera, CheckCheck, CheckSquare, Cloud, Eye, EyeOff, FileText,
  FileUp, Images, Lock, Plus, Shield, ShieldCheck, Square,
  Trash2, X,
} from 'lucide-react'
import { HighlightedContract } from './HighlightedContract'
import { RiskReportPanel } from './RiskReportPanel'
import { CloudVault } from './CloudVault'
import { CustomSelect } from './CustomSelect'
import { ShellHeader } from './ShellHeader'
import {
  ApiError,
  cloudApi,
  type AuthCapabilities,
  type CloudUser,
  type SavedAuditDetail,
  type SavedAuditSummary,
} from './cloudApi'
import { extractTextFromDocument, getOcrPageCount, MAX_OCR_PAGES, recognizePhotoPages } from './fileParser'
import { downloadReportImage } from './reportImage'
import { redactContractPii } from './piiRedactor'
import { detectCategory, runDeterministicAudit } from './ruleEngine'
import { CATEGORY_META, defaultDeadlines, defaultHandoverChecks, SAMPLE_CONTRACTS } from './samples'
import type { AiDeepReview, ContractCategory, DeadlineItem, HandoverCheck } from './types'

type MiniTab = 'input' | 'report' | 'guard' | 'vault'
type FindingLink = { id: string; target: 'input' | 'report' }

const miniTabs = [
  { id: 'report', label: '排雷', icon: Shield },
  { id: 'input', label: '原文', icon: FileText },
  { id: 'guard', label: '留证', icon: CalendarClock },
  { id: 'vault', label: '档案', icon: Cloud },
] as const

function scrollToTop() {
  // Scroll after a tab or shell switch has committed its new layout.
  requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'instant' }))
}

const LOCAL_KEY = 'signguard.workspace.v1'

function readDraft() {
  const sample = SAMPLE_CONTRACTS[0]
  let saved: Record<string, unknown> | null = null
  try { saved = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null') } catch { /* storage may be unavailable */ }
  const rawText = typeof saved?.rawText === 'string' ? saved.rawText : sample.content
  const category: ContractCategory = saved?.category === 'employment' || saved?.category === 'project' ? saved.category : 'rent'
  return {
    category,
    rawText,
    title: typeof saved?.docTitle === 'string' ? saved.docTitle : sample.title,
    counterparty: typeof saved?.counterparty === 'string' ? saved.counterparty :
      SAMPLE_CONTRACTS.find(s => s.content === rawText)?.counterparty ?? '',
  }
}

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
  const [draft] = useState(readDraft)
  const [shellMode, setShellMode] = useState<'desktop' | 'miniapp'>('miniapp')
  const [miniTab, setMiniTab] = useState<MiniTab>('report')
  const [category, setCategory] = useState<ContractCategory>(draft.category)
  const [rawText, setRawText] = useState<string>(draft.rawText)
  const [docTitle, setDocTitle] = useState<string>(draft.title)
  const [counterparty, setCounterparty] = useState<string>(draft.counterparty)
  const [maskPii, setMaskPii] = useState(true)
  const [editorMode, setEditorMode] = useState<'highlight' | 'edit'>('highlight')
  const [findingLink, setFindingLink] = useState<FindingLink | null>(null)
  const activeFindingId = findingLink?.id ?? null

  const [aiReview, setAiReview] = useState<AiDeepReview | null>(null)
  const [aiLoading, setAiLoading] = useState(false)
  const [ocrProgress, setOcrProgress] = useState('')
  const [exporting, setExporting] = useState(false)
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
  const galleryInputRef = useRef<HTMLInputElement>(null)
  const importJob = useRef<AbortController | null>(null)
  const reviewVersion = useRef(0)

  const notify = useCallback((msg: string) => setToast(msg), [])
  const cancelImport = useCallback(() => {
    importJob.current?.abort()
    importJob.current = null
    setOcrProgress('')
    setFileLoading(false)
  }, [])

  useEffect(() => () => importJob.current?.abort(), [])
  useEffect(() => {
    reviewVersion.current++
    setAiLoading(false)
  }, [rawText, category])

  const selectFinding = (id: string, target: FindingLink['target']) => {
    setEditorMode('highlight')
    setMiniTab(target)
    setFindingLink({ id, target })
  }
  useEffect(() => {
    if (!findingLink) return
    const attribute = findingLink.target === 'input' ? 'data-finding-id' : 'data-card-id'
    const target = document.querySelector<HTMLElement>(`[${attribute}="${CSS.escape(findingLink.id)}"]`)
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: findingLink.target === 'input' ? 'center' : 'start',
    })
  }, [findingLink])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3600)
    return () => window.clearTimeout(timer)
  }, [toast])

  const pii = useMemo(() => redactContractPii(rawText, docTitle), [rawText, docTitle])
  const effectiveText = maskPii ? pii.maskedText : rawText
  const { maskedTitle } = pii
  const maskedReport = useMemo(() => runDeterministicAudit(pii.maskedText, category, maskedTitle), [pii.maskedText, category, maskedTitle])
  const report = useMemo(() => maskPii ? maskedReport : runDeterministicAudit(rawText, category, docTitle),
    [maskPii, maskedReport, rawText, category, docTitle])
  const ocrPageCount = useMemo(() => getOcrPageCount(rawText), [rawText])
  const photoInputDisabled = fileLoading || !!ocrProgress || ocrPageCount >= MAX_OCR_PAGES
  const activeAudit = useMemo(() => audits.find(a => a.id === activeAuditId) ?? null, [audits, activeAuditId])

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify({ category, rawText, docTitle, counterparty }))
    } catch { /* ignore */ }
  }, [category, rawText, docTitle, counterparty])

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
        cancelImport()
        setFindingLink(null)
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
  }, [cancelImport, notify])

  const switchCategory = (next: ContractCategory) => {
    cancelImport()
    setCategory(next)
    setFindingLink(null)
    setAiReview(null)
    setDeadlines(defaultDeadlines(next))
    setHandover(defaultHandoverChecks(next))
  }

  const loadSample = (sampleId: string) => {
    const sample = SAMPLE_CONTRACTS.find(s => s.id === sampleId)
    if (!sample) return
    cancelImport()
    setCategory(sample.category)
    setDocTitle(sample.title)
    setCounterparty(sample.counterparty)
    setRawText(sample.content)
    setAiReview(null)
    setFindingLink(null)
    setActiveAuditId(null)
    setSharedPreview(null)
    setDeadlines(defaultDeadlines(sample.category))
    setHandover(defaultHandoverChecks(sample.category))
    setEditorMode('highlight')
    notify(`已载入真实踩坑样本：${sample.badge}`)
  }

  const handleDocumentUpload = async (file?: File) => {
    if (!file) return
    cancelImport()
    const job = new AbortController()
    importJob.current = job
    setFileLoading(true)
    try {
      const { text, sourceType } = await extractTextFromDocument(file)
      if (job.signal.aborted) return
      const detected = detectCategory(text)
      setRawText(text)
      setCategory(detected)
      setDocTitle(file.name.replace(/\.[^.]+$/, ''))
      setCounterparty('')
      setAiReview(null)
      setFindingLink(null)
      setActiveAuditId(null)
      setSharedPreview(null)
      setMaskPii(true)
      setDeadlines(defaultDeadlines(detected))
      setHandover(defaultHandoverChecks(detected))
      setEditorMode('highlight')
      notify(`已解析 ${sourceType}（${text.length} 字），自动识别为「${CATEGORY_META[detected].shortLabel}」`)
      if (shellMode === 'miniapp') setMiniTab('report')
    } catch (err) {
      if (!job.signal.aborted) notify(err instanceof Error ? err.message : '文档读取失败，请重试。')
    } finally {
      if (!job.signal.aborted) setFileLoading(false)
    }
  }

  const handlePhotoOcr = async (files: File[]) => {
    if (!files.length) return
    cancelImport()
    const job = new AbortController()
    importJob.current = job
    let body = SAMPLE_CONTRACTS.some(s => s.content === rawText) ? '' : rawText.trimEnd()
    const newDocument = !body.trim()
    let lastCategory = newDocument ? null : category
    let completed = 0
    try {
      await recognizePhotoPages(files, getOcrPageCount(body),
        (page, total) => setOcrProgress(`正在识图第 ${page}/${total} 页…`),
        section => {
          if (!completed) {
            setMaskPii(true)
            setEditorMode('highlight')
            setFindingLink(null)
            setAiReview(null)
            setActiveAuditId(null)
            setSharedPreview(null)
            if (newDocument) {
              setDocTitle(files[0].name.replace(/\.[^.]+$/, '') || '拍照识别合同')
              setCounterparty('')
            }
          }
          body = body ? `${body}\n\n${section}` : section
          setRawText(body)
          const detected = detectCategory(body)
          if (detected !== lastCategory) {
            setCategory(detected)
            setDeadlines(defaultDeadlines(detected))
            setHandover(defaultHandoverChecks(detected))
            lastCategory = detected
          }
          completed++
        }, job.signal)
      notify(`已拼接 ${completed} 页照片，排雷报告已更新。`)
    } catch (err) {
      if (!job.signal.aborted) notify(err instanceof Error ? err.message : '照片识别失败，请重试。')
    } finally {
      if (!job.signal.aborted) setOcrProgress('')
    }
  }

  const onChoosePhotos = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.currentTarget.files ?? [])
    e.currentTarget.value = ''
    void handlePhotoOcr(files)
  }

  const handleRunAiReview = async () => {
    if (pii.maskedText.trim().length < 30) {
      notify('请先输入或上传至少 30 字合同条款。')
      return
    }
    setAiLoading(true)
    const version = ++reviewVersion.current
    try {
      // ALWAYS send locally redacted PII-masked text to AI!
      const res = await cloudApi.deepReview(
        pii.maskedText,
        category,
        report.findings.map(f => f.title),
      )
      if (reviewVersion.current !== version) return
      setAiReview(res.aiReview)
      notify(`AI 深度精审完成（${res.aiReview.provider} · 新增 ${res.aiReview.hiddenRisks.length} 条隐蔽洞见）`)
    } catch (err) {
      if (reviewVersion.current === version) notify(err instanceof ApiError ? err.message : 'AI 精审请求失败，请稍后重试。')
    } finally {
      if (reviewVersion.current === version) setAiLoading(false)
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

  const handleDownloadImage = async () => {
    if (exporting || !maskedReport.charCount) return
    setExporting(true)
    try {
      await downloadReportImage(maskedReport, maskedTitle)
      notify('已导出 2× 高清排雷报告 PNG')
    } catch (err) {
      notify(err instanceof Error ? err.message : '报告图片导出失败，请重试。')
    } finally {
      setExporting(false)
    }
  }

  const openVault = () => {
    if (shellMode === 'miniapp') {
      setMiniTab('vault')
      scrollToTop()
    } else setVaultOpen(true)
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
          <button type="button" className="sg-btn" disabled={fileLoading || !!ocrProgress} onClick={() => docInputRef.current?.click()}>
            <FileUp size={14} />{fileLoading ? '解析文档中…' : '上传 TXT/DOCX/PDF'}
          </button>
          <button type="button" className="sg-btn primary" disabled={photoInputDisabled} onClick={() => ocrInputRef.current?.click()}>
            <Camera size={14} />{ocrProgress ? '识图中…' : ocrPageCount >= MAX_OCR_PAGES ? '已导入 5 页照片' : ocrPageCount ? `续拍第 ${ocrPageCount + 1} 页` : '拍照 OCR'}
          </button>
          <button type="button" className="sg-btn" disabled={photoInputDisabled} onClick={() => galleryInputRef.current?.click()}>
            <Images size={14} />选照片
          </button>
          <button
            type="button"
            className="sg-btn ghost"
            onClick={() => {
              cancelImport()
              setRawText('')
              setDocTitle('')
              setSharedPreview(null)
              setActiveAuditId(null)
              setCounterparty('')
              setAiReview(null)
              setFindingLink(null)
              setEditorMode('edit')
            }}
          >
            清空重写
          </button>
        </div>
        <p className="sg-import-note">照片由云端 OCR 识别，每份合同最多 5 页。识别文字会在本地脱敏。</p>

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
            onSelectFinding={id => selectFinding(id, 'report')}
          />
        ) : (
          <textarea
            className="sg-textarea"
            rows={16}
            placeholder="直接粘贴完整合同文本，或点击上方按钮上传 .txt / .docx / .pdf / 拍照 OCR 识别纸质合同…"
            value={rawText}
            onChange={e => {
              cancelImport()
              setFindingLink(null)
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
                aria-label={item.title}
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
                  aria-label={dl.title}
                  aria-pressed={dl.done}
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
        <button type="button" className="sg-btn compact primary" onClick={openVault}>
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

  const mini = shellMode === 'miniapp'
  const miniTabIdx = miniTabs.findIndex(t => t.id === miniTab)
  const showTab = (tab: MiniTab) => {
    setMiniTab(tab)
    scrollToTop()
  }

  return (
    <div className={'sg-app mode-' + shellMode}>
      <ShellHeader
        mini={mini}
        onSwitch={() => {
          setShellMode(mini ? 'desktop' : 'miniapp')
          if (miniTab === 'vault') setVaultOpen(mini)
          scrollToTop()
        }}
        onReset={() => {
          setFindingLink(null)
          setEditorMode('highlight')
          setVaultOpen(false)
          showTab('report')
        }}
        onVault={openVault}
        onExport={() => void handleDownloadImage()}
        exportDisabled={exporting || !maskedReport.charCount}
        progress={ocrProgress}
      />
      {sharedBanner}

      <main className={mini ? 'sg-mini-wrap' : 'sg-workbench'} aria-label="合同排雷工作台" hidden={mini && miniTab === 'vault'}>
        <div className="sg-col-left" hidden={mini && miniTab !== 'input' && miniTab !== 'guard'}>
          <div hidden={mini && miniTab !== 'input'}>{inputPane}</div>
          <div hidden={mini && miniTab !== 'guard'}>{guardPane}</div>
        </div>
        <div className="sg-col-right" hidden={mini && miniTab !== 'report'}>
          {report.charCount > 0 ? (
            <RiskReportPanel
              title={maskPii ? maskedTitle : docTitle}
              report={report}
              linkedFinding={findingLink}
              onSelectFinding={id => selectFinding(id, 'input')}
              aiReview={aiReview}
              aiLoading={aiLoading || !!ocrProgress}
              onRunAiReview={() => void handleRunAiReview()}
              onCopyText={(val, label) => void handleCopy(val, label)}
              onDownloadSupplement={handleDownloadSupplement}
              onDownloadImage={() => void handleDownloadImage()}
              exporting={exporting}
            />
          ) : (
            <section className="sg-card sg-empty-report">
              <Shield size={28} />
              <h2>添加合同后查看排雷报告</h2>
              <p>可以粘贴条款、导入文档或拍摄纸质合同。</p>
              <button type="button" className="sg-btn primary" onClick={() => {
                setEditorMode('edit')
                showTab('input')
                requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.sg-textarea')?.focus())
              }}>添加合同原文</button>
            </section>
          )}
        </div>
      </main>

      {mini && (
        <nav className="sg-mini-tabbar" aria-label="底部导航">
          <span className="sg-tabbar-pill" aria-hidden="true" style={{ transform: `translateX(${miniTabIdx * 100}%)` }} />
          {miniTabs.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" aria-pressed={miniTab === id} onClick={() => showTab(id)}>
              <Icon size={18} strokeWidth={1.7} /><span>{label}</span>
            </button>
          ))}
        </nav>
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
        hidden
        type="file"
        accept=".txt,.md,.docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
        onChange={e => {
          void handleDocumentUpload(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <input
        ref={ocrInputRef}
        hidden
        type="file"
        accept="image/*"
        multiple
        capture="environment"
        onChange={onChoosePhotos}
      />
      <input
        ref={galleryInputRef}
        hidden
        type="file"
        accept="image/*"
        multiple
        onChange={onChoosePhotos}
      />

      <CloudVault
        open={mini ? miniTab === 'vault' : vaultOpen}
        embedded={mini}
        onClose={() => {
          setVaultOpen(false)
          if (miniTab === 'vault') showTab('report')
        }}
        user={cloudUser}
        capabilities={capabilities}
        audits={audits}
        loadingAudits={loadingAudits}
        activeAudit={activeAudit}
        category={category}
        maskedText={pii.maskedText}
        report={maskedReport}
        aiReview={aiReview}
        deadlines={deadlines}
        handover={handover}
        defaultTitle={maskedTitle}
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
          cancelImport()
          setFindingLink(null)
          setMaskPii(true)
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
