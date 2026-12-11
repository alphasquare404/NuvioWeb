# Branch and release workflow

## Development and nightly builds

1. Work on `development` and validate changes with `npm run lint`, `npm run build`, and `npm test`.
2. Push `development` to GitHub. GitHub Actions runs lint, build, and tests on pushes to `development` and pull requests targeting `development` or `web`.
3. When the changes are ready for nightly users, fast-forward `web` to the tested commit from `development`. From the local `development` branch, use `git push origin development:refs/heads/web`. Git rejects the push if it would replace commits on `web`.
4. Check the **Publish NuvioWeb Docker Images** run on `web`. A successful run publishes the `nightly` and `latest` image tags.

The `goodtime` worktree is for local preview and does not drive publishing.

## Stable releases and resync

1. Prepare the version on `development` and include any version change in the commit promoted to `web`.
2. Create and push a `vX.Y.Z` tag on the commit selected for release. The publish workflow checks that the tag matches the version in `package.json` and publishes image tags for `stable`, `latest`, and the numbered version.
3. If a release fix was committed directly to `web`, bring that commit back into `development` before the next release. Fetch `origin`, then fast-forward `development` if possible or merge through a pull request if both branches have new commits. When both branches already contain the release commit, there is nothing to resync.

## Local files

Keep credentials in ignored runtime configuration such as `.env` or `local.properties`. Use placeholders in the tracked templates. Keep private audit evidence out of commits and Docker builds. The `artifacts/` and `tools/media-library-lab/` folders are local to the checkout.
