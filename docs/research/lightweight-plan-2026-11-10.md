# 轻量化方案：0.2.0 发布包瘦身（2026-11-10 · 摘要归档）

> **结论**：仅通过打包配置与 `sync_fixtures.mjs --check`，将 `dsh-remedy` tarball 从 `28 756 B`（30 文件）降至 **`19 114 B`**（20 文件，−33.5%），`dsh-remedy-core` 从 `17 492 B`（31 文件）降至 **`10 518 B`**（17 文件，−39.9%），排除全部 24 个 `.map` 文件。

## 关键改动与防回归规则

1. **否定模式必须在 `package.json` `files` 内**：npm 11 对 `files` 白名单内的路径不读取 `.npmignore`；必须同时在 `packages/{core,plugin}/package.json` 的 `files` 写入 `"!dist/**/*.map"` 并保留 `.npmignore` 作纵深防御。
2. **`sync_fixtures.mjs --check`**：只读比对 `checksums.json`，避免测试写盘掩盖漂移（`tests/unit/package-files.test.ts` 与 `tests/unit/fixtures-sync.test.ts` 守卫）。
