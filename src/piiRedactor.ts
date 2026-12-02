import type { PiiSummary } from './types'

/**
 * Pure local browser PII redaction engine.
 * Runs 100% client-side before any optional Workers AI call or D1 cloud save.
 */
export function redactContractPii(rawText: string): PiiSummary {
  const counts = {
    idCard: 0,
    phone: 0,
    bankCard: 0,
    email: 0,
    address: 0,
    partyName: 0,
  }

  let text = rawText

  // 1. 18-digit Mainland China Resident ID numbers
  text = text.replace(
    /(?<![0-9A-Za-z])([1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx])(?![0-9A-Za-z])/g,
    () => {
      counts.idCard++
      return '[身份证号已脱敏]'
    },
  )

  // 2. Mainland China mobile numbers (11 digits starting with 1[3-9])
  text = text.replace(/(?<![0-9])(1[3-9]\d{9})(?![0-9])/g, () => {
    counts.phone++
    return '[手机号已脱敏]'
  })

  // 3. Bank card / account numbers (16 to 19 consecutive digits, optional spaces)
  text = text.replace(/(?<![0-9])(\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}(?:[\s-]?\d{1,3})?)(?![0-9])/g, match => {
    const digits = match.replace(/\D/g, '')
    if (digits.length >= 16 && digits.length <= 19) {
      counts.bankCard++
      return '[银行卡号已脱敏]'
    }
    return match
  })

  // 4. Email addresses
  text = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, () => {
    counts.email++
    return '[邮箱已脱敏]'
  })

  // 5. Explicit labeled personal party names (甲方/乙方/出租人/承租人/受托人/员工姓名：张三)
  text = text.replace(
    /((?:甲方|乙方|丙方|出租方|出租人|承租方|承租人|房东|租客|员工|劳动者|联系人|紧急联系人)(?:（[^）]{1,12}）)?(?:\s*姓名)?[：:]\s*)([\u4e00-\u9fa5]{2,4})(?=\s|[，。,；;\n\r（(]|$)/g,
    (full, prefix: string, name: string) => {
      // Skip common generic placeholders or company keywords
      if (/^(公司|有限|物业|中介|房产|装修|团队|机构|先生|女士|本人|如下|详见)$/.test(name)) {
        return full
      }
      counts.partyName++
      return `${prefix}[姓名已脱敏]`
    },
  )

  // 6. Specific building/unit/room numbers in addresses (e.g., 888弄12号楼1508室 / 3栋2单元801)
  text = text.replace(
    /(?:\d{1,4}\s*弄(?:\s*\d{1,3}\s*(?:号楼|幢|栋|号))?(?:\s*\d{1,3}\s*单元)?(?:\s*\d{2,4}\s*室)?|\d{1,4}\s*(?:号楼|幢|栋)(?:\s*\d{1,3}\s*单元)?(?:\s*\d{2,4}\s*室)?)/g,
    () => {
      counts.address++
      return '[门牌室号已脱敏]'
    },
  )

  const totalMasked =
    counts.idCard + counts.phone + counts.bankCard + counts.email + counts.address + counts.partyName

  return { totalMasked, counts, maskedText: text }
}
