# 同类方案调研（2026-11-10 · 摘要归档）

> **性质**：只读调研。方法：只读本机 `app.asar`、npm registry 元数据（MIT/Apache-2.0/BSD-3-Clause/ISC）及真实粘连样本（`session-9045e2ec-seq-526.json`）实测。外部网页仅作资料引用。

## 来源与实测对比

| 候选方案 / 组件 | 许可 | 真实粘连样本实测 | 截断样本实测 | 采纳裁决 |
|---|---|---|---|---|
| `JSON.parse` / pi-ai `repairJson` | — / BSD | 抛 `Unexpected non-whitespace` | 抛 `Unterminated string` | — |
| `partial-json@0.1.7` (<https://registry.npmjs.org/partial-json/latest>) | MIT | **静默丢弃第二个对象** | 补全未闭合前缀 | ❌ 不采纳（丢尾部） |
| `best-effort-json-parser@1.5.1` (<https://registry.npmjs.org/best-effort-json-parser/latest>) | BSD-2-Clause | 返回首对象，余量放 `lastParseReminding` | 补全未闭合前缀 | ❌ 不采纳（不校验余量） |
| `jsonrepair@3.15.0` (<https://github.com/josdejong/jsonrepair>) | ISC | 无换行抛错；有换行包成数组 | 补全未闭合输入 | ❌ 不采纳（修截断违背边界） |
| Vercel AI `repairToolCall` (<https://github.com/vercel/ai>) | Apache-2.0 | 显式 opt-in 钩子 + attempt budget | — | 参考 budget 上限 |
| `dsh-healer` (<https://github.com/viztor/dsh-healer>) | MIT | 删空 name 块并在 `agent/request-error` 重试 | — | ❌ 不改消息历史 |
| `dsh-tool-call-guard` (<https://github.com/alchemistwu/dsh-tool-call-guard>) | MIT | 主张 `llm/stream` 只读，需保持协议平衡 | — | 参考协议平衡不变量 |
| `pi-tool-repair` (<https://github.com/monotykamary/pi-tool-repair>) | MIT | 读 live schema 后 validate-then-repair | — | 演化为 P-0030 `attribute.ts` |
| `@deepseek-ai/dsh-llm-retry` | BSD-3-Clause | 官方 retry 执行器，明确拒绝包装 `ctx.llm.stream()` | — | 保留 `retryOnMalformed: 0` |
| 本仓库 `splitTopLevelJsonObjects` | MIT | 切成 2 片且每片必须 `JSON.parse` | 拒绝 `unterminated-string` | ✅ 保留全有或全无状态机 |

## 关键结论

1. 四个第三方 JSON 修复库要么静默丢弃粘连尾部，要么把不可证截断补全为合法 JSON；均违背 P-0001/P-0002 的「全有或全无」与「截断绝不修复」原则，且零外部依赖要求禁止引入外部修复库。
2. 采纳思路落入后续补丁：连续合成 `index` + 双向 `seenIds` 去重（P-0002）、schema 属性校验与 `remedy_unattributed` 兜底（P-0027/P-0030）。
