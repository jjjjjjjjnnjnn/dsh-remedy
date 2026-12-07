# Publishing the public repository

`dsh-remedy/` is self-contained (package manifests, lockfile, copy channel, and evidence). Its container repo `..` also holds `dsh-triage/` as a separate project.

## Split without rewriting history

Sync `public-remedy` from the container root `..` using `commit-tree` so `public-remedy^{tree}` equals `main:dsh-remedy` without modifying `dsh-triage`:

```powershell
git -C .. checkout -b public-remedy   # once, if not already created
$tree = git -C .. rev-parse main:dsh-remedy
$new  = git -C .. commit-tree $tree -p public-remedy -m "<message>"
git -C .. branch -f public-remedy $new
git -C .. push https://github.com/jjjjjjjjnnjnn/dsh-remedy.git public-remedy:main
```

## Repository status

- Public repo: `https://github.com/jjjjjjjjnnjnn/dsh-remedy` (metadata in `docs/copy/repo-metadata.json`, private vulnerability reporting enabled, `.github/dependabot.yml` active).
- npm: both packages are published at `0.4.20` (local release candidate currently `0.5.0`).

## Publishing a release

- Account: `auth-and-writes`. Credentials live only in user-level `~/.npmrc` (`npm whoami` checks auth; never store tokens or OTPs in repo files, artifacts, or commits).
- `scripts/publish_packages.mjs` packs `core` then `plugin`, verifies the packed tarballs have no `workspace:`/`file:`/`link:`/`portal:` dependencies and pin exact versions, and refuses on mismatch.

```bash
pnpm run verify
node scripts/gate.mjs --mutate
node scripts/publish_packages.mjs --dry-run
node scripts/publish_packages.mjs            # add --otp <code> only if npm answers EOTP
node scripts/record.mjs --kind publish --stamp <ISO> --retries 3
node scripts/record.mjs --kind install-acceptance --version <x.y.z> --stamp <ISO>
```

Notes on registry answers:
- A `404` for ~4 minutes immediately after publish is CDN replica lag, not failure; wait and re-record with a new `--stamp` (never edit red artifacts).
- `409 Conflict` means that version is already staged on the registry.
- Never run `pnpm -r publish` or `npm publish` from the workspace root; always use `scripts/publish_packages.mjs`.

After `ok: true`:
1. Update `docs/copy/facts/public-repo-facts.md` and `CHANGELOG.md`, re-register live copy targets with `node scripts/copy_record.mjs --force`, and run `node scripts/gate_copy.mjs`.
2. Commit in `..`, push `public-remedy:main`, and create the GitHub release from `docs/copy/release-notes/v<x.y.z>.md`.
3. Record `node scripts/record_patch_registry.mjs --stamp <ISO>` and update `docs/HANDOFF.md`'s evidence index.
