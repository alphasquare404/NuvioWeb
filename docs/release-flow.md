# Branch and release workflow

```text
development ── tested commit ──► web ── tag vX.Y.Z ──► stable image
                                  └─ push ──────────► nightly image
```

## Development and nightly builds

1. Work on `development`. Run `npm run lint`, `npm run build`, and `npm test`.
2. Push `development` and check GitHub Actions. Pushes to `development` and pull requests targeting `development` or `web` run validation.
3. Promote a tested `development` tip with `git push origin development:refs/heads/web`. The push requires a fast-forward.
4. Check **Publish NuvioWeb Docker Images**. On `web`, it publishes `nightly` and `latest`.

The `goodtime` worktree is for local preview.

## Stable releases

1. Update the version in `package.json` on `development` and promote the tested commit to `web`.
2. Check that the intended commit is on `origin/web` and its publish workflow succeeded. Create and push a `vX.Y.Z` tag on that exact commit.
3. The tag workflow compares the tag with `package.json` and publishes the numbered, `stable`, and `latest` images.

## Resync after a change on web

For example, a documentation fix lands directly on `web`. Run `git fetch origin`
and `git log origin/development..origin/web --oneline`. An empty result means
`development` already contains the changes. Otherwise, bring `web` into
`development`. On a clean, up-to-date local `development`, run
`git merge --ff-only origin/web` and push if it succeeds. If both branches have
new commits, merge through a pull request from `web` into `development` and
check validation before the next promotion.

## Local files

Use the tracked example files as templates. Keep real credentials and private
audit artifacts out of commits and Docker builds. See [environment configuration](environment.md#configuration-files).
