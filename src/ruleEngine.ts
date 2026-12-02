import type {
  AuditReport,
  ContractCategory,
  MetricSummary,
  MissingClauseFinding,
  NegotiationScripts,
  RiskFinding,
  RiskSeverity,
} from './types'

type RuleSpec = {
  id: string
  category: ContractCategory
  severity: RiskSeverity
  tag: string
  title: string
  pattern: RegExp
  whyRisk: string
  lawRef: string
  afterClause: string
  scripts: NegotiationScripts
  /** Optional custom predicate on matched text or full contract */
  validate?: (match: RegExpExecArray, fullText: string) => boolean
}

type MissingSpec = {
  id: string
  category: ContractCategory
  severity: 'high' | 'warn'
  title: string
  /** If this regex matches anywhere in contract, the protection IS present */
  presentPattern: RegExp
  whyMissingMatters: string
  suggestedAddition: string
  lawRef: string
  scripts: NegotiationScripts
}

const RULES: RuleSpec[] = [
  // ===================== 1. RENT (租房合同排雷) =====================
  {
    id: 'rent-deposit-over',
    category: 'rent',
    severity: 'high',
    tag: '押金红线',
    title: '押金超过 1 个月租金（押二 / 押三）',
    pattern: /(押[二两三四234]|押金[^。\n；;]{0,16}(?:两|二|三|2|3)\s*个月)/g,
    whyRisk: '押金越高，退租时被克扣或房东/二房东跑路的资金敞口越大。上海保租房及正规长租规范通常以“押一付一 / 押一付三”为合理上限。',
    lawRef: '《上海市住房租赁条例》及保租房规范：押金一般不超过 1 个月租金',
    afterClause: '本房屋租赁押金为 1 个月租金，租金按月（或按季）支付。',
    scripts: {
      gentle: '房东/管家您好，看合同里写的是押二，我这边刚换房手头流动资金紧一点，且平时非常爱惜房子，咱们能不能按上海常规改成押一付三呀？',
      professional: '您好，关于第一条的押金约定，参考上海主流租赁规范，建议调整为“押一付三”（押金为 1 个月租金），这样双方履约都比较规范。',
      firm: '押金我这边底线是“押一”，押二资金风险太大没法签。如果能改押一付三，今天核对完交割单就能定下来。',
    },
  },
  {
    id: 'rent-sublease-auth',
    category: 'rent',
    severity: 'high',
    tag: '二房东风险',
    title: '涉及转租 / 运营方代理，但未附产权人书面授权核验',
    pattern: /(转租|二房东|资产管理|运营方|托管方|代理出租)/g,
    whyRisk: '若是二房东或长租运营方转租，一旦主合同到期、欠租或未获原房东书面同意，原房东有权直接收房，租客可能面临被清退且押金难追回。',
    lawRef: '《民法典》第 716 条：承租人经出租人同意，可以将租赁物转租给第三人；未经同意的，出租人可解除合同',
    afterClause: '甲方承诺已取得房屋产权人书面《同意转租授权书》（附本合同后），且转租期限不超过主合同剩余租期；若因产权纠纷导致乙方无法居住，甲方须退还剩余租金、押金并支付 1 个月租金作为违约赔偿。',
    scripts: {
      gentle: '麻烦问一下，这套房是运营方转租对吧？为了安心长住，签约前能发我看下原房东的《同意转租授权书》和主合同到期日吗，咱们一并附在合同后面。',
      professional: '根据《民法典》第 716 条，转租须经原产权人书面同意。请补充产权人授权转租证明作为附件，并写明若因主合同解除导致提前搬离，贵方需退还押金并承担搬迁违约责任。',
      firm: '没有原产权人的书面转租授权书和主合同期限核验，我没法签字打款。请把授权文件附进合同，并补上主合同爆雷的兜底赔偿条款。',
    },
  },
  {
    id: 'rent-penalty-excessive',
    category: 'rent',
    severity: 'high',
    tag: '高额违约金',
    title: '提前退租既没收押金又收高额违约金（200% / 2 个月以上）',
    pattern: /(押金(?:全部)?不予退还[^。\n；;]{0,35}违约金|违约金[^。\n；;]{0,25}(?:200%|300%|两倍|三倍|[234两三]\s*个月))/g,
    whyRisk: '押金本身具有违约担保性质，提前退租同时没收押金并叠加 2 个月以上违约金，属于典型的显失公平“双重惩罚”，极易超出出租方实际空置损失。',
    lawRef: '《民法典》第 585 条：约定的违约金过分高于造成的损失的（司法实践通常以超过实际损失 30% 为过高参考），当事人可请求适当减少',
    afterClause: '乙方如需提前退租，提前 30 日书面通知甲方并配合看房的，违约金不超过 1 个月租金（可从押金抵扣，不得重复没收押金并叠加惩罚）；若乙方成功协助转租，甲方应全额退还押金。',
    scripts: {
      gentle: '看到第四条提前退租既扣押金又要再赔 2 个月，这压力实在太大了。我是打算稳定长住的，咱们能不能改成提前 30 天说好、违约金最多 1 个月（或者我帮忙找到下家转租就退押金）？',
      professional: '第四条同时约定没收押金与另付 200% 违约金存在双重处罚。建议修改为：任一方无故提前解约，支付 1 个月租金作为违约金（双方对等），且允许承租人合理转租免责。',
      firm: '同时扣押金再加赔 2 个月违约金明显偏高，我不能接受。违约责任需要双方对等，上限 1 个月租金且支持转租，改完就能签。',
    },
  },
  {
    id: 'rent-repair-all-tenant',
    category: 'rent',
    severity: 'high',
    tag: '维修甩锅',
    title: '把室内全部家电、水电管道维修和折旧费甩给租客',
    pattern: /((?:一切|所有|全部)[^。\n；;]{0,20}(?:家电|设施|设备|管道|维修)[^。\n；;]{0,28}乙方(?:自行)?承担|(?:维修|更换|折旧)费用[^。\n；;]{0,18}由乙方(?:自行)?承担)/g,
    whyRisk: '法律默认出租人负有租赁物维修义务。旧空调、老化热水器、暗埋水管随时可能自然故障，签下这条等于帮房东免费换新家电。',
    lawRef: '《民法典》第 712–713 条：出租人应当履行租赁物的维修义务，但当事人另有约定的除外',
    afterClause: '房屋主体结构、隐蔽水电管道及甲方配备的家电家具发生自然老化或非人为损坏的，由甲方负责在 3 日内维修并承担费用；仅因乙方故意或重大过失造成的损坏由乙方修复。',
    scripts: {
      gentle: '房东您好，第三条写着家电管道维修全归我这边，但像空调热水器如果本来年份久了自然坏掉，我实在担不起。咱们写清楚“人为损坏我修，自然老化故障房东修”好不好？',
      professional: '依据《民法典》第 712 条，非人为导致的房屋结构与标配家电自然损耗应由出租方承担维修义务。建议细化权责：正常损耗及主体维修归甲方，人为损坏归乙方。',
      firm: '房屋标配家电和暗管老化维修必须归出租方，我只承担人为损坏责任，这条如果不改后面纠纷太大。',
    },
  },
  {
    id: 'rent-wear-and-tear',
    category: 'rent',
    severity: 'high',
    tag: '退租克扣押金',
    title: '要求“恢复全新原状”或将正常磨损算作损坏扣翻新费',
    pattern: /(恢复(?:房屋)?全新原状|正常(?:居住|使用)?(?:痕迹|磨损)[^。\n；;]{0,20}(?:损坏|扣除|赔偿)|扣除(?:深度)?清洁费[^。\n；;]{0,15}\d{3,}|择期退还)/g,
    whyRisk: '“恢复全新原状”“正常磨损算损坏”“择期退还押金”是上海二房东退租克扣押金的头号重灾区，退房时动辄被扣走上千元清洁翻新费且无限期拖延。',
    lawRef: '《民法典》第 710 条：承租人按照约定的方法使用租赁物，致使租赁物受到损耗的，不承担赔偿责任',
    afterClause: '正常居住产生的墙面微渍、地板及家具自然磨损，乙方不承担赔偿或翻新费用；退租时乙方打扫保持基本整洁即可，无需额外缴纳固定清洁费。押金须于验房交钥匙后 5 个工作日内原路退还。',
    scripts: {
      gentle: '我退租时肯定会把屋里打扫干净，但“恢复全新原状”和固定扣 800 清洁费有点吓人，正常住一年难免有一点自然使用痕迹。咱们改成“自然损耗免责，打扫干净不扣清洁费，验房后 5 天内退押金”吧？',
      professional: '按《民法典》第 710 条，正常使用导致的自然损耗租客免责。请删去“恢复全新原状”及强制清洁费条款，并明确押金须在交房核清费用后 5 个工作日内退还。',
      firm: '退租条款不能写“择期退还”和正常磨损扣费，必须写死自然损耗免责以及具体的退押金天数（比如 5 个工作日），不然退房没保障。',
    },
  },
  {
    id: 'rent-commercial-utilities',
    category: 'rent',
    severity: 'warn',
    tag: '商水商电高成本',
    title: '商住性质 / 商水商电高单价或运营方加价代收',
    pattern: /(商住|商业标准|商水商电|电费\s*1\.\d+\s*元|水费\s*[6-9]\.?\d*\s*元|运营方统一代收|公摊能耗)/g,
    whyRisk: '上海民用电谷峰约 0.30–0.61 元/度，商电 1.2–1.5 元/度（甚至代收加价）夏冬开空调每月会多花 300–600 元，且往往叠加隐性公摊费。',
    lawRef: '《价格法》及上海水电转供规定：不得在法定电价水价之外违规加收服务费',
    afterClause: '水电燃气费用按国家规定标准据实结算（写明具体单价上限及查表方式），甲方每月提供原始账单或表显读数，不得收取任何未列明的公摊能耗费。',
    scripts: {
      gentle: '看到水电是商水商电且有公摊能耗费，想确认一下实际每月大概多少？电费水费能不能按供电局/物业原价结算、免掉公摊能耗，或者租金上稍微给点优惠平衡一下？',
      professional: '请明确水电单价是否与供电/供水公司收费标准一致，并取消未明确分摊规则的“公摊能耗费”，每期缴费需提供清晰读表记录。',
      firm: '1.35 元电费加公摊能耗长期住成本太高了，请把水电标准和免公摊写进合同，或者在月租里折让 300 元。',
    },
  },
  {
    id: 'rent-auto-renewal',
    category: 'rent',
    severity: 'warn',
    tag: '自动续约陷阱',
    title: '未提前 60 日通知即“自动续约”且默认涨租',
    pattern: /(自动续约|自动顺延一年|未提前\s*(?:45|60|90)\s*[日天][^。\n；;]{0,25}续|租金(?:自动)?上浮)/g,
    whyRisk: '提前 60 天通知门槛过高，很多租客忘了发书面通知就被强制续约一年甚至自动涨价，导致想搬走时变成“违约”。',
    lawRef: '《民法典》第 734 条：租赁期限届满承租人继续使用且出租人无异议的，转为不定期租赁（可随时提前合理通知解除），并非强制固定续约一年',
    afterClause: '租期届满前 30 日双方协商是否续租及续租价格；未达成书面续租协议的，合同到期自然终止，不自动续约或默认涨租。',
    scripts: {
      gentle: '第一条的“未提前 60 天通知就自动续约且涨价 8%”我怕到时候工作忙忘记了，咱们改成到期前 30 天微信商量续不续，没签新协议就自然到期，好吗？',
      professional: '建议删除自动续约及自动上浮租金条款，修改为期满前 30 日双方书面确认是否续约，未书面确认则到期自然终止。',
      firm: '我不接受静默自动续约和预设涨租条款，合同到期应自然终止，续租届时另行协商签字。',
    },
  },
  {
    id: 'rent-residence-permit',
    category: 'rent',
    severity: 'warn',
    tag: '落户/公积金受阻',
    title: '明确拒绝配合办理居住证网签备案或公积金提取',
    pattern: /(无法协助[^。\n；;]{0,25}(?:居住证|备案|公积金)|不(?:予)?配合(?:办理)?[^。\n；;]{0,20}(?:居住证|备案|公积金))/g,
    whyRisk: '在上海租房，若无法做租赁合同网签备案，可能导致无法办居住证、影响积分/摇号/拍牌，或无法按高额度提取住房公积金支付房租。',
    lawRef: '《上海市住房租赁条例》：出租人应当按规定办理住房租赁合同网签备案',
    afterClause: '甲方应配合乙方在签约后 15 日内通过“随申办”完成住房租赁合同网签备案，并配合乙方办理居住证及公积金租房提取手续。',
    scripts: {
      gentle: '我在上海需要用租房备案提公积金/办居住证，现在“随申办”线上点一下就能备案也不收房东税，请问您能配合在线上点一下确认吗？',
      professional: '根据上海住房租赁网签规定，线上备案免费且便捷。请将“无法协助备案”修改为甲方配合在随申办完成网签备案。',
      firm: '能否办理网签备案提公积金对我很关键，如果这套房源因为产权问题完全做不了备案，我只能再看看其他房源。',
    },
  },
  {
    id: 'rent-lockout-powercut',
    category: 'rent',
    severity: 'high',
    tag: '非法停水停电换锁',
    title: '约定甲方可直接停水停电、换锁强行收房',
    pattern: /(停水停电|断水断电|更换门锁|强行(?:收回|清退|清理))/g,
    whyRisk: '即便发生租金争议，出租方也无权采取停水停电、私自换锁或扔租客私人物品等暴力自力救济手段，严重侵害居住安宁权与财产权。',
    lawRef: '《民法典》及《上海市住房租赁条例》：严禁采取停止供水供电供气或暴力换锁等方式驱赶承租人',
    afterClause: '租期内如发生履约争议，双方应通过书面催告与协商/法律途径解决；未经法定程序或乙方同意，甲方不得擅自进入房屋、停水停电或更换门锁。',
    scripts: {
      gentle: '第四条里写着可以直接停水停电换锁，看着有点让人心里不踏实。咱们真有沟通问题肯定先电话微信催告，这条删掉改成书面催告 7 日解决好吗？',
      professional: '停水停电及擅自换锁违反租赁法规，请删除相关表述，改为“一方违约的，另一方应书面通知并给予不少于 7 日的宽限纠正期”。',
      firm: '“停水停电、直接换锁”属于违规霸王条款，这条必须彻底删除，否则我绝对不会签。',
    },
  },
  {
    id: 'rent-asymmetric-breach',
    category: 'rent',
    severity: 'high',
    tag: '权责不对等',
    title: '房东违约/收房免责，租客违约重罚',
    pattern: /(不承担任何(?:违约)?赔偿责任|仅退还剩余(?:未住)?租金[^。\n；;]{0,25}不承担|最终解释权归(?:甲方|出租方|公司))/g,
    whyRisk: '典型单边霸王条款：房东违约提前赶人一分不赔，租客搬家和找房损失全自己扛；且“最终解释权归甲方”在法律上属于无效格式条款。',
    lawRef: '《民法典》第 497 条：提供格式条款一方不合理地免除或减轻其责任、加重对方责任的，该条款无效',
    afterClause: '双方违约责任对等：若甲方在租期内无故提前收房或因产权/转租瑕疵导致乙方无法继续居住，甲方除退还押金与剩余租金外，须向乙方支付 1 个月租金作为违约金；删除“最终解释权归甲方”。',
    scripts: {
      gentle: '看到甲方提前收房只退剩余租金不赔违约金，我搬一次家找房和搬家费也要花好几千呢。咱们把违约金改成双方对等（谁提前解约谁赔 1 个月），并把“最终解释权归甲方”删掉，公平一些～',
      professional: '合同违约责任应当对等，且“最终解释权归甲方”属于无效格式条款。建议改为任一方无故提前解约均向守约方支付 1 个月租金违约金，并删除单方解释权条款。',
      firm: '权责必须对等，如果你们中途收房不赔违约金、我退租却要重罚，这合同没法签，请改成双向同等违约责任。',
    },
  },
  {
    id: 'rent-service-fee',
    category: 'rent',
    severity: 'warn',
    tag: '隐形收费',
    title: '额外收取高额“管家服务费 / 管理费”',
    pattern: /(管家服务费|服务费[^。\n；;]{0,16}(?:[3-9]\d%|50%|一个月|100%)|管理费[^。\n；;]{0,16}(?:10%|15%|20%))/g,
    whyRisk: '很多二房东或公寓以“免中介费”吸引看房，却在合同里塞入 50% 月租甚至按月 10% 的“管家服务费”，实为变相涨租且退租不退。',
    lawRef: '《消费者权益保护法》：经营者应当明码标价，提前明确告知全部收费项目与服务内容',
    afterClause: '本合同除列明的月租金与押金外，不另行收取任何管家服务费、平台管理费或隐藏杂费。',
    scripts: {
      gentle: '看房时聊的是月租 6200，合同里突然多了一笔 50% 的管家服务费，这笔费用能不能帮我免掉呀？',
      professional: '签约前报价未包含 50% 管家服务费，请明确该费用对应的具体服务清单与退租按比例退还机制，否则建议取消该项收费。',
      firm: '之前沟通没有提过 50% 管家服务费，额外加收这笔费用超出预算了，需要免除我才能签约。',
    },
  },

  // ===================== 2. EMPLOYMENT (劳动合同 / Offer / 竞业) =====================
  {
    id: 'emp-probation-illegal',
    category: 'employment',
    severity: 'high',
    tag: '违法超长试用期',
    title: '合同期限与试用期时长不匹配（涉嫌超法定上限）',
    pattern: /(?:合同期限[^。\n；;]{0,20}([1一2二])\s*年[^。\n；;]{0,35}试用期[^。\n；;]{0,10}([3-9三四五六])\s*个月)/g,
    whyRisk: '《劳动合同法》明确规定：1 年以上不满 3 年的劳动合同，试用期**最长不得超过 2 个月**！1 年合同签 6 个月试用期直接违法，等于拉长低薪且易被随意辞退的窗口。',
    lawRef: '《劳动合同法》第 19 条：3个月≤合同<1年试用期≤1个月；1年≤合同<3年试用期≤2个月；≥3年或无固定期限试用期≤6个月',
    afterClause: '本劳动合同期限为 3 年（试用期不超过 6 个月），或合同期限为 1 年的，试用期严格控制在 2 个月以内。',
    scripts: {
      gentle: 'HR 您好，我仔细看了下合同第一条，上面写合同期 1 年但试用期 6 个月，按劳动法 1 年期合同试用期好像最多 2 个月，是不是模板填错啦？麻烦帮我核对改一下～',
      professional: '您好，依据《劳动合同法》第 19 条，1 年以上不满 3 年的劳动合同试用期不得超过 2 个月。烦请将合同期调整为 3 年，或将试用期同步修正为 2 个月。',
      firm: '1 年合同配 6 个月试用期不符合《劳动合同法》第 19 条规定，这个硬性法定上限需要修正后我才能签署。',
    },
  },
  {
    id: 'emp-probation-salary',
    category: 'employment',
    severity: 'high',
    tag: '试用期克扣薪资',
    title: '试用期工资低于转正工资的 80%',
    pattern: /(试用期[^。\n；;]{0,20}(?:[1-7]\d%|[五六七]折|70%|60%|50%))/g,
    whyRisk: '法定底线是试用期工资不得低于合同约定转正工资的 80%，按 70% 或更低发放直接违法，入职即损失数千元到手收入。',
    lawRef: '《劳动合同法》第 20 条：试用期工资不得低于本单位相同岗位最低档工资或者劳动合同约定工资的 80%',
    afterClause: '试用期月薪按转正税前月薪的 100%（最低不得低于 80%）发放。',
    scripts: {
      gentle: 'HR 您好，看到试用期是按 70% 发薪，但按规定试用期工资最低不能低于 80%，咱们能不能按 80% 或者像行业常规那样试用期不打折发呢？',
      professional: '依据《劳动合同法》第 20 条，试用期工资不得低于约定转正工资的 80%。请将第一条试用期薪资比例至少更正为 80%（建议 100%）。',
      firm: '试用期 70% 发薪低于法定 80% 底线，需要调整到至少 80% 以上。',
    },
  },
  {
    id: 'emp-social-skip',
    category: 'employment',
    severity: 'high',
    tag: '社保公积金违法',
    title: '试用期不缴社保/公积金，或按最低基数缴纳',
    pattern: /(试用期(?:内)?(?:暂)?不缴纳[^。\n；;]{0,16}(?:社保|五险|公积金)|按[^。\n；;]{0,16}最低(?:缴费)?基数缴纳)/g,
    whyRisk: '试用期包含在劳动合同期内，不缴社保/公积金违法；按最低基数缴纳会让你每月白白损失上千元双边公积金、养老金及生育/失业津贴，还会直接影响上海居转户落户社保基数要求！',
    lawRef: '《社会保险法》第 58 条、《住房公积金管理条例》：用人单位须自用工之日起 30 日内按实际工资足额缴纳五险一金',
    afterClause: '甲方自入职当月起依法为乙方足额缴纳上海市社会保险及住房公积金（按实际月均税前工资作为缴费基数，公积金缴纳比例 7%）。',
    scripts: {
      gentle: 'HR 您好，我在上海有落户/租房提取规划，所以社保和公积金基数对我特别重要。看到合同写试用期不交公积金、社保按最低基数，请问公司实际执行是全额交还是真的按最低基数呀？',
      professional: '试用期内依法应同步缴纳五险一金，且低基数会影响个人落户与公积金权益。麻烦确认并书面明确社保、公积金起缴月份及实际缴费基数。',
      firm: '社保按最低基数和试用期不交公积金对我实际年包缩水太大（也影响上海落户），如果不能按实际薪资基数全额缴纳，我需要重新评估这个 Offer。',
    },
  },
  {
    id: 'emp-salary-split',
    category: 'employment',
    severity: 'high',
    tag: '薪资拆分暗雷',
    title: '低底薪 + 超高浮动绩效，且公司可“随时主观取消”',
    pattern: /(浮动绩效[^。\n；;]{0,35}(?:随时调整|取消|主观)|(?:随时调整|取消)[^。\n；;]{0,20}绩效)/g,
    whyRisk: '把 28k 拆成“6k 底薪 + 22k 随时可取消绩效”，一旦公司想变相逼退、算加班费基数或发产假/病假工资、甚至赔 N+1，都可能只按低底薪算，风险极高！',
    lawRef: '《劳动合同法》：绩效考核制度须民主程序制定并明确量化标准，不得无故克扣劳动报酬',
    afterClause: '乙方固定月薪（基本工资+岗位工资）占月度总薪资不低于 80%，绩效奖金占比不超过 20% 且依据入职前书面确认的客观 KPI 核算，公司不得无故取消或单方下调。',
    scripts: {
      gentle: 'HR 您好，看到合同里基本工资只写了 6,000，其余 22,000 都是可随时取消的浮动绩效，这比例差得有点大。咱们常规绩效一般占 10%–20%，能不能把固定底薪比例调高并明确考核规则呀？',
      professional: '当前基本工资与浮动绩效比例失衡（仅占 21%），且“主观评估随时取消”缺乏客观标准。建议将固定工资比例明确为月薪的 80% 以上，并附书面绩效考核办法。',
      firm: '6,000 底薪加 22,000 可随时取消的绩效风险太高了，我接受不了把核心月薪全放在主观浮动项里，需要调整结构后再签。',
    },
  },
  {
    id: 'emp-bonus-forfeit',
    category: 'employment',
    severity: 'warn',
    tag: '年终奖陷阱',
    title: '年终奖定性为“恩惠性福利”且“发薪日不在职（含被辞退）一律不发”',
    pattern: /(恩惠性福利|发薪当日不在职[^。\n；;]{0,28}不予发放|被(?:公司)?辞退[^。\n；;]{0,20}不予发放)/g,
    whyRisk: '不少公司在年底发年终奖前裁员，用这条把员工辛苦干满一整年的 3 个月年终奖直接清零。',
    lawRef: '最高法及上海司法实践：非因员工个人过错离职（如公司裁员/合同到期不续签）的，通常支持按在职月份比例折算年终奖',
    afterClause: '年终奖依据年度考核结果核发；若因甲方原因（如裁员、组织架构调整等非过错情形）导致乙方在发薪日前离职的，按该年度实际在职月份比例折算发放。',
    scripts: {
      gentle: '关于 15 薪里的 3 个月年终奖，如果年底是因为公司架构调整而非个人原因离职，是不是可以按在职月份比例折算一下呀？这样大家心里都更有安全感。',
      professional: '建议补充明确：若因非员工过错原因导致劳动关系在发薪日前解除，已履职月份对应的年度奖金应按在职比例折算发放。',
      firm: '“被公司辞退也不发已工作整年的年终奖”显失公平，希望明确写入非过错离职按比例折算，或将部分年终奖折入固定月薪。',
    },
  },
  {
    id: 'emp-no-overtime',
    category: 'employment',
    severity: 'high',
    tag: '变相无偿加班',
    title: '以“自愿奉献 / 不定时工作制思想”免除加班费与调休',
    pattern: /(视为自愿(?:奉献|加班)|不支付加班费[^。\n；;]{0,18}不安排调休|不定时工作制思想)/g,
    whyRisk: '不定时工作制必须经过人社部门正式行政审批（不是公司自己写进合同就算数！）。强迫写“自愿加班不给钱不调休”是典型无效霸王条款。',
    lawRef: '《劳动法》第 44 条：法定加班须依法支付 150% / 200% / 300% 加班费（休息日可先安排同等调休）',
    afterClause: '本岗位执行标准工时制（或经人社部门审批的工时制度）；经审批的加班依法安排同等时长调休或按法定标准支付加班工资。',
    scripts: {
      gentle: '看到第二条写着周末加班不给加班费也不调休，请问咱们团队平时周末加班多吗？正常情况是不是还是可以申请调休的，合同里能不能按标准工时制写规范一点？',
      professional: '不定时工作制需经人社部门审批，且“自愿奉献免除加班费及调休”与《劳动法》第 44 条冲突。建议改为标准工时制并明确加班调休/补偿规则。',
      firm: '我配合业务冲刺没问题，但“不给加班费也不给调休”的条款我没法签，请修改为依法安排调休或支付加班费。',
    },
  },
  {
    id: 'emp-unilateral-transfer',
    category: 'employment',
    severity: 'high',
    tag: '单方调岗降薪',
    title: '公司可“无条件单方调岗、跨省调动及降薪”，否则按旷工辞退',
    pattern: /(单方面?调整[^。\n；;]{0,30}(?:岗位|地点|薪资)|跨省派遣[^。\n；;]{0,20}无条件服从|否则按旷工[^。\n；;]{0,18}不支付经济补偿)/g,
    whyRisk: '这是最常见的“合法逼人主动离职、省掉 N+1 赔偿”的利器——把你从上海调去外地或调去降薪闲职，你不去就按旷工 0 赔偿开除。',
    lawRef: '《劳动合同法》第 35 条：变更劳动合同（岗位、地点、薪酬）应当经用人单位与劳动者协商一致并采用书面形式',
    afterClause: '乙方工作地点明确为上海市；甲方因经营需要调整乙方岗位、跨市工作地点或薪资标准的，须与乙方协商一致并书面确认，不得单方降薪或以跨省调动作为解除理由。',
    scripts: {
      gentle: '第三条写着可以全国跨省派遣并单方调薪，我家里和生活都在上海，实在没办法跨省异地调动。咱们能不能把工作地点写死在“上海市”，调岗调薪需双方协商一致呀？',
      professional: '依据《劳动合同法》第 35 条，变更工作地点、岗位及薪酬须经双方协商一致。请将工作地点限定为上海市，并删除“单方调薪及无条件跨省服从”表述。',
      firm: '我只接受工作地点在上海且薪酬岗位变更须协商一致，单方调岗降薪和跨省派遣条款必须修改，否则没法入职。',
    },
  },
  {
    id: 'emp-noncompete-trap',
    category: 'employment',
    severity: 'high',
    tag: '天价霸王竞业',
    title: '竞业范围过宽 + 补偿金称“已含在工资中” + 天价违约金',
    pattern: /(竞业限制(?:经济)?补偿金已包含在[^。\n；;]{0,25}工资中|不得在全国范围内入职任何[^。\n；;]{0,35}企业|竞业[^。\n；;]{0,80}违约金[^。\n；;]{0,20}(?:[5-9]0\s*万|\d{3,}\s*万))/g,
    whyRisk: '① 法律明确规定竞业补偿必须在**离职后按月另行支付**，写“已含在在职工资里”属于典型坑人套路；② 限制全行业等于离职后 2 年彻底失业；③ 100 万违约金远超普通员工承受力！',
    lawRef: '《劳动合同法》第 23–24 条及最高法司法解释：竞业人员限于高管、高技和其他负有保密义务人员；须在离职后按月给付经济补偿（一般不低于离职前 12 个月平均工资的 30%）',
    afterClause: '删除全员竞业条款；若岗位确需约定竞业限制，须明确限定在 5–10 家直接竞争对手清单、期限不超过 12 个月、离职后甲方按月另行支付不低于离职前 12 个月均薪 30%–50% 的补偿金（连续 3 个月未付自动解除），且违约金不超过已收补偿金的 2 倍。',
    scripts: {
      gentle: 'HR 您好，看到第四条竞业限制覆盖了整个互联网/科技行业，违约金高达 100 万且离职不另发补偿金。我这边属于常规岗位，这份竞业条款能不能直接取消掉呀？',
      professional: '根据最高法司法解释，竞业补偿必须在离职后按月单独发放，不能折入在职工资；且全行业禁业与 100 万违约金严重失衡。建议删除竞业条款，或限定具体竞品名单、明确离职后按月支付 30%+ 补偿并将违约金降至合理倍数。',
      firm: '这种“离职不给补偿、封杀全行业、违约赔 100 万”的竞业条款绝对不能签，必须取消或改成明确竞品白名单+离职后按月给补偿+合理违约金。',
    },
  },

  // ===================== 3. PROJECT (装修 / 预付卡 / 外包接单) =====================
  {
    id: 'proj-earnest-deposit',
    category: 'project',
    severity: 'high',
    tag: '定金超 20% 红线',
    title: '约定超高比例“不可退定金”（超过合同总额 20%）或开工前付至 80%',
    pattern: /((?:2[5-9]|[3-9]\d)%\s*(?:（[^）]+）)?\s*(?:作为)?(?:不可退还)?定金|不可退还定金|开工前支付至\s*(?:7\d|8\d|9\d|100)%)/g,
    whyRisk: '① 《民法典》规定定金上限不得超过主合同标的额的 **20%**，超过部分不产生定金效力；② 刚开工就付 80% 工程款，一旦施工烂尾或偷工减料，甲方彻底失去筹码。',
    lawRef: '《民法典》第 586 条：定金的数额不得超过主合同标的额的 20%，超过部分不产生定金的效力',
    afterClause: '付款按施工节点分期支付：签约首付 20%（写明为可退“订金”或依法不超过 20%）、水电验收合格付 30%、泥木验收合格付 30%、油漆安装验收付 15%，留存 5% 尾款于竣工总验收合格并交付保修卡后支付。',
    scripts: {
      gentle: '王经理您好，我看合同签约就要交 35% 不可退定金、开工前付到 80%，资金押得有点太重了。咱们按行业标准分 4 个节点验收合格再付款，留 5%–10% 尾款竣工验收后再结，这样大家合作更顺畅～',
      professional: '依据《民法典》第 586 条，定金不得超过合同总额 20%。请将“35% 不可退定金”及“开工前付至 80%”调整为分阶段验收后付款模式，并保留至少 5% 竣工尾款。',
      firm: '开工前就付 80% 和 35% 不可退定金我绝对接受不了，必须按“签约 20% → 水电验收 30% → 泥木验收 30% → 竣工验收 15% → 质保尾款 5%”来签。',
    },
  },
  {
    id: 'proj-open-addons',
    category: 'project',
    severity: 'high',
    tag: '开口增项无底洞',
    title: '“开口预算 / 增项不设上限”且口头通知即算同意加价',
    pattern: /(开口(?:预算)?合同|增项(?:金额)?不设上限|(?:微信或)?口头告知即视为(?:甲方)?同意(?:追加)?付款)/g,
    whyRisk: '装修行业头号宰客套路：先报 15 万低价诱你签约，进场后水电找平各种疯狂增项到 25 万，还凭工长一句口头通知让你买单。',
    lawRef: '《民法典》及上海市住宅装饰装修示范合同：工程变更与增项须经双方书面签字确认报价后方可施工',
    afterClause: '本合同为闭口包干价（甲方主动提出的新增项目除外），因乙方漏算产生的常规工艺不再加价；任何增项必须提前出具书面报价单并经甲方亲笔签字确认，且非甲方主动变更导致的增项总额不得超过合同总价的 5%。',
    scripts: {
      gentle: '装修最怕超预算，看到第二条写着增项不设上限、口头告知就算同意，我心里真没底。咱们写成“非我主动加项，增项封顶不超过总价 5%，且所有增项必须我书面签字报价才算”，行吗？',
      professional: '请将开口合同改为闭口或半闭口约定：乙方漏项不加价，非甲方主动需求的增项上限控制在合同总价 5% 以内，且未经甲方书面签字确认的口头增项一律无效。',
      firm: '没有“增项 ≤5% 上限”和“书面签字才生效”这两条硬约束，装修预算根本控不住，必须改完再签。',
    },
  },
  {
    id: 'proj-vague-materials',
    category: 'project',
    severity: 'high',
    tag: '以次充好风险',
    title: '材料写“一线品牌 / 同等档次”，未锁定具体品牌与型号',
    pattern: /(一线(?:知名)?品牌|同等档次(?:产品)?|根据仓库库存调配|不另列品牌清单)/g,
    whyRisk: '“同等档次”“库存调配”就是给施工方偷换杂牌、低环保等级材料的合法通行证，装完甲醛超标都没法按合同索赔。',
    lawRef: '《民法典》第 511 条：质量要求不明确的极易引发举证困难',
    afterClause: '所有主材及辅材（电线、水管、板材、乳胶漆、防水等）必须以《材料品牌型号及环保等级明细表》作为本合同附件，未经甲方书面同意不得更换；若发现偷换品牌，乙方须无偿返工并按该项材料款 2 倍赔偿。',
    scripts: {
      gentle: '麻烦把咱们用的电线、水管、板材和油漆的品牌、型号、环保等级列个明细表附在合同后面呗，这样家里住着放心，后面验收咱们也好核对。',
      professional: '“一线品牌或同等档次”过于模糊，请删除“按库存调配”表述，并附上详尽的《主辅材品牌型号与国标环保等级清单》作为合同附件。',
      firm: '所有材料必须白纸黑字写明具体品牌、系列型号和环保标准附进合同，不能写“同等档次”，不然没法验收。',
    },
  },
  {
    id: 'proj-delay-exempt',
    category: 'project',
    severity: 'warn',
    tag: '逾期零成本',
    title: '工期无限自动顺延，承包方逾期不承担任何违约责任',
    pattern: /(工期自动顺延[^。\n；;]{0,25}不承担任何(?:逾期)?违约责任|不承担任何逾期)/g,
    whyRisk: '材料缺货、交叉施工本就是装修公司管理责任，全部自动免责会导致原本 75 天的装修硬生生拖成半年，多花好几个月在外租房的钱。',
    lawRef: '《民法典》第 577 条：当事人一方不履行或延迟履行合同义务的，应当承担违约责任',
    afterClause: '除不可抗力或甲方书面变更导致的延期外，乙方自身调度或材料缺货不得顺延工期；每逾期一日，乙方须按合同总价的 0.1%（或每日 200 元）向甲方支付逾期违约金。',
    scripts: {
      gentle: '我在外面租着房等装修入住呢，如果拖太久房租成本压力很大。咱们把材料缺货这种内部原因去掉，写一个每天 150–200 元的逾期违约金互相督促一下进度吧？',
      professional: '材料供应与施工调度属于承包方可控风险，不应免责。请明确非甲方原因逾期每日按合同总额 0.1% 支付违约金，逾期超过 30 日甲方有权解约。',
      firm: '逾期完全免责等于没有工期约束，必须写清楚非甲方原因延期按日赔付违约金。',
    },
  },
  {
    id: 'proj-self-acceptance',
    category: 'project',
    severity: 'high',
    tag: '霸王验收',
    title: '由乙方单方内部验收，或甲方 3 日未到场即默认合格',
    pattern: /(内部质检员验收合格即视为|逾期\s*[1-3]\s*[日天]未到场视为默认验收)/g,
    whyRisk: '施工方“既当运动员又当裁判员”，随便自己勾一下合格就逼你付尾款，后期空鼓漏水投诉无门。',
    lawRef: '《民法典》第 799 条：建设工程竣工后，发包人应当根据施工图纸及国家验收规范及时验收',
    afterClause: '各阶段及竣工验收须由甲方（或甲方委托的第三方监理）依照国家住宅装饰装修验收标准现场核验并签字确认；发现不合格项乙方须在 7 日内免费整改直至复验通过。',
    scripts: {
      gentle: '验收这块还是由我本人或者请个第三方验房师一起到场签字为准吧，3 天太赶了有时候出差赶不回来，咱们改成提前 3 天预约、7 天内完成现场验收。',
      professional: '验收标准应以国家住宅装修规范及甲方书面签字为准，请删除“乙方内部质检即交付”与“3 日默认通过”条款。',
      firm: '不能由你们自己内部验收算数，必须以我方或第三方监理签字验收合格为付款前提。',
    },
  },
  {
    id: 'proj-prepaid-no-refund',
    category: 'project',
    severity: 'high',
    tag: '预付退费霸王条款',
    title: '中途退单“预付款全不退”且另扣 30% 以上违约金',
    pattern: /(预付款(?:均)?不予退还|一经售出概不退(?:换|款)|扣除[^。\n；;]{0,16}(?:30%|40%|50%)[^。\n；;]{0,16}(?:违约金|手续费))/g,
    whyRisk: '预付卡/健身/教培/装修合同里写“概不退款”“预付款全扣”，即便对方服务极差你也没法止损，涉嫌无效格式条款。',
    lawRef: '《消费者权益保护法实施条例》第 22 条 & 最高法预付式消费司法解释：收款不退、丢卡不补、限制转卡等霸王条款无效',
    afterClause: '如因乙方违约或质量不达标解约，乙方应全额退还未消耗款项并赔偿损失；如因甲方原因协商解约，按已实际发生的合理成本据实结算，退还剩余预付款（扣除合理违约金不超过未履约部分的 10%）。',
    scripts: {
      gentle: '第三条写着中途解约全部预付款都不退还要再扣 30%，这也太重啦。咱们按实际干了多少活结算、未施工部分原路退还，这样更合理。',
      professional: '根据预付式消费相关司法解释，“预付款一律不退”属于无效格式条款。请改为按已完成工程/服务进度据实核算，退还剩余未履约款项。',
      firm: '全部预付款不退还再扣 30% 违约金明显不合理，必须写清按实际完成进度结算并退还余款。',
    },
  },
  {
    id: 'proj-unlimited-revision-ip',
    category: 'project',
    severity: 'warn',
    tag: '外包返工 / 版权风险',
    title: '外包条款含“无限次免费修改”或“不移交源文件与版权”',
    pattern: /(不限次数修改|无限次(?:免费)?修改|直至(?:甲方)?满意为止|源文件(?:及版权)?(?:归属)?不予移交)/g,
    whyRisk: '对乙方（自由职业者）来说，“无限次改到满意”会陷入无止境白嫖返工；对甲方（发包方）来说，“不移交源文件与版权”会导致花钱买的设计以后没法商用或二次修改。',
    lawRef: '《著作权法》第 19 条：委托作品著作权归属由合同约定；未约定的归受托人',
    afterClause: '每个阶段包含最多 2–3 轮集中修改，超出轮次按书面补充报价计费；甲方付清全部合同款项后，乙方交付可编辑源文件并将对应商业使用权/著作权转移给甲方。',
    scripts: {
      gentle: '设计外包这块咱们把修改轮次（比如定稿前免费改 3 轮）和付清尾款后交付源文件及商用版权一起写清楚，对双方都省心！',
      professional: '建议明确验收标准与修改上限（如 3 轮以内），并约定尾款结清后交付可编辑源文件及对应知识产权归属，避免后续版权争议。',
      firm: '外包条款必须写清楚修改次数上限和结款后的源文件/版权归属，不能留这种模糊口子。',
    },
  },
]

const MISSING_CHECKS: MissingSpec[] = [
  // Rent missing protections
  {
    id: 'miss-rent-deposit-deadline',
    category: 'rent',
    severity: 'high',
    title: '缺失「退租后明确押金退还时限」',
    presentPattern: /(押金[^。\n；;]{0,25}(?:[1-7一二三四五六七]\s*(?:个)?(?:工作)?[日天]|当日|当天)[^。\n；;]{0,12}退)/,
    whyMissingMatters: '合同没写清楚退租后几天内退押金，房东/二房东往往会以“财务审批”“等下家入住”为由无限期拖延。',
    suggestedAddition: '补充条款：租期届满或合法解约，乙方结清应承担水电燃气费并交还钥匙后，甲方须于 5 个工作日内将押金无息原路退还乙方；逾期未退的，每逾期一日按应付金额 0.5% 支付滞纳金。',
    lawRef: '《民法典》第 511 条：履行期限不明确的易导致拖延扯皮',
    scripts: {
      gentle: '房东您好，合同里没写退租后几天退押金，咱们在补充条款里加一句“交房结清水电后 5 个工作日内原路退还押金”好吗？',
      professional: '请在补充协议中明确押金退还的具体期限（建议交还钥匙后 5 个工作日内）及逾期退还违约责任。',
      firm: '必须白纸黑字写死“验房交钥匙后 5 个工作日内退押金”，不写明确期限我没法放心交押金。',
    },
  },
  {
    id: 'miss-rent-handover-list',
    category: 'rent',
    severity: 'warn',
    title: '缺失「入户家电清单与水电表底数交割约定」',
    presentPattern: /(交割清单|设施清单|家具清单|水电表底数|表显读数)/,
    whyMissingMatters: '没有入户清单和表底数，退租时极易被强加前任租客留下的水电欠费或老旧破损。',
    suggestedAddition: '补充条款：双方于交房当日共同签署《房屋交割与设施清单》，记录水、电、燃气表初始底数及家电家具现状；入住前产生的全部欠费由甲方结清。',
    lawRef: '上海市住宅租赁示范合同核心附件',
    scripts: {
      gentle: '交房那天咱们一起填个简单的家电和水电表底数交割单附在合同后面吧，免得以后大家都记混了。',
      professional: '建议补充《房屋设施与水电表底数交割清单》作为合同附件，并写明入住前历史费用由出租方结清。',
      firm: '入住必须签水电底数和家具现状交割单并附在合同后，避免退房扯皮。',
    },
  },
  {
    id: 'miss-rent-sublet-right',
    category: 'rent',
    severity: 'warn',
    title: '缺失「提前退租可转租免违约」弹性通道',
    presentPattern: /(允许(?:乙方)?转租|协助转租|找到(?:新)?承租人[^。\n；;]{0,18}退还押金)/,
    whyMissingMatters: '工作变动或公司裁员时有发生，如果合同没写清楚可协商转租，提前搬离就只能硬吃押金损失。',
    suggestedAddition: '补充条款：如乙方因工作变动等原因需提前退租，经甲方同意可由乙方自行寻找符合条件的新租客承接原租约（甲方不得无正当理由拒绝），完成交接后甲方全额退还乙方押金，不另收违约金。',
    lawRef: '常见上海租客避坑标准补充条款',
    scripts: {
      gentle: '我打算长租的，但以防万一将来公司业务调整要换地方，能不能加一条“若我帮您找到靠谱下家无缝衔接，押金正常退我”呀？',
      professional: '建议补充弹性转租条款：若乙方因不可抗工作变动需提前退租并成功推荐合格新租客无缝衔接，甲方退还全额押金。',
      firm: '麻烦加上允许寻下家转租衔接退押金的条款，这样万一有变动对您也没空置损失。',
    },
  },
  {
    id: 'miss-rent-entry-privacy',
    category: 'rent',
    severity: 'warn',
    title: '缺失「租期内房东/中介不得擅自入室」隐私保护条款',
    presentPattern: /(未经乙方同意不得(?:擅自)?进入|提前\s*(?:24|48)?\s*小时通知[^。\n；;]{0,15}看房|居住安宁)/,
    whyMissingMatters: '不少中介或二房东留有备用钥匙，在租客不在家时擅自开门带人看房，存在极大安全与隐私隐患。',
    suggestedAddition: '补充条款：租赁期内未经乙方事先同意，甲方及中介不得擅自进入房屋或带人看房；租期届满前 30 日内需看房的，须至少提前 24 小时征得乙方同意并在乙方在场时进行。',
    lawRef: '《民法典》第 1032 条：自然人享有隐私权，住宅安宁受法律保护',
    scripts: {
      gentle: '女生/独居比较看重隐私安全，咱们合同里加一句“未经我同意房东和中介不擅自进屋，到期前看房提前一天约我时间”，可以吗？',
      professional: '为保障承租人居住隐私权，建议补充“未经乙方书面同意，甲方及委托人不得擅自入室；期满看房须提前 24 小时预约”。',
      firm: '租期内禁止未经允许擅自开门入室，这条必须写进补充条款里。',
    },
  },

  // Employment missing protections
  {
    id: 'miss-emp-payday',
    category: 'employment',
    severity: 'high',
    title: '缺失「明确发薪日与全额发放方式」',
    presentPattern: /(每月\s*\d{1,2}\s*[日号][^。\n；;]{0,15}发放|发薪日|银行转账(?:方式)?发放)/,
    whyMissingMatters: '不写明每月几号发薪，公司拖延到月底甚至隔月发薪时很难第一时间认定构成“拖欠工资”。',
    suggestedAddition: '补充条款：甲方应于每月 10 日（遇节假日提前至最近工作日）以银行转账方式足额发放上月工资，并提供明细工资条。',
    lawRef: '《工资支付暂行规定》第 7 条：工资必须在用人单位与劳动者约定的日期支付',
    scripts: {
      gentle: 'HR 您好，合同里没看到具体的每月发薪日期，请问咱们公司是每月几号发薪呀？麻烦顺手补写进合同里～',
      professional: '建议在薪酬条款中明确每月固定发薪日（遇法定节假日提前）及工资明细单提供方式。',
      firm: '劳动合同必须写明具体发薪日期，请补充后再签。',
    },
  },
  {
    id: 'miss-emp-work-location',
    category: 'employment',
    severity: 'warn',
    title: '缺失「明确具体的办公城市与固定工作地点」',
    presentPattern: /(工作地点为上海市|办公地址[：:]\s*上海市)/,
    whyMissingMatters: '只写“全国”或“根据公司安排”，以后公司想裁员时可能直接发一纸调令把你派去外地逼你自己离职。',
    suggestedAddition: '补充条款：乙方固定工作地点为上海市 XX 区（如因公司整体搬迁超出本市范围，双方协商一致变更，协商不成的依法支付经济补偿）。',
    lawRef: '《劳动合同法》第 17 条：工作地点属于劳动合同必备条款',
    scripts: {
      gentle: '看到工作地点没有明确写上海市具体办公区，麻烦帮我把上海办公地址写清楚哈。',
      professional: '依据《劳动合同法》第 17 条，工作地点属必备条款，请明确写为“上海市”。',
      firm: '工作地点需要明确落到上海市，不能留空或写全国调配。',
    },
  },
  {
    id: 'miss-emp-copy',
    category: 'employment',
    severity: 'warn',
    title: '缺失「劳动合同一式两份、员工留存一份」条款',
    presentPattern: /(一式(?:两|二|2)份[^。\n；;]{0,20}(?:各执一份|员工(?:留存)?一份))/,
    whyMissingMatters: '部分不规范企业让员工签字后把两份合同全收走“盖章”，此后不再退还，一旦劳动仲裁员工连合同原件都没有！',
    suggestedAddition: '补充条款：本合同一式两份，甲乙双方各执一份，甲方须于双方签字盖章后 5 个工作日内将加盖公章的原件交付乙方留存。',
    lawRef: '《劳动合同法》第 16 条：劳动合同文本由用人单位和劳动者各执一份',
    scripts: {
      gentle: '签完之后大概几天能拿到盖好公章的个人留存联呀？麻烦在末尾加上“一式两份，双方各执一份”。',
      professional: '依据《劳动合同法》第 16 条，请明确本合同一式两份，双方各执一份原件。',
      firm: '合同必须一式两份，我需要留存盖好公章的个人原件。',
    },
  },

  // Project / Renovation / Prepaid missing protections
  {
    id: 'miss-proj-warranty',
    category: 'project',
    severity: 'high',
    title: '缺失「法定质保期限与防水 5 年保修约定」',
    presentPattern: /(保修期|质保期[^。\n；;]{0,20}[25二五]\s*年|防水[^。\n；;]{0,15}5\s*年)/,
    whyMissingMatters: '装修入住第一年往往没事，第二年卫生间渗水、墙面开裂最常见。不写清法定最低保修期，售后极易扯皮收高价上门费。',
    suggestedAddition: '补充条款：自竣工验收合格之日起，常规装修项目免费保修 2 年，有防水要求的厨房、卫生间及防渗漏工程免费保修 5 年；报修后 48 小时内上门处理。',
    lawRef: '住建部《住宅室内装饰装修管理办法》第 32 条：最低保修期为 2 年，防渗漏工程为 5 年',
    scripts: {
      gentle: '合同里还没写售后保修年限呢，按国家规定基础装修 2 年、厨卫防水 5 年免费质保，咱们把保修条款补进合同里呗。',
      professional: '请依据《住宅室内装饰装修管理办法》第 32 条补充质保条款：基础工程保修 2 年，防水防渗漏保修 5 年，并注明响应时限。',
      firm: '必须写明基础 2 年、防水 5 年的免费保修条款并给正规保修卡。',
    },
  },
  {
    id: 'miss-proj-env-test',
    category: 'project',
    severity: 'warn',
    title: '缺失「竣工室内空气/甲醛环保达标承诺」',
    presentPattern: /(甲醛|空气质量|GB\s*50325|环保检测|有害物质限量)/,
    whyMissingMatters: '全包或半包使用劣质胶水/板材导致甲醛超标是装修最大健康隐患，合同没写环保国标兜底就很难追责。',
    suggestedAddition: '补充条款：由乙方提供的全部主辅材须符合国家最新民用建筑室内环境污染控制标准（GB 50325），竣工交付后若经 CMA 资质机构检测甲醛/TVOC 超标，由乙方全额承担检测费及治理返工责任。',
    lawRef: '《民用建筑工程室内环境污染控制标准》（GB 50325）',
    scripts: {
      gentle: '家里装修最担心甲醛问题，咱们加一句“乙方供材符合国标 GB 50325，若检测超标由乙方负责治理”吧，这样更踏实。',
      professional: '建议补充环保达标验收条款，明确乙方供材导致的室内空气污染物超标由乙方承担检测及治理费用。',
      firm: '环保达标是底线，必须把 GB 50325 空气质量达标和超标整改责任写进合同。',
    },
  },
  {
    id: 'miss-proj-invoice',
    category: 'project',
    severity: 'warn',
    title: '缺失「正规发票开具与尾款留存约定」',
    presentPattern: /(正规发票|增值税(?:普通|专用)?发票|留存\s*(?:5%|10%)\s*(?:作为)?尾款)/,
    whyMissingMatters: '收款不开发票且完工前全额结清，出现质量纠纷或售后跑路时既难维权也无制约抓手。',
    suggestedAddition: '补充条款：乙方每笔收款均应出具盖章收据或正规增值税发票，且合同总价 5%–10% 作为验收尾款于竣工验收合格满 7 日且无整改项后支付。',
    lawRef: '常见高客单服务交易避坑标准',
    scripts: {
      gentle: '咱们把付款节点留 5% 尾款到验收完结清，另外每笔款项给我开个正规收据/发票哈。',
      professional: '请补充正规发票开具义务，并预留 5%–10% 合同款作为最终验收合格后的尾款。',
      firm: '必须留至少 5% 尾款至验收合格后付，并写明开具正规发票。',
    },
  },
]

function extractMetrics(category: ContractCategory, text: string): MetricSummary[] {
  const metrics: MetricSummary[] = []
  if (category === 'rent') {
    const rentMatch = text.match(/月租金[^0-9]{0,12}(\d{1,2},?\d{3}|\d{4,5})\s*元/)
    if (rentMatch) {
      metrics.push({ label: '识别月租', value: `¥${rentMatch[1]}/月`, status: 'ok', detail: '可与住好房上海 16 区均价核对' })
    }
    const depositMatch = text.match(/(押[一二两三四1234]付[一二三六1236]|押[一二两三四1234])/)
    if (depositMatch) {
      const high = /押[二两三四234]/.test(depositMatch[1])
      metrics.push({
        label: '押付方式',
        value: depositMatch[1],
        status: high ? 'high' : 'ok',
        detail: high ? '超出常规押一红线' : '符合常规押一标准',
      })
    }
    const elecMatch = text.match(/电费\s*([0-2]\.\d{1,2})\s*元/)
    if (elecMatch) {
      const rate = Number(elecMatch[1])
      metrics.push({
        label: '合同电价',
        value: `${elecMatch[1]} 元/度`,
        status: rate > 0.7 ? 'warn' : 'ok',
        detail: rate > 0.7 ? '高于上海民电（~0.61元）' : '接近民电标准',
      })
    }
  } else if (category === 'employment') {
    const probMatch = text.match(/试用期[^0-9一二三四五六]{0,8}([1-9一二三四五六])\s*个月/)
    if (probMatch) {
      const val = probMatch[1]
      const over = /合同期限[^。\n]{0,18}[1一2二]\s*年/.test(text) && /[3-9三四五六]/.test(val)
      metrics.push({
        label: '试用期',
        value: `${val} 个月`,
        status: over ? 'high' : 'ok',
        detail: over ? '超过 1–2 年合同法定 2 个月上限' : '请核对是否匹配合同总期限',
      })
    }
    const ratioMatch = text.match(/试用期[^。\n；;]{0,20}(\d{2,3})%/)
    if (ratioMatch) {
      const pct = Number(ratioMatch[1])
      metrics.push({
        label: '试用期薪资',
        value: `${pct}%`,
        status: pct < 80 ? 'high' : pct < 100 ? 'warn' : 'ok',
        detail: pct < 80 ? '低于法定 80% 底线！' : pct < 100 ? '合法但可争取不打折' : '试用期全薪',
      })
    }
    const ncMatch = text.match(/竞业[^。\n；;]{0,60}(\d{1,4}\s*万)/)
    if (ncMatch) {
      metrics.push({ label: '竞业违约金', value: ncMatch[1], status: 'high', detail: '需严审补偿金与竞品范围' })
    }
  } else {
    const totalMatch = text.match(/(?:总价|预算)[^0-9]{0,12}(\d{1,3}(?:,\d{3})+|\d{4,7})\s*元/)
    if (totalMatch) {
      metrics.push({ label: '合同标的', value: `¥${totalMatch[1]}`, status: 'ok', detail: '建议核验闭口报价明细' })
    }
    const depPct = text.match(/(\d{2})%\s*(?:（[^）]+）)?\s*(?:作为)?(?:不可退还)?定金/)
    if (depPct) {
      const pct = Number(depPct[1])
      metrics.push({
        label: '定金比例',
        value: `${pct}%`,
        status: pct > 20 ? 'high' : 'ok',
        detail: pct > 20 ? '超过《民法典》20% 法定上限' : '在 20% 法定范围内',
      })
    }
  }
  return metrics
}

function extractSentence(text: string, start: number, end: number): string {
  const delimiters = ['\n', '。', '；', ';']
  let s = 0
  for (const d of delimiters) {
    const idx = text.lastIndexOf(d, start)
    if (idx !== -1 && idx + 1 > s) s = idx + 1
  }
  let e = text.length
  for (const d of delimiters) {
    const idx = text.indexOf(d, end)
    if (idx !== -1 && idx < e) e = idx + 1
  }
  return text.slice(s, e).trim().slice(0, 180)
}

export function detectCategory(text: string): ContractCategory {
  const rentHits = (text.match(/出租方|承租方|月租金|押金|退租|房东|水电|转租|居住证/g) || []).length
  const empHits = (text.match(/劳动合同|试用期|录用通知|用人单位|五险一金|竞业限制|年终奖|加班费|调岗/g) || []).length
  const projHits = (text.match(/装修|工程款|增项|竣工|发包方|承包方|定金|预付款|源文件|工期/g) || []).length
  if (empHits >= rentHits && empHits >= projHits && empHits > 0) return 'employment'
  if (projHits >= rentHits && projHits > empHits && projHits > 0) return 'project'
  return 'rent'
}

export function buildSupplementMarkdown(
  title: string,
  category: ContractCategory,
  findings: RiskFinding[],
  missing: MissingClauseFinding[],
): string {
  const categoryName =
    category === 'rent' ? '租房合同' : category === 'employment' ? '劳动合同 / Offer' : '装修 / 预付 / 外包合同'
  const lines = [
    `# ${title || categoryName} · 签前修改与《补充协议》条款清单`,
    '',
    `> 由 **SignGuard 签前排雷** 自动生成。请打印或复制发送给对方确认并作为原合同附件签署。本清单仅作签前风险自查与沟通参考，不构成正式法律意见。`,
    '',
  ]

  if (findings.length > 0) {
    lines.push(`## 一、建议修改的原合同风险条款（共 ${findings.length} 项）`, '')
    findings.forEach((f, idx) => {
      lines.push(
        `### ${idx + 1}. [${f.severity === 'high' ? '高危必改' : '注意协商'}] ${f.title}`,
        `- **原条款摘录**：${f.beforeClause}`,
        `- **建议修改为**：${f.afterClause}`,
        `- **参考依据**：${f.lawRef}`,
        `- **可直接复制给对方的温和话术**：${f.scripts.gentle}`,
        '',
      )
    })
  }

  if (missing.length > 0) {
    lines.push(`## 二、建议新增的《补充协议》保护条款（共 ${missing.length} 项）`, '')
    missing.forEach((m, idx) => {
      lines.push(
        `### ${idx + 1}. ${m.title}`,
        `- **建议补充原文**：${m.suggestedAddition}`,
        `- **为什么必须加**：${m.whyMissingMatters}`,
        '',
      )
    })
  }

  if (findings.length === 0 && missing.length === 0) {
    lines.push('当前未命中内置高危陷阱规则，建议仍结合自身核心口头承诺（价格、交付日期、退费方式）逐条核对后再签字。')
  }

  return lines.join('\n')
}

export function runDeterministicAudit(
  text: string,
  category: ContractCategory,
  title = '',
): AuditReport {
  const cleanText = text.trim()
  const findings: RiskFinding[] = []
  const usedRuleIds = new Set<string>()

  if (cleanText.length >= 12) {
    for (const rule of RULES) {
      if (rule.category !== category) continue
      rule.pattern.lastIndex = 0
      const match = rule.pattern.exec(cleanText)
      if (!match) continue
      if (rule.validate && !rule.validate(match, cleanText)) continue
      if (usedRuleIds.has(rule.id)) continue
      usedRuleIds.add(rule.id)

      const start = match.index
      const end = start + match[0].length
      findings.push({
        id: `${rule.id}-${start}`,
        ruleId: rule.id,
        severity: rule.severity,
        tag: rule.tag,
        title: rule.title,
        matchedText: match[0],
        start,
        end,
        whyRisk: rule.whyRisk,
        lawRef: rule.lawRef,
        beforeClause: extractSentence(cleanText, start, end),
        afterClause: rule.afterClause,
        scripts: rule.scripts,
      })
    }
  }

  // Sort high severity first, then position in text
  findings.sort((a, b) => {
    const rank = { high: 0, warn: 1, info: 2 }
    return rank[a.severity] - rank[b.severity] || a.start - b.start
  })

  const missingClauses: MissingClauseFinding[] = []
  if (cleanText.length >= 40) {
    for (const check of MISSING_CHECKS) {
      if (check.category !== category) continue
      if (!check.presentPattern.test(cleanText)) {
        missingClauses.push({
          id: check.id,
          severity: check.severity,
          title: check.title,
          whyMissingMatters: check.whyMissingMatters,
          suggestedAddition: check.suggestedAddition,
          lawRef: check.lawRef,
          scripts: check.scripts,
        })
      }
    }
  }

  const highCount = findings.filter(f => f.severity === 'high').length
  const warnCount = findings.filter(f => f.severity === 'warn').length
  const missingHigh = missingClauses.filter(m => m.severity === 'high').length
  const missingWarn = missingClauses.filter(m => m.severity === 'warn').length

  const penalty = highCount * 14 + warnCount * 6 + missingHigh * 7 + missingWarn * 3
  const score = cleanText.length < 12 ? 100 : Math.max(8, Math.min(100, 100 - penalty))

  const verdict: AuditReport['verdict'] =
    score < 45
      ? '高危勿直接签'
      : score < 70
        ? '建议修改后再签'
        : score < 88
          ? '风险可控可补录'
          : '整体较规范'

  const metrics = extractMetrics(category, cleanText)
  const supplementMarkdown = buildSupplementMarkdown(title, category, findings, missingClauses)

  return {
    category,
    score,
    verdict,
    charCount: cleanText.length,
    highCount,
    warnCount,
    missingCount: missingClauses.length,
    metrics,
    findings,
    missingClauses,
    supplementMarkdown,
    generatedAt: new Date().toISOString(),
  }
}
