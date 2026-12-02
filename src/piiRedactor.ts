import type { PiiSummary } from './types'

const space = '[ \\t]*'
const houseNumber = '\\d{1,6}' + space
const building = houseNumber + '(?:号楼|幢|栋|座|号)'
const unit = houseNumber + '单元'
const room = '\\d{1,5}(?:' + space + '(?:室|房间|户)|(?=[\\s，。、,；;（()）【】]|$))'
const addressTail = '(?:' + space + building + ')?(?:' + space + unit + ')?(?:' + space + room + ')?'
// “号” also denotes a day. Match it only after a street name/address label or
// immediately before another address component so “每月15号” stays intact.
const addressPattern = new RegExp([
  '((?:街道|大道|大街|公路|街|路|巷|道|门牌号[：:]|地址[：:])' + space + ')' + houseNumber + '号(?:院|楼)?' + addressTail,
  houseNumber + '号(?:院|(?=' + space + '\\d+' + space + '(?:号楼|幢|栋|单元)))' + addressTail,
  houseNumber + '(?:弄|号楼|幢|栋|座)' + addressTail,
  unit + space + room,
  houseNumber + '室',
].join('|'), 'g')

/** Runs locally on the original text before optional AI review, cloud storage or export. */
export function redactContractPii(rawText: string): PiiSummary
export function redactContractPii(rawText: string, title: string): PiiSummary & { maskedTitle: string }
export function redactContractPii(rawText: string, title?: string): PiiSummary & { maskedTitle?: string } {
  const counts: PiiSummary['counts'] = { idCard: 0, phone: 0, bankCard: 0, email: 0, address: 0, partyName: 0 }
  const mask = (kind: keyof typeof counts, label: string) => {
    counts[kind]++
    return `[${label}已脱敏]`
  }

  // OCR often returns full-width digits. Keep all non-digit text and the offsets intact.
  let text = rawText.replace(/[０-９]/g, digit => String(digit.charCodeAt(0) - 0xff10))
  // Mask emails first: their local part can itself be a mobile or account number.
  text = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, () => mask('email', '邮箱'))

  text = text.replace(
    /(?<![\dA-Za-z])[1-9]\d{5}[ -]?(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[ -]?\d{3}[\dXxＸｘ](?![\dA-Za-z])/g,
    () => mask('idCard', '身份证号'),
  )
  // Explicit labels also cover older 15-digit IDs and OCR with an uncertain birth date.
  text = text.replace(
    /((?:公民身份号码|身份证(?:件)?(?:号(?:码)?)?)[：:\t ]*)(?:(?:\d[ -]?){17}[\dXxＸｘ]|(?:\d[ -]?){14}\d)(?![\dXxＸｘ])/g,
    (_, prefix: string) => prefix + mask('idCard', '身份证号'),
  )
  text = text.replace(/(?<!\d)\d{4}(?:[ -]?\d{4}){3}(?:[ -]?\d{1,3})?(?!\d)/g, () => mask('bankCard', '银行卡号'))
  text = text.replace(/(?<!\d)(?:(?:\+?86|0086)[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)/g, () => mask('phone', '手机号'))

  // Mask labeled full residential, hometown, or company addresses (even when no house number appears).
  text = text.replace(
    /((?:详细通讯地址|通讯地址|居住地址|家庭住址|常住地址|户籍所在地|户籍地址|联系地址|公司地址|注册地址)[ \t]*[：:][ \t]*)([^\n\r；;]{4,80}?)(?=[ \t]*(?:邮编|邮政编码|电话|联系电话|邮箱|$|\n|\r|；|;))/gu,
    (full, prefix: string, addr: string) => {
      if (addr.includes('已脱敏]')) return full
      return prefix + mask('address', '地址')
    },
  )

  // Mask explicit company/employer entity names declared under formal header labels.
  const entities = new Set<string>()
  text = text.replace(
    /((?:单位名称|公司名称|用人单位名称)[ \t]*[：:][ \t]*)([\p{Script=Han}A-Za-z0-9（）()·\-]{2,40}?(?:有限公司|有限责任公司|股份有限公司|合伙企业|事务所|工作室))/gu,
    (full, prefix: string, entity: string) => {
      if (entity.includes('已脱敏') || /^上海某|^某/.test(entity)) return full
      entities.add(entity)
      return prefix + mask('partyName', '单位名称')
    },
  )

  // Mask single-character emergency contact surname without adding 1-char Han to global prose replacement.
  text = text.replace(
    /(紧急联系人(?:[ \t]*姓名)?[ \t]*[：:][ \t]*)([\p{Script=Han}])(?=[\s，。、,；;（(）)]|$)/gu,
    (_, prefix: string) => prefix + mask('partyName', '姓名'),
  )

  // Collect declared personal names so repeated signatures or prose references are masked too.
  const names = new Set<string>()
  text = text.replace(
    /((?:甲方|乙方|丙方|出租方|出租人|承租方|承租人|发包方|承包方|受托人|委托人|签约人|签名|房东|租客|员工|劳动者|紧急联系人|联系人|法定代表人|主要负责人|姓名)(?:[（(][^）)\n]{1,16}[）)])?(?:[ \t]*姓名)?[ \t]*[：:][ \t]*)([\p{Script=Han}]{2,6})(?=[\s，。、,；;：（(）)【「]|$)/gu,
    (full, prefix: string, name: string) => {
      if (/(?:公司|中心|集团|工作室|事务所|团队|物业|机构)$/.test(name) || /^(?:如下|详见|本人|双方|出租人|承租人|用人单位|劳动者)$/.test(name)) return full
      names.add(name)
      return prefix + mask('partyName', '姓名')
    },
  )

  const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (entities.size) {
    const entityRe = new RegExp([...entities].sort((a, b) => b.length - a.length).map(escapeRe).join('|'), 'gu')
    text = text.replace(entityRe, () => mask('partyName', '单位名称'))
  }
  const repeatedName = names.size
    ? new RegExp([...names].sort((a, b) => b.length - a.length).map(escapeRe).join('|'), 'gu')
    : undefined
  if (repeatedName) text = text.replace(repeatedName, () => mask('partyName', '姓名'))

  // Consume remaining street/building/room numbers in prose, preserving dates such as “每月15号”.
  text = text.replace(addressPattern, (_, prefix: string | undefined) => (prefix ?? '') + mask('address', '门牌室号'))

  const result = { totalMasked: Object.values(counts).reduce((sum, n) => sum + n, 0), counts, maskedText: text }
  if (title === undefined) return result
  const maskedTitle = redactContractPii(title).maskedText
  return { ...result, maskedTitle: repeatedName ? maskedTitle.replace(repeatedName, '[姓名已脱敏]') : maskedTitle }
}
