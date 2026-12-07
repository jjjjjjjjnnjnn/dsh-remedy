# 0.4.9 计划 — 从自发现缺陷到可重复巡检（摘要归档）

> **状态**：0.4.9 已于 2026-11-14 发布（35 补丁：`4 verified` + `31 tested`；DSH 0.2.2-rc.3）。

## 完成项

- **R44 来源与巡检体系**：登记 `docs/research/sources.md`（7 源）、`community-2026-11-14.md`、巡检脚本 `scripts/collect_leads.mjs` + `scripts/lib/intake.mjs`（不可达记 `null`）、`leads.md` 增加 `source_kind` / `read_depth`（`leads-shape.test.ts` + `intake.test.ts`）。
- **R45/R46 线索闭环**：`#11337` -> **P-0034**（`MALFORMED_RESPONSE` 拒绝记账）；`#12318` -> **P-0035**（`cordis.patch.yml` 导出/文件解析）；`#6035` (`dup`)、`#9066` (`out-of-seam`)、`#11190` (`no defect`)、`#13069` (`watching`)。
- **判据**：报告只是线索，本机复现前不立补丁；无有效复现不硬发版。
