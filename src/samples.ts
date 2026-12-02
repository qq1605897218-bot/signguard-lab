import type { ContractCategory, DeadlineItem, HandoverCheck } from './types'

export type SampleContract = {
  id: string
  category: ContractCategory
  badge: string
  title: string
  counterparty: string
  subtitle: string
  content: string
}

export const CATEGORY_META: Record<
  ContractCategory,
  { label: string; shortLabel: string; accent: string; desc: string }
> = {
  rent: {
    label: '租房合同排雷',
    shortLabel: '租房合同',
    accent: '#2D6B5E',
    desc: '核对押金、转租授权、维修责任、水电账单和退租扣费',
  },
  employment: {
    label: '劳动合同 / Offer / 竞业',
    shortLabel: '职场 Offer',
    accent: '#4F468C',
    desc: '试用期上限与 80% 底薪、薪资拆分绩效、最低基数社保、无条件调岗与霸王竞业协议',
  },
  project: {
    label: '装修 / 预付卡 / 外包接单',
    shortLabel: '装修与外包',
    accent: '#9A5A28',
    desc: '定金与订金陷阱、装修开口增项、验收标准模糊、预付卡退费扣款与外包无限返工',
  },
}

export const SAMPLE_CONTRACTS: SampleContract[] = [
  {
    id: 'shanghai-loft-rent',
    category: 'rent',
    badge: '上海 35㎡ 复式高危样本',
    title: '上海浦东张江 35㎡ 复式公寓租赁合同',
    counterparty: '某二房东公寓管理公司 · 广兰路',
    subtitle: '含押二付三、商水商电模糊、维修全归租客、200% 违约金、不退押金与自动续约陷阱',
    content: `房屋租赁合同

甲方（出租方）：上海某某寓资产管理有限公司（转租运营方）
联系人：王建国   联系电话：13816889922
乙方（承租方）：李明   身份证号：31011519960812451X   联系电话：13917223344
租赁房屋地址：上海市浦东新区广兰路888弄12号楼1508室（挑高35㎡复式公寓）

第一条 租期与费用
1. 租期自 2026年12月10日 至 2027年12月09日 止，共计 12 个月。
2. 月租金为人民币 6,200 元，采取押二付三方式支付，乙方须于签约当日支付押金 12,400 元及首期三个月租金，并另行支付月租金 50% 的管家服务费。
3. 租期届满前若乙方未提前 60 日书面提出不续租，本合同自动续约一年且租金上浮 8%。

第二条 水电与物业
1. 本房屋为商住性质，水电费按商业标准由运营方统一代收（电费 1.35 元/度，水费 8.5 元/吨），物业费、垃圾清运费及公摊能耗费由乙方承担。
2. 甲方无法协助乙方办理上海市居住证网签备案及住房公积金租房提取手续。

第三条 维修与退租责任
1. 租期内室内一切家电（含空调、热水器、洗衣机、冰箱）、电路、管道及家具设备之维修、更换及折旧费用，均由乙方自行承担。
2. 退租时乙方须恢复房屋全新原状，墙面任何正常居住使用痕迹或磨损均视为损坏，甲方有权直接从押金中扣除清洁费 800 元及翻新费用，押金待甲方核算完毕后择期退还。

第四条 违约条款
1. 若乙方因任何原因提前退租，押金全部不予退还，且乙方须另行向甲方支付相当于 2 个月租金（即 200%）的违约金；未提前通知的，甲方有权直接停水停电并更换门锁收回房屋。
2. 甲方如因产权人收回房屋导致无法继续履约，仅退还剩余未住租金，不承担任何违约赔偿责任。
3. 本合同最终解释权归甲方所有。
4. 逾期租金按日收取 0.8% 的滞纳金。乙方带朋友留宿一次，甲方即没收全部押金。
5. 甲方代缴水电费无需提供缴费凭据。`,
  },
  {
    id: 'tech-offer-noncompete',
    category: 'employment',
    badge: '互联网大厂 Offer 暗雷样本',
    title: '高级产品经理录用 Offer 与劳动合同（含竞业与降薪陷阱）',
    counterparty: '上海某科技有限公司 · 漕河泾',
    subtitle: '含 1 年合同配 6 个月试用期、低底薪+高浮动绩效、最低基数社保、无条件调岗与天价竞业协议',
    content: `录用通知书与劳动合同核心条款

甲方（用人单位）：上海某信息科技有限公司
联系人：张总监   邮箱：hr@example-tech.cn   电话：13601887766
乙方（员工姓名）：陈思远   身份证号：320502199504182231   手机号：18621998877

第一条 合同期限与试用期
1. 本劳动合同期限为 1 年（2026年12月15日 至 2027年12月14日），其中试用期为 6 个月。
2. 试用期月薪按转正税前月薪的 70% 发放，试用期内暂不缴纳住房公积金，社保按上海市最低缴费基数缴纳。

第二条 薪酬结构与加班
1. 乙方月度综合薪资 28,000 元，其中基本工资 6,000 元，其余 22,000 元为浮动绩效奖金，甲方有权根据经营情况和主观评估随时调整或取消绩效奖金发放。
2. 录用通知书所述“15 薪”中的 3 个月年终奖属于公司恩惠性福利，发薪当日不在职（含被公司辞退）的员工一律不予发放。
3. 乙方岗位实行不定时工作制思想，因业务需要产生的工作日延长工作及周末加班，均视为自愿奉献，公司不支付加班费亦不安排调休。

第三条 岗位调整与解除
1. 甲方可根据经营需要随时单方面调整乙方的工作岗位、工作地点（含全国跨省派遣）及对应薪资标准，乙方须无条件服从，否则按旷工严重违纪解除合同且不支付经济补偿。

第四条 保密与竞业限制
1. 乙方离职后 24 个月内，不得在全国范围内入职任何互联网、软件、科技、电商或AI相关企业（无论是否与甲方存在直接竞争）。
2. 竞业限制经济补偿金已包含在乙方在职期间每月的工资中，离职后甲方不再另行支付任何竞业补偿。
3. 若乙方违反本条约定，须一次性向甲方支付违约金人民币 100 万元，且违约金支付后仍须继续履行竞业义务。
4. 乙方签署放弃缴纳社保声明。绩效排名末位的员工，公司可直接辞退。`,
  },
  {
    id: 'renovation-outsourcing',
    category: 'project',
    badge: '装修 / 预付 / 外包高客单样本',
    title: '全屋翻新装修及设计服务承包协议（含开口增项与定金坑）',
    counterparty: '某空间装饰工程有限公司',
    subtitle: '含高额不可退定金、按实际发生结算无增项上限、口头确认加价、模糊验收与无限免责',
    content: `室内装饰装修及设计承包合同

发包方（甲方）：赵女士   电话：13761234567   地址：上海市徐汇区宜山路666弄5号楼902室
承包方（乙方）：上海某匠装饰工程有限公司

第一条 价款与付款
1. 本工程预算暂估总价为人民币 150,000 元，签约当日甲方须先支付 35%（52,500 元）作为不可退还定金；开工前支付至 80% 工程款，其余尾款在油漆进场前付清。
2. 本合同为开口预算合同，施工过程中因水电改造、墙面找平及材料升级产生的实际工程量按实结算，增项金额不设上限，经现场工长微信或口头告知即视为甲方同意追加付款。

第二条 材料与工期
1. 辅材及主材均采用“一线知名品牌或同等档次产品”，具体型号与环保等级由乙方根据仓库库存调配，不另列品牌清单。
2. 预计工期 75 天，若因天气、物业、材料缺货或交叉施工导致延期，工期自动顺延，乙方不承担任何逾期违约责任。

第三条 验收、质保与退费
1. 工程竣工后由乙方内部质检员验收合格即视为交付完成，甲方逾期 3 日未到场视为默认验收通过。
2. 若甲方中途提出解约或退单，已付定金及全部预付款均不予退还，另须扣除合同总额 30% 作为设计管理违约金。
3. 附：若涉及外包定制软装/视觉设计部分，甲方可不限次数修改直至满意，但设计源文件及版权归属不予移交。
4. 垃圾清运和拆改费另行计价，单价由乙方完工后确定。施工队分包无需甲方同意。
5. 甲方口头变更设计需求不另行计费。甲方逾期付款无需承担违约责任。`,
  },
]

export function defaultHandoverChecks(category: ContractCategory): HandoverCheck[] {
  if (category === 'rent') {
    return [
      { id: 'owner-cert', title: '核验房产证与房东身份证原件', detail: '若是二房东/公寓公司，必须索要原房东亲笔《同意转租授权书》及主合同租期页。', checked: false, note: '' },
      { id: 'meter-photo', title: '水、电、燃气表底数拍照留证', detail: '签约交房当天拍清晰照片发微信群确认，避免替上一任租客背欠费。', checked: false, note: '' },
      { id: 'defect-video', title: '全屋墙面/地板/家电现有瑕疵录视频', detail: '重点拍墙皮脱落、地板划痕、空调制冷、热水器与卫浴排水，防止退租时被讹翻新费。', checked: false, note: '' },
      { id: 'appliance-list', title: '签署《家电家具交割清单》并标明新旧程度', detail: '注明哪些是老旧家电，避免自然老化算在租客头上。', checked: false, note: '' },
      { id: 'pay-account', title: '核对收款账户与合同出租人一致', detail: '切勿向个人中介微信私账转大额押金与首期租金，转账备注“XX路XX室租房押金+租金”。', checked: false, note: '' },
    ]
  }
  if (category === 'employment') {
    return [
      { id: 'offer-stamp', title: '留存盖公章的书面 Offer 与完整劳动合同原件', detail: '拒绝签空白合同；签完后务必当场拿走双方签字盖章的个人留存联。', checked: false, note: '' },
      { id: 'salary-written', title: '核对基本工资、绩效与年终奖是否写入正式合同', detail: '口头承诺的“15 薪/保底绩效”不写入书面文件，争议时极难举证。', checked: false, note: '' },
      { id: 'social-base', title: '确认社保与公积金缴纳基数、比例及起缴月份', detail: '确认入职首月是否起缴，上海公积金标准比例为 7%（另可确认有无补充公积金）。', checked: false, note: '' },
      { id: 'noncompete-confirm', title: '单独核对是否夹带《竞业限制协议》', detail: '非高管/核心涉密岗尽量拒绝签竞业；若必须签，务必写明离职月补偿标准与单方解除权。', checked: false, note: '' },
    ]
  }
  return [
    { id: 'brand-spec', title: '锁定主材/辅材品牌、型号、环保等级清单（附作合同附件）', detail: '绝不接受“一线品牌/同等档次”模糊字眼。', checked: false, note: '' },
    { id: 'addon-cap', title: '书面约定增项上限（如 ≤5%）且必须双方签字才生效', detail: '未经甲方书面签字确认的口头增项一律不予结算。', checked: false, note: '' },
    { id: 'milestone-pay', title: '按节点验收后付款，预留 5%–10% 尾款至验收/质保后付', detail: '避免完工前就付完 90%–100% 导致失去制约权。', checked: false, note: '' },
    { id: 'license-check', title: '核验对方营业执照与企业涉诉/失信记录', detail: '转账优先走对公账户并开具正规发票/收据。', checked: false, note: '' },
  ]
}

export function defaultDeadlines(category: ContractCategory): DeadlineItem[] {
  const today = new Date()
  const addDays = (days: number) => {
    const d = new Date(today.getTime() + days * 86_400_000)
    return d.toISOString().slice(0, 10)
  }
  if (category === 'rent') {
    return [
      { id: 'rent-notice', title: '退租/不续租提前书面通知截止日', date: addDays(330), kind: 'notice', done: false, note: '建议提前 30 天微信+书面通知房东并截图留证' },
      { id: 'rent-deposit', title: '退租验房与押金退还最晚截止日', date: addDays(372), kind: 'deposit', done: false, note: '验房交钥匙后 7 个工作日内核对水电并退押金' },
    ]
  }
  if (category === 'employment') {
    return [
      { id: 'emp-probation', title: '试用期满转正核对提醒', date: addDays(55), kind: 'probation', done: false, note: '提前一周确认转正评估表与薪资调整邮件' },
      { id: 'emp-social', title: '首月社保与公积金入账核查', date: addDays(35), kind: 'payment', done: false, note: '登录随申办/支付宝核对实际缴纳基数与比例' },
    ]
  }
  return [
    { id: 'proj-mid', title: '隐蔽工程（水电/泥木）节点验收', date: addDays(25), kind: 'notice', done: false, note: '验收签字留全景照片后再付节点款' },
    { id: 'proj-final', title: '竣工总验收与尾款结算日', date: addDays(75), kind: 'payment', done: false, note: '核对无遗留整改项、拿到保修卡后再结清尾款' },
  ]
}
