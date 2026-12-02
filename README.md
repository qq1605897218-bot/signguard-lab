# SignGuard 签前排雷 · 合同避坑体检实验室

一款面向租客、职场打工人与装修/外包消费者的签前合同排雷工具，采用 **「确定性专家规则引擎（0 幻觉毫秒级）+ Cloudflare Workers AI 深度精审与拍照 OCR」** 双引擎架构，内置 **浏览器本地一键脱敏（PII Masking）**、**条款改写 Diff 对比**、**3 种语气微信谈判话术** 与 **Cloudflare D1 云端脱敏合同档案库**，并与 [RoomFit 住好房](https://app.roomfit-lab.workers.dev) 无缝联动。

- **Cloudflare Workers 全栈主站（含 D1 存档 + Workers AI 深度精审与拍照 OCR）**：https://signguard.roomfit-lab.workers.dev
- **GitHub Pages 镜像**：https://qq1605897218-bot.github.io/signguard-lab/

## 三大核心场景

1. **租房合同排雷（主场景 · 联动 RoomFit 住好房）**：自动核验押金红线（押二/押三）、二房东转租授权、提前退租 200% 双重违约金、维修全归租客、要求恢复全新原状与固定清洁费、商水商电加价、静默自动续约、拒绝随申办网签备案/公积金提取、停水停电换锁霸王条款，以及 4 项常见「缺失保护条款」。
2. **劳动合同 / Offer / 竞业协议排雷**：核验合同期与试用期法定上限匹配（如 1 年合同配 6 个月试用期直接标红）、试用期低于 80% 薪资底线、试用期不缴公积金/最低基数社保、低底薪+可随时主观取消浮动绩效、年终奖裁员清零、变相无偿加班、单方跨省调岗降薪、以及“补偿已含在工资里+全行业禁业+天价违约金”霸王竞业条款。
3. **装修 / 预付卡 / 外包接单合同排雷**：核验定金超《民法典》20% 上限、开工前付至 80%、开口预算增项无上限、一线品牌/同等档次模糊材料、工期逾期免责、内部单方验收、预付卡概不退费、外包无限返工与源文件版权陷阱，并核对基础 2 年 / 防水 5 年法定质保与甲醛国标环保条款。

## 核心能力

- **全通道导入**：支持粘贴正文、3 套真实踩坑合同样本一键体验、纯前端解析 `.txt / .md / .docx / .pdf`，以及 **拍照 / 图片 OCR（Cloudflare Workers AI Vision `@cf/qwen/qwen3.8-27b`）**。
- **本地一键隐私脱敏**：在浏览器本地自动识别并打码 18 位身份证号、手机号、银行卡号、邮箱、当事人姓名与具体门牌室号，AI 深度精审与 D1 云端存档严格只发送脱敏文本。
- **高亮原文联动 + Diff 对比 + 微信谈判话术**：每条风险支持点击高亮定位原文，提供「原条款 vs 建议修改」对比与 `温和商量版 / 专业规范版 / 底线原则版` 3 套微信沟通话术，一键导出《补充协议》Markdown 清单。
- **签后履约守护 + Cloudflare D1 档案库**：内置交割留证清单、退租/押金/试用期关键日期倒计时，支持账号登录存档与生成只读分享链接（`?share=<slug>`）发给家人或懂法朋友复核。

## 本地运行与部署

```bash
npm install
npm run dev
```

### Cloudflare Workers + D1 + Workers AI 部署

```bash
npx wrangler d1 execute signguard-lab-db --remote --file=migrations/0001_init.sql
npm run cf:deploy
```

### 可选增强配置（Worker Secrets）

- 默认已原生启用 **Cloudflare Workers AI（`@cf/qwen/qwen3.8-27b`）** 免费每日额度进行 AI 深度精审与拍照 OCR；如需切换至外部 Gemini API，可执行 `npx wrangler secret put GEMINI_API_KEY`。
- 如需开启 6 位邮箱验证码登录（OTP），可执行 `npx wrangler secret put BREVO_API_KEY`（或 `RESEND_API_KEY`）及 `npx wrangler secret put EMAIL_FROM`。

## 免责声明

本工具仅用于签前风险自查、条款改写思路与沟通话术辅助，不构成执业律师的正式法律意见；涉及大额标的或复杂法律争议，请咨询专业执业律师。
