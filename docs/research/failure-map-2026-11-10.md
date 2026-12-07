# 本机 DSH 故障地图（2026-11-10 · 摘要归档）

> **来源**：`data/results/session-sample-2026-11-10T11-20-00.000Z.json`（48 会话文件，120 `turn/end`，9401 `attempt_records`，9395 `finish`，6 无 finish，0 不可读，时间窗至 `2026-11-10T10:30:00.000Z`）。

## 核心结论

- **值得修（仅一类）**：`error:MALFORMED_RESPONSE` 40 条中的 **37 条 `trailing-objects(fusion)`**（`proven-2-objects`, `repairable: true`）；上游从不重试（40 次失败 = 40 个 group，0 自愈）。其余 3 条为单对象非法 JSON（`repairable: false`，只能拒绝）。
- **上游已自愈**：`error:SERVER` 147 attempt / 93 group 中 84 group 自愈（仅 9 group / 45 attempt 死于 SERVER）；`TRANSPORT` 10/10 group 中 6 自愈、4 死于 SERVER；`TIMEOUT`(1)、`EMPTY_RESPONSE`(2)、`IMAGE_OFFLOAD_REQUIRED`(2) 全部自愈。
- **永不修**：`MISSING_CREDENTIAL`（1 次）、`max-tokens` 截断（14 次 / 14 group / 0 自愈）、单对象坏 JSON（3 条）及上游设计内 502 重试。

## 主分布表（`turn/end` = 120 / `finish` = 9395）

| 类别 | `attempt` 失败 | group 数 | 自愈 group | `turn/end` | 处置 |
|---|---:|---:|---:|---:|---|
| `MALFORMED_RESPONSE` | 40 | 40 | 0 | 40 | 37 粘连可修（P-0001），3 拒绝 |
| `SERVER` (502/busy) | 147 | 93 | 84 | 8 (+1 aborted) | 上游自动重试 |
| `TRANSPORT` / `TIMEOUT` | 11 | 11 | 7 | 0 (+4 SERVER) | 上游自动重试 |
| `EMPTY_RESPONSE` / `IMAGE_OFFLOAD_REQUIRED` | 4 | 4 | 4 | 0 | 上游自愈 |
| `max-tokens` 截断 | 14 | 14 | 0 | 14 | 永不修，仅计数 |
| `MISSING_CREDENTIAL` | 1 | 1 | 0 | 1 | 配置问题，不修 |

## 边界记录

- **BS-07**：headless 路径不写 `assistant/attempt`，`totals.tool_call_delta = 0`。
- **BS-11**：真实样本 37/40 为 `finish` 触发，adapter 未发 `block-end`。
