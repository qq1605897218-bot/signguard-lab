import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  Bookmark, CalendarClock, Camera, CheckCheck, CheckSquare, Cloud, Eye, EyeOff, FileText,
  FileUp, Images, Lock, Plus, Shield, ShieldCheck, Sparkles, Square, Trash2, X,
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

type CategoryDraft = {
  rawText: string
  docTitle: string
  counterparty: string
  aiReview: AiDeepReview | null
  deadlines: DeadlineItem[]
  handover: HandoverCheck[]
  activeAuditId: string | null
}

type PersistedWorkspaceV2 = {
  activeCategory: ContractCategory
  drafts: Record<
    ContractCategory,
    Pick<CategoryDraft, 'rawText' | 'docTitle' | 'counterparty' | 'deadlines' | 'handover'>
  >
}

const CATEGORIES: ContractCategory[] = ['rent', 'employment', 'project']

const CATEGORY_UI: Record<
  ContractCategory,
  {
    titlePlaceholder: string
    counterpartyPlaceholder: string
    sampleLabel: string
    emptyTitle: string
    emptyDesc: string
    guardSubtitle: string
    deadlinePlaceholder: string
    deadlineKinds: { value: DeadlineItem['kind']; label: string }[]
  }
> = {
  rent: {
    titlePlaceholder: '输入租房合同标题（如：两居室房屋租赁合同）',
    counterpartyPlaceholder: '如：房东 / 托管运营方',
    sampleLabel: '载入租房踩坑样本',
    emptyTitle: '导入租房合同，一键查押金与霸王条款',
    emptyDesc: '专查押二付三、二房东转租、维修甩锅、退租扣清洁费、商水商电与静默自动续约。',
    guardSubtitle: '不错过退租提前通知、押金退还与续签节点',
    deadlinePlaceholder: '新增节点（如：提前 30 天发不续租书面通知）',
    deadlineKinds: [
      { value: 'notice', label: '退租通知' },
      { value: 'deposit', label: '押金退还' },
      { value: 'payment', label: '交租提醒' },
      { value: 'renewal', label: '到期续签' },
    ],
  },
  employment: {
    titlePlaceholder: '输入劳动合同标题（如：产品岗位劳动合同 / 录用 Offer）',
    counterpartyPlaceholder: '如：用人单位 / HR 部门',
    sampleLabel: '载入劳动合同踩坑样本',
    emptyTitle: '导入劳动合同或 Offer，一键查试用期与竞业暗雷',
    emptyDesc: '专查超长试用期、低底薪拆绩效、单方调岗降薪、天价竞业违约金、培训费与离职证明拖延。',
    guardSubtitle: '不错过试用期转正、首月社保入账、续签与离职证明节点',
    deadlinePlaceholder: '新增节点（如：试用期满前一周确认转正评估）',
    deadlineKinds: [
      { value: 'probation', label: '试用转正' },
      { value: 'payment', label: '社保/发薪' },
      { value: 'notice', label: '离职交接' },
      { value: 'renewal', label: '合同续签' },
    ],
  },
  project: {
    titlePlaceholder: '输入协议标题（如：全屋翻新装修 / 设计外包协议）',
    counterpartyPlaceholder: '如：施工方 / 商户 / 委托方',
    sampleLabel: '载入装修/外包踩坑样本',
    emptyTitle: '导入装修、预付卡或外包合同，防增项与退费陷阱',
    emptyDesc: '专查定金超 20% 红线、开口增项无上限、模糊材料、预付余额清零与外包无限返工。',
    guardSubtitle: '不错过隐蔽工程验收、竣工尾款与法定质保到期节点',
    deadlinePlaceholder: '新增节点（如：水电隐蔽工程验收签字留证）',
    deadlineKinds: [
      { value: 'notice', label: '阶段验收' },
      { value: 'payment', label: '节点付款' },
      { value: 'renewal', label: '质保到期' },
      { value: 'custom', label: '其他节点' },
    ],
  },
}

const miniTabs = [
  { id: 'report', label: '排雷', icon: Shield },
  { id: 'input', label: '原文', icon: FileText },
  { id: 'guard', label: '留证', icon: CalendarClock },
  { id: 'vault', label: '档案', icon: Cloud },
] as const

function scrollToTop() {
  requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'instant' }))
}

const LOCAL_KEY = 'signguard.workspace.v2'

function makeEmptyDraft(cat: ContractCategory): CategoryDraft {
  return {
    rawText: '',
    docTitle: '',
    counterparty: '',
    aiReview: null,
    deadlines: defaultDeadlines(cat),
    handover: defaultHandoverChecks(cat),
    activeAuditId: null,
  }
}

function readInitialWorkspaces(): { activeCategory: ContractCategory; drafts: Record<ContractCategory, CategoryDraft> } {
  const defaults: Record<ContractCategory, CategoryDraft> = {
    rent: makeEmptyDraft('rent'),
    employment: makeEmptyDraft('employment'),
    project: makeEmptyDraft('project'),
  }
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null') as Partial<PersistedWorkspaceV2> | null
    if (saved && saved.drafts) {
      const activeCategory: ContractCategory =
        saved.activeCategory && CATEGORIES.includes(saved.activeCategory) ? saved.activeCategory : 'rent'
      for (const cat of CATEGORIES) {
        const d = saved.drafts[cat]
        if (d && typeof d.rawText === 'string') {
          defaults[cat] = {
            rawText: d.rawText,
            docTitle: typeof d.docTitle === 'string' ? d.docTitle : '',
            counterparty: typeof d.counterparty === 'string' ? d.counterparty : '',
            aiReview: null,
            deadlines: Array.isArray(d.deadlines) && d.deadlines.length ? d.deadlines : defaultDeadlines(cat),
            handover: Array.isArray(d.handover) && d.handover.length ? d.handover : defaultHandoverChecks(cat),
            activeAuditId: null,
          }
        }
      }
      return { activeCategory, drafts: defaults }
    }
  } catch { /* storage unavailable */ }
  return { activeCategory: 'rent', drafts: defaults }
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
  const [initial] = useState(readInitialWorkspaces)
  const [shellMode, setShellMode] = useState<'desktop' | 'miniapp'>('miniapp')
  const [miniTab, setMiniTab] = useState<MiniTab>('report')
  const [category, setCategory] = useState<ContractCategory>(initial.activeCategory)
  const [drafts, setDrafts] = useState<Record<ContractCategory, CategoryDraft>>(initial.drafts)
  const [maskPii, setMaskPii] = useState(true)
  const [editorMode, setEditorMode] = useState<'highlight' | 'edit'>(() =>
    initial.drafts[initial.activeCategory].rawText.trim() ? 'highlight' : 'edit',
  )
  const [findingLink, setFindingLink] = useState<FindingLink | null>(null)
  const activeFindingId = findingLink?.id ?? null

  const [aiLoading, setAiLoading] = useState(false)
  const [ocrProgress, setOcrProgress] = useState('')
  const [exporting, setExporting] = useState(false)
  const [fileLoading, setFileLoading] = useState(false)

  const [newDeadlineTitle, setNewDeadlineTitle] = useState('')
  const [newDeadlineDate, setNewDeadlineDate] = useState(() => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10))
  const [newDeadlineKind, setNewDeadlineKind] = useState<DeadlineItem['kind']>(CATEGORY_UI[initial.activeCategory].deadlineKinds[0].value)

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
  const [sharedPreview, setSharedPreview] = useState<SavedAuditDetail | null>(null)

  const docInputRef = useRef<HTMLInputElement>(null)
  const ocrInputRef = useRef<HTMLInputElement>(null)
  const galleryInputRef = useRef<HTMLInputElement>(null)
  const importJob = useRef<AbortController | null>(null)
  const reviewVersion = useRef(0)

  // Current isolated workspace for active contract category
  const activeDraft = drafts[category]
  const { rawText, docTitle, counterparty, aiReview, deadlines, handover, activeAuditId } = activeDraft
  const catUi = CATEGORY_UI[category]
  const currentSample = useMemo(() => SAMPLE_CONTRACTS.find(s => s.category === category)!, [category])

  const updateCategoryDraft = useCallback(
    (targetCat: ContractCategory, updater: Partial<CategoryDraft> | ((prev: CategoryDraft) => CategoryDraft)) => {
      setDrafts(prev => ({
        ...prev,
        [targetCat]: typeof updater === 'function' ? updater(prev[targetCat]) : { ...prev[targetCat], ...updater },
      }))
    },
    [],
  )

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

  useEffect(() => {
    const validKinds = CATEGORY_UI[category].deadlineKinds
    if (!validKinds.some(k => k.value === newDeadlineKind)) {
      setNewDeadlineKind(validKinds[0].value)
    }
  }, [category, newDeadlineKind])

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
  const report = useMemo(() => (maskPii ? maskedReport : runDeterministicAudit(rawText, category, docTitle)), [
    maskPii,
    maskedReport,
    rawText,
    category,
    docTitle,
  ])
  const ocrPageCount = useMemo(() => getOcrPageCount(rawText), [rawText])
  const photoInputDisabled = fileLoading || !!ocrProgress || ocrPageCount >= MAX_OCR_PAGES
  const activeAudit = useMemo(() => audits.find(a => a.id === activeAuditId) ?? null, [audits, activeAuditId])

  useEffect(() => {
    try {
      const payload: PersistedWorkspaceV2 = {
        activeCategory: category,
        drafts: {
          rent: {
            rawText: drafts.rent.rawText.slice(0, 60_000),
            docTitle: drafts.rent.docTitle,
            counterparty: drafts.rent.counterparty,
            deadlines: drafts.rent.deadlines,
            handover: drafts.rent.handover,
          },
          employment: {
            rawText: drafts.employment.rawText.slice(0, 60_000),
            docTitle: drafts.employment.docTitle,
            counterparty: drafts.employment.counterparty,
            deadlines: drafts.employment.deadlines,
            handover: drafts.employment.handover,
          },
          project: {
            rawText: drafts.project.rawText.slice(0, 60_000),
            docTitle: drafts.project.docTitle,
            counterparty: drafts.project.counterparty,
            deadlines: drafts.project.deadlines,
            handover: drafts.project.handover,
          },
        },
      }
      localStorage.setItem(LOCAL_KEY, JSON.stringify(payload))
    } catch { /* ignore */ }
  }, [category, drafts])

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
        updateCategoryDraft(s.category, {
          rawText: s.maskedText,
          docTitle: s.title,
          counterparty: s.counterpartyTag,
          aiReview: s.aiReview,
          deadlines: s.deadlines.length ? s.deadlines : defaultDeadlines(s.category),
          handover: s.handover.length ? s.handover : defaultHandoverChecks(s.category),
          activeAuditId: null,
        })
        setEditorMode('highlight')
        notify(`已载入 ${s.authorName || '好友'} 分享的「${CATEGORY_META[s.category].shortLabel}」体检报告`)
      } catch {
        if (!cancelled) notify('分享链接不存在或已关闭。')
      }
    })()
    return () => { cancelled = true }
  }, [cancelImport, notify, updateCategoryDraft])

  const switchCategory = (next: ContractCategory) => {
    if (next === category) return
    cancelImport()
    setCategory(next)
    setFindingLink(null)
    setSharedPreview(null)
    setEditorMode(drafts[next].rawText.trim() ? 'highlight' : 'edit')
  }

  const loadCategorySample = (targetCat: ContractCategory = category) => {
    const sample = SAMPLE_CONTRACTS.find(s => s.category === targetCat)
    if (!sample) return
    cancelImport()
    setCategory(targetCat)
    updateCategoryDraft(targetCat, {
      rawText: sample.content,
      docTitle: sample.title,
      counterparty: sample.counterparty,
      aiReview: null,
      deadlines: defaultDeadlines(targetCat),
      handover: defaultHandoverChecks(targetCat),
      activeAuditId: null,
    })
    setFindingLink(null)
    setSharedPreview(null)
    setEditorMode('highlight')
    notify(`已载入「${CATEGORY_META[targetCat].shortLabel}」踩坑样本`)
    if (shellMode === 'miniapp') setMiniTab('report')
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
      const detected = detectCategory(`${file.name}\n${text}`, category)
      setCategory(detected)
      updateCategoryDraft(detected, {
        rawText: text,
        docTitle: file.name.replace(/\.[^.]+$/, ''),
        counterparty: '',
        aiReview: null,
        deadlines: defaultDeadlines(detected),
        handover: defaultHandoverChecks(detected),
        activeAuditId: null,
      })
      setFindingLink(null)
      setSharedPreview(null)
      setMaskPii(true)
      setEditorMode('highlight')
      notify(`已解析 ${sourceType}（${text.length} 字），已自动进入「${CATEGORY_META[detected].shortLabel}」专属排雷区`)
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
    let targetCat: ContractCategory = category
    let completed = 0
    try {
      await recognizePhotoPages(
        files,
        getOcrPageCount(body),
        (page, total) => setOcrProgress(`正在识图第 ${page}/${total} 页…`),
        section => {
          body = body ? `${body}\n\n${section}` : section
          const detected = detectCategory(`${files[0]?.name ?? ''}\n${body}`, category)
          if (newDocument && completed === 0) {
            targetCat = detected
            setCategory(detected)
            setMaskPii(true)
            setEditorMode('highlight')
            setFindingLink(null)
            setSharedPreview(null)
            updateCategoryDraft(detected, {
              rawText: body,
              docTitle: files[0].name.replace(/\.[^.]+$/, '') || `${CATEGORY_META[detected].shortLabel}拍照件`,
              counterparty: '',
              aiReview: null,
              deadlines: defaultDeadlines(detected),
              handover: defaultHandoverChecks(detected),
              activeAuditId: null,
            })
          } else {
            updateCategoryDraft(targetCat, prev => ({ ...prev, rawText: body, aiReview: null }))
          }
          completed++
        },
        job.signal,
      )
      notify(`已拼接 ${completed} 页照片至「${CATEGORY_META[targetCat].shortLabel}」专区，排雷报告已更新。`)
      if (shellMode === 'miniapp') setMiniTab('report')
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

  const handleManualTextChange = (nextText: string) => {
    cancelImport()
    setFindingLink(null)
    const wasEmpty = rawText.trim().length < 20
    // If user pastes a full contract into an empty slot of another category, auto-route to the matching category!
    if (wasEmpty && nextText.trim().length >= 80) {
      const detected = detectCategory(nextText, category)
      if (detected !== category) {
        setCategory(detected)
        updateCategoryDraft(detected, {
          rawText: nextText,
          docTitle: drafts[detected].docTitle || `${CATEGORY_META[detected].shortLabel}正文`,
          aiReview: null,
          deadlines: defaultDeadlines(detected),
          handover: defaultHandoverChecks(detected),
          activeAuditId: null,
        })
        notify(`检测到这是「${CATEGORY_META[detected].shortLabel}」，已自动切入对应排雷专区`)
        return
      }
    }
    updateCategoryDraft(category, { rawText: nextText, aiReview: null })
  }

  const handleRunAiReview = async () => {
    if (pii.maskedText.trim().length < 30) {
      notify('请先输入或上传至少 30 字合同条款。')
      return
    }
    setAiLoading(true)
    const version = ++reviewVersion.current
    const targetCat = category
    try {
      const res = await cloudApi.deepReview(
        pii.maskedText,
        targetCat,
        report.findings.map(f => f.title),
      )
      if (reviewVersion.current !== version) return
      updateCategoryDraft(targetCat, { aiReview: res.aiReview })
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
    a.download = `${(docTitle || CATEGORY_META[category].shortLabel).replace(/[\\/:*?"<>|]/g, '-')}-补充协议清单.md`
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
    updateCategoryDraft(category, prev => ({
      ...prev,
      deadlines: [
        ...prev.deadlines,
        { id: `dl-${Date.now()}`, title: newDeadlineTitle.trim(), date: newDeadlineDate, kind: newDeadlineKind, done: false, note: '' },
      ],
    }))
    setNewDeadlineTitle('')
    notify('已添加关键履约节点提醒')
  }

  const categoryIndex = category === 'rent' ? 0 : category === 'employment' ? 1 : 2

  // Dedicated Category Switcher Bar — always isolates contract types cleanly!
  const categoryBar = (
    <section className="sg-card sg-cat-card" aria-label="合同类型专区">
      <div className="sg-segmented ios-segmented" role="tablist" aria-label="选择合同类型">
        <span
          className="ios-seg-thumb"
          aria-hidden="true"
          style={{ width: 'calc((100% - 6px) / 3)', transform: `translateX(${categoryIndex * 100}%)` }}
        />
        {CATEGORIES.map(c => (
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
      <div className="sg-cat-meta-row">
        <p className="sg-cat-desc">{CATEGORY_META[category].desc}</p>
        <button
          type="button"
          className={'sg-chip' + (rawText === currentSample.content ? ' is-active' : '')}
          onClick={() => loadCategorySample(category)}
        >
          <Sparkles size={11} />{catUi.sampleLabel}
        </button>
      </div>
    </section>
  )

  const inputPane = (
    <div className="sg-pane-stack">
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
              updateCategoryDraft(category, makeEmptyDraft(category))
              setSharedPreview(null)
              setFindingLink(null)
              setEditorMode('edit')
            }}
          >
            清空当前
          </button>
        </div>
        <p className="sg-import-note">导入文档或照片时将自动识别合同类型并隔离至对应专区，每份合同最多 5 页拍照 OCR，敏感信息仅在本地脱敏。</p>

        {/* Local PII Redaction Bar */}
        <div className={'sg-pii-bar' + (maskPii ? ' is-on' : '')}>
          <div className="sg-pii-info">
            <Lock size={14} />
            <div>
              <strong>本地隐私脱敏（仅在浏览器运行）</strong>
              <small>
                {pii.totalMasked > 0
                  ? `已自动打码 ${pii.totalMasked} 处敏感信息（身份证 ${pii.counts.idCard} · 手机 ${pii.counts.phone} · 姓名/单位 ${pii.counts.partyName} · 地址 ${pii.counts.address}）`
                  : '上传或粘贴含姓名、身份证、手机号、地址、单位名称时自动本地打码'}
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
            placeholder={catUi.titlePlaceholder}
            value={docTitle}
            onChange={e => updateCategoryDraft(category, { docTitle: e.target.value })}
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
            placeholder={`粘贴完整「${CATEGORY_META[category].shortLabel}」正文，或点击上方按钮上传 .txt / .docx / .pdf / 拍照 OCR…`}
            value={rawText}
            onChange={e => handleManualTextChange(e.target.value)}
          />
        )}

        <div className="sg-editor-foot">
          <span className="num">当前专区：{CATEGORY_META[category].shortLabel} · {rawText.trim().length} 字</span>
          <span>{maskPii ? <><EyeOff size={12} /> AI 精审与云端存档严格只发送脱敏文本</> : '提示：AI 精审与云端保存仍会强制脱敏保护隐私'}</span>
        </div>
      </section>
    </div>
  )

  const guardPane = (
    <div className="sg-pane-stack">
      {/* Category-scoped Handover / Pre-Sign Evidence Checklist */}
      <section className="sg-card">
        <div className="sg-section-head">
          <div>
            <strong><ShieldCheck size={15} />{CATEGORY_META[category].shortLabel} · 签前留证清单</strong>
            <small>已完成 {handover.filter(h => h.checked).length} / {handover.length} 项（仅展示当前合同类型专属清单）</small>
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
                onClick={() =>
                  updateCategoryDraft(category, prev => ({
                    ...prev,
                    handover: prev.handover.map(h => (h.id === item.id ? { ...h, checked: !h.checked } : h)),
                  }))
                }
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

      {/* Category-scoped Key Contract Deadlines Countdown */}
      <section className="sg-card">
        <div className="sg-section-head">
          <div>
            <strong><CalendarClock size={15} />{CATEGORY_META[category].shortLabel} · 履约倒计时</strong>
            <small>{catUi.guardSubtitle}</small>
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
                  onClick={() =>
                    updateCategoryDraft(category, prev => ({
                      ...prev,
                      deadlines: prev.deadlines.map(d => (d.id === dl.id ? { ...d, done: !d.done } : d)),
                    }))
                  }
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
                  onClick={() =>
                    updateCategoryDraft(category, prev => ({
                      ...prev,
                      deadlines: prev.deadlines.filter(d => d.id !== dl.id),
                    }))
                  }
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
            placeholder={catUi.deadlinePlaceholder}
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
                options={catUi.deadlineKinds}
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
        <strong>正在查看 {sharedPreview.authorName || '好友'} 分享的「{CATEGORY_META[sharedPreview.category].shortLabel}」体检：{sharedPreview.title}</strong>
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
          setEditorMode(rawText.trim() ? 'highlight' : 'edit')
          setVaultOpen(false)
          showTab('report')
        }}
        onVault={openVault}
        onExport={() => void handleDownloadImage()}
        exportDisabled={exporting || !maskedReport.charCount}
        progress={ocrProgress}
      />
      {sharedBanner}

      <div className={mini ? 'sg-cat-shell is-mini' : 'sg-cat-shell is-desktop'} hidden={mini && miniTab === 'vault'}>
        {categoryBar}
      </div>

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
              <h2>{catUi.emptyTitle}</h2>
              <p>{catUi.emptyDesc}</p>
              <div className="sg-empty-actions">
                <button type="button" className="sg-btn primary" disabled={fileLoading || !!ocrProgress} onClick={() => docInputRef.current?.click()}>
                  <FileUp size={14} />{fileLoading ? '解析中…' : '上传 PDF / Word / TXT'}
                </button>
                <button type="button" className="sg-btn" disabled={photoInputDisabled} onClick={() => ocrInputRef.current?.click()}>
                  <Camera size={14} />{ocrProgress ? '识图中…' : '拍照 OCR'}
                </button>
                <button
                  type="button"
                  className="sg-btn"
                  onClick={() => {
                    setEditorMode('edit')
                    showTab('input')
                    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.sg-textarea')?.focus())
                  }}
                >
                  <FileText size={14} />粘贴原文
                </button>
                <button type="button" className="sg-btn ghost" onClick={() => loadCategorySample(category)}>
                  <Sparkles size={13} />{catUi.sampleLabel}
                </button>
              </div>
              <small className="sg-empty-privacy"><Lock size={12} />上传文件与粘贴文本均自动识别合同类型，并在浏览器本地完成隐私脱敏</small>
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
        counterpartyPlaceholder={catUi.counterpartyPlaceholder}
        onAuthSuccess={user => {
          setCloudUser(user)
          void refreshAudits()
        }}
        onLogout={async () => {
          await cloudApi.logout()
          setCloudUser(null)
          setAudits([])
          setDrafts(prev => ({
            rent: { ...prev.rent, activeAuditId: null },
            employment: { ...prev.employment, activeAuditId: null },
            project: { ...prev.project, activeAuditId: null },
          }))
          notify('已退出云端账号')
        }}
        onRefreshAudits={refreshAudits}
        onLoadAudit={detail => {
          cancelImport()
          setFindingLink(null)
          setMaskPii(true)
          setCategory(detail.category)
          updateCategoryDraft(detail.category, {
            rawText: detail.maskedText,
            docTitle: detail.title,
            counterparty: detail.counterpartyTag,
            aiReview: detail.aiReview,
            deadlines: detail.deadlines.length ? detail.deadlines : defaultDeadlines(detail.category),
            handover: detail.handover.length ? detail.handover : defaultHandoverChecks(detail.category),
            activeAuditId: detail.id,
          })
          setSharedPreview(null)
          setEditorMode('highlight')
          if (mini) showTab('report')
          notify(`已载入云端档案「${detail.title}」`)
        }}
        onSavedAudit={detail => {
          setAudits(prev => {
            const exists = prev.some(a => a.id === detail.id)
            return exists ? prev.map(a => (a.id === detail.id ? { ...a, ...detail } : a)) : [detail, ...prev]
          })
          updateCategoryDraft(detail.category, { activeAuditId: detail.id })
          setSharedPreview(null)
        }}
        onDeletedAudit={id => {
          setAudits(prev => prev.filter(a => a.id !== id))
          setDrafts(prev => ({
            rent: prev.rent.activeAuditId === id ? { ...prev.rent, activeAuditId: null } : prev.rent,
            employment: prev.employment.activeAuditId === id ? { ...prev.employment, activeAuditId: null } : prev.employment,
            project: prev.project.activeAuditId === id ? { ...prev.project, activeAuditId: null } : prev.project,
          }))
        }}
        onCopyText={(val, label) => void handleCopy(val, label)}
        onNotify={notify}
      />
    </div>
  )
}
