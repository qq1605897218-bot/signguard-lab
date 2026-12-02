// SignGuard (签前排雷) — Cloudflare Workers + D1 + Workers AI Backend
// Uses generated Env binding types from worker-configuration.d.ts (`wrangler types`).

const SESSION_COOKIE = 'sg_session'
const SESSION_MAX_AGE = 30 * 24 * 60 * 60
const OTP_TTL_MINUTES = 10
const OTP_COOLDOWN_SECONDS = 60
const PBKDF2_ITERATIONS = 100_000
const MAX_AUTH_BYTES = 16_384
const MAX_AUDIT_BYTES = 320_000
const MAX_AI_REVIEW_BYTES = 48_000
const MAX_OCR_BYTES = 4_500_000

const PRIMARY_REVIEW_MODEL = '@cf/aisingapore/gemma-sea-lion-v4-27b-it'
const FALLBACK_REVIEW_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
const PRIMARY_OCR_MODEL = '@cf/qwen/qwen3.8-27b'
const FALLBACK_VISION_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct'

type UserRow = {
  id: string
  email: string
  display_name: string
  password_hash: string | null
  email_verified: number
  created_at: string
  last_login_at: string | null
}

type SavedAuditRow = {
  id: string
  user_id: string
  title: string
  category: string
  counterparty_tag: string
  notes: string
  is_favorite: number
  safety_score: number
  high_risk_count: number
  warn_risk_count: number
  missing_count: number
  masked_text: string
  report_json: string
  ai_review_json: string | null
  deadlines_json: string
  handover_json: string
  share_slug: string | null
  share_enabled: number
  schema_version: number
  created_at: string
  updated_at: string
}

type OtpRow = {
  id: string
  email: string
  code_hash: string
  salt: string
  attempts: number
  max_attempts: number
  expires_at: string
  consumed_at: string | null
  created_at: string
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function readOptionalSecret(env: Env, key: string): string {
  const val = Reflect.get(env as unknown as Record<string, unknown>, key)
  return typeof val === 'string' ? val.trim() : ''
}

function getEmailProvider(env: Env) {
  const resendKey = readOptionalSecret(env, 'RESEND_API_KEY')
  if (resendKey) {
    return {
      provider: 'resend' as const,
      apiKey: resendKey,
      from: readOptionalSecret(env, 'EMAIL_FROM') || 'SignGuard <onboarding@resend.dev>',
    }
  }
  const brevoKey = readOptionalSecret(env, 'BREVO_API_KEY')
  const from = readOptionalSecret(env, 'EMAIL_FROM')
  if (brevoKey && from) {
    return { provider: 'brevo' as const, apiKey: brevoKey, from }
  }
  return null
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

function fromHex(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

function randomHex(byteLength: number): string {
  const buf = new Uint8Array(byteLength)
  crypto.getRandomValues(buf)
  return toHex(buf)
}

function randomSlug(length = 10): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
  const out: string[] = []
  const maxValid = Math.floor(256 / alphabet.length) * alphabet.length
  const buf = new Uint8Array(32)
  while (out.length < length) {
    crypto.getRandomValues(buf)
    for (const byte of buf) {
      if (byte < maxValid) {
        out.push(alphabet[byte % alphabet.length])
        if (out.length >= length) break
      }
    }
  }
  return out.join('')
}

function randomSixDigitCode(): string {
  const buf = new Uint32Array(1)
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000
  let value = 0
  do {
    crypto.getRandomValues(buf)
    value = buf[0]
  } while (value >= limit)
  return String(value % 1_000_000).padStart(6, '0')
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return toHex(new Uint8Array(digest))
}

async function timingSafeCompareStrings(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder()
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ])
  return crypto.subtle.timingSafeEqual(ha, hb)
}

async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16)
  crypto.getRandomValues(salt)
  const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    baseKey,
    256,
  )
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(new Uint8Array(bits))}`
}

async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false
  const parts = stored.split('$')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false
  const iterations = Number(parts[1])
  const salt = fromHex(parts[2])
  const expected = fromHex(parts[3])
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 500_000 || !salt || !expected) return false
  const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    expected.byteLength * 8,
  )
  const derived = new Uint8Array(bits)
  return derived.byteLength === expected.byteLength && crypto.subtle.timingSafeEqual(derived, expected)
}

function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  if (email.length < 5 || email.length > 254) return null
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
}

function clampText(raw: unknown, maxLen: number): string {
  return typeof raw === 'string' ? raw.trim().slice(0, maxLen) : ''
}

function parseOriginCors(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin')
  if (!origin) return {}
  const allowed = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
  const requestOrigin = new URL(request.url).origin
  if (origin === requestOrigin || allowed.includes(origin)) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      Vary: 'Origin',
    }
  }
  return {}
}

function jsonResponse(
  data: unknown,
  init: { status?: number; cors?: Record<string, string>; headers?: Record<string, string> } = {},
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(init.cors || {}),
    ...(init.headers || {}),
  })
  return new Response(JSON.stringify(data), { status: init.status ?? 200, headers })
}

function buildSessionCookie(token: string, requestUrl: string): string {
  const isHttps = new URL(requestUrl).protocol === 'https:'
  const attrs = [`${SESSION_COOKIE}=${token}`, 'Path=/', `Max-Age=${SESSION_MAX_AGE}`, 'HttpOnly', 'SameSite=Lax']
  if (isHttps) attrs.push('Secure')
  return attrs.join('; ')
}

function clearSessionCookie(requestUrl: string): string {
  const isHttps = new URL(requestUrl).protocol === 'https:'
  const attrs = [`${SESSION_COOKIE}=`, 'Path=/', 'Max-Age=0', 'HttpOnly', 'SameSite=Lax']
  if (isHttps) attrs.push('Secure')
  return attrs.join('; ')
}

async function readBoundedJson(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  const contentLength = request.headers.get('Content-Length')
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new HttpError(413, '请求内容过大，超出限制。')
  }
  const reader = request.body?.getReader()
  if (!reader) return {}
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new HttpError(413, '请求内容过大，超出限制。')
    }
    chunks.push(value)
  }
  if (total === 0) return {}
  const merged = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    merged.set(c, offset)
    offset += c.byteLength
  }
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(merged))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new HttpError(400, '请求 JSON 格式无效。')
    }
    return parsed as Record<string, unknown>
  } catch (err) {
    if (err instanceof HttpError) throw err
    throw new HttpError(400, '无法解析 JSON 请求体。')
  }
}

function extractSessionToken(request: Request): string | null {
  const auth = request.headers.get('Authorization')
  if (auth && auth.startsWith('Bearer ')) {
    const t = auth.slice(7).trim()
    if (t.length >= 32 && t.length <= 128) return t
  }
  const cookieHeader = request.headers.get('Cookie') || ''
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    if (part.slice(0, idx).trim() === SESSION_COOKIE) {
      const val = part.slice(idx + 1).trim()
      if (val.length >= 32 && val.length <= 128) return val
    }
  }
  return null
}

async function getAuthenticatedUser(request: Request, env: Env): Promise<{ user: UserRow; tokenHash: string } | null> {
  const rawToken = extractSessionToken(request)
  if (!rawToken) return null
  const tokenHash = await sha256Hex(rawToken)
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.display_name, u.password_hash, u.email_verified, u.created_at, u.last_login_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > datetime('now')
     LIMIT 1`,
  )
    .bind(tokenHash)
    .first<UserRow>()
  return row ? { user: row, tokenHash } : null
}

async function createSession(userId: string, request: Request, env: Env, ctx: ExecutionContext): Promise<string> {
  const token = randomHex(32)
  const tokenHash = await sha256Hex(token)
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE * 1000).toISOString().replace('T', ' ').slice(0, 19)
  const ua = (request.headers.get('User-Agent') || '').slice(0, 200)
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO sessions (id, user_id, token_hash, user_agent, expires_at) VALUES (?, ?, ?, ?, ?)`).bind(
      crypto.randomUUID(),
      userId,
      tokenHash,
      ua,
      expiresAt,
    ),
    env.DB.prepare(`UPDATE users SET last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).bind(
      userId,
    ),
  ])
  ctx.waitUntil(
    env.DB.prepare(`DELETE FROM sessions WHERE expires_at <= datetime('now')`).run().catch(err => {
      console.error(JSON.stringify({ message: 'session_cleanup_failed', error: String(err) }))
    }),
  )
  return token
}

function serializeUser(user: UserRow) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name || user.email.split('@')[0],
    emailVerified: Boolean(user.email_verified),
    createdAt: user.created_at,
  }
}

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function serializeAudit(row: SavedAuditRow, includeDetail: boolean, publicOrigin: string) {
  const base = {
    id: row.id,
    title: row.title,
    category: row.category,
    counterpartyTag: row.counterparty_tag,
    notes: row.notes,
    isFavorite: Boolean(row.is_favorite),
    safetyScore: row.safety_score,
    highRiskCount: row.high_risk_count,
    warnRiskCount: row.warn_risk_count,
    missingCount: row.missing_count,
    shareEnabled: Boolean(row.share_enabled),
    shareSlug: row.share_enabled ? row.share_slug : null,
    shareUrl: row.share_enabled && row.share_slug ? `${publicOrigin}/?share=${row.share_slug}` : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
  if (!includeDetail) return base
  return {
    ...base,
    maskedText: row.masked_text,
    report: safeJsonParse(row.report_json, null),
    aiReview: safeJsonParse(row.ai_review_json, null),
    deadlines: safeJsonParse(row.deadlines_json, []),
    handover: safeJsonParse(row.handover_json, []),
  }
}

function extractAiText(result: unknown): string {
  if (!result || typeof result !== 'object') return ''
  const rec = result as Record<string, unknown>
  if (typeof rec.response === 'string') return rec.response
  const choices = rec.choices
  if (Array.isArray(choices) && choices.length > 0) {
    const first = choices[0] as Record<string, unknown>
    const msg = first?.message as Record<string, unknown> | undefined
    if (typeof msg?.content === 'string') return msg.content
  }
  return ''
}

function stripThinkingTags(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
}

function parseJsonObjectFromLlm(raw: string): Record<string, unknown> | null {
  const cleaned = stripThinkingTags(raw)
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1].trim() : cleaned
  const firstBrace = candidate.indexOf('{')
  const lastBrace = candidate.lastIndexOf('}')
  if (firstBrace === -1 || lastBrace <= firstBrace) return null
  try {
    const parsed: unknown = JSON.parse(candidate.slice(firstBrace, lastBrace + 1))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

async function runWorkersAiText(
  env: Env,
  messages: Array<{ role: 'system' | 'user'; content: unknown }>,
  maxTokens: number,
  temperature: number,
  modelList: string[],
): Promise<{ text: string; model: string }> {
  let lastError: unknown = null
  for (const model of modelList) {
    try {
      const output = await env.AI.run(model as keyof AiModels, {
        messages,
        max_tokens: maxTokens,
        temperature,
      } as never)
      const text = stripThinkingTags(extractAiText(output))
      if (text) return { text, model }
    } catch (err) {
      lastError = err
      console.error(JSON.stringify({ message: 'workers_ai_model_error', model, error: String(err) }))
    }
  }
  throw new HttpError(502, `Cloudflare Workers AI 暂不可用：${lastError instanceof Error ? lastError.message : '请稍后重试'}`)
}

async function runExternalGeminiText(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
): Promise<{ text: string; model: string }> {
  const model = 'gemini-2.5-flash'
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
      }),
    },
  )
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`)
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
  }
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || ''
  if (!text) throw new Error('Gemini returned empty response')
  return { text, model }
}

async function sendOtpEmail(
  provider: NonNullable<ReturnType<typeof getEmailProvider>>,
  to: string,
  code: string,
): Promise<void> {
  const subject = `SignGuard 签前排雷 · 你的验证码是 ${code}`
  const text = `你的 SignGuard 签前排雷邮箱验证码为：${code}（10 分钟内有效）。如非本人操作请忽略。`
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;max-width:460px;margin:0 auto;padding:24px;color:#1e2925">
    <h2 style="margin:0 0 12px">SignGuard 签前排雷</h2>
    <p>你的 6 位邮箱登录验证码如下（10 分钟内有效）：</p>
    <div style="font-size:32px;font-weight:700;letter-spacing:6px;padding:14px 20px;background:#f4f1ea;border-radius:12px;display:inline-block">${code}</div>
  </div>`

  if (provider.provider === 'resend') {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${provider.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: provider.from, to: [to], subject, text, html }),
    })
    if (!res.ok) throw new HttpError(502, '验证码发送失败，请稍后重试。')
    return
  }
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': provider.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sender: { email: provider.from, name: 'SignGuard 签前排雷' },
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
  })
  if (!res.ok) throw new HttpError(502, '验证码发送失败，请稍后重试。')
}

function logEvent(
  env: Env,
  ctx: ExecutionContext,
  userId: string | null,
  eventType: string,
  category: string | null,
  meta: Record<string, unknown> = {},
) {
  ctx.waitUntil(
    env.DB.prepare(`INSERT INTO audit_events (user_id, event_type, category, meta_json) VALUES (?, ?, ?, ?)`)
      .bind(userId, eventType, category, JSON.stringify(meta))
      .run()
      .catch(err => console.error(JSON.stringify({ message: 'event_log_failed', error: String(err) }))),
  )
}

async function handleApi(request: Request, env: Env, ctx: ExecutionContext, cors: Record<string, string>): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname
  const method = request.method.toUpperCase()
  const publicOrigin = (env.APP_PUBLIC_URL || url.origin).replace(/\/+$/, '')

  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

  // --- Health & Capabilities ---
  if (path === '/api/health' && method === 'GET') {
    const row = await env.DB.prepare(`SELECT COUNT(*) AS audits FROM saved_audits WHERE deleted_at IS NULL`).first<{
      audits: number
    }>()
    return jsonResponse(
      {
        ok: true,
        service: 'signguard-lab',
        database: 'signguard-lab-db',
        region: 'apac',
        workersAiEnabled: Boolean(env.AI),
        aiModel: readOptionalSecret(env, 'GEMINI_API_KEY') ? 'gemini-2.5-flash' : PRIMARY_REVIEW_MODEL,
        ocrModel: PRIMARY_OCR_MODEL,
        emailOtpEnabled: Boolean(getEmailProvider(env)),
        savedAuditsTotal: row?.audits ?? 0,
      },
      { cors },
    )
  }

  if (path === '/api/auth/capabilities' && method === 'GET') {
    const emailProvider = getEmailProvider(env)
    return jsonResponse(
      {
        passwordAuth: true,
        emailOtpEnabled: Boolean(emailProvider),
        emailProvider: emailProvider?.provider ?? null,
        workersAiEnabled: Boolean(env.AI),
      },
      { cors },
    )
  }

  // --- Layer 2: AI Deep Contract Review (Cloudflare Workers AI / optional Gemini Secret) ---
  if (path === '/api/ai/review' && method === 'POST') {
    const body = await readBoundedJson(request, MAX_AI_REVIEW_BYTES)
    const maskedText = clampText(body.maskedText, 14_000)
    const category = ['rent', 'employment', 'project'].includes(String(body.category))
      ? String(body.category)
      : 'rent'
    const existingRuleTitles = Array.isArray(body.existingRuleTitles)
      ? body.existingRuleTitles.slice(0, 20).map(s => String(s).slice(0, 80))
      : []

    if (maskedText.length < 30) {
      throw new HttpError(400, '合同文本太短（至少 30 字），请先粘贴或上传完整条款。')
    }

    const categoryLabel =
      category === 'rent'
        ? '中国/上海房屋租赁合同'
        : category === 'employment'
          ? '中国劳动合同 / 录用 Offer / 竞业限制协议'
          : '中国装修 / 预付消费 / 外包接单合同'

    const systemPrompt = `你是资深中国企业合同与劳动法/民法典签前避坑顾问，专门帮普通人深度审查${categoryLabel}。请直接输出严格合法的 JSON（不要输出思考过程、Markdown代码块或多余文字）：
{
  "overallComment": "2句一针见血的总评，必须点出最核心的金额失衡或违法硬伤",
  "hiddenRisks": [
    {
      "severity": "high 或 warn",
      "title": "精准风险标题（18字内）",
      "quote": "合同原文关键原句摘录（45字内）",
      "analysis": "大白话解释坑点、比例/金额反差及实际后果（90字内）",
      "rewrite": "可直接写入《补充协议》的具体修改条款（100字内）",
      "wechatScript": "发给HR/房东/对方的高情商温和微信沟通话术（90字内）"
    }
  ],
  "negotiationStrategy": ["具体可执行的第1步谈判策略（含重点条款）", "具体第2步保底留证动作", "具体第3步底线决策建议"]
}
严格要求：
1. 重点审查真实合同中最隐蔽的组合陷阱：例如低底薪/初级岗配高额竞业违约金（注意中文大写如壹佰万元）且未写离职补偿标准、培训期间工资计入违约金、离职证明/转社保超15日拖延、未来修订规章制度自动生效、以工作态度单方调薪调岗、发薪3日短异议期、私设罚款与暂停发薪、职务过失全额追偿、过度收集妊娠/遗传病史等。
2. hiddenRisks 返回 3 到 4 条最值钱的高质量发现，严禁写空洞套话，negotiationStrategy 必须针对本合同具体条款写实操步骤，禁止写“确认合同条款”这类废话。
3. 严禁编造不存在的法条编号。`

    const userPrompt = `合同类别：${categoryLabel}
基础规则引擎已检出项（请重点补充此外的隐蔽风险或组合陷阱）：${existingRuleTitles.join('；') || '暂无'}

以下是已本地脱敏的合同全文：
${maskedText}`

    const geminiKey = readOptionalSecret(env, 'GEMINI_API_KEY')
    let providerName = 'Cloudflare Workers AI'
    let rawOutput = ''
    let usedModel = PRIMARY_REVIEW_MODEL

    if (geminiKey) {
      try {
        const gRes = await runExternalGeminiText(geminiKey, systemPrompt, userPrompt)
        providerName = 'Google Gemini API'
        rawOutput = gRes.text
        usedModel = gRes.model
      } catch (err) {
        console.error(JSON.stringify({ message: 'gemini_fallback_to_workers_ai', error: String(err) }))
      }
    }

    if (!rawOutput) {
      const cfRes = await runWorkersAiText(
        env,
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        1800,
        0.15,
        [PRIMARY_REVIEW_MODEL, FALLBACK_REVIEW_MODEL],
      )
      rawOutput = cfRes.text
      usedModel = cfRes.model
    }

    const parsed = parseJsonObjectFromLlm(rawOutput)
    const rawRisks = Array.isArray(parsed?.hiddenRisks) ? parsed.hiddenRisks : []
    const hiddenRisks = rawRisks
      .filter(item => item && typeof item === 'object')
      .slice(0, 5)
      .map(item => {
        const r = item as Record<string, unknown>
        const sev = r.severity === 'high' ? 'high' : r.severity === 'info' ? 'info' : 'warn'
        return {
          severity: sev,
          title: clampText(r.title, 80) || '隐蔽风险提示',
          quote: clampText(r.quote, 120),
          analysis: clampText(r.analysis, 260),
          rewrite: clampText(r.rewrite, 260),
          wechatScript: clampText(r.wechatScript, 220),
        }
      })

    const negotiationStrategy = Array.isArray(parsed?.negotiationStrategy)
      ? parsed.negotiationStrategy.slice(0, 4).map(s => clampText(s, 140)).filter(Boolean)
      : ['优先修改金额、违约金与单方解约类高危条款，再补齐缺失保护项。']

    const overallComment =
      clampText(parsed?.overallComment, 300) ||
      (rawOutput.slice(0, 260) || '已完成深度审阅，请结合下方风险项与对方协商修改。')

    logEvent(env, ctx, null, 'ai_deep_review', category, { provider: providerName, model: usedModel, count: hiddenRisks.length })

    return jsonResponse(
      {
        aiReview: {
          provider: providerName,
          model: usedModel,
          overallComment,
          hiddenRisks,
          negotiationStrategy,
          generatedAt: new Date().toISOString(),
        },
      },
      { cors },
    )
  }

  // --- Photo / Image OCR (Cloudflare Workers AI Vision) ---
  if (path === '/api/ai/ocr' && method === 'POST') {
    const body = await readBoundedJson(request, MAX_OCR_BYTES)
    const imageDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : ''
    if (!imageDataUrl.startsWith('data:image/') || !imageDataUrl.includes(';base64,')) {
      throw new HttpError(400, '请上传有效的合同图片（JPG / PNG / WebP）。')
    }

    const ocrPrompt =
      '请作为高精度中文合同 OCR 引擎，逐字逐段准确识别这张合同照片中的全部中文、数字、金额与条款编号，保持原有段落换行结构。只输出识别出的合同纯文本，不要添加任何解释、总结或 Markdown 代码块。模糊难以辨认的个别字可用 [模糊] 标注。'

    const ocrRes = await runWorkersAiText(
      env,
      [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: imageDataUrl, detail: 'high' } },
            { type: 'text', text: ocrPrompt },
          ],
        },
      ],
      2048,
      0.05,
      [PRIMARY_OCR_MODEL, FALLBACK_VISION_MODEL],
    )

    const extractedText = ocrRes.text.replace(/^```[\w]*\n?/, '').replace(/\n?```$/, '').trim()
    if (!extractedText) {
      throw new HttpError(422, '未能从图片中识别出有效文字，请尽量拍清合同正面光线后重试。')
    }

    logEvent(env, ctx, null, 'ocr_extract', null, { model: ocrRes.model, chars: extractedText.length })
    return jsonResponse({ text: extractedText, model: ocrRes.model }, { cors })
  }

  // --- Auth: Register / Login / OTP / Me / Logout ---
  if (path === '/api/auth/register' && method === 'POST') {
    const body = await readBoundedJson(request, MAX_AUTH_BYTES)
    const email = normalizeEmail(body.email)
    const password = typeof body.password === 'string' ? body.password : ''
    const displayName = clampText(body.displayName, 40)
    if (!email) throw new HttpError(400, '请输入有效的邮箱地址。')
    if (password.length < 6 || password.length > 128) throw new HttpError(400, '密码长度需在 6–128 位之间。')

    const existing = await env.DB.prepare(`SELECT id FROM users WHERE email = ? LIMIT 1`).bind(email).first<{ id: string }>()
    if (existing) throw new HttpError(409, '该邮箱已注册，请直接登录。')

    const userId = crypto.randomUUID()
    const passwordHash = await hashPassword(password)
    const resolvedName = displayName || email.split('@')[0].slice(0, 24)
    await env.DB.prepare(
      `INSERT INTO users (id, email, display_name, password_hash, email_verified) VALUES (?, ?, ?, ?, 0)`,
    )
      .bind(userId, email, resolvedName, passwordHash)
      .run()

    const token = await createSession(userId, request, env, ctx)
    logEvent(env, ctx, userId, 'auth_register', null)
    return jsonResponse(
      { user: { id: userId, email, displayName: resolvedName, emailVerified: false }, token },
      { status: 201, cors, headers: { 'Set-Cookie': buildSessionCookie(token, request.url) } },
    )
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const body = await readBoundedJson(request, MAX_AUTH_BYTES)
    const email = normalizeEmail(body.email)
    const password = typeof body.password === 'string' ? body.password : ''
    if (!email || !password) throw new HttpError(400, '请输入邮箱和密码。')

    const user = await env.DB.prepare(
      `SELECT id, email, display_name, password_hash, email_verified, created_at, last_login_at
       FROM users WHERE email = ? LIMIT 1`,
    )
      .bind(email)
      .first<UserRow>()

    if (!user || !(await verifyPassword(password, user.password_hash))) {
      throw new HttpError(401, '邮箱或密码不正确。')
    }
    const token = await createSession(user.id, request, env, ctx)
    logEvent(env, ctx, user.id, 'auth_login', null)
    return jsonResponse(
      { user: serializeUser(user), token },
      { cors, headers: { 'Set-Cookie': buildSessionCookie(token, request.url) } },
    )
  }

  if (path === '/api/auth/otp/request' && method === 'POST') {
    const emailProvider = getEmailProvider(env)
    if (!emailProvider) {
      return jsonResponse(
        {
          error: '邮箱验证码服务尚未配置（请设置 RESEND_API_KEY 或 BREVO_API_KEY 密钥），请先使用「邮箱 + 密码」登录。',
          code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
        },
        { status: 503, cors },
      )
    }
    const body = await readBoundedJson(request, MAX_AUTH_BYTES)
    const email = normalizeEmail(body.email)
    if (!email) throw new HttpError(400, '请输入有效的邮箱地址。')

    const recent = await env.DB.prepare(
      `SELECT created_at FROM email_otps WHERE email = ? ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(email)
      .first<{ created_at: string }>()
    if (recent) {
      const elapsed = (Date.now() - Date.parse(recent.created_at.replace(' ', 'T') + 'Z')) / 1000
      if (Number.isFinite(elapsed) && elapsed < OTP_COOLDOWN_SECONDS) {
        throw new HttpError(429, `发送过于频繁，请 ${Math.ceil(OTP_COOLDOWN_SECONDS - elapsed)} 秒后再试。`)
      }
    }

    const code = randomSixDigitCode()
    const salt = randomHex(16)
    const codeHash = await sha256Hex(`${email}:${code}:${salt}`)
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60_000).toISOString().replace('T', ' ').slice(0, 19)
    await env.DB.prepare(
      `INSERT INTO email_otps (id, email, purpose, code_hash, salt, expires_at) VALUES (?, ?, 'login', ?, ?, ?)`,
    )
      .bind(crypto.randomUUID(), email, codeHash, salt, expiresAt)
      .run()
    await sendOtpEmail(emailProvider, email, code)
    return jsonResponse({ ok: true, expiresInSeconds: OTP_TTL_MINUTES * 60 }, { cors })
  }

  if (path === '/api/auth/otp/verify' && method === 'POST') {
    const body = await readBoundedJson(request, MAX_AUTH_BYTES)
    const email = normalizeEmail(body.email)
    const code = typeof body.code === 'string' ? body.code.trim() : ''
    const displayName = clampText(body.displayName, 40)
    if (!email || !/^\d{6}$/.test(code)) throw new HttpError(400, '请输入有效的邮箱和 6 位数字验证码。')

    const otp = await env.DB.prepare(
      `SELECT id, email, code_hash, salt, attempts, max_attempts, expires_at, consumed_at, created_at
       FROM email_otps WHERE email = ? AND consumed_at IS NULL AND expires_at > datetime('now')
       ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(email)
      .first<OtpRow>()
    if (!otp || otp.attempts >= otp.max_attempts) {
      throw new HttpError(401, '验证码已过期或错误次数过多，请重新获取。')
    }
    const matched = await timingSafeCompareStrings(await sha256Hex(`${email}:${code}:${otp.salt}`), otp.code_hash)
    if (!matched) {
      await env.DB.prepare(`UPDATE email_otps SET attempts = attempts + 1 WHERE id = ?`).bind(otp.id).run()
      throw new HttpError(401, '验证码错误，请重试。')
    }
    await env.DB.prepare(`UPDATE email_otps SET consumed_at = datetime('now') WHERE id = ?`).bind(otp.id).run()

    let user = await env.DB.prepare(
      `SELECT id, email, display_name, password_hash, email_verified, created_at, last_login_at
       FROM users WHERE email = ? LIMIT 1`,
    )
      .bind(email)
      .first<UserRow>()
    if (!user) {
      const uid = crypto.randomUUID()
      const name = displayName || email.split('@')[0].slice(0, 24)
      await env.DB.prepare(
        `INSERT INTO users (id, email, display_name, password_hash, email_verified) VALUES (?, ?, ?, NULL, 1)`,
      )
        .bind(uid, email, name)
        .run()
      user = await env.DB.prepare(
        `SELECT id, email, display_name, password_hash, email_verified, created_at, last_login_at
         FROM users WHERE id = ? LIMIT 1`,
      )
        .bind(uid)
        .first<UserRow>()
    }
    if (!user) throw new HttpError(500, '登录失败，请重试。')
    const token = await createSession(user.id, request, env, ctx)
    return jsonResponse(
      { user: serializeUser(user), token },
      { cors, headers: { 'Set-Cookie': buildSessionCookie(token, request.url) } },
    )
  }

  if (path === '/api/auth/me' && method === 'GET') {
    const auth = await getAuthenticatedUser(request, env)
    if (!auth) return jsonResponse({ user: null, auditCount: 0 }, { cors })
    const cnt = await env.DB.prepare(
      `SELECT COUNT(*) AS total FROM saved_audits WHERE user_id = ? AND deleted_at IS NULL`,
    )
      .bind(auth.user.id)
      .first<{ total: number }>()
    return jsonResponse({ user: serializeUser(auth.user), auditCount: cnt?.total ?? 0 }, { cors })
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    const auth = await getAuthenticatedUser(request, env)
    if (auth) await env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(auth.tokenHash).run()
    return jsonResponse({ ok: true }, { cors, headers: { 'Set-Cookie': clearSessionCookie(request.url) } })
  }

  // --- Public Read-Only Share Link ---
  const shareMatch = path.match(/^\/api\/share\/([a-z0-9_-]{6,32})$/i)
  if (shareMatch && method === 'GET') {
    const slug = shareMatch[1]
    const row = await env.DB.prepare(
      `SELECT a.*, u.display_name AS author_name
       FROM saved_audits a JOIN users u ON u.id = a.user_id
       WHERE a.share_slug = ? AND a.share_enabled = 1 AND a.deleted_at IS NULL
       LIMIT 1`,
    )
      .bind(slug)
      .first<SavedAuditRow & { author_name: string }>()
    if (!row) throw new HttpError(404, '该分享链接不存在或已关闭。')
    return jsonResponse(
      { sharedAudit: { ...serializeAudit(row, true, publicOrigin), authorName: row.author_name || '排雷用户' } },
      { cors },
    )
  }

  // --- Authenticated Audits Vault CRUD ---
  const auth = await getAuthenticatedUser(request, env)
  if (!auth) throw new HttpError(401, '请先登录后再管理云端合同档案。')
  const userId = auth.user.id

  if (path === '/api/audits' && method === 'GET') {
    const cat = clampText(url.searchParams.get('category'), 20)
    const favOnly = url.searchParams.get('favorite') === '1'
    const q = clampText(url.searchParams.get('q'), 64)
    const clauses = ['user_id = ?', 'deleted_at IS NULL']
    const binds: (string | number)[] = [userId]
    if (cat && cat !== 'all') {
      clauses.push('category = ?')
      binds.push(cat)
    }
    if (favOnly) clauses.push('is_favorite = 1')
    if (q) {
      clauses.push('(title LIKE ? OR counterparty_tag LIKE ? OR notes LIKE ?)')
      const like = `%${q}%`
      binds.push(like, like, like)
    }
    const res = await env.DB.prepare(
      `SELECT id, user_id, title, category, counterparty_tag, notes, is_favorite, safety_score,
              high_risk_count, warn_risk_count, missing_count, '' AS masked_text, '{}' AS report_json,
              NULL AS ai_review_json, '[]' AS deadlines_json, '[]' AS handover_json,
              share_slug, share_enabled, schema_version, created_at, updated_at
       FROM saved_audits WHERE ${clauses.join(' AND ')}
       ORDER BY is_favorite DESC, updated_at DESC LIMIT 80`,
    )
      .bind(...binds)
      .all<SavedAuditRow>()
    return jsonResponse({ audits: (res.results || []).map(r => serializeAudit(r, false, publicOrigin)) }, { cors })
  }

  if (path === '/api/audits' && method === 'POST') {
    const body = await readBoundedJson(request, MAX_AUDIT_BYTES)
    const title = clampText(body.title, 100) || '未命名合同体检档案'
    const category = ['rent', 'employment', 'project'].includes(String(body.category))
      ? String(body.category)
      : 'rent'
    const counterpartyTag = clampText(body.counterpartyTag, 80)
    const notes = clampText(body.notes, 1000)
    const isFavorite = body.isFavorite === false ? 0 : 1
    const maskedText = typeof body.maskedText === 'string' ? body.maskedText.slice(0, 60_000) : ''
    if (maskedText.length < 10) throw new HttpError(400, '缺少合同正文内容。')

    const reportObj = (body.report && typeof body.report === 'object' ? body.report : {}) as Record<string, unknown>
    const safetyScore = Math.max(0, Math.min(100, Math.round(Number(reportObj.score) || 0)))
    const highCount = Math.max(0, Math.round(Number(reportObj.highCount) || 0))
    const warnCount = Math.max(0, Math.round(Number(reportObj.warnCount) || 0))
    const missingCount = Math.max(0, Math.round(Number(reportObj.missingCount) || 0))

    const id = crypto.randomUUID()
    await env.DB.prepare(
      `INSERT INTO saved_audits (
         id, user_id, title, category, counterparty_tag, notes, is_favorite, safety_score,
         high_risk_count, warn_risk_count, missing_count, masked_text, report_json,
         ai_review_json, deadlines_json, handover_json, share_enabled
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    )
      .bind(
        id,
        userId,
        title,
        category,
        counterpartyTag,
        notes,
        isFavorite,
        safetyScore,
        highCount,
        warnCount,
        missingCount,
        maskedText,
        JSON.stringify(reportObj),
        body.aiReview ? JSON.stringify(body.aiReview) : null,
        JSON.stringify(Array.isArray(body.deadlines) ? body.deadlines : []),
        JSON.stringify(Array.isArray(body.handover) ? body.handover : []),
      )
      .run()

    const created = await env.DB.prepare(`SELECT * FROM saved_audits WHERE id = ? AND user_id = ? LIMIT 1`)
      .bind(id, userId)
      .first<SavedAuditRow>()
    if (!created) throw new HttpError(500, '保存失败。')
    logEvent(env, ctx, userId, 'audit_create', category, { safetyScore, highCount })
    return jsonResponse({ audit: serializeAudit(created, true, publicOrigin) }, { status: 201, cors })
  }

  const auditMatch = path.match(/^\/api\/audits\/([a-zA-Z0-9-]{8,64})(?:\/(favorite|share))?$/)
  if (auditMatch) {
    const auditId = auditMatch[1]
    const subAction = auditMatch[2]

    if (!subAction && method === 'GET') {
      const row = await env.DB.prepare(
        `SELECT * FROM saved_audits WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1`,
      )
        .bind(auditId, userId)
        .first<SavedAuditRow>()
      if (!row) throw new HttpError(404, '未找到该合同档案。')
      return jsonResponse({ audit: serializeAudit(row, true, publicOrigin) }, { cors })
    }

    if (!subAction && method === 'PUT') {
      const existing = await env.DB.prepare(
        `SELECT * FROM saved_audits WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1`,
      )
        .bind(auditId, userId)
        .first<SavedAuditRow>()
      if (!existing) throw new HttpError(404, '未找到该合同档案。')
      const body = await readBoundedJson(request, MAX_AUDIT_BYTES)
      const title = clampText(body.title, 100) || existing.title
      const category = ['rent', 'employment', 'project'].includes(String(body.category))
        ? String(body.category)
        : existing.category
      const counterpartyTag = body.counterpartyTag !== undefined ? clampText(body.counterpartyTag, 80) : existing.counterparty_tag
      const notes = body.notes !== undefined ? clampText(body.notes, 1000) : existing.notes
      const isFavorite = typeof body.isFavorite === 'boolean' ? (body.isFavorite ? 1 : 0) : existing.is_favorite
      const maskedText = typeof body.maskedText === 'string' && body.maskedText.length >= 10
        ? body.maskedText.slice(0, 60_000)
        : existing.masked_text
      const reportObj = (body.report && typeof body.report === 'object'
        ? body.report
        : safeJsonParse(existing.report_json, {})) as Record<string, unknown>

      await env.DB.prepare(
        `UPDATE saved_audits SET
           title = ?, category = ?, counterparty_tag = ?, notes = ?, is_favorite = ?,
           safety_score = ?, high_risk_count = ?, warn_risk_count = ?, missing_count = ?,
           masked_text = ?, report_json = ?, ai_review_json = ?, deadlines_json = ?, handover_json = ?,
           updated_at = datetime('now')
         WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
      )
        .bind(
          title,
          category,
          counterpartyTag,
          notes,
          isFavorite,
          Math.max(0, Math.min(100, Math.round(Number(reportObj.score) || existing.safety_score))),
          Math.max(0, Math.round(Number(reportObj.highCount) || 0)),
          Math.max(0, Math.round(Number(reportObj.warnCount) || 0)),
          Math.max(0, Math.round(Number(reportObj.missingCount) || 0)),
          maskedText,
          JSON.stringify(reportObj),
          body.aiReview !== undefined ? (body.aiReview ? JSON.stringify(body.aiReview) : null) : existing.ai_review_json,
          body.deadlines !== undefined ? JSON.stringify(body.deadlines) : existing.deadlines_json,
          body.handover !== undefined ? JSON.stringify(body.handover) : existing.handover_json,
          auditId,
          userId,
        )
        .run()

      const updated = await env.DB.prepare(`SELECT * FROM saved_audits WHERE id = ? AND user_id = ? LIMIT 1`)
        .bind(auditId, userId)
        .first<SavedAuditRow>()
      if (!updated) throw new HttpError(500, '更新失败。')
      return jsonResponse({ audit: serializeAudit(updated, true, publicOrigin) }, { cors })
    }

    if (!subAction && method === 'DELETE') {
      const res = await env.DB.prepare(
        `UPDATE saved_audits SET deleted_at = datetime('now'), share_enabled = 0, updated_at = datetime('now')
         WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
      )
        .bind(auditId, userId)
        .run()
      if ((res.meta?.changes ?? 0) === 0) throw new HttpError(404, '未找到该合同档案。')
      return jsonResponse({ ok: true, id: auditId }, { cors })
    }

    if (subAction === 'favorite' && method === 'PATCH') {
      const body = await readBoundedJson(request, MAX_AUTH_BYTES)
      const existing = await env.DB.prepare(
        `SELECT is_favorite FROM saved_audits WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1`,
      )
        .bind(auditId, userId)
        .first<{ is_favorite: number }>()
      if (!existing) throw new HttpError(404, '未找到该合同档案。')
      const nextFav = typeof body.isFavorite === 'boolean' ? (body.isFavorite ? 1 : 0) : existing.is_favorite ? 0 : 1
      await env.DB.prepare(
        `UPDATE saved_audits SET is_favorite = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
      )
        .bind(nextFav, auditId, userId)
        .run()
      return jsonResponse({ id: auditId, isFavorite: Boolean(nextFav) }, { cors })
    }

    if (subAction === 'share' && method === 'POST') {
      const body = await readBoundedJson(request, MAX_AUTH_BYTES)
      const existing = await env.DB.prepare(
        `SELECT share_slug, share_enabled FROM saved_audits WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1`,
      )
        .bind(auditId, userId)
        .first<{ share_slug: string | null; share_enabled: number }>()
      if (!existing) throw new HttpError(404, '未找到该合同档案。')
      const enabled = typeof body.enabled === 'boolean' ? body.enabled : !existing.share_enabled
      const slug = existing.share_slug || (enabled ? randomSlug(10) : null)
      await env.DB.prepare(
        `UPDATE saved_audits SET share_enabled = ?, share_slug = ?, updated_at = datetime('now')
         WHERE id = ? AND user_id = ?`,
      )
        .bind(enabled ? 1 : 0, slug, auditId, userId)
        .run()
      return jsonResponse(
        {
          id: auditId,
          shareEnabled: enabled,
          shareSlug: enabled ? slug : null,
          shareUrl: enabled && slug ? `${publicOrigin}/?share=${slug}` : null,
        },
        { cors },
      )
    }
  }

  return jsonResponse({ error: 'API 路径不存在。' }, { status: 404, cors })
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request)
    }
    const cors = parseOriginCors(request, env)
    try {
      const response = await handleApi(request, env, ctx, cors)
      console.log(JSON.stringify({ message: 'api_request', method: request.method, path: url.pathname, status: response.status }))
      return response
    } catch (error) {
      if (error instanceof HttpError) {
        return jsonResponse({ error: error.message }, { status: error.status, cors })
      }
      console.error(JSON.stringify({ message: 'api_unhandled_error', path: url.pathname, error: String(error) }))
      return jsonResponse({ error: '服务端处理异常，请稍后重试。' }, { status: 500, cors })
    }
  },
} satisfies ExportedHandler<Env>
