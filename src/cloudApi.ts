import type { AiDeepReview, AuditReport, ContractCategory, DeadlineItem, HandoverCheck } from './types'

const DEFAULT_WORKERS_API = 'https://signguard.roomfit-lab.workers.dev'
const TOKEN_KEY = 'signguard.cloud.token.v1'

export function resolveApiBase(): string {
  const envBase = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE
  if (envBase && envBase.trim()) return envBase.trim().replace(/\/+$/, '')
  if (typeof window === 'undefined') return ''
  const host = window.location.hostname
  if (host.endsWith('.workers.dev')) return ''
  return DEFAULT_WORKERS_API
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setStoredToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* Cookie auth still works on same-origin. */
  }
}

export type CloudUser = {
  id: string
  email: string
  displayName: string
  emailVerified: boolean
}

export type AuthCapabilities = {
  passwordAuth: boolean
  emailOtpEnabled: boolean
  emailProvider: 'resend' | 'brevo' | null
  workersAiEnabled: boolean
}

export type SavedAuditSummary = {
  id: string
  title: string
  category: ContractCategory
  counterpartyTag: string
  notes: string
  isFavorite: boolean
  safetyScore: number
  highRiskCount: number
  warnRiskCount: number
  missingCount: number
  shareEnabled: boolean
  shareSlug: string | null
  shareUrl: string | null
  createdAt: string
  updatedAt: string
}

export type SavedAuditDetail = SavedAuditSummary & {
  maskedText: string
  report: AuditReport | null
  aiReview: AiDeepReview | null
  deadlines: DeadlineItem[]
  handover: HandoverCheck[]
  authorName?: string
}

export type SaveAuditPayload = {
  title: string
  category: ContractCategory
  counterpartyTag: string
  notes: string
  isFavorite: boolean
  maskedText: string
  report: AuditReport
  aiReview: AiDeepReview | null
  deadlines: DeadlineItem[]
  handover: HandoverCheck[]
}

export class ApiError extends Error {
  status: number
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const base = resolveApiBase()
  const headers = new Headers(options.headers || {})
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const token = getStoredToken()
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const res = await fetch(`${base}${path}`, {
    ...options,
    headers,
    credentials: base === '' ? 'same-origin' : 'include',
  })

  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    data = null
  }

  if (!res.ok) {
    const rec = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
    const msg = typeof rec.error === 'string' ? rec.error : `请求失败 (${res.status})`
    const code = typeof rec.code === 'string' ? rec.code : undefined
    if (res.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/otp/verify') {
      setStoredToken(null)
    }
    throw new ApiError(res.status, msg, code)
  }

  return data as T
}

export const cloudApi = {
  capabilities: () => apiRequest<AuthCapabilities>('/api/auth/capabilities'),
  me: () => apiRequest<{ user: CloudUser | null; auditCount: number }>('/api/auth/me'),

  register: async (email: string, password: string, displayName?: string) => {
    const res = await apiRequest<{ user: CloudUser; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, displayName }),
    })
    setStoredToken(res.token)
    return res
  },

  login: async (email: string, password: string) => {
    const res = await apiRequest<{ user: CloudUser; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    setStoredToken(res.token)
    return res
  },

  requestOtp: (email: string) =>
    apiRequest<{ ok: boolean; expiresInSeconds: number }>('/api/auth/otp/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  verifyOtp: async (email: string, code: string, displayName?: string) => {
    const res = await apiRequest<{ user: CloudUser; token: string }>('/api/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ email, code, displayName }),
    })
    setStoredToken(res.token)
    return res
  },

  logout: async () => {
    try {
      await apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' })
    } finally {
      setStoredToken(null)
    }
  },

  deepReview: (maskedText: string, category: ContractCategory, existingRuleTitles: string[]) =>
    apiRequest<{ aiReview: AiDeepReview }>('/api/ai/review', {
      method: 'POST',
      body: JSON.stringify({ maskedText, category, existingRuleTitles }),
    }),

  ocrImage: (imageDataUrl: string) =>
    apiRequest<{ text: string; model: string }>('/api/ai/ocr', {
      method: 'POST',
      body: JSON.stringify({ imageDataUrl }),
    }),

  listAudits: (filters?: { category?: string; favorite?: boolean; q?: string }) => {
    const params = new URLSearchParams()
    if (filters?.category && filters.category !== 'all') params.set('category', filters.category)
    if (filters?.favorite) params.set('favorite', '1')
    if (filters?.q?.trim()) params.set('q', filters.q.trim())
    const qs = params.toString()
    return apiRequest<{ audits: SavedAuditSummary[] }>(`/api/audits${qs ? '?' + qs : ''}`)
  },

  getAudit: (id: string) => apiRequest<{ audit: SavedAuditDetail }>(`/api/audits/${encodeURIComponent(id)}`),

  createAudit: (payload: SaveAuditPayload) =>
    apiRequest<{ audit: SavedAuditDetail }>('/api/audits', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAudit: (id: string, payload: SaveAuditPayload) =>
    apiRequest<{ audit: SavedAuditDetail }>(`/api/audits/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  toggleFavorite: (id: string, isFavorite: boolean) =>
    apiRequest<{ id: string; isFavorite: boolean }>(`/api/audits/${encodeURIComponent(id)}/favorite`, {
      method: 'PATCH',
      body: JSON.stringify({ isFavorite }),
    }),

  setShare: (id: string, enabled: boolean) =>
    apiRequest<{ id: string; shareEnabled: boolean; shareSlug: string | null; shareUrl: string | null }>(
      `/api/audits/${encodeURIComponent(id)}/share`,
      { method: 'POST', body: JSON.stringify({ enabled }) },
    ),

  deleteAudit: (id: string) =>
    apiRequest<{ ok: boolean; id: string }>(`/api/audits/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getSharedAudit: (slug: string) =>
    apiRequest<{ sharedAudit: SavedAuditDetail }>(`/api/share/${encodeURIComponent(slug)}`),
}
