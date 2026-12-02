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

  // Collect declared names so a repeated signature or reference in prose is masked too.
  const names = new Set<string>()
  text = text.replace(
    /((?:甲方|乙方|丙方|出租方|出租人|承租方|承租人|发包方|承包方|受托人|委托人|签约人|签名|房东|租客|员工|劳动者|紧急联系人|联系人|法定代表人|姓名)(?:[（(][^）)\n]{1,16}[）)])?(?:[ \t]*姓名)?[ \t]*[：:][ \t]*)([\p{Script=Han}]{2,6})(?=[\s，。、,；;：（(）)【「]|$)/gu,
    (full, prefix: string, name: string) => {
      if (/(?:公司|中心|集团|工作室|事务所|团队|物业|机构)$/.test(name) || /^(?:如下|详见|本人|双方|出租人|承租人)$/.test(name)) return full
      names.add(name)
      return prefix + mask('partyName', '姓名')
    },
  )
  // Captured names contain Han characters only; longer names take precedence.
  const repeatedName = names.size
    ? new RegExp([...names].sort((a, b) => b.length - a.length).join('|'), 'gu')
    : undefined
  if (repeatedName) text = text.replace(repeatedName, () => mask('partyName', '姓名'))

  // Consume the complete address in one match, including an optional bare final room.
  // “号” alone requires a street prefix to preserve dates such as “每月15号”.
  text = text.replace(addressPattern, (_, prefix: string | undefined) => (prefix ?? '') + mask('address', '门牌室号'))

  const result = { totalMasked: Object.values(counts).reduce((sum, n) => sum + n, 0), counts, maskedText: text }
  if (title === undefined) return result
  const maskedTitle = redactContractPii(title).maskedText
  return { ...result, maskedTitle: repeatedName ? maskedTitle.replace(repeatedName, '[姓名已脱敏]') : maskedTitle }
}
