# External negative feedback about DSH — collection and triage (2026-11-19 · Summary)

> **Status**: Lead register, not evidence. An outside report becomes a patch only after local reproduction. 57 local search queries across Bing / Baidu / HN / Wikipedia; 2 origin articles + 1 HN thread read in full.

## Findings by Relevance

### A. Corroborates Existing Project Mechanisms (No New Patch)
- **A1 — Breaking host updates crash/block plugins** ([腾讯新闻](https://news.qq.com/rain/a/20261107A07OAW00), 2026-11-07): Matches why `scripts/scan_plugin_seams.mjs`, `docs/compatibility.md`, and the host-upgrade verification routine (`runtime.json` -> seam scan -> desktop turn -> hostile-neighbour probe) exist.
- **A2 — Top plugins conflict; no built-in arbiter** ([新浪财经 / 雷峰网](https://finance.sina.com.cn/stock/t/2026-08-28/doc-inipwnxp4482007.shtml), 2026-08-28): Reports 11,439 tagged repos -> 2,143 installable -> 955 active, and UI sidebar collisions among top plugins. Corroborates `seams` / `scan_plugin_seams.mjs` monitoring our own seams (`llm/stream` = remedy -> ops; `agent/error` = remedy -> pet).

### B. Real Issues Outside `dsh-remedy` Seams (Out-of-Scope)
- Host permissions / sandbox (`~/.ssh` access), model-cache invalidation, plugin marketplace discovery/trust, and cold-start / UI / session-writer bugs (matching R74 `L-0052..L-0054`).

### C. Non-Actionable
- HN thread `49770744` (6 points, 0 comments) and generic model-quality commentary.

## Decisions
- **0 new patches / 0 runtime bytes**; keep `docs/compatibility.md` external corroboration note and standing host-upgrade verification routine; reject scope creep into plugin market, permissions, or UI arbitration.
