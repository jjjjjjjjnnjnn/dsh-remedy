# dsh-remedy — Domain Guidelines

## 1. Repository & Host Boundaries
- **Container repo**: git root is `..` (`git -C ..`). Never modify `../dsh-triage/` or push container `main` to `dsh-triage`. Public `main` syncs from `main:dsh-remedy` via `commit-tree` (exact tree equality).
- **Host read-only default**: never mutate `~/.dsh` profiles/sessions (`journalPath` defaults off). Upgrading `~/.dsh` to prerelease DSH (`0.2.3-alpha.*`) requires explicit human confirmation.
- **Platform honesty**: Windows & Linux are locally verified; macOS is CI-only (never claim live macOS hardware verification).

## 2. Repair Seam & Failure Semantics
- **One seam per patch**: never patch `app.asar` or mask defects with retries (`retryOnMalformed` defaults `0`).
- **Ternary stream contract (ADR-0002)**: pass through unchanged, repair only when every fragment parses as a plain object with traceable ID and valid tool name, or rethrow the original provider error. Never convert `MALFORMED_RESPONSE` into `stop` unless proven.
- **Fail-open & namespace safety**: on foreign/unreadable chunks, flush pending once and switch that stream to pass-through (`passOnly = true`). Never fall back to `remedy_unattributed` when `options.tools` already declares it. `max-tokens` truncation is counted, never repaired.
- **Verdict honesty**: `unmeasured` (`streams===0`) ≠ `quiet`; `drafted`/`tested` ≠ `verified`. Never edit failed result artifacts; re-record under a new `--stamp`.

## 3. External Leads, Copy & Publishing
- **Reports are leads, not evidence**: reproduce locally against installed `runtime.json` before writing any repair patch. Never use GPL/AGPL code; cite MIT/Apache-2.0/BSD sources with URL & license.
- **Copy & releases**: never edit registered copy targets by hand (update `docs/copy/facts/public-repo-facts.md` and run `scripts/copy_record.mjs --force`); never rewrite `frozen_at` release notes. Publish via `scripts/publish_packages.mjs` (`core` then `plugin`); post-publish 404s are replica lag (`record_publish.mjs --retries 3`), not failure. Never store tokens or OTPs in repo files.
- **Promotion boundary**: promotion state lives in external KB `Promotion/` (`kb promo`); never author/submit AI prose for HN/V2EX or AI-banning channels (supply fact cards/outlines only), and never repost to bypass spam filters.

## 4. Verification
- `pnpm run verify` | `node scripts/gate.mjs --mutate` | `node packages/plugin/dist/cli.js verify`
