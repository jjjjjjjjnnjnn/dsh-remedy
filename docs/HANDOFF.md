# HANDOFF — dsh-remedy

> **下一会话从 `dsh-remedy/` 开始。** 本目录是**公开仓库根**；`dsh-triage/` 在父目录，属于另一个项目。

## 三十秒状态（2026-12-07 · R88 重启与瘦身）

| 项 | 值 |
|---|---|
| 版本 | `0.5.1` **已发布**（双包 npm `latest`，冷装验收通过）；本机桌面运行 `0.2.3-alpha.4` 且两个 profile 已升至 `0.5.1`。 |
| 补丁 | 五十五个，全部 `verified` / `0 tested`（`llm/stream` 12、`agent/request-error` 1、`agent/error` 2、`cli` 13、`scripts` 26、`profile` 1）；逐条症状与边界见 `packages/core/src/registry.ts` 与 `docs/patches/`。 |
| 基线 | **7 gates / `--mutate` 7-7 ALL GREEN**、`cli verify` `OK 8 fixture(s)`；字节账 plugin **72 450 / 76 000**（常驻 32 061 / 35 000、CLI 40 389 / 41 500）、core **71 906 / 76 000**、registry **26 848 / 30 000**（R88 优化与瘦身并下调 cap；`0.4.20` R83 交付时 CLI 余量 **1 186 B**）。 |
| 包体 | **已发布 0.5.1 = plugin 30 784 B 压缩 / 43 文件 / 106 039 B 解包**（sha1 `db0adfc1…`）、**core 25 846 B / 33 / 88 445**（sha1 `790ae422…`，`dsh-remedy-core: 0.5.1` 无 `workspace:*`）；上版 0.5.0（30 158 B / 25 733 B）。**这一棵树**：emit 总量 **72 450 / 76 000**（常驻 32 061 / 35 000，CLI 40 389 / 41 500），core 的 dist 是 **71 906 / 76 000**（registry.js 26 848 / 30 000）。 |
| 公开仓库 | <https://github.com/jjjjjjjjnnjnn/dsh-remedy> · releases `v0.1.0` … `v0.5.0` / **`v0.5.1`**（0.2.0 / 0.3.0 / 0.3.1 从不单独发 release）；`v0.5.1` 的正文与 `docs/copy/release-notes/v0.5.1.md` 逐字节比对；`main` 通过 `commit-tree` 从容器 `main:dsh-remedy` 同步并核对 tree 相等；`0.4.13` 已 `npm deprecate`。 |
| 装机验收 | `0.5.1` 冷装验收 `data/results/install-acceptance-2026-12-07T21-00-17.326Z.json`（`ok: true`、`OK 8 fixture(s)`）；发布读数 `data/results/publish-2026-12-07T21-00-13.427Z.json`；`0.5.0` 冷装验收 `data/results/install-acceptance-2026-12-07T20-12-37.000Z.json`；`0.4.20` 冷装验收 `data/results/install-acceptance-2026-11-19T09-35-00.000Z.json`；桌面 turn 实测 `data/results/live-desktop-2026-11-19T10-00-00.000Z.json`（`R76-DESKTOP-0420-OK`、`quiet`）。 |
| 下一件事 | `0.5.1` 已发布至 npm、GitHub Release `v0.5.1` 与在线 Playground（<https://jjjjjjjjnnjnn.github.io/dsh-remedy/>）已上线；按冷却窗口推进社区与目录同步（12-13 目录、12-14 DSH Discussions、12-19 `dsh.so` / `r/SideProject`）。 |
| 交接边界 | `pnpm run verify` 全绿、`--mutate` 7-7、`cli verify` `OK 8 fixture(s)`；Windows 与 Linux 同树实测，macOS 仅 CI 验证。 |

## 五分钟检查

在 **`dsh-remedy/`** 里执行（容器根是 `..`）：

```powershell
pnpm install
pnpm run verify                  # build → typecheck → test → gate
node scripts/gate.mjs --mutate   # 7 门都必须红
node packages/plugin/dist/cli.js verify   # OK 8 fixture(s)
npm view dsh-remedy version      # 0.5.1
```

```powershell
git -C .. rev-parse --show-toplevel   # ...\DSH-Addition
git -C .. log --oneline -3
```

## 仓库坐标（重要）

- **公开仓库 = 本目录**；提交发生在容器根 `..`（`DSH-Addition`），不跨越修改 `../dsh-triage/`，也不把容器 `main` 推给 `dsh-triage`。
- 推送公开仓库（使用 `commit-tree` 保持 `public-remedy^{tree}` 等于 `main:dsh-remedy`）：

  ```powershell
  git -C .. checkout -b public-remedy   # 已存在则跳过
  TREE=$(git -C .. rev-parse main:dsh-remedy)
  NEW=$(git -C .. commit-tree "$TREE" -p public-remedy -m "<message>")
  git -C .. branch -f public-remedy "$NEW"
  git -C .. rev-parse public-remedy^{tree}
  git -C .. push https://github.com/jjjjjjjjnnjnn/dsh-remedy.git public-remedy:main
  ```

## 当前批次（R88，2026-12-07）

**R88 · 重启盘点、百倍性能优化、代码库与产物瘦身、全量属性测试与文档同步（R1–R87 完整批次叙事已留存在 `git -C .. log`）。**

- **重启与巡检（M1）**：本机宿主仍 `0.2.2-rc.5`（不升级到 `0.2.3-alpha.*`）；修掉 `daily-reach.mjs` 离线缺少 `releases` 键与 `fixtures-sync.test.ts` 沙箱临时目录写入；新采巡检 `data/results/intake-2026-12-07T16-50-00.000Z.json`。
- **百倍性能与不变量修复（M2/M3）**：优化 `closer` / `reseal` / `toolcall-repair` / `json-split` / `redact` / `capabilityDrift` / `session-scan` / `repair-stream` / `seams-fs`，输出 `data/results/bench-core-2026-12-07T17-03-01.000Z.json` 与 `data/results/bench-repair-2026-12-07T17-20-00.000Z.json`；修掉 4 个反例（`reseal` `Object.hasOwn`、`repair-stream` `withdrawPending`、`session-log` 假 magic 合并、`daily-reach` 离线 `releases`），并把 62 个历史缺陷与 11 族隐式不变量写成 `tests/property/`。
- **瘦身、消融与发版候选（M4–M6）**：`scripts/` 合并为 `record.mjs` / `probe.mjs` / `record_linux.mjs` 等；`data/results/`、`audit/`、`docs/copy/`、`docs/HANDOFF.md`、`docs/PUBLISH.md`、`CHANGELOG.md`、`docs/research/` 完成瘦身；3×3 盲测消融裁剪保留 `AGENTS.md`（Condition B，2,446 B）并删除 5 个冗余文档；新增 `scripts/gate_quality.mjs` 与 `tests/governance/mechanized-rules.test.ts`，下调 `scripts/lib/budgets.mjs` cap；完成 `0.5.0` RC 同步升版、dry-run 与 `os.tmpdir()` 冷装验收。

## 下一位 agent 的第一件事

1. **先跑绿四条命令**：`pnpm install ; pnpm run verify ; node scripts/gate.mjs --mutate ; node packages/plugin/dist/cli.js verify`。
2. **高风险操作需人类确认**：不擅自把 `~/.dsh` 升到 `0.2.3-alpha.*`，不擅自执行线上 `npm publish` 或外部平台发帖。
3. **不重复旧巡检 / 不改写历史红产物**：`leads.md` 已结案条目不回头重追；红产物保留，只用新 `--stamp` 重录。
4. **推广与外部反馈**：状态以知识库 `kb promo status` / `kb promo plan` 为准；外部报告仅作线索，本机按 installed `runtime.json` 复现后才能写补丁。

## 证据索引（`data/results/`）

| 文件 | 状态 | 说明 |
|---|---|---|
| `patch-registry-2026-11-16T12-50-00.000Z.json` / `patch-registry-2026-11-11T10-30-00.000Z.json` / `patch-registry-2026-11-11T11-20-00.000Z.json` / `gates-2026-11-11T13-15-00.000Z.json` / `gates-mutate-2026-11-11T13-10-00.000Z.json` | （已删） | 历史快照与门禁产物（R15/R17/R55 清理后保留索引占位；其余历史中间快照已随 M4 归档至 git 历史） |
| `install-acceptance-2026-12-07T21-00-17.326Z.json` | 绿 | `0.5.1` 空目录 npm 冷装验收 `OK 8 fixture(s)`（sha256 `0419dda3…`） |
| `publish-2026-12-07T21-00-13.427Z.json` | 绿 | `0.5.1` npm 发布读数 `exact_ok` + `latest_ok`（sha256 `bcb15196…`） |
| `install-acceptance-2026-12-07T20-12-37.000Z.json` | 绿 | `0.5.0` 空目录 npm 冷装验收 `OK 8 fixture(s)`（sha256 `02ef5352…`） |
| `publish-2026-12-07T20-12-14.000Z.json` | 绿 | `0.5.0` npm 发布读数 `exact_ok` + `latest_ok`（sha256 `aa3284e2…`） |
| `publish-2026-12-07T20-09-25.000Z.json` | 红 | `0.5.0` 初次发布后 CDN 延迟留存对照（sha256 `b0d1b1a6…`） |
| `patch-registry-2026-12-07T18-08-24.766Z.json` | 绿 | **当前**注册表快照：55 补丁全部 `verified`，路径已对齐 M4 合并脚本（sha256 `b106bcbe…`） |
| `gates-2026-11-19T06-45-00.000Z.json` | 绿 | **当前**门禁记录（0.4.20 交付期记录，sha256 `4d974cb9…`） |
| `gates-mutate-2026-11-19T06-50-00.000Z.json` | 绿 | **当前**负对照门禁记录（sha256 `26105180…`） |
| `bench-core-2026-12-07T17-03-01.000Z.json` | 绿 | R88 核心路径性能基准（`closer` / `reseal` / `redact` / `capabilityDrift` 等，sha256 `62ca60c5…`） |
| `bench-repair-2026-12-07T17-20-00.000Z.json` | 绿 | R88 插件流包装、扫描与解包分解基准（sha256 `f6d55a3a…`） |
| `intake-2026-12-07T16-50-00.000Z.json` | 绿 | R88 重启外部反馈巡检快照（sha256 `b31c0a29…`） |
| `live-external-refusal-2026-11-25T16-35-00.000Z.json` | 绿 | R87 #14168 三片段调用在本机复现为拒绝（sha256 `e560908b…`） |
| `live-external-fusion-2026-11-21T16-25-00.000Z.json` | 绿 | R85 #13983 粘连参数原文复现（sha256 `7aafcea3…`） |
| `live-neighbours-contract-2026-11-20T10-00-00.000Z.json` | 绿 | R82 外层 observer 契约实测（sha256 `43c3147d…`） |
| `live-reach-2026-11-20T09-10-00.000Z.json` | 绿 | R81 P-0055 npm registry 口径实测（sha256 `9382471f…`） |
| `publish-2026-11-19T09-30-00.000Z.json` | 绿 | `0.4.20` npm 发布读数（sha256 `c88ce56a…`） |
| `install-acceptance-2026-11-19T09-35-00.000Z.json` | 绿 | `0.4.20` 空目录冷装验收 `OK 8 fixture(s)`（sha256 `4aa4675d…`） |
| `live-desktop-2026-11-19T10-00-00.000Z.json` | 绿 | R76 桌面真机 `0.4.20` on `0.2.2-rc.5`（sha256 `ce699a4e…`） |
| `seam-inventory-2026-11-19T08-05-00.000Z.json` | 绿 | R75 接缝拓扑复扫（sha256 `39a8e368…`） |
| `live-neighbours-rc5-2026-11-19T08-20-00.000Z.json` | 绿 | R75 rc.5 邻居复验（sha256 `c2b6178c…`） |
| `live-r72-2026-11-19T00-00-00.000Z.json` | 绿 | R72 构建/宿主见证（sha256 `7eedba82…`） |
| `live-linux-2026-11-18T23-10-00.000Z.json` | 绿 | R71 Linux (WSL2) 半边验证（sha256 `70af4e83…`） |
| `live-census-2026-11-18T22-00-00.000Z.json` | 绿 | R71 真会话语料 census（sha256 `95a0f045…`） |
| `live-identity-2026-11-18T22-40-00.000Z.json` | 绿 | R71 空身份调用修复实测（sha256 `7a0b83f6…`） |
| `live-neighbours-2026-11-18T20-00-00.000Z.json` | 绿 | R70 坏邻居宿主 turn 实测（sha256 `8ce9f2ce…`） |
| `live-repairs-2026-11-18T20-00-00.000Z.json` | 绿 | R70 多补丁历史回归对比实测（sha256 `455a31f8…`） |
| `hostile-neighbours-2026-11-18T11-30-00.000Z.json` | 绿 | R69 P-0053/P-0054 修后探针（sha256 `fc41ee25…`） |
| `hostile-neighbours-2026-11-18T10-00-00.000Z.json` | 红 | R69 修前对比探针（保留对照，sha256 `cf74ea83…`） |
| `seam-inventory-2026-11-18T08-10-00.000Z.json` | 绿 | R68 初次接缝盘点（sha256 `2c487de6…`） |
| `bench-repair-2026-11-18T08-20-00.000Z.json` | 绿 | R68 基准基线（sha256 `f7bb424e…`） |
| `live-toolcall-2026-11-17T13-30-00.000Z.json` | 绿 | P-0052 `completed_on_tool_call` 探针（sha256 `8b4a3151…`） |
| `explain-drift-2026-11-17T10-05-00.000Z.json` | 绿 | P-0051 `explain` DROPPED 一致性证据（sha256 `cd44c0ae…`） |
| `capability-drift-2026-11-17T04-40-00.000Z.json` | 绿 | P-0050 能力漂移 census 证据（sha256 `c1d69765…`） |
| `live-completed-2026-11-16T18-30-00.000Z.json` | 绿 | P-0047 `completed_without_answer` 探针（sha256 `6836f68c…`） |
| `live-request-error-2026-11-16T15-10-00.000Z.json` | 绿 | P-0011/P-0045 `agent/request-error` 与 `agent/error` 实测（sha256 `42bf6df2…`） |
| `intake-2026-11-16T10-10-00.000Z.json` | 绿 | 历史巡检基准快照（sha256 `ee8b10b8…`） |
| `scan-r55-2026-11-16T10-20-00.000Z.json` | 绿 | P-0044 截断未回答 scan 样本（sha256 `b082f1a4…`） |
| `scan-r53-2026-11-15T22-05-00.000Z.json` | 绿 | P-0042 `refused_efforts` 样本（sha256 `0dcf0e12…`） |
| `prestep-enter-2026-11-15T17-55-00.000Z.json` | 绿 | R53 `agent/pre-step` `enter` 实测（sha256 `e12bc9f4…`） |
| `live-desktop-2026-11-15T17-12-40.000Z.json` | 绿 | 0.4.12 桌面真机实测（sha256 `3f19c587…`） |
| `live-linux-2026-11-15T15-00-00.000Z.json` | 绿 | P-0041 Linux 符号链接 bin 实测（sha256 `4d0374d6…`） |
| `install-acceptance-2026-11-15T12-20-00.000Z.json` | 绿 | P-0040 冷装计数验收（sha256 `84afe538…`） |
| `live-linux-2026-11-15T10-00-00.000Z.json` | 绿 | P-0038/P-0039 Linux 路径与根目录实测（sha256 `c052d843…`） |
| `live-empty-call-2026-11-14T16-02-00.000Z.json` | 绿 | P-0033 空身份调用复现（sha256 `e9cb2387…`） |
| `patch-registry-2026-11-14T15-56-00.000Z.json` | 绿 | P-0032 压缩对照历史快照（sha256 `fac0b796…`） |
| `adaptation-0.4.2-on-0.2.2-rc.3-2026-11-13T19-55-00.000Z.json` | 绿 | 0.2.2-rc.3 适配见证（sha256 `f06897f5…`） |
| `prestep-ui-2026-11-13T12-15-00.000Z.json` | 绿 | BS-17 桌面 `blocked` 渲染实测（sha256 `cc71b46b…`） |
| `prestep-probe-2026-11-13T07-45-00.000Z.json` | 绿 | P-0015 `agent/pre-step` 拒绝语义实测（sha256 `db83ae37…`） |
| `live-2026-11-12T12-20-00.000Z.json` | 绿 | 0.3.7 真机修复见证（sha256 `5d363606…`） |
| `stress-repair-2026-11-12T12-10-00.000Z.json` | 绿 | 300k 生成式压力见证（sha256 `7c44d27c…`） |
| `malformed-replay-2026-11-12T11-30-00.000Z.json` | 绿 | 真实 `MALFORMED_RESPONSE` 语料回放见证（sha256 `10805de8…`） |
| `withdrawn-reachability-2026-11-12T09-40-00.000Z.json` | 绿 | BS-14 `withdrawn` 可达性实测（sha256 `1a0084d5…`） |
| `live-2026-11-12T06-00-00.000Z.json` | 绿 | P-0005 reseal 真机见证（sha256 `f0a6198f…`） |
| `scan-full-2026-11-11T18-15-00.000Z.json` | 绿 | P-0006 全量 turn census 基准（sha256 `14b47473…`） |
| `live-2026-11-10T16-30-00.000Z.json` | 绿 | P-0003 拒绝路径真机见证（sha256 `6e7d69d7…`） |
| `live-2026-11-10T14-45-00.000Z.json` | 绿 | P-0002 `finish` 救援真机见证（sha256 `36eff1a7…`） |
| `live-desktop-2026-11-09T19-10-00.000Z.json` | 绿 | 首次桌面真机挂载见证（sha256 `551ca286…`） |
| `live-2026-11-09T17-00-00.000Z.json` | 绿 | P-0001 首次真机修复见证（sha256 `60407bd9…`） |
| `patch-registry-2026-11-09T16-40-00.000Z.json` | 绿 | 初始 P-0001 注册表历史快照（sha256 `144ee33b…`） |

每个 `.json` 均有同名 `.sha256`。红产物保留，只用新 `--stamp` 重录。

## 台账

| 问题 | 答案在 |
|---|---|
| 补丁注册表 | `packages/core/src/registry.ts` → `PATCHES` |
| 补丁状态 / 门禁 / review / 盲区 / 披露 | `audit/{patch_ledger,gate_ledger,step_reviews,blind_spots}.json` 与 `audit/AI_DISCLOSURE_LOG.md` |
| 对外文案与校验 | `docs/copy/manifest.json`（`in-session`）与 `node scripts/gate.mjs` |

## 已知坑

- `llm/stream` 是同步 waterfall（监听函数不能是 `async`）；`agent/request-error` 是 await。
- 会话日志是多帧 zstd，需用 `decompressSessionLog`；headless `credentials` 默认 disabled。
- `writeFileSync(path, text, 'utf8')` 与 LF/`no-BOM`、临时路径禁止及敏感词规则已由 `scripts/gate_quality.mjs` 与 `tests/governance/mechanized-rules.test.ts` 机械强制。
- `facts` 变更后需对全部 live 条目重跑 `scripts/copy_record.mjs --force`；打包时 `pnpm pack` 会重写 `workspace:*`。

## 发布流程

**只有一个家：`docs/PUBLISH.md`。** 完整发布命令、预检、replica 延迟处理与后续动作见 `docs/PUBLISH.md`（本节不复制第二份命令块）。**永远不要**把 OTP、token、未脱敏 session 写进仓库或 artifact。

## 明确边界

- 两个 profile 已在 `0.5.1` 上，pin 使用 registry 版本，不写 scratch 路径。
- **平台边界**：Windows 与 Linux 同树实测；**macOS 仅 CI 验证**，不声称实机硬件验证。
- **npm 边界**：`0.5.1` 已发布（两包 `latest` 为 `0.5.1`）；`0.2.0`/`0.3.1` 未发、`0.3.0` 已带 `workspace:*` 不可用；发布凭证在用户级 `~/.npmrc`，不进仓库。
- `retryOnMalformed` 默认 `0`；`max-tokens` 截断只计数不修复；P-0004 / P-0006 为离线读取器，不走常驻流。
