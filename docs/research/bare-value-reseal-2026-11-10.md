# 裸值 reseal：哪些畸形参数可以修，哪些必须拒（2026-11-10 · 摘要）

> **样本**：本机 `~/.dsh/sessions` 69 个会话文件窗口；43 条带 `Received arguments:` 回显的 `MALFORMED_RESPONSE`。

## 核心结论

- **43 条分布**：38 条 `fusion(trailing-objects)`（P-0001 已覆盖）；2 条 `unexpected-token`（1 条 `run_code` 349 B 裸 JS 源码存在唯一 reseal 候选、byte-identical payload；1 条重复 key 不可救）；2 条缺右花括号；1 条尾截断。
- **负对照验证**：转义修复（`escapes-doubled`）对 5 条非融合样本 **0/5 救回**，证明猜测转义是死路。
- **P-0005 定义域**：仅当非融合、裸段含换行且长度 >= 2、搜索上限内（8 成员头 / 256 逗号）**恰好 1 个候选**重建 plain object 且 `JSON.stringify` 逐字节相等、未标记 `truncated` 时才 reseal；其余一律 `bare-value-unproven` 或 `ambiguous-bare-value`。保持原 call id、不占 `maxCalls`。
