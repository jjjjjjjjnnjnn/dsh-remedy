# 同类项目与上游源码：2026-11-14（摘要）

> 只借机制、不抄代码；所有内部事实核对至 `app.asar`（DSH 0.2.2-rc.3）与开源仓库许可。

## 同接缝 5 个生态项目对照

| 项目 | 接缝 | 机制与许可 | 边界差异 |
|---|---|---|---|
| `udsy19/dsh-toolcall-stream-repair` 0.1.0 | `llm/stream` | 11 repair codes + `empty-id-clobber` (MIT) | 启发 P-0036；我们拒绝无法证明的输入 |
| `monotykamary/dsh-tool-repair` 0.1.1 | `llm/stream` | `jsonrepair` + live schema 校验 (MIT) | 我们拒绝 `jsonrepair` 依赖及截断猜测 |
| `alchemistwu/dsh-tool-call-guard` | `llm/stream` (请求侧) | 线上传换诚实文本保协议平衡 | 我们不改写模型可见消息历史 |
| `hbgdjb/dsh-session-shield` | `llm/stream` | 空 id/name 重写 (MIT) | 我们以 P-0033 / P-0027 `remedy_unattributed` 处理 |
| `Zn-Dk/dsh-session-repair` / `zzdhsxk/dsh-session-migration-repair` | 离线日志 | 就地改写历史 `.zstd` (MIT) | 我们 `scan` 严格只读 |

## 确认的宿主源码事实（DSH 0.2.2-rc.3）

- `dsh-llm/src/assembler.ts:72-73,115`：`partial.toolCallId = chunk.id` 无守卫，空 `id` 会擦掉先到的 id（催生 **P-0036**）。
- `dsh-llm/src/assembler.ts:187`：`this._finish ?? { kind: 'stop' }` 把无 `finish` 的流视为正常结束（对应 L-0036，保持不编造修复）。
- `dsh-llm-deepseek/lib/index.js:2082`：无 `message_stop` 抛 `STREAM_CLOSED`。
- `dsh-llm/src/assistant-stream.ts:138`：空身份 delta 原样落盘。
