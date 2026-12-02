import { redactContractPii } from './piiRedactor'
import { SAMPLE_CONTRACTS } from './samples'
import type { AuditReport } from './types'

const WIDTH = 480
const SCALE = 2
const MARGIN = 24
const INNER = WIDTH - MARGIN * 2
const FACE = '"Microsoft YaHei", "PingFang SC", system-ui, sans-serif'
const DARK = '#182b27'
const MUTED = '#52665f'
const GREEN = '#26644e'
const DISCLAIMER = '本报告仅供签约前自查与协商参考，不构成法律意见。涉及重大交易或复杂争议，请咨询执业律师。'

function shareTitle(title: string, category: AuditReport['category']): string {
  if (SAMPLE_CONTRACTS.some(sample => sample.title === title)) return title
  const masked = redactContractPii(title.trim()).maskedText
  // Filenames and free-form titles can contain names without any identifying label.
  const safeWords = /^(?:\[(?:身份证号|手机号|银行卡号|邮箱|姓名|门牌室号)已脱敏\]|的|房屋|住宅|公寓|租房|租赁|装修|装饰|施工|设计|工程|劳动|劳务|聘用|竞业|限制|保密|培训|录用|通知书|外包|服务|预付卡?|委托|合同|协议|补充|续签|复核|草案|初稿|修订版|终稿|(?:19|20)\d{2}年(?:版)?|第[一二三四五六七八九十\d]{1,2}版|offer|[\s（）()《》·—/【】_-])+$/iu
  if (masked && safeWords.test(masked)) return masked
  const kind = { rent: '房屋租赁合同', employment: '劳动与录用合同', project: '项目服务合同' }[category]
  return title.trim() ? `${kind}（标题已脱敏）` : kind
}

export async function downloadReportImage(report: AuditReport, title: string): Promise<void> {
  if (!report.charCount) throw new Error('请先添加合同正文，再导出排雷报告。')
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('浏览器无法绘制报告长图。')
  const context = ctx

  function wrap(value: string, width: number, size: number, weight: number, maxLines: number): string[] {
    context.font = `${weight} ${size}px ${FACE}`
    const lines: string[] = []
    let line = ''
    const plain = value.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\s+/g, ' ').trim()
    for (const char of plain) {
      if (line && context.measureText(line + char).width > width) {
        if (lines.length === maxLines - 1) {
          while (line && context.measureText(line + '…').width > width) line = line.slice(0, -1)
          lines.push(line + '…')
          return lines
        }
        // Keep closing Chinese punctuation with its preceding character, and an
        // opening quotation mark or bracket with the text that follows it.
        const tail = line.match(/\S\s*$/u)?.[0] ?? ''
        const carry = /^[，。！？：；、）》”]/u.test(char) || /^[（《“]/u.test(tail) ? tail : ''
        lines.push((carry ? line.slice(0, -carry.length) : line).trimEnd())
        line = carry
      }
      line += char
    }
    if (line) lines.push(line.trimEnd())
    return lines
  }

  const heading = wrap(shareTitle(title, report.category), INNER, 23, 700, 3)
  const cards = report.findings.filter(f => f.severity === 'high').slice(0, 5).map((finding, index) => {
    // These are rule-authored descriptions and proposed amendments. Quoted source
    // text may contain personal details even while the local editor is unmasked.
    const heading = wrap(`${index + 1}. ${finding.title}`, INNER - 32, 17, 700, 3)
    const reason = wrap(finding.whyRisk, INNER - 32, 15, 400, 4)
    const advice = wrap(finding.afterClause, INNER - 32, 15, 400, 10)
    return { heading, reason, advice, height: 16 + heading.length * 25 + 6 + reason.length * 23 + 12 + 21 + advice.length * 23 + 15 }
  })
  const disclaimer = wrap(DISCLAIMER, INNER, 13, 400, 4)
  const summaryY = 100 + heading.length * 33 + 20
  const cardsY = summaryY + 192
  const footerY = cardsY + (cards.length ? cards.reduce((sum, card) => sum + card.height + 12, 0) : 52) + 12
  const height = footerY + 38 + disclaimer.length * 20 + 24
  canvas.width = WIDTH * SCALE
  canvas.height = height * SCALE
  context.scale(SCALE, SCALE)
  context.textBaseline = 'top'

  function text(value: string, x: number, y: number, size: number, weight: number, color: string) {
    context.font = `${weight} ${size}px ${FACE}`
    context.fillStyle = color
    context.fillText(value, x, y)
  }

  function lines(rows: string[], x: number, y: number, step: number, size: number, weight: number, color: string) {
    for (const row of rows) {
      text(row, x, y, size, weight, color)
      y += step
    }
    return y
  }

  function box(x: number, y: number, width: number, height: number, radius: number, color: string) {
    context.fillStyle = color
    context.beginPath()
    context.roundRect(x, y, width, height, radius)
    context.fill()
  }

  context.fillStyle = '#f2f5ef'
  context.fillRect(0, 0, WIDTH, height)
  box(MARGIN, 22, 34, 34, 8, DARK)
  context.save()
  context.translate(MARGIN, 22)
  context.scale(34 / 64, 34 / 64)
  context.lineWidth = 3
  context.strokeStyle = '#e7c99b'
  context.stroke(new Path2D('M32 12L48 18.5V31.5C48 41.8 41.2 49.4 32 53C22.8 49.4 16 41.8 16 31.5V18.5Z'))
  context.strokeStyle = '#85e8c6'
  context.stroke(new Path2D('M25.5 32.5L30 37L39.5 26.5'))
  context.restore()
  text('SignGuard  签前排雷', MARGIN + 45, 28, 19, 700, DARK)
  text('合同排雷体检报告', MARGIN, 74, 14, 600, GREEN)
  lines(heading, MARGIN, 100, 33, 23, 700, DARK)

  box(MARGIN, summaryY, INNER, 143, 24, DARK)
  const ringX = MARGIN + 54
  const ringY = summaryY + 53
  context.lineWidth = 6
  context.lineCap = 'round'
  context.beginPath()
  context.arc(ringX, ringY, 35, 0, Math.PI * 2)
  context.strokeStyle = '#445b53'
  context.stroke()
  const score = Math.max(0, Math.min(100, report.score))
  if (score > 0) {
    context.beginPath()
    context.arc(ringX, ringY, 35, -Math.PI / 2, -Math.PI / 2 + score / 100 * Math.PI * 2)
    context.strokeStyle = score < 45 ? '#ffb4a6' : score < 70 ? '#f5d496' : '#93e3bc'
    context.stroke()
  }
  context.textAlign = 'center'
  text(String(score), ringX, ringY - 22, 27, 700, '#ffffff')
  text('安全分', ringX, ringY + 11, 11, 500, '#deebe3')
  context.textAlign = 'left'
  text('签前判定', MARGIN + 110, summaryY + 28, 13, 500, '#b1ccc0')
  text(report.verdict, MARGIN + 110, summaryY + 49, 23, 700, '#ffffff')
  const stats = [`高危  ${report.highCount}`, `注意  ${report.warnCount}`, `缺失  ${report.missingCount}`]
  const pillWidth = (INNER - 32 - 2 * 8) / 3
  stats.forEach((label, index) => {
    const x = MARGIN + 16 + index * (pillWidth + 8)
    box(x, summaryY + 99, pillWidth, 29, 999, '#334c43')
    context.textAlign = 'center'
    text(label, x + pillWidth / 2, summaryY + 106, 14, 600, '#eef7ed')
  })
  context.textAlign = 'left'

  text('优先协商的高危条款', MARGIN, cardsY - 31, 19, 700, DARK)
  if (cards.length) {
    context.textAlign = 'right'
    text(`前 ${cards.length} 项 / 共 ${report.highCount} 项`, WIDTH - MARGIN, cardsY - 27, 13, 500, MUTED)
    context.textAlign = 'left'
  }
  let y = cardsY
  for (const card of cards) {
    box(MARGIN, y, INNER, card.height, 16, '#ffffff')
    const x = MARGIN + 16
    let row = lines(card.heading, x, y + 16, 25, 17, 700, DARK)
    row = lines(card.reason, x, row + 6, 23, 15, 400, MUTED)
    text('协商建议', x, row + 12, 13, 700, GREEN)
    lines(card.advice, x, row + 33, 23, 15, 400, DARK)
    y += card.height + 12
  }
  if (!cards.length) {
    box(MARGIN, y, INNER, 52, 16, '#ffffff')
    text('本次未检出高危条款，请一并核对注意项与缺失保护。', MARGIN + 16, y + 17, 14, 400, MUTED)
  }
  context.fillStyle = '#ccd8cd'
  context.fillRect(MARGIN, footerY, INNER, 1)
  text('使用说明', MARGIN, footerY + 14, 13, 700, DARK)
  lines(disclaimer, MARGIN, footerY + 38, 20, 13, 400, MUTED)

  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => {
    if (result) resolve(result)
    else reject(new Error('浏览器未能生成 PNG，请重试。'))
  }, 'image/png'))
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  try {
    link.href = url
    link.download = '签前排雷-合同排雷体检报告.png'
    document.body.append(link)
    link.click()
  } finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
  }
}
