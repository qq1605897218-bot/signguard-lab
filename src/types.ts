export type ContractCategory = 'rent' | 'employment' | 'project'

export type RiskSeverity = 'high' | 'warn' | 'info'

export type ScriptTone = 'gentle' | 'professional' | 'firm'

export type NegotiationScripts = {
  gentle: string
  professional: string
  firm: string
}

export type RiskFinding = {
  id: string
  ruleId: string
  severity: RiskSeverity
  tag: string
  title: string
  matchedText: string
  start: number
  end: number
  whyRisk: string
  lawRef: string
  beforeClause: string
  afterClause: string
  scripts: NegotiationScripts
}

export type MissingClauseFinding = {
  id: string
  severity: 'high' | 'warn'
  title: string
  whyMissingMatters: string
  suggestedAddition: string
  lawRef: string
  scripts: NegotiationScripts
}

export type MetricSummary = {
  label: string
  value: string
  status: 'ok' | 'warn' | 'high'
  detail: string
}

export type AuditReport = {
  category: ContractCategory
  score: number
  verdict: '高危勿直接签' | '建议修改后再签' | '风险可控可补录' | '整体较规范'
  charCount: number
  highCount: number
  warnCount: number
  missingCount: number
  metrics: MetricSummary[]
  findings: RiskFinding[]
  missingClauses: MissingClauseFinding[]
  supplementMarkdown: string
  generatedAt: string
}

export type AiDeepFinding = {
  severity: RiskSeverity
  title: string
  quote: string
  analysis: string
  rewrite: string
  wechatScript: string
}

export type AiDeepReview = {
  provider: string
  model: string
  overallComment: string
  hiddenRisks: AiDeepFinding[]
  negotiationStrategy: string[]
  generatedAt: string
}

export type DeadlineItem = {
  id: string
  title: string
  date: string
  kind: 'notice' | 'deposit' | 'probation' | 'payment' | 'renewal' | 'custom'
  done: boolean
  note: string
}

export type HandoverCheck = {
  id: string
  title: string
  detail: string
  checked: boolean
  note: string
}

export type PiiSummary = {
  totalMasked: number
  counts: {
    idCard: number
    phone: number
    bankCard: number
    email: number
    address: number
    partyName: number
  }
  maskedText: string
}
