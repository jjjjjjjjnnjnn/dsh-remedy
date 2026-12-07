# dsh-remedy 稳定性 / 轻量性审计（2026-11-10 · 摘要归档）

> **性质**：早期（0.1.x 阶段）只读稳定性与体积审计归档。完整逐行现场记录保存在 git 历史；本文件保留 16 项发现与后续闭环去向。

## 结论与闭环去向

| # | 级别 | 早期缺陷形态（2026-11-10） | 后续闭环 |
|---|---|---|---|
| 1 | S1 | `block-end` 路径立即修复，导致半修复 turn 泄漏 | P-0002：原子 `pending` 队列，只在 `finish` 提交或整批撤回 |
| 2 | S1 | 修复后 `finish{stop}` 丢弃 `replayState` | P-0002 / `repair-stream.ts`：`replayState` 透传 |
| 3 | S1 | `name` 缺失/中途变化时沿用最后一个 tool name | P-0027 / P-0030：`fragmentFit` + `remedy_unattributed` + P-0054 |
| 4 | S1 | 合成 block 缺配对 `block-start` 且 index 跳变 | P-0002 / `repair-stream.ts`：顺序递增 index + 成对 chunk |
| 5 | S2 | `open` 为空时 `max-tokens` 漏计数；先 `block-end` 后截断边界 | `repair-stream.ts`：`truncated` 统一计数与撤回守卫 |
| 6 | S2 | `recordRejected` 同时 `fused += 1` 误降 verdict | `monitor.ts` / P-0003：`refused` 与 `fused` 分账 |
| 7 | S2 | `argumentsDelta` 缺失时拼入字面 `"undefined"` | `repair-stream.ts`：字符串守卫与 P-0053 `foreign` 放行 |
| 8 | S2 | 重复 `finish` 吞掉后续 chunk | `repair-stream.ts`：正常终止后结束流 |
| 9 | S2 | consumer 提前 `return` 丢弃未决缓冲却记 `quiet` | `repair-stream.ts`：`finally` 显式标记 `consumer-abort` |
| 10 | S2 | `maxCalls` 仅按单 block 计，单流聚合无上限 | `toolcall-repair.ts` + 流级配额守卫 |
| 11–12 | S2 | 多 index 复用同 `call.id` 与 `seenIds` 未回写导致碰撞 | `repair-stream.ts`：流级 `seenIds` 集合去重 |
| 13 | S3 | `dist` 携带 sourcemap 占 42.6% 体积 | `tsconfig.base.json` 关闭 emit map + `gate_size` |
| 14 | S3 | 测试写 `packages/plugin/fixtures/` | P-0022：`fixtures-sync.test.ts` 只读比较 + `os.tmpdir()` |
| 15 | S3 | `workspace:*` 发布泄漏风险 | P-0026 / `publish_packages.mjs`：`packedManifest` 校验 |
| 16 | S3 | `gate_registry` 按字典序选 latest 快照 | `gate_registry.mjs` 按 ISO stamp 比较 |
