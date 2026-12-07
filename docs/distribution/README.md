# 分发台账 — dsh-remedy

> 每一条 = 一次提交 / 一个 URL。**「已提交」≠「已收录」≠「已渲染」**。对外数字以 `docs/copy/facts/public-repo-facts.md` 为准。

## 0. 已提交渠道

| 渠道 | 形式 | URL | 状态 |
|---|---|---|---|
| [imsai-sh/awesome-deepseek-harness-plugins](https://github.com/imsai-sh/awesome-deepseek-harness-plugins) | PR (`catalog/plugins/*.json`) | [#928](https://github.com/imsai-sh/awesome-deepseek-harness-plugins/pull/928) | ✅ 已合并（自动检测 npm，上游巡检停摆见其 #19，不重复提 PR） |
| [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) | PR (`data/plugins/*.yml`) | [#14942](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/14942) / [#15072](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/15072) | ✅ 已合并并收录（卡片 / npm 安装行 / 中英 README 已上线） |
| [polang233/dsh-plugin-index](https://github.com/polang233/dsh-plugin-index) (dshopen) | Issue 模板 | [#472](https://github.com/polang233/dsh-plugin-index/issues/472) | 已处理（收录并回帖说明 0.4.5 起样例已脱敏） |
| [alldsh/submissions](https://github.com/alldsh/submissions) | Issue 模板 | [#3](https://github.com/alldsh/submissions/issues/3) | open（等人工审） |
| [dsh.so](https://dsh.so/submit/) | 站上表单 | <https://dsh.so/artifact/dsh-remedy/> | ✅ 已提交（安全扫描 Pass，随发版更新） |
| [deepseek-ai/deepseek-harness Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions) | 讨论帖 | [#13206](https://github.com/deepseek-ai/deepseek-harness/discussions/13206) | ✅ 已发布（Show Your Plugins!，含 `explain` 截图） |

## 1. 自动采集渠道

| 渠道 | 机制 | 现状 |
|---|---|---|
| [AdamPlatin123/dsh-plugin-radar](https://github.com/AdamPlatin123/dsh-plugin-radar) | 每日扫 `dsh-plugin` topic | topic 已挂 |
| [YELEBAI/dsh-plugin-marketplace](https://github.com/YELEBAI/dsh-plugin-marketplace) | 按 topic 自动采集 | 等采集同步 |
| [bradeGithub/DSH-Plugins-Marketplace](https://github.com/bradeGithub/DSH-Plugins-Marketplace) | 按 topic 自动采集 | 误读仓库根为 `non-plugin`（真正包在 `packages/plugin/package.json`） |

## 2. 描述红线与消费产物

- 不写「安全 / 无恶意 / 100% 兼容 / 提升速度」等无证据声明；不写下载量或用户数；**描述中不放数字**；每条陈述必须可指到代码实现。
- 消费产物：`docs/market-index.json`（format 1，`publishTimestamp` 为真实 `npm view` 时间戳）、`docs/distribution/awesome-dsh-plugin-entry.yml`、`docs/distribution/awesome-dsh-plugin-pr.md`、`docs/distribution/imsai-catalog-entry.json`。
- 契约守卫：`tests/governance/distribution-entry.test.ts`（校验子目录指针、描述无数字、索引来源类型）。
