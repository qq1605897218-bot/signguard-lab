import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Bookmark, BookmarkCheck, Check, Cloud, Copy, FolderOpen, KeyRound, Link2, LogOut, Mail,
  Plus, Search, Share2, Sparkles, Star, Trash2, X,
} from 'lucide-react'
import { CustomSelect } from './CustomSelect'
import { CATEGORY_META } from './samples'
import type { AiDeepReview, AuditReport, ContractCategory, DeadlineItem, HandoverCheck } from './types'
import {
  ApiError,
  cloudApi,
  type AuthCapabilities,
  type CloudUser,
  type SavedAuditDetail,
  type SavedAuditSummary,
} from './cloudApi'

type Props = {
  open: boolean
  embedded: boolean
  onClose: () => void
  user: CloudUser | null
  capabilities: AuthCapabilities
  audits: SavedAuditSummary[]
  loadingAudits: boolean
  activeAudit: SavedAuditSummary | null
  category: ContractCategory
  maskedText: string
  report: AuditReport
  aiReview: AiDeepReview | null
  deadlines: DeadlineItem[]
  handover: HandoverCheck[]
  defaultTitle: string
  defaultCounterparty: string
  counterpartyPlaceholder?: string
  onAuthSuccess: (user: CloudUser) => void
  onLogout: () => Promise<void>
  onRefreshAudits: () => Promise<void>
  onLoadAudit: (detail: SavedAuditDetail) => void
  onSavedAudit: (detail: SavedAuditDetail) => void
  onDeletedAudit: (id: string) => void
  onCopyText: (value: string, label: string) => void
  onNotify: (msg: string) => void
}

export function CloudVault({
  open,
  embedded,
  onClose,
  user,
  capabilities,
  audits,
  loadingAudits,
  activeAudit,
  category,
  maskedText,
  report,
  aiReview,
  deadlines,
  handover,
  defaultTitle,
  defaultCounterparty,
  counterpartyPlaceholder,
  onAuthSuccess,
  onLogout,
  onRefreshAudits,
  onLoadAudit,
  onSavedAudit,
  onDeletedAudit,
  onCopyText,
  onNotify,
}: Props) {
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'otp'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [otpCooldown, setOtpCooldown] = useState(0)
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')

  const [title, setTitle] = useState('')
  const [counterpartyTag, setCounterpartyTag] = useState('')
  const [notes, setNotes] = useState('')
  const [isFavorite, setIsFavorite] = useState(true)
  const [saving, setSaving] = useState(false)

  const [onlyFav, setOnlyFav] = useState(false)
  const [catFilter, setCatFilter] = useState('all')
  const [searchText, setSearchText] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setAuthError('')
    setConfirmDeleteId(null)
    if (activeAudit) {
      setTitle(activeAudit.title)
      setCounterpartyTag(activeAudit.counterpartyTag)
      setNotes(activeAudit.notes)
      setIsFavorite(activeAudit.isFavorite)
    } else {
      setTitle(defaultTitle || `${CATEGORY_META[category].shortLabel}体检档案`)
      setCounterpartyTag(defaultCounterparty)
      setNotes('')
      setIsFavorite(true)
    }
  }, [open, activeAudit, category, defaultTitle, defaultCounterparty])

  useEffect(() => {
    if (otpCooldown <= 0) return
    const t = window.setInterval(() => setOtpCooldown(c => (c <= 1 ? 0 : c - 1)), 1000)
    return () => window.clearInterval(t)
  }, [otpCooldown])

  useEffect(() => {
    if (!open || embedded) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, embedded, onClose])

  const filtered = useMemo(() => {
    const kw = searchText.trim().toLowerCase()
    return audits.filter(a => {
      if (onlyFav && !a.isFavorite) return false
      if (catFilter !== 'all' && a.category !== catFilter) return false
      if (kw) {
        const hay = `${a.title} ${a.counterpartyTag} ${a.notes}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
  }, [audits, onlyFav, catFilter, searchText])

  if (!open) return null

  const handleAuth = async (e: FormEvent) => {
    e.preventDefault()
    setAuthError('')
    setAuthBusy(true)
    try {
      const res =
        authMode === 'login'
          ? await cloudApi.login(email, password)
          : authMode === 'register'
            ? await cloudApi.register(email, password, displayName)
            : await cloudApi.verifyOtp(email, otpCode, displayName)
      onAuthSuccess(res.user)
      setPassword('')
      setOtpCode('')
      onNotify(`已登录云端档案库（${res.user.displayName}）`)
    } catch (err) {
      setAuthError(err instanceof ApiError ? err.message : '请求失败，请检查网络。')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleSendOtp = async () => {
    setAuthError('')
    if (!email.trim()) return setAuthError('请先填写邮箱。')
    setAuthBusy(true)
    try {
      await cloudApi.requestOtp(email)
      setOtpCooldown(60)
      onNotify('6 位验证码已发送至邮箱')
    } catch (err) {
      setAuthError(err instanceof ApiError ? err.message : '发送失败。')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleSave = async (mode: 'create' | 'update') => {
    if (maskedText.trim().length < 10) {
      onNotify('请先输入或上传合同正文后再保存到云端。')
      return
    }
    setSaving(true)
    try {
      const payload = {
        title: title.trim() || `${CATEGORY_META[category].shortLabel}体检档案`,
        category,
        counterpartyTag: counterpartyTag.trim(),
        notes: notes.trim(),
        isFavorite,
        maskedText,
        report,
        aiReview,
        deadlines,
        handover,
      }
      const res =
        mode === 'update' && activeAudit
          ? await cloudApi.updateAudit(activeAudit.id, payload)
          : await cloudApi.createAudit(payload)
      onSavedAudit(res.audit)
      onNotify(mode === 'update' ? `已覆盖更新云端档案「${res.audit.title}」` : `已安全脱敏存档至 Cloudflare D1`)
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : '保存失败。')
    } finally {
      setSaving(false)
    }
  }

  const handleLoad = async (id: string) => {
    setBusyId(id)
    try {
      const res = await cloudApi.getAudit(id)
      onLoadAudit(res.audit)
      onClose()
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : '读取档案失败。')
    } finally {
      setBusyId(null)
    }
  }

  const handleShare = async (item: SavedAuditSummary) => {
    setBusyId(item.id)
    try {
      if (item.shareEnabled && item.shareUrl) {
        onCopyText(item.shareUrl, '已脱敏只读审阅链接')
        return
      }
      const res = await cloudApi.setShare(item.id, true)
      await onRefreshAudits()
      if (res.shareUrl) onCopyText(res.shareUrl, '已脱敏只读审阅链接')
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : '生成分享链接失败。')
    } finally {
      setBusyId(null)
    }
  }

  const segIndex = authMode === 'login' ? 0 : authMode === 'register' ? 1 : 2

  return (
    <div
      className={embedded ? 'cv-inline' : 'cv-backdrop'}
      role={embedded ? 'region' : 'dialog'}
      aria-modal={embedded ? undefined : true}
      aria-labelledby="sg-vault-title"
      onClick={e => {
        if (!embedded && e.target === e.currentTarget) onClose()
      }}
    >
      <div className="cv-sheet">
        <header className="cv-header">
          <div className="cv-header-title">
            <span className="cv-cloud-badge"><Cloud size={15} /></span>
            <div>
              <h2 id="sg-vault-title">云端合同档案库</h2>
              <p>已本地脱敏存储于 Cloudflare D1 APAC · 支持发给家人/律师好友复核</p>
            </div>
          </div>
          {!embedded && <button type="button" className="cv-close" aria-label="关闭云端档案库" onClick={onClose}>
            <X size={16} />
          </button>}
        </header>

        <div className="cv-body">
          {!user ? (
            <section className="cv-card">
              <div className="cv-auth-intro">
                <Sparkles size={16} />
                <div>
                  <strong>登录你的 SignGuard 云端保险箱</strong>
                  <span>跨设备保存脱敏合同体检报告、AI 精审记录、签前留证清单、关键履约倒计时与只读分享链接。</span>
                </div>
              </div>

              <div className="sg-segmented ios-segmented" role="tablist">
                <span className="ios-seg-thumb" aria-hidden="true" style={{ width: 'calc((100% - 6px) / 3)', transform: `translateX(${segIndex * 100}%)` }} />
                <button type="button" className={authMode === 'login' ? 'active' : ''} onClick={() => { setAuthMode('login'); setAuthError('') }}>邮箱登录</button>
                <button type="button" className={authMode === 'register' ? 'active' : ''} onClick={() => { setAuthMode('register'); setAuthError('') }}>快速注册</button>
                <button type="button" className={authMode === 'otp' ? 'active' : ''} onClick={() => { setAuthMode('otp'); setAuthError('') }}>邮箱验证码</button>
              </div>

              {authMode === 'otp' && !capabilities.emailOtpEnabled ? (
                <div className="cv-otp-notice">
                  <Mail size={16} />
                  <div>
                    <strong>邮箱验证码接口已预留</strong>
                    <p>配置 <code>RESEND_API_KEY</code> 或 <code>BREVO_API_KEY</code> 后自动开启 6 位验证码登录；目前可先用「快速注册 / 邮箱登录」立即存档。</p>
                    <div className="cv-otp-actions">
                      <button type="button" className="sg-btn compact primary" onClick={() => setAuthMode('register')}>去快速注册</button>
                      <button type="button" className="sg-btn compact" onClick={() => setAuthMode('login')}>邮箱登录</button>
                    </div>
                  </div>
                </div>
              ) : (
                <form className="cv-form" onSubmit={e => void handleAuth(e)}>
                  <label className="cv-field">
                    <span><Mail size={13} />邮箱地址</span>
                    <input type="email" required placeholder="name@example.com" value={email} onChange={e => setEmail(e.target.value)} />
                  </label>
                  {authMode === 'register' && (
                    <label className="cv-field">
                      <span>昵称（可选）</span>
                      <input type="text" maxLength={40} placeholder="如：小周签约笔记" value={displayName} onChange={e => setDisplayName(e.target.value)} />
                    </label>
                  )}
                  {authMode !== 'otp' ? (
                    <label className="cv-field">
                      <span><KeyRound size={13} />密码（至少 6 位）</span>
                      <input type="password" required minLength={6} placeholder="输入密码" value={password} onChange={e => setPassword(e.target.value)} />
                    </label>
                  ) : (
                    <div className="cv-otp-row">
                      <label className="cv-field">
                        <span>6 位验证码</span>
                        <input type="text" inputMode="numeric" maxLength={6} required value={otpCode} onChange={e => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
                      </label>
                      <button type="button" className="sg-btn" disabled={authBusy || otpCooldown > 0} onClick={() => void handleSendOtp()}>
                        {otpCooldown > 0 ? `${otpCooldown}s` : '发送验证码'}
                      </button>
                    </div>
                  )}
                  {authError && <div className="cv-error">{authError}</div>}
                  <button type="submit" className="sg-btn primary cv-submit" disabled={authBusy}>
                    {authBusy ? '处理中…' : authMode === 'login' ? '登录并同步云端' : authMode === 'register' ? '注册并开启云端存档' : '验证登录'}
                  </button>
                </form>
              )}
            </section>
          ) : (
            <>
              <section className="cv-user-bar">
                <div className="cv-user-meta">
                  <span className="cv-avatar">{user.displayName.slice(0, 1).toUpperCase()}</span>
                  <div>
                    <strong>{user.displayName}</strong>
                    <small>{user.email} · {audits.length} 份已存档合同</small>
                  </div>
                </div>
                <button type="button" className="sg-btn compact ghost" onClick={() => void onLogout()}>
                  <LogOut size={13} />退出
                </button>
              </section>

              <section className="cv-card">
                <div className="cv-card-head">
                  <strong><Bookmark size={14} />{activeAudit ? '更新当前云端合同档案' : '将本次排雷报告存入云端（自动脱敏）'}</strong>
                  <button type="button" className={'cv-fav-toggle' + (isFavorite ? ' is-fav' : '')} onClick={() => setIsFavorite(!isFavorite)}>
                    <Star size={12} fill={isFavorite ? 'currentColor' : 'none'} />{isFavorite ? '重要收藏' : '普通归档'}
                  </button>
                </div>

                <div className="cv-snapshot-pills">
                  <span>{CATEGORY_META[category].shortLabel}</span>
                  <span>安全分 {report.score}</span>
                  <span>高危 {report.highCount}</span>
                  <span>缺失保护 {report.missingCount}</span>
                  {aiReview && <span>含 AI 精审</span>}
                </div>

                <div className="cv-form-grid">
                  <label className="cv-field">
                    <span>档案标题</span>
                    <input type="text" maxLength={100} value={title} onChange={e => setTitle(e.target.value)} />
                  </label>
                  <label className="cv-field">
                    <span>对方单位 / 签约方标签</span>
                    <input type="text" maxLength={80} placeholder={counterpartyPlaceholder || '如：签约方名称或门店标签'} value={counterpartyTag} onChange={e => setCounterpartyTag(e.target.value)} />
                  </label>
                </div>

                <label className="cv-field">
                  <span>谈判备注</span>
                  <textarea rows={2} maxLength={1000} placeholder="记录对方同意修改了哪些条款、口头承诺事项…" value={notes} onChange={e => setNotes(e.target.value)} />
                </label>

                <div className="cv-save-actions">
                  {activeAudit ? (
                    <>
                      <button type="button" className="sg-btn primary" disabled={saving} onClick={() => void handleSave('update')}>
                        <Check size={14} />{saving ? '同步中…' : '覆盖更新原档案'}
                      </button>
                      <button type="button" className="sg-btn" disabled={saving} onClick={() => void handleSave('create')}>
                        <Plus size={14} />另存为新档案
                      </button>
                    </>
                  ) : (
                    <button type="button" className="sg-btn primary" disabled={saving} onClick={() => void handleSave('create')}>
                      <BookmarkCheck size={14} />{saving ? '写入 Cloudflare D1…' : '保存到云端 D1'}
                    </button>
                  )}
                </div>
              </section>

              <section className="cv-vault-section">
                <div className="cv-vault-toolbar">
                  <div className="cv-filter-pills">
                    <button type="button" className={!onlyFav ? 'active' : ''} onClick={() => setOnlyFav(false)}>全部 ({audits.length})</button>
                    <button type="button" className={onlyFav ? 'active' : ''} onClick={() => setOnlyFav(true)}><Star size={11} />收藏</button>
                  </div>
                  <div style={{ width: 128 }}>
                    <CustomSelect
                      compact
                      ariaLabel="按合同类型筛选"
                      value={catFilter}
                      options={[
                        { value: 'all', label: '全部类型' },
                        { value: 'rent', label: CATEGORY_META.rent.shortLabel },
                        { value: 'employment', label: CATEGORY_META.employment.shortLabel },
                        { value: 'project', label: CATEGORY_META.project.shortLabel },
                      ]}
                      onChange={setCatFilter}
                    />
                  </div>
                </div>

                <div className="cv-search-input">
                  <Search size={14} />
                  <input type="text" placeholder="搜索档案标题、签约方或备注…" value={searchText} onChange={e => setSearchText(e.target.value)} />
                </div>

                {loadingAudits ? (
                  <div className="cv-empty">正在读取 Cloudflare D1 合同档案…</div>
                ) : filtered.length === 0 ? (
                  <div className="cv-empty">暂无已存档合同，点击上方「保存到云端 D1」即可永久留存已脱敏报告。</div>
                ) : (
                  <div className="cv-room-list">
                    {filtered.map(item => (
                      <article key={item.id} className={'cv-room-item' + (activeAudit?.id === item.id ? ' is-current' : '')}>
                        <div className="cv-room-head">
                          <div className="cv-room-title-wrap">
                            <button
                              type="button"
                              className={'cv-star' + (item.isFavorite ? ' is-fav' : '')}
                              disabled={busyId === item.id}
                              onClick={async () => {
                                setBusyId(item.id)
                                try {
                                  await cloudApi.toggleFavorite(item.id, !item.isFavorite)
                                  await onRefreshAudits()
                                } finally {
                                  setBusyId(null)
                                }
                              }}
                            >
                              <Star size={14} fill={item.isFavorite ? 'currentColor' : 'none'} />
                            </button>
                            <div>
                              <h3>{item.title}</h3>
                              <div className="cv-room-sub">
                                <span>{CATEGORY_META[item.category]?.shortLabel || item.category}</span>
                                {item.counterpartyTag && <><span>·</span><span>{item.counterpartyTag}</span></>}
                              </div>
                            </div>
                          </div>
                          <strong className="cv-room-rent num">{item.safetyScore}<small> 分</small></strong>
                        </div>

                        <div className="cv-room-tags">
                          <span>高危 {item.highRiskCount}</span>
                          <span>注意 {item.warnRiskCount}</span>
                          <span>缺失保护 {item.missingCount}</span>
                        </div>

                        {item.notes && <p className="cv-room-notes">{item.notes}</p>}

                        {item.shareEnabled && item.shareUrl && (
                          <div className="cv-share-bar">
                            <Link2 size={12} />
                            <code>{item.shareUrl}</code>
                            <button type="button" onClick={() => onCopyText(item.shareUrl!, '只读分享链接')}><Copy size={12} /></button>
                            <button type="button" onClick={async () => {
                              await cloudApi.setShare(item.id, false)
                              await onRefreshAudits()
                              onNotify('已关闭公开分享')
                            }}>关闭</button>
                          </div>
                        )}

                        <div className="cv-room-actions">
                          <button type="button" className="sg-btn compact primary" disabled={busyId === item.id} onClick={() => void handleLoad(item.id)}>
                            <FolderOpen size={12} />打开复核
                          </button>
                          <button type="button" className="sg-btn compact" disabled={busyId === item.id} onClick={() => void handleShare(item)}>
                            <Share2 size={12} />{item.shareEnabled ? '复制分享' : '分享给好友'}
                          </button>
                          {confirmDeleteId === item.id ? (
                            <button
                              type="button"
                              className="sg-btn compact danger"
                              onClick={async () => {
                                await cloudApi.deleteAudit(item.id)
                                setConfirmDeleteId(null)
                                onDeletedAudit(item.id)
                                onNotify(`已移除「${item.title}」`)
                              }}
                            >
                              确认删除
                            </button>
                          ) : (
                            <button type="button" className="sg-btn compact ghost" onClick={() => setConfirmDeleteId(item.id)}>
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
