# 上游 DSH 故障报告调研（2026-11-10 · 摘要归档）

> **调研对象**：`deepseek-ai/deepseek-harness`（MIT，TypeScript，`master` @ `fcc0ad462172522aaf5c93a7b2e01f6b9f0b0159`）。完整逐帖摘录保存在 git 历史；本文件保留核心裁决、来源清单（S01–S19, D01–D22）与故障分类表。

## 0. 核心结论

1. **上游不接受外部 PR**：`has_issues: false`、`has_pull_requests: false`、`has_discussions: true`（`CONTRIBUTING.md` 明确鼓励通过社区插件解决）。
2. **`MALFORMED_RESPONSE` 与 `STREAM_CLOSED` 不在默认重试白名单**：`DEFAULT_RETRYABLE_CODES` 仅含 5 个网络/服务端错误码，上游不重试格式错误。
3. **上游明确为 by design / 不应修复的故障**：`max-tokens` 截断（直接丢弃未完成 tool call）、headless `MISSING_CREDENTIAL`、`INVALID_CREDENTIAL`、`IMAGE_OFFLOAD_REQUIRED`（控制信号）。
4. **插件层可行边界**：tool-call 参数粘连/格式修复（P-0001…P-0005 / P-0037 等）与 `EMPTY_RESPONSE` / reasoning-only 空回答统计（P-0044 / P-0047 / P-0052）。

## 1. 一手与讨论来源清单

- **一手代码与文档（S01–S19）**：`deepseek-harness` 仓库元数据、`CONTRIBUTING.md`、`packages/llm/{llm,llm-retry,llm-deepseek,llm-pi-ai}/README.md`、`docs/subsystems/llm-streaming.md`、`docs/agent-lifecycle.md`、`docs/capability-seams.md`、`docs/config-catalog.md`、`retry-policy.ts`、`translate.ts`、`stream.ts`、`@deepseek-ai/dsh-llm@0.0.1-rc.1` npm 产物、release `dsh-v0.2.2-rc.1` / `alpha.2`。
- **GitHub Discussions（D01–D22）**：#7705, #8920, #8976, #9037, #9402, #9503, #9981, #10195, #10406, #10714, #11051, #11055, #11258, #11298, #11577, #11843, #12308, #12673, #12819, #2410, #3685, #8947。

## 2. 故障分类映射

| # | 错误/签名 | 上游状态 | 本项目策略 |
|---|---|---|---|
| 1–3 | `MALFORMED_RESPONSE` / tool-call 粘连家族 | 未进重试白名单 | `llm/stream` 仅对可证粘连/唯一闭合/裸值 reseal 修复；不可证原样抛回 |
| 4 | `EMPTY_RESPONSE` / reasoning-only | 仅按块数判空 | `scan` 统计 `completed_without_answer`（P-0047）与 `completed_on_tool_call`（P-0052） |
| 5 | `SERVER` (502/busy) | 已在 `DEFAULT_RETRYABLE_CODES` | 不介入 |
| 6–7 | `TRANSPORT` / `TIMEOUT` | undici 300s `bodyTimeout` 遮蔽 | 不在插件改超时 |
| 8–10 | `MISSING_CREDENTIAL` / `IMAGE_OFFLOAD_REQUIRED` / `max-tokens` | by design | 永不修复；`max-tokens` 仅计数（P-0044） |
| 11 | `STREAM_CLOSED` | 不在默认重试码 | 统计与观测，不伪造成功 |
