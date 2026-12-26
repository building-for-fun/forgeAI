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
