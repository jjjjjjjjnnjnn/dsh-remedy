# Promotion — dsh-remedy

> **发布与渠道状态已统一到本地知识库 `Promotion/` 总线**
> （`<home>\Desktop\本地知识库\知识库内容\Promotion\`）。
> 本文件保留事实卡与历史记录；新的排期、七道门禁与发布台账在总线里，这里不再新增渠道状态。

> 流程、判据与验证以知识库 `Promotion/` 总线为准；本文件只放**本项目的**事实卡、草稿与本机现场记录。
> 数字唯一来源是 `docs/copy/facts/public-repo-facts.md`；对外文字必须经 `scripts/copy_record.mjs` 登记。

## 0. 与本机知识库宣传总线的边界

本节只讲宣传状态的归属。

**唯一宣传状态机在** `<home>\Desktop\本地知识库\知识库内容\Promotion`（知识库宣传总线）。
本仓库只负责两件事：**提供事实与读数**（`docs/copy/facts/` 与 `scripts/daily-reach.mjs --json`），
以及**记录本机实际动作**（`docs/reach/` 是 signal，不是第二份渠道状态）。
排期（`queue/`）、发布台账（`ledger/`）、事实卡（`facts/`）、评论回收（`inbound/`）与
每日汇总（`reach/`）都在知识库，由 `kb promo status / plan / record / collect` 统一查询。

总线契约见知识库 `Promotion/SIGNALS.md`：本仓库的命令必须输出 `promotion-snapshot/v1` 到 stdout，
读不到写 `unreachable`，绝不伪造数字。本文件下面的「渠道状态」与「发布记录」只是本机可复核的现场，
与总线不一致时**以总线为准**并修正本文件。

## 0. 人与自动化的分工

- 自动化可做：事实卡现取、目录状态查询、截图生成、表单填写、上传、发布后验证、每日触达记录。
- **必须本人**：X / Reddit / DSH Discussions 的登录与 2FA；**HN / V2EX 的正文**（平台禁止 AI 生成内容）。
- 自动化在 HN / V2EX 只交事实卡与结构提纲，不写正文、不代发。

## 1. 事实卡（每次现取，不沿用）

| 项 | 来源命令 |
|---|---|
| 版本与 latest | `npm view dsh-remedy version` / `npm view dsh-remedy-core version` |
| 补丁与状态 | `node packages/plugin/dist/cli.js status --json` / 事实包 |
| 测试与门禁 | `pnpm run verify`（输出 `tests N` / `ALL GREEN · 6 gates`） |
| 包体与 sha1 | `npm pack` 或事实包的 tarball 行 |
| 字节账 | `node scripts/gate_size.mjs` 与事实包字节段 |
| 平台边界 | `docs/compatibility.md`（Windows / Linux 实测，macOS 只有 CI job） |
| 分发状态 | `node scripts/catalog-status.mjs` |
| 外部印证（新增 2026-11-21） | `docs/research/intake-r85-triage.md` / `docs/research/negative-feedback-2026-11-21.md`：公开 #13983 在 0.2.2-rc.5 上给出 P-0001 的粘连参数原文；本机 `data/results/live-external-fusion-2026-11-21T16-25-00.000Z.json` 证明 shipped engine 把两段各自 parse 成两个调用 |

**三条诚实边界**（每一版都要带）：
1. 不改宿主 `app.asar`，只在声明的接缝上改 chunk。
2. 不做插件市场，不替用户决定装哪个包。
3. macOS 只有 CI job，没有本机实测；外部报告只是线索，本机复现才有补丁。

## 2. 渠道状态（读数写进 `docs/distribution/README.md` 与 `docs/reach/`）

| 渠道 | 形式 | 当前状态（2026-12-07） | 下一步 |
|---|---|---|---|
| npm（两包） | 发布 | `latest = 0.5.1`，冷装 `OK 8 fixture(s)` | 每次发版后核对 |
| GitHub Releases | tag + release | `v0.5.1` 已发布，正文与 notes 逐字节相同 | 每次发版后核对 |
| GitHub Pages Playground | 浏览器交互演示 | <https://jjjjjjjjnnjnn.github.io/dsh-remedy/> 已上线（Chrome 实测 0 console errors） | 作为外链与短视频主落地页 |
| awesome-dsh-plugin | PR + 目录条目 | #14942 / #15072 已合并，条目在 `main` | `catalog-status.mjs` 查是否仍 current |
| imsai-sh | PR + 商店 | #928 已合并；商店巡检曾停摆（它的 #19） | 只读复查，不重复提 PR |
| dshopen | issue | #472 已关闭（收录 0.4.4） | 有新版可回帖，不重开 |
| AllDSH | issue | #3 仍 open | 等人工审，不刷 |
| dsh.so | 站上表单 | 已用 `0.4.20` 提交：FORMAT / SECURITY 全 Pass，页面 `✓ Submitted` | 待冷却至 2026-12-19 后再更新至 `0.5.1` |
| DSH Discussions | Show Your Plugins! | #13206 已追加 `0.5.0` 回帖（[comment](https://github.com/deepseek-ai/deepseek-harness/discussions/13206#discussioncomment-20215101)） | 有新回复时再回 |
| X / Reddit / dev.to | 社交帖 | `0.5.1` 英文根帖已在 X 发布（[status](https://x.com/JJjj1955714/status/2130047737697861935)）；Reddit（含 r/DeepSeekHarness）当前本机网络 `ERR_CONNECTION_CLOSED` 不可达；dev.to（0.4.20 AI 披露文）已发布 | 以总线 `ledger/` 为准，不重发 |
| Hacker News / V2EX | 发帖 | 未发 | 只交事实卡，本人写 |
| 自动采集（radar / marketplace 等） | topic 扫描 | 等下一次采集 | 不申请 |

## 3. 草稿

### 3.1 X（英文根帖，≤270 字符）

```
dsh-remedy 0.5.1 is out. Repairs tool-call arguments on DSH llm/stream, scans nested bundles, names refusals. 55 verified patches, zero app.asar edits. Try the zero-backend engine in your browser: https://jjjjjjjjnnjnn.github.io/dsh-remedy/
Repo: <URL>
```

### 3.2 X（中文根帖）

```
dsh-remedy 0.5.1 已发布：DSH llm/stream 接缝修复 + 嵌套 bundle 扫描 + 离线 scan/explain。55 个已验证补丁，不改 app.asar、不伪造成功。浏览器在线零后端 Playground：https://jjjjjjjjnnjnn.github.io/dsh-remedy/ 仓库：<URL>
```

### 3.3 Reddit（标题 + 正文骨架，按版规改写）

标题：`dsh-remedy — a repair layer for DSH tool-call streams that refuses to fake a fix`

正文骨架：一次粘连调用会让整个 turn 失败；这个插件在接缝上只在能证明时拆分，否则原样抛回。
给出一条现取数字与一条限制；结尾问「你觉得『原样抛回』比『假装修好』更可取吗？」不要求投票。

### 3.4 dev.to（文章提纲，非 AI 代发）

场景 → 机制（接缝与判据）→ 一条实测数字 → 三条边界 → 一个问题。正文由本人写。

### 3.5 HN / V2EX（事实卡 + 提纲，不代写）

两个平台都禁止 AI 生成正文（含润色）。下面只有事实、结构与问答素材；**正文与回帖由本人写、本人发**。

**事实卡（现取，所有数字指回事实包 / 产物）**

| 项 | 值 | 来源 |
|---|---|---|
| 版本 | 0.5.1，两包 `latest` | `npm view dsh-remedy version` / 事实包 |
| 补丁 | 55 个，全部 `verified`，无新补丁 | `node packages/plugin/dist/cli.js status --json` |
| 验证 | 523 tests / 7 gates / `--mutate` 7-7 / `cli verify` OK 8；62 历史缺陷属性测试 + 11 族隐式不变量；核心热路径 20x–1125x 提速、源码减半 | `pnpm run verify` 等（`0.5.1` 树） |
| 接缝 | 常驻 `llm/stream` 与 `agent/request-error`，拒绝只抵达 `agent/error` | `docs/compatibility.md` |
| 平台 | Windows / Linux 实测，macOS 只有 CI job | 事实包 |
| 外部印证 | 公开 #13983（2026-11-21）在 0.2.2-rc.5 上贴出 `Received arguments:` 后两个完整 JSON 对象；报告测到 18/39 轮挂掉、重试 2/2 成功并要求保留错误文本 | <https://github.com/deepseek-ai/deepseek-harness/discussions/13983> |
| 本机复现 | 脱敏后的参数文本喂给 shipped engine → 两段各自 parse、两个唯一 id | `data/results/live-external-fusion-2026-11-21T16-25-00.000Z.json` |
| 判读 | 62 条候选归八桶、13 条读全文、12 条新线索；其余均为已覆盖或 out-of-seam | `docs/research/intake-r85-triage.md` |

**结构提纲**（不涉及正文措辞）：场景（一次粘连调用让整轮失败） → 机制（只拆能证明的粘连；读不懂的原样放行；修不了就抛） → 一条实测数字（上面的本机复现） → 三条边界 → 一个收尾问题。

**三条必须带的边界**：不改 `app.asar`；不做插件市场、不替用户选包；macOS 只有 CI job。再加一条本次特有的：外部报告的崩溃率是**对方的测量**，本机只证明「这个形状我们的引擎能修」，没有驱动对方的网关。

**可能被问到的问题与诚实答案**

- 「为什么不直接改适配器？」→ 那是 out-of-seam；上游 index 冲突与 `DEFAULT_RETRYABLE_CODES` 不在本插件的声明接缝上。
- 「为什么不重试？」→ 第二接缝的 P-0011 只做有界重试且不覆盖宿主默认策略；把失败改成重试成功会违反「失败即失败」。
- 「坏会话行能不能自动修？」→ 我们的 `scan` 只读、只数 `unreadable_lines`；宿主 resume reader 不归本接缝。
- 「会不会拖慢流？」→ 4,000 个 text delta 上仅增加约 438 ns/chunk 包装开销（`data/results/bench-repair-2026-12-07T17-20-00.000Z.json`）。
- 「外部数字可信吗？」→ 引 URL 与日期，明确标注是对方测量；本机只读形状。

**发布台账**由 `agent-promotion` 走总线；本文件不放第二份状态。

## 4. 发布记录

| 日期 | 渠道 | URL / 产物 | 验证 | 结论 |
|---|---|---|---|---|
| 2026-11-13 | DSH Discussions | [#13206](https://github.com/deepseek-ai/deepseek-harness/discussions/13206) | 已发布 | 见 distribution 台账 |
| 2026-11-19 | npm / GitHub | `dsh-remedy@0.4.20` / release `v0.4.20` | `exact_ok` + `latest_ok`、正文逐字节相同 | 已发布 |
| 2026-11-19 | X / @JJjj1955714 | 英文根帖 + 中文根帖（各一条，中文重复的一条已删除） | profile 读回文本一致 | 已发布 |
| 2026-11-19 | GitHub social preview | `docs/distribution/social-preview.png`（1280×640，41 543 B） | DOM `repository-images.githubusercontent.com/...`；下载 41 543 B / 1280×640 与本地一致 | 已上传 |
| 2026-11-19 | dsh.so | npm 通道 `dsh-remedy@0.4.20` | FORMAT VALIDATION Pass、SECURITY SCAN Pass（0 Critical / 0 Warnings / 0 Info、29 files）、`✓ Submitted` | 已提交，等维护者合并 |
| 2026-11-19 | DSH Discussions #13206 | [回帖](https://github.com/deepseek-ai/deepseek-harness/discussions/13206#discussioncomment-19729583) | GraphQL `addDiscussionComment` 返回 URL | 已发布 |
| 2026-11-19 | dev.to | [What a repair layer can and cannot do on DSH's llm/stream seam](https://dev.to/jjjjjjjjnnjnn/what-a-repair-layer-can-and-cannot-do-on-dshs-llmstream-seam-2ejm) | 页面读回标题、四标签、AI 披露 `Fully Autonomous` | 已发布 |
| 2026-11-19 | Reddit r/SideProject | 帖子 [1y044lf](https://www.reddit.com/r/SideProject/comments/1y044lf/) | JSON `removed_by_category: "reddit"` = 站级过滤；**不重发**，已尝试 modmail（界面未返回确认，记为未确认） | 被过滤 |
| 2026-11-19 | HN / V2EX | 无 | 平台禁止 AI 生成正文，只交事实卡 | 未发（本人写） |
| 2026-11-19 | Reddit r/DeepSeekHarness | [文本帖 1y04d7f](https://www.reddit.com/r/DeepSeekHarness/comments/1y04d7f/) | JSON `removed_by_category: null`，正常显示 | 已发布 |
| 2026-11-19 | Reddit 排期 | `docs/reddit-outreach.md` | 每版定制文案 + 发后 JSON 验证 + 站级过滤不重发 | 队列，逐日最多两版 |
| 2026-12-07 | npm / GitHub | `dsh-remedy@0.5.0` / release [`v0.5.0`](https://github.com/jjjjjjjjnnjnn/dsh-remedy/releases/tag/v0.5.0) | `exact_ok` + `latest_ok`、冷装 `OK 8 fixture(s)`、tree 逐字节相等 | 已发布 |
| 2026-12-07 | DSH Discussions #13206 | [回帖](https://github.com/deepseek-ai/deepseek-harness/discussions/13206#discussioncomment-20215101) | GraphQL `addDiscussionComment` 返回 URL | 已发布 |
| 2026-12-07 | DSH Discussions #14728 / #14795 / #14863 | [#14728](https://github.com/deepseek-ai/deepseek-harness/discussions/14728#discussioncomment-20215098) · [#14795](https://github.com/deepseek-ai/deepseek-harness/discussions/14795#discussioncomment-20215099) · [#14863](https://github.com/deepseek-ai/deepseek-harness/discussions/14863#discussioncomment-20215100) | GraphQL `addDiscussionComment` 返回 URL | 已发布 |
| 2026-12-07 | GitHub Pages | [在线 Playground](https://jjjjjjjjnnjnn.github.io/dsh-remedy/)（`gh-pages`） | Chrome 实测页面加载、0 console errors、cross-tool 预设拆解正确 | 已上线 |
| 2026-12-07 | npm / GitHub | `dsh-remedy@0.5.1` / release [`v0.5.1`](https://github.com/jjjjjjjjnnjnn/dsh-remedy/releases/tag/v0.5.1) | `exact_ok` + `latest_ok`、冷装 `OK 8 fixture(s)`（`install-acceptance-2026-12-07T21-00-17.326Z.json`） | 已发布 |
| 2026-12-07 | X / @JJjj1955714 | [0.5.1 英文根帖](https://x.com/JJjj1955714/status/2130047737697861935) | profile 读回文本一致 + `publish.twitter.com/oembed` 200（`pst-2026-12-07-006`） | 已发布 |

> 本轮新增记录由 `scripts/daily-reach.mjs` 写入 `docs/reach/<date>.md`；人工渠道的回帖与结论写回本表，并在总线 `ledger/` 登记。两处不一致时以总线为准。

**2026-11-21 推广动作**：`kb promo facts dsh-remedy`（事实卡已刷新）、`kb promo plan`（今日 `post: 0`，无新版本就不发帖）、`kb promo collect dsh-remedy`（`stale: false`）；新证据经工单 `TSK-20261121-017-dsh-remedy…` 派给 `agent-promotion`，要求写进事实卡但等下一个发布版本或本人确认后再排期。HN / V2EX 仍只交事实卡，本人写本人发；r/SideProject 停投至 2026-12-19。

