# SignGuard 签前排雷 · 合同避坑体检实验室

签前排雷是一款独立的合同自查小程序。粘贴或导入合同后，浏览器可立即脱敏、扫描风险条款并生成修改建议。需要复核复杂条款时，可将脱敏正文发给 Workers AI 深度精审，也可登录后将报告保存到 D1 云端档案库。

- Cloudflare Workers 主站地址见 [部署配置中的 `APP_PUBLIC_URL`](./wrangler.jsonc)。
- **GitHub Pages 镜像**：https://qq1605897218-bot.github.io/signguard-lab/

## 三大核心场景

1. **租房合同排雷**可识别高额押金、提前退租重复扣款、维修责任转嫁、商水商电加价、静默续约和异常滞纳金等条款，并提示缺少的押金返还、房屋交割等约定。
2. **劳动合同 / Offer / 竞业协议排雷**：核验合同期与试用期法定上限匹配（如 1 年合同配 6 个月试用期直接标红）、试用期低于 80% 薪资底线、试用期不缴公积金/最低基数社保、低底薪+可随时主观取消浮动绩效、年终奖裁员清零、变相无偿加班、单方跨省调岗降薪、以及“补偿已含在工资里+全行业禁业+天价违约金”霸王竞业条款。
3. **装修 / 预付卡 / 外包接单合同排雷**：核验定金超《民法典》20% 上限、开工前付至 80%、开口预算增项无上限、一线品牌/同等档次模糊材料、工期逾期免责、内部单方验收、预付卡概不退费、外包无限返工与源文件版权陷阱，并核对基础 2 年 / 防水 5 年法定质保与甲醛国标环保条款。

## 核心能力

- 可粘贴正文，体验三类内置合同样本，或在浏览器内解析 `.txt / .md / .docx / .pdf`。拍照 OCR 支持最多五页，按选择顺序将照片发往 Workers AI，识别结果带页码拼入正文。
- 默认宽度为 430px，可用顶栏切换为 1320px 桌面工作台。报告操作区和顶栏菜单均可导出 2× PNG 长图。
- **本地一键隐私脱敏**：在浏览器本地自动识别并打码 18 位身份证号、手机号、银行卡号、邮箱、当事人姓名与具体门牌室号，AI 深度精审与 D1 云端存档严格只发送脱敏文本。
- **高亮原文联动 + Diff 对比 + 微信谈判话术**：每条风险支持点击高亮定位原文，提供「原条款 vs 建议修改」对比与 `温和商量版 / 专业规范版 / 底线原则版` 3 套微信沟通话术，一键导出《补充协议》Markdown 清单。
- **签后履约守护 + Cloudflare D1 档案库**：内置交割留证清单、退租/押金/试用期关键日期倒计时，支持账号登录存档与生成只读分享链接（`?share=<slug>`）发给家人或懂法朋友复核。

## 本地运行与部署

```powershell
npm.cmd ci
npm.cmd run dev
```

可在 Windows PowerShell 中运行以下四项验证。

```powershell
npx.cmd tsc --noEmit
npx.cmd tsc -p tsconfig.worker.json
npm.cmd run build
node scripts/verify-signguard.mjs
```

### Cloudflare Workers + D1 + Workers AI 部署

```bash
npx wrangler d1 execute signguard-lab-db --remote --file=migrations/0001_init.sql
npm run cf:deploy
```

### 可选增强配置（Worker Secrets）

- Workers AI 默认使用 `@cf/meta/llama-3.3-70b-instruct-fp8-fast` 精审，备用模型为 `@cf/aisingapore/gemma-sea-lion-v4-27b-it`。OCR 主模型为 `@cf/qwen/qwen3.8-27b`。若需外部 Gemini 精审，可配置 `npx wrangler secret put GEMINI_API_KEY`。
- 如需开启 6 位邮箱验证码登录（OTP），可执行 `npx wrangler secret put BREVO_API_KEY`（或 `RESEND_API_KEY`）及 `npx wrangler secret put EMAIL_FROM`。

## 免责声明

本工具仅用于签前风险自查、条款改写思路与沟通话术辅助，不构成执业律师的正式法律意见；涉及大额标的或复杂法律争议，请咨询专业执业律师。
