import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { createServer } from 'vite'
import postcss from 'postcss'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = path => readFile(join(root, path), 'utf8')

function verifyRedaction(redact) {
  const fields = [
    ['身份证：31011519960812451X', '身份证：[身份证号已脱敏]'],
    ['电话：+86 138 1234 5678', '电话：[手机号已脱敏]'],
    ['银行卡：6222-0212-3456-7890-123', '银行卡：[银行卡号已脱敏]'],
    ['邮箱：13917223344@example.test', '邮箱：[邮箱已脱敏]'],
    ['姓名：顾明远', '姓名：[姓名已脱敏]'],
    ['广兰路888弄12号楼1508室', '广兰路[门牌室号已脱敏]'],
  ]
  const { maskedText, counts, totalMasked } = redact(fields.map(([input]) => input).join('\n'))
  assert.equal(maskedText, fields.map(([, expected]) => expected).join('\n'))
  assert.doesNotMatch(maskedText, /[\d０-９]/u)
  assert.deepEqual(counts, { idCard: 1, phone: 1, bankCard: 1, email: 1, partyName: 1, address: 1 })
  assert.equal(totalMasked, 6)
  assert.equal(redact(maskedText).maskedText, maskedText)
  assert.equal(
    redact('甲方（出租人）：顾明远\n顾明远签收。花园3栋2单元８０１室。').maskedText,
    '甲方（出租人）：[姓名已脱敏]\n[姓名已脱敏]签收。花园[门牌室号已脱敏]。',
  )

  const terms = '月租金 6200 元，每月 15 号支付，共 12 个月。'
  assert.equal(redact(terms).maskedText, terms)
  const titled = redact('姓名：顾明远', '顾明远的合同')
  assert.equal(titled.maskedTitle, '[姓名已脱敏]的合同')
  assert.equal(redact(titled.maskedText, titled.maskedTitle).maskedTitle, titled.maskedTitle)

  // Real-world enterprise contract header fields (synthetic test values)
  const corpHeader = redact([
    '单位名称：星河样例信息技术有限公司',
    '法定代表人（主要负责人）：林正',
    '详细通讯地址：某市某区示例花园',
    '户籍所在地：某省某市某镇',
    '紧急联系人姓名：周',
  ].join('\n'))
  assert.doesNotMatch(corpHeader.maskedText, /星河样例|林正|示例花园|某省某市|：周/)
  console.log('✓ Six PII classes + enterprise headers masked completely; contract amounts and dates preserved')
}

function verifyAudits(engine, samples, redact) {
  assert.ok(engine.RULE_COUNT >= 42, 'Expected at least 42 trap rules')
  assert.ok(engine.MISSING_CHECK_COUNT >= 12, 'Expected at least 12 missing-protection checks')
  const expected = {
    rent: 'rent-lockout-powercut',
    employment: 'emp-probation-illegal',
    project: 'proj-self-acceptance',
  }
  assert.deepEqual(new Set(samples.map(s => s.category)), new Set(Object.keys(expected)))

  for (const { content, category, title } of samples) {
    const { maskedText } = redact(content)
    assert.equal(engine.detectCategory(maskedText), category, title)
    const report = engine.runDeterministicAudit(maskedText, category, title)
    assert.ok(report.findings.some(f => f.ruleId === expected[category] && f.severity === 'high'), title)
    assert.ok(report.highCount > 1 && report.warnCount > 0 && report.missingCount > 0, title)
    assert.equal(report.highCount, report.findings.filter(f => f.severity === 'high').length)
    assert.equal(report.warnCount, report.findings.filter(f => f.severity === 'warn').length)
    assert.equal(report.missingCount, report.missingClauses.length)
    assert.ok(report.score >= 0 && report.score < 100 && report.verdict, title)
    assert.match(report.supplementMarkdown, /^# .+补充协议/m)
    assert.ok(report.supplementMarkdown.includes(title), title)

    for (const finding of report.findings) {
      assert.equal(maskedText.slice(finding.start, finding.end), finding.matchedText, finding.ruleId)
      assert.ok(finding.afterClause && report.supplementMarkdown.includes(finding.afterClause), finding.ruleId)
    }
    for (const clause of report.missingClauses) {
      assert.ok(clause.suggestedAddition && report.supplementMarkdown.includes(clause.suggestedAddition), clause.id)
    }
    for (const item of [...report.findings, ...report.missingClauses]) {
      const scripts = ['gentle', 'professional', 'firm'].map(tone => item.scripts[tone]?.trim())
      assert.ok(scripts.every(Boolean) && new Set(scripts).size === 3, item.title)
    }
    console.log(`✓ ${category}: ${report.highCount} high, ${report.warnCount} warning, ${report.missingCount} missing; scripts and Markdown verified`)
  }
  const lateFee = rate => engine.runDeterministicAudit(`逾期租金按日收取${rate}%的滞纳金。`, 'rent')
    .findings.some(f => f.ruleId === 'rent-late-interest')
  assert.equal(lateFee('0.51'), true, 'Daily fee above 0.5% must trigger')
  assert.equal(lateFee('0.5'), false, 'Daily fee equal to 0.5% must not trigger')
  const clauses = [
    ['project', '本合同所有新增需求口头变更不计费。', 'proj-unpaid-changes'],
    ['project', '这张预付卡有效期仅十五天。', 'proj-prepaid-short-term'],
    ['employment', '乙方年假期间按正常工资的50%发放。', 'emp-leave-pay'],
    ['employment', '乙方年假期间按正常工资的100%发放。'],
    ['rent', '承租人养宠绝不没收押金。'],
    ['rent', '出租人不得因乙方养宠物而没收全部押金。'],
    ['employment', '公司不得以绩效排名末位为由直接辞退员工。'],
    ['project', '施工方未经甲方书面同意不得转包或分包本工程。'],
    ['employment', '乙方违反保守商业秘密及竞业限制约定应向甲方赔偿壹佰万元违约金。', 'emp-noncompete-trap'],
    ['employment', '本合同签订时及之后修订和新增的规章制度、员工手册和竞业协议作为本合同附件。', 'emp-future-rules-blank-check'],
    ['employment', '甲方应于乙方移交完毕后一个月内支付工资，并于上述手续办理完毕之后的一月内提供辞职证明文件。', 'emp-exit-cert-delay'],
    ['employment', '甲方支付的培训总费用包括培训费+培训期间甲方支付给乙方的工资+差旅费。', 'emp-training-penalty'],
    ['employment', '员工对劳动报酬有异议应在发薪后3个工作日之内提出，逾期视为足额支付。', 'emp-salary-objection-window'],
    ['employment', '违反保密条款公司有权给予警告、罚款、降职等处罚。', 'emp-illegal-fines-deduct'],
  ]
  for (const [category, text, ruleId] of clauses) {
    assert.deepEqual(engine.runDeterministicAudit(text, category).findings.map(f => f.ruleId), ruleId ? [ruleId] : [], text)
  }
  assert.equal(engine.detectCategory('劳动合同_示例.pdf\n双方协商确定工作岗位与基本工资。', 'rent'), 'employment')
  assert.equal(engine.detectCategory('普通协议正文，无明显行业词。', 'employment'), 'employment')
  assert.equal(engine.detectCategory('普通协议正文，无明显行业词。', 'project'), 'project')
  console.log(`✓ ${engine.RULE_COUNT} trap rules, ${engine.MISSING_CHECK_COUNT} protection checks; daily-fee & category-isolation verified`)
}

async function verifySources() {
  const legacyBrand = /住好房|roomfit/i
  const configFile = 'wrangler.jsonc'
  const { config, error } = ts.parseConfigFileTextToJson(configFile, await read(configFile))
  assert.ok(!error, 'Invalid Worker configuration')
  assert.equal(config.name, 'signguard')
  assert.equal(config.d1_databases.find(db => db.binding === 'DB')?.database_id, 'e4edc828-932f-45f9-92d7-d3fcd19e38f0')
  assert.equal(config.ai.binding, 'AI')
  assert.equal(config.assets.binding, 'ASSETS')
  assert.ok(config.observability.enabled && config.observability.logs.enabled && config.observability.traces.enabled)
  const { APP_PUBLIC_URL, ALLOWED_ORIGINS, ...otherVars } = config.vars
  // Only deployment addresses in these two existing bindings may include the account namespace.
  const publicOrigin = 'https://signguard.roomfit-lab.workers.dev'
  assert.equal(APP_PUBLIC_URL, publicOrigin)
  const origins = ALLOWED_ORIGINS.split(',')
  for (const origin of origins) {
    if (origin !== publicOrigin && origin !== 'https://app.roomfit-lab.workers.dev') {
      assert.doesNotMatch(origin, legacyBrand)
    }
  }
  assert.doesNotMatch(JSON.stringify({ ...config, vars: otherVars }), legacyBrand)

  // Generated literal environment types must mirror the configuration exactly.
  let declarations = await read('worker-configuration.d.ts')
  for (const key of ['APP_PUBLIC_URL', 'ALLOWED_ORIGINS']) {
    const declaration = `${key}: ${JSON.stringify(config.vars[key])};`
    assert.ok(declarations.includes(declaration), `Regenerate Worker binding ${key}`)
    declarations = declarations.replace(declaration, '')
  }
  assert.doesNotMatch(declarations, legacyBrand)

  const self = fileURLToPath(import.meta.url)
  const checked = ['README.md', 'index.html', 'vite.config.ts', 'package.json']
  for (const dir of ['src', 'worker', 'public', 'scripts', '.github', 'migrations']) {
    const entries = await readdir(join(root, dir), { withFileTypes: true, recursive: true })
    for (const entry of entries) {
      const path = join(entry.parentPath, entry.name)
      if (entry.isFile() && path !== self && /\.(?:[cm]?[jt]sx?|html|css|svg|jsonc?|md|ya?ml|sql)$/i.test(entry.name)) {
        checked.push(relative(root, path))
      }
    }
  }
  const radii = { '--r-shell': '24px', '--r-card': '16px', '--r-control': '12px', '--r-inner': '8px', '--r-pill': '999px' }
  const radiusValues = new Set(Object.keys(radii).map(name => `var(${name})`))
  const defined = new Set()
  for (const file of checked) {
    const source = await read(file)
    assert.ok(!legacyBrand.test(source), `Legacy branding in ${file}`)
    if (/\.(?:html|[jt]sx?)$/.test(file)) {
      assert.ok(!/<select\b/i.test(source), `Native select in ${file}`)
    }
    if (file.endsWith('.css')) {
      postcss.parse(source, { from: file }).walkDecls(decl => {
        if (decl.prop.startsWith('--r-')) {
          assert.equal(decl.value, radii[decl.prop], `${file}: ${decl.prop}`)
          defined.add(decl.prop)
        } else if (/^border-.*radius$/.test(decl.prop)) {
          assert.ok(decl.value.split(/[\s/]+/).every(t => radiusValues.has(t)), `${file}: ${decl.toString()}`)
        }
      })
    }
  }
  assert.deepEqual(defined, new Set(Object.keys(radii)))
  console.log('✓ Standalone branding, generated deployment bindings, five radius tokens and zero native select elements')
}

// Load the same TypeScript modules and extensionless imports as the application, without a listening port.
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
try {
  const [{ redactContractPii }, engine, { SAMPLE_CONTRACTS }] = await Promise.all([
    vite.ssrLoadModule('/src/piiRedactor.ts'),
    vite.ssrLoadModule('/src/ruleEngine.ts'),
    vite.ssrLoadModule('/src/samples.ts'),
  ])
  verifyRedaction(redactContractPii)
  verifyAudits(engine, SAMPLE_CONTRACTS, redactContractPii)
  await verifySources()
} finally {
  await vite.close()
}
