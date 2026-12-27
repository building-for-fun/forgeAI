# Releasing Forge

Forge has two independent distribution destinations after the CI validation
and package build pass:

- GitHub Packages (npm.pkg.github.com), using the repository's GITHUB_TOKEN;
- GitHub Releases, containing the same .tgz artifact.

The release workflow runs when a stable version tag is pushed. It may also
be manually run against an existing tag. A push to main alone does not release.
The tag must exactly match package.json (vMAJOR.MINOR.PATCH).

## GitHub Packages permissions

GitHub Packages publication uses the repository token with packages:write.
Organization package-creation policy and package-to-repository access must
allow it. After the first publish, check package visibility in GitHub package
settings; packages may initially be private. GitHub Packages installation
requires authentication. Automated npmjs.com publishing is disabled.

## Maintain release notes

Update `CHANGELOG.md` in every user-facing feature/fix PR, under `[Unreleased]`.
Explain why the change matters, how to try it, and any compatibility or safety
limitations. Include benchmark context rather than generalizing from one run.
At release preparation, rename the accumulated section to the exact package
version (for example `## [0.4.0] — Local knowledge engine`), add a new
`[Unreleased]` heading above it, and bump the manifest and lockfile together.

The regular test suite verifies that the current package version has an exact,
non-empty changelog section. The release workflow extracts that section into
`release/release-notes.md`, uploads it with the validated tarball, and passes it
to GitHub Release creation via `--notes-file`. It never includes Unreleased
notes or earlier version sections. Missing or duplicate version headings fail
release packaging. Existing releases and assets are not overwritten.

Preview notes locally after installing dependencies:

```sh
node --import tsx src/release-notes.ts CHANGELOG.md "$(node -p "require('./package.json').version")" /tmp/forge-release-notes.md
```

## Cut a release

First merge and verify the intended changes on main. Choose a version not
already published to GitHub Packages or used for a GitHub Release (do not overwrite an existing version).

```sh
git switch main
git pull --ff-only origin main
npm ci
npm run check
# If package.json does not already contain the intended version:
npm version patch
# npm version creates a corresponding commit and tag by default.
git push origin main
git push origin "v$(node -p "require('./package.json').version")"
```

If package.json already contains an unused release version, create the matching
tag instead (e.g. git tag v0.1.0; git push origin v0.1.0).

Review the Forge Release workflow in GitHub Actions. Each publish job consumes
the exact validated tarball. A registry authentication failure does not suppress
the GitHub Release artifact. Duplicate package
versions cannot be overwritten; if a publish fails, inspect the individual
job before retrying. An existing GitHub Release is not overwritten.

The tarball is published using an absolute local file path so npm does not interpret it as a GitHub Git repository. GitHub Packages clients need scope routing and authentication:

```ini
@building-for-fun:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Use a suitable GitHub token supplied through the environment, not a literal
secret in .npmrc. Then run npm install -g @building-for-fun/forge.
